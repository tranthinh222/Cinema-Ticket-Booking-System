function buildEventId(transactionId, eventType) {
  return `evt-txn-${transactionId}-${eventType}`;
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
    refunded_at: transaction.refunded_at,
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
export function createPaymentStore(db) {
  return {
    async createTransaction({ bookingId, amount, idempotencyKey, returnUrl }) {
      return db.transaction(async (trx) => {
        const [inserted] = await trx('payment_transactions')
          .insert({
            booking_id: bookingId,
            amount,
            status: 'pending',
            idempotency_key: idempotencyKey,
            return_url: returnUrl,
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

    async recordPaymentOutcome({ transactionId, outcome }) {
      const eventType = outcome === 'succeeded' ? 'payment.succeeded' : 'payment.failed';

      return db.transaction(async (trx) => {
        const transaction = await trx('payment_transactions').where({ id: transactionId }).forUpdate().first();
        if (!transaction) {
          return null;
        }

        const eventId = buildEventId(transaction.id, eventType);
        if (transaction.status === outcome) {
          const existingDelivery = await trx('webhook_deliveries').where({ event_id: eventId }).first();
          return { transaction, delivery: existingDelivery ?? null, alreadyProcessed: true };
        }

        if (transaction.status !== 'pending') {
          return { transaction, conflict: true };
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

    async recordRefund({ transactionId }) {
      const eventType = 'payment.refunded';

      return db.transaction(async (trx) => {
        const transaction = await trx('payment_transactions').where({ id: transactionId }).forUpdate().first();
        if (!transaction) {
          return null;
        }

        const eventId = buildEventId(transaction.id, eventType);
        if (transaction.status === 'refunded') {
          const existingDelivery = await trx('webhook_deliveries').where({ event_id: eventId }).first();
          return { transaction, delivery: existingDelivery ?? null, alreadyProcessed: true };
        }

        if (transaction.status !== 'succeeded') {
          return { transaction, conflict: true };
        }

        const [updated] = await trx('payment_transactions')
          .where({ id: transaction.id })
          .update({
            status: 'refunded',
            refunded_at: trx.fn.now(),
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
