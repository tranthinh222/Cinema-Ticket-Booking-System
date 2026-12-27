export async function up(knex) {
  await knex.raw(`
    ALTER TABLE bookings
      ADD COLUMN refund_amount integer NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
      ADD COLUMN refund_percent integer CHECK (refund_percent IN (70, 100)),
      ADD COLUMN refunded_at timestamptz,
      ADD CONSTRAINT bookings_refund_fields_together CHECK (
        (refund_percent IS NULL AND refunded_at IS NULL AND refund_amount = 0)
        OR (refund_percent IS NOT NULL AND refunded_at IS NOT NULL AND status = 'cancelled' AND refund_amount <= total_amount)
      );
  `);
}

export async function down(knex) {
  await knex.raw(`
    ALTER TABLE bookings DROP CONSTRAINT bookings_refund_fields_together,
      DROP COLUMN refunded_at, DROP COLUMN refund_percent, DROP COLUMN refund_amount;
  `);
}
