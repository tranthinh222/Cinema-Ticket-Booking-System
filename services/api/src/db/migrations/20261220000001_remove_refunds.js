// Upgrade databases created before cancellations stopped changing payment state.
export async function up(knex) {
  const { rows: [{ has_old_status: hasOldStatus }] } = await knex.raw(`
    SELECT EXISTS (
      SELECT 1 FROM pg_enum e
      WHERE e.enumtypid = to_regtype('booking_status') AND e.enumlabel = 'refunded'
    ) AS has_old_status
  `);
  if (!hasOldStatus) return;

  await knex.raw(`
    UPDATE bookings SET status = 'cancelled', refunded_at = NULL WHERE status = 'refunded';
    UPDATE seat_holds SET token_hash = 'demo-hold-cancelled-003'
      WHERE token_hash = 'demo-hold-refunded-003';
    DELETE FROM payment_events WHERE type = 'payment.refunded';
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_refunded_at_when_refunded;
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_confirmed_at_when_confirmed;
    ALTER TABLE bookings DROP COLUMN IF EXISTS refunded_at;
    ALTER TABLE bookings ALTER COLUMN status DROP DEFAULT;
    ALTER TYPE booking_status RENAME TO booking_status_before_cancellation;
    CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'cancelled', 'expired');
    ALTER TABLE bookings ALTER COLUMN status TYPE booking_status USING status::text::booking_status;
    ALTER TABLE bookings ALTER COLUMN status SET DEFAULT 'pending';
    ALTER TABLE bookings ADD CONSTRAINT bookings_confirmed_at_when_confirmed
      CHECK (status <> 'confirmed' OR confirmed_at IS NOT NULL);
    DROP TYPE booking_status_before_cancellation;
  `);
}

export async function down() {
  throw new Error('This data cleanup cannot be reversed safely.');
}
