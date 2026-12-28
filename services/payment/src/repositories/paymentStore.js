function buildEventId(transactionId, eventType) {
  return `evt-txn-${transactionId}-${eventType}`;
}

const EXPIRED_CONDITION_SQL =
  '((expires_at IS NOT NULL AND expires_at <= now()) OR (expires_at IS NULL AND created_at <= now() - make_interval(mins => ?)))';

function stripExpiryFlag(row) {
  if (!row || !Object.hasOwn(row, 'is_expired')) {
    return row;
  }
  const { is_expired: _ignored, ...rest } = row;
  return rest;
}

function buildWebhookPayload(transaction, eventId, eventType) {
  return {
    event_id: eventId,
    type: eventType,
    transaction_id: transaction.id,
    booking_id: transaction.booking_id,
    amount: transaction.amount,
    status: transaction.status,
    paid_at: transaction.paid_at,
  };
}

async function createOrGetDelivery(trx, { transaction, eventId, eventType }) {
  const payload = buildWebhookPayload(transaction, eventId, eventType);

  await trx('webhook_deliveries')
    .insert({
      transaction_id: transaction.id,
      event_id: eventId,
      event_type: eventType,
      payload,
      attempts: 0,
      next_retry_at: trx.raw("now() + interval '30 seconds'"),
    })
    .onConflict('event_id')
    .ignore();

  return trx('webhook_deliveries').where({ event_id: eventId }).first();
}

/**
 * Knex-backed repository for cinema_payment ERD tables:
 * payment_transactions and webhook_deliveries.
 */
