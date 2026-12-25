// When the current attempt to send a queued email started. A request that finds an old
// claim knows that the attempt crashed and may take over; a recent one is left alone.

export async function up(knex) {
  await knex.raw(`
    ALTER TABLE notifications ADD COLUMN claimed_at timestamptz;
    UPDATE notifications SET claimed_at = created_at;
    ALTER TABLE notifications ALTER COLUMN claimed_at SET DEFAULT now(), ALTER COLUMN claimed_at SET NOT NULL;
    COMMENT ON COLUMN notifications.claimed_at IS 'Start of the latest send attempt';
  `);
}

export async function down(knex) {
  await knex.raw('ALTER TABLE notifications DROP COLUMN IF EXISTS claimed_at');
}
