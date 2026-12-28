export async function up(knex) {
  await knex.raw(`
    ALTER TABLE bookings DROP CONSTRAINT bookings_refund_fields_together;
    ALTER TABLE bookings
      ADD COLUMN manual_refund_reference text,
      ADD COLUMN manual_refund_by integer REFERENCES users (id),
      ADD CONSTRAINT bookings_refund_fields_together CHECK (
        (refund_percent IS NULL AND refunded_at IS NULL AND refund_amount = 0)
        OR (refund_percent IS NOT NULL AND status = 'cancelled' AND refund_amount <= total_amount
            AND (refunded_at IS NOT NULL OR refund_amount > 0))
      ),
      ADD CONSTRAINT bookings_manual_refund_record CHECK (
        (manual_refund_reference IS NULL AND manual_refund_by IS NULL)
        OR (manual_refund_reference IS NOT NULL AND length(trim(manual_refund_reference)) > 0
            AND manual_refund_by IS NOT NULL AND refunded_at IS NOT NULL)
      );
    CREATE INDEX bookings_manual_refund_pending_idx ON bookings (cancelled_at, id)
      WHERE status = 'cancelled' AND refund_amount > 0 AND refunded_at IS NULL;
  `);
}

export async function down(knex) {
  await knex.raw(`
    DROP INDEX bookings_manual_refund_pending_idx;
    ALTER TABLE bookings
      DROP CONSTRAINT bookings_manual_refund_record,
      DROP CONSTRAINT bookings_refund_fields_together,
      DROP COLUMN manual_refund_by,
      DROP COLUMN manual_refund_reference,
      ADD CONSTRAINT bookings_refund_fields_together CHECK (
        (refund_percent IS NULL AND refunded_at IS NULL AND refund_amount = 0)
        OR (refund_percent IS NOT NULL AND refunded_at IS NOT NULL AND status = 'cancelled' AND refund_amount <= total_amount)
      );
  `);
}