export function createPaymentStore(db, { defaultExpiryMinutes = 10 } = {}) {
  async function recordVerifiedTransfer({ payload, prefix, bankCode, accountNumber, vaNumber, apiId = null, bankAccountId = null }) {
    const table = apiId ? 'sepay_api_transactions' : 'sepay_webhook_events';
    const key = apiId ? { sepay_api_transaction_id: apiId } : { sepay_transaction_id: payload.id };
    const eventId = apiId ? `sepay-api-${apiId}-payment.succeeded` : `sepay-${payload.id}-payment.succeeded`;
    return db.transaction(async (trx) => {
      const [inserted] = await trx(table)
        .insert({ ...key, reference_code: payload.referenceCode || null, status: 'received', payload })
        .onConflict(apiId ? 'sepay_api_transaction_id' : 'sepay_transaction_id')
        .ignore().returning('*');

      if (!inserted) {
        const event = await trx(table).where(key).first();
        const delivery = event.payment_transaction_id
          ? await trx('webhook_deliveries').where({ event_id: eventId }).first() : null;
        return { event, delivery, replay: true };
      }

      const code = typeof payload.code === 'string' ? payload.code.toUpperCase() : '';
      const bookingCode = code.startsWith(prefix) ? code.slice(prefix.length) : '';
      const validCode = /^[A-Z2-9]{8}$/.test(bookingCode);
      const receivingAccountMatches = String(payload.accountNumber || '') === accountNumber
        && (!vaNumber || String(payload.subAccount || '') === vaNumber);
      const bankMatches = apiId ? payload.bankAccountId === bankAccountId
        : String(payload.gateway || '').toUpperCase() === bankCode.toUpperCase();
      if (payload.transferType !== 'in' || !validCode || !receivingAccountMatches || !bankMatches) {
        const [event] = await trx(table).where(key)
          .update({ status: 'unmatched', verdict: false }).returning('*');
        return { event, delivery: null };
      }

      const transaction = await trx('payment_transactions').where({ booking_code: bookingCode }).forUpdate().first();
      const expiresAt = transaction?.expires_at
        ? Date.parse(transaction.expires_at)
        : transaction?.created_at ? Date.parse(transaction.created_at) + defaultExpiryMinutes * 60_000 : 0;
      const bankTime = typeof payload.transactionDate === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(payload.transactionDate)
        ? Date.parse(payload.transactionDate.replace(' ', 'T') + '+07:00') : NaN;
      if (transaction?.status === 'succeeded' && transaction.amount === payload.transferAmount) {
        const otherTable = apiId ? 'sepay_webhook_events' : 'sepay_api_transactions';
        const previousQuery = trx(otherTable)
          .where({ payment_transaction_id: transaction.id, reference_code: payload.referenceCode || null })
          .whereIn('status', ['pending_core', 'processed'])
          .orderBy('created_at', 'asc');
        const previous = apiId ? await previousQuery.first() : await previousQuery.forUpdate().first();
        if (previous?.payload?.code === payload.code && previous?.payload?.transactionDate === payload.transactionDate
          && previous?.payload?.accountNumber === payload.accountNumber && previous?.payload?.subAccount === payload.subAccount
          && (apiId || previous.sepay_webhook_transaction_id == null)) {
          if (!apiId) {
            await trx('sepay_api_transactions').where({ sepay_api_transaction_id: previous.sepay_api_transaction_id })
              .update({ sepay_webhook_transaction_id: payload.id });
          }
          const [event] = await trx(table).where(key).update({
            status: previous.status, verdict: previous.verdict, payment_transaction_id: transaction.id,
            ...(apiId ? { sepay_webhook_transaction_id: previous.sepay_transaction_id } : {}),
          }).returning('*');
          const previousEventId = apiId
            ? `sepay-${previous.sepay_transaction_id}-payment.succeeded`
            : `sepay-api-${previous.sepay_api_transaction_id}-payment.succeeded`;
          const delivery = previous.status === 'pending_core'
            ? await trx('webhook_deliveries').where({ event_id: previousEventId }).first() : null;
          return { event, delivery, replay: false };
        }
      }
      if (!transaction || transaction.status !== 'pending' || transaction.amount !== payload.transferAmount
        || !Number.isFinite(bankTime) || !Number.isFinite(expiresAt)
        || bankTime > expiresAt || Date.now() > expiresAt) {
        const [event] = await trx(table).where(key)
          .update({ status: 'unmatched', verdict: false, payment_transaction_id: transaction?.id ?? null }).returning('*');
        return { event, delivery: null };
      }

      const [updated] = await trx('payment_transactions').where({ id: transaction.id, status: 'pending', amount: payload.transferAmount })
        .update({ status: 'succeeded', paid_at: trx.fn.now(), updated_at: trx.fn.now() }).returning('*');
      if (!updated) throw new Error('Concurrent payment transition failed');
      const delivery = await createOrGetDelivery(trx, { transaction: updated, eventId, eventType: 'payment.succeeded' });
      const [event] = await trx(table).where(key)
        .update({ status: 'pending_core', payment_transaction_id: updated.id }).returning('*');
      return { event, delivery, replay: false };
    });
  }
  return {
    async recordSepayTransfer({ payload, prefix, bankCode, accountNumber, vaNumber }) {
      return recordVerifiedTransfer({ payload, prefix, bankCode, accountNumber, vaNumber });
    },

    async recordSepayApiTransfer({ payload, apiId, prefix, bankCode, bankAccountId, accountNumber, vaNumber }) {
      return recordVerifiedTransfer({ payload, apiId, prefix, bankCode, bankAccountId, accountNumber, vaNumber });
    },

    async finalizeSepayTransfer(sepayId, verdict) {
      const [event] = await db('sepay_webhook_events')
        .where({ sepay_transaction_id: sepayId, status: 'pending_core' })
        .update({ status: verdict ? 'processed' : 'unmatched', verdict })
        .returning('*');
      return event ?? db('sepay_webhook_events').where({ sepay_transaction_id: sepayId }).first();
    },

    async finalizeSepayApiTransfer(apiId, verdict) {
      const [event] = await db('sepay_api_transactions')
        .where({ sepay_api_transaction_id: apiId, status: 'pending_core' })
        .update({ status: verdict ? 'processed' : 'unmatched', verdict })
        .returning('*');
      return event ?? db('sepay_api_transactions').where({ sepay_api_transaction_id: apiId }).first();
    },

    async getSepayReconciliationCursor() {
      const row = await db('sepay_reconciliation_state').where({ key: 'transactions' }).first();
      return row?.last_transaction_id ?? null;
    },

    async setSepayReconciliationCursor(apiId) {
      await db('sepay_reconciliation_state').insert({ key: 'transactions', last_transaction_id: apiId })
        .onConflict('key').merge({ last_transaction_id: apiId, updated_at: db.fn.now() });
    },

    async createTransaction({ bookingId, bookingCode = null, amount, idempotencyKey, returnUrl, expiresAt = null }) {
      const resolvedExpiresAt = expiresAt ? new Date(expiresAt) : null;
      return db.transaction(async (trx) => {
        const [inserted] = await trx('payment_transactions')
          .insert({
            booking_id: bookingId,
            booking_code: bookingCode,
            amount,
            status: 'pending',
            idempotency_key: idempotencyKey,
            return_url: returnUrl,
            expires_at:
              resolvedExpiresAt ?? trx.raw('now() + make_interval(mins => ?)', [defaultExpiryMinutes]),
          })
          .onConflict('idempotency_key')
          .ignore()
          .returning('*');

        if (inserted) {
          return { transaction: inserted, created: true };
        }

        const existing = await trx('payment_transactions').where({ idempotency_key: idempotencyKey }).first();
        const matches =
          existing.booking_id === bookingId && existing.booking_code === bookingCode && existing.amount === amount && existing.return_url === returnUrl;
        if (!matches) {
          return { conflict: true, transaction: existing };
        }
        return { transaction: existing, created: false };
      });
    },

    async getTransactionById(id) {
      return db('payment_transactions').where({ id }).first();
    },

    async getSepayConfirmation(transactionId) {
      const webhookEvent = await db('sepay_webhook_events').where({ payment_transaction_id: transactionId, verdict: true }).first('status', 'verdict');
      if (webhookEvent) return webhookEvent;
      const apiEvent = await db('sepay_api_transactions').where({ payment_transaction_id: transactionId, verdict: true }).first('status', 'verdict');
      if (apiEvent) return apiEvent;
      return (await db('sepay_webhook_events').where({ payment_transaction_id: transactionId }).orderBy('id', 'desc').first('status', 'verdict'))
        ?? db('sepay_api_transactions').where({ payment_transaction_id: transactionId }).first('status', 'verdict');
    },

    async refundTransaction({ transactionId, bookingId, refundAmount }) {
      return db.transaction(async (trx) => {
        const transaction = await trx('payment_transactions').where({ id: transactionId }).forUpdate().first();
        if (!transaction) return null;
        if (transaction.booking_id !== bookingId || transaction.status !== 'succeeded' || refundAmount > transaction.amount) {
          return { conflict: true };
        }
        if (transaction.refunded_at) {
          return transaction.refund_amount === refundAmount
            ? { transaction, alreadyRefunded: true }
            : { conflict: true };
        }
        const [updated] = await trx('payment_transactions').where({ id: transactionId }).update({
          refund_amount: refundAmount,
          refunded_at: trx.fn.now(),
          updated_at: trx.fn.now(),
        }).returning('*');
        return { transaction: updated, alreadyRefunded: false };
      });
    },

    async expireTransactionIfDue(transactionId, { expiryMinutes = defaultExpiryMinutes } = {}) {
      const result = await db.raw(
        `UPDATE payment_transactions
         SET status = 'expired', updated_at = now()
         WHERE id = ?
           AND status = 'pending'
           AND ${EXPIRED_CONDITION_SQL}
         RETURNING *`,
        [transactionId, expiryMinutes],
      );
      if (result.rows?.[0]) {
        return result.rows[0];
      }
      return db('payment_transactions').where({ id: transactionId }).first();
    },

    async expirePendingTransactions({ limit = 50, expiryMinutes = defaultExpiryMinutes } = {}) {
      const result = await db.raw(
        `WITH due AS (
           SELECT id
           FROM payment_transactions
           WHERE status = 'pending'
             AND ${EXPIRED_CONDITION_SQL}
           ORDER BY COALESCE(expires_at, created_at) ASC, id ASC
           LIMIT ?
           FOR UPDATE SKIP LOCKED
         )
         UPDATE payment_transactions pt
         SET status = 'expired', updated_at = now()
         FROM due
         WHERE pt.id = due.id
         RETURNING pt.*`,
        [expiryMinutes, limit],
      );
      return result.rows ?? [];
    },

    async recordPaymentOutcome({ transactionId, outcome, expiryMinutes = defaultExpiryMinutes }) {
      const eventType = outcome === 'succeeded' ? 'payment.succeeded' : 'payment.failed';

      return db.transaction(async (trx) => {
        const row = await trx('payment_transactions')
          .where({ id: transactionId })
          .forUpdate()
          .first('*', trx.raw(`${EXPIRED_CONDITION_SQL} AS is_expired`, [expiryMinutes]));
        if (!row) {
          return null;
        }
        const isExpired = Boolean(row.is_expired);
        const transaction = stripExpiryFlag(row);

        const eventId = buildEventId(transaction.id, eventType);
        if (transaction.status === outcome) {
          const existingDelivery = await trx('webhook_deliveries').where({ event_id: eventId }).first();
          return { transaction, delivery: existingDelivery ?? null, alreadyProcessed: true };
        }

        if (transaction.status === 'expired') {
          return { transaction, conflict: true, expired: true };
        }

        if (transaction.status !== 'pending') {
          return { transaction, conflict: true };
        }

        if (isExpired) {
          const [expiredRow] = await trx('payment_transactions')
            .where({ id: transaction.id })
            .update({
              status: 'expired',
              updated_at: trx.fn.now(),
            })
            .returning('*');
          return { transaction: expiredRow, conflict: true, expired: true };
        }

        const [updated] = await trx('payment_transactions')
          .where({ id: transaction.id })
          .update({
            status: outcome,
            paid_at: outcome === 'succeeded' ? trx.fn.now() : null,
            updated_at: trx.fn.now(),
          })
          .returning('*');

        const delivery = await createOrGetDelivery(trx, { transaction: updated, eventId, eventType });
        return { transaction: updated, delivery, alreadyProcessed: false };
      });
    },

    async updateDeliveryAttempt({ deliveryId, statusCode, delivered, nextRetryAt, coreOutcome }) {
      const patch = {
        attempts: db.raw('attempts + 1'),
        last_status_code: statusCode,
        next_retry_at: delivered ? null : nextRetryAt,
      };
      if (delivered) {
        patch.delivered_at = db.fn.now();
        if (coreOutcome) patch.core_outcome = coreOutcome;
      }

      const [updated] = await db('webhook_deliveries')
        .where({ id: deliveryId })
        .whereNull('delivered_at')
        .update(patch)
        .returning('*');

      return updated ?? (await db('webhook_deliveries').where({ id: deliveryId }).first()) ?? null;
    },

    async listRetryableDeliveries({ limit = 20, maxTotalAttempts = 8 } = {}) {
      const result = await db.raw(
        `WITH due AS (
           SELECT id
           FROM webhook_deliveries
           WHERE delivered_at IS NULL
             AND attempts < ?
             AND (next_retry_at IS NULL OR next_retry_at <= now())
           ORDER BY created_at ASC
           LIMIT ?
           FOR UPDATE SKIP LOCKED
         )
         UPDATE webhook_deliveries wd
         SET next_retry_at = now() + interval '60 seconds'
         FROM due
         WHERE wd.id = due.id
         RETURNING wd.*`,
        [maxTotalAttempts, limit],
      );
      return result.rows ?? [];
    },
  };
}
