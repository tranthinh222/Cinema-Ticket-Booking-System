// Database: cinema_payment.
// Adds optional expires_at deadline aligned with Core seat holds and a partial pending expiry index.

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE payment_transactions
      ADD COLUMN IF NOT EXISTS expires_at timestamptz;

    CREATE INDEX IF NOT EXISTS payment_transactions_pending_expires_at_idx
      ON payment_transactions (expires_at)
      WHERE status = 'pending';
  `);
}

export async function down(knex) {
  await knex.raw(`
    DROP INDEX IF EXISTS payment_transactions_pending_expires_at_idx;
    ALTER TABLE payment_transactions
      DROP COLUMN IF EXISTS expires_at;
  `);
}
