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
  return {
    async createTransaction({ bookingId, amount, idempotencyKey, returnUrl, expiresAt = null }) {
      const resolvedExpiresAt = expiresAt ? new Date(expiresAt) : null;
      return db.transaction(async (trx) => {
        const [inserted] = await trx('payment_transactions')
          .insert({
            booking_id: bookingId,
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
          existing.booking_id === bookingId && existing.amount === amount && existing.return_url === returnUrl;
        if (!matches) {
          return { conflict: true, transaction: existing };
        }
        return { transaction: existing, created: false };
      });
    },

    async getTransactionById(id) {
      return db('payment_transactions').where({ id }).first();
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

    async updateDeliveryAttempt({ deliveryId, statusCode, delivered, nextRetryAt }) {
      const patch = {
        attempts: db.raw('attempts + 1'),
        last_status_code: statusCode,
        next_retry_at: delivered ? null : nextRetryAt,
      };
      if (delivered) {
        patch.delivered_at = db.fn.now();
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
