// Upgrade databases created before cancellations stopped changing payment state.
export async function up(knex) {
  const { rows: [{ has_old_status: hasOldStatus }] } = await knex.raw(`
    SELECT EXISTS (
      SELECT 1 FROM pg_enum e
      WHERE e.enumtypid = to_regtype('payment_status') AND e.enumlabel = 'refunded'
    ) AS has_old_status
  `);
  if (!hasOldStatus) return;

  await knex.raw(`
    UPDATE payment_transactions
    SET status = 'succeeded', paid_at = coalesce(paid_at, refunded_at, now()), refunded_at = NULL
    WHERE status = 'refunded';
    DELETE FROM webhook_deliveries WHERE event_type = 'payment.refunded';
    ALTER TABLE payment_transactions DROP CONSTRAINT IF EXISTS payment_refund_amount_valid;
    ALTER TABLE payment_transactions DROP CONSTRAINT IF EXISTS payment_transactions_refunded_at_when_refunded;
    ALTER TABLE payment_transactions DROP CONSTRAINT IF EXISTS payment_transactions_paid_at_when_succeeded;
    ALTER TABLE payment_transactions DROP COLUMN IF EXISTS refund_amount;
    ALTER TABLE payment_transactions DROP COLUMN IF EXISTS refunded_at;
    ALTER TABLE payment_transactions ALTER COLUMN status DROP DEFAULT;
    ALTER TYPE payment_status RENAME TO payment_status_before_cancellation;
    CREATE TYPE payment_status AS ENUM ('pending', 'succeeded', 'failed', 'expired');
    ALTER TABLE payment_transactions ALTER COLUMN status TYPE payment_status USING status::text::payment_status;
    ALTER TABLE payment_transactions ALTER COLUMN status SET DEFAULT 'pending';
    ALTER TABLE payment_transactions ADD CONSTRAINT payment_transactions_paid_at_when_succeeded
      CHECK (status <> 'succeeded' OR paid_at IS NOT NULL);
    DROP TYPE payment_status_before_cancellation;
  `);
}

export async function down() {
  throw new Error('This data cleanup cannot be reversed safely.');
}
