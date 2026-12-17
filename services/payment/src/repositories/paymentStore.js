/**
 * Knex-backed repository for payment_transactions in cinema_payment.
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
      return db.transaction(async (trx) => {
        const transaction = await trx('payment_transactions').where({ id: transactionId }).forUpdate().first();
        if (!transaction) {
          return null;
        }

        if (transaction.status === outcome) {
          return { transaction, alreadyProcessed: true };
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

        return { transaction: updated, alreadyProcessed: false };
      });
    },

    async recordRefund({ transactionId }) {
      return db.transaction(async (trx) => {
        const transaction = await trx('payment_transactions').where({ id: transactionId }).forUpdate().first();
        if (!transaction) {
          return null;
        }

        if (transaction.status === 'refunded') {
          return { transaction, alreadyProcessed: true };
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

        return { transaction: updated, alreadyProcessed: false };
      });
    },
  };
}
