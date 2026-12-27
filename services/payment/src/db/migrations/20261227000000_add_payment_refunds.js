export async function up(knex) {
  await knex.raw(`
    ALTER TABLE payment_transactions
      ADD COLUMN refund_amount integer NOT NULL DEFAULT 0 CHECK (refund_amount >= 0 AND refund_amount <= amount),
      ADD COLUMN refunded_at timestamptz,
      ADD CONSTRAINT payment_refund_fields_together CHECK (
        (refund_amount = 0 AND refunded_at IS NULL)
        OR (refund_amount > 0 AND refunded_at IS NOT NULL AND status = 'succeeded')
      );
  `);
}

export async function down(knex) {
  await knex.raw(`
    ALTER TABLE payment_transactions DROP CONSTRAINT payment_refund_fields_together,
      DROP COLUMN refunded_at, DROP COLUMN refund_amount;
  `);
}
