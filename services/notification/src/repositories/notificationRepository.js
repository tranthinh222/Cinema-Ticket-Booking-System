const COLUMNS = ['id', 'type', 'recipient_email', 'reference_id', 'status', 'attempts', 'error', 'idempotency_key', 'sent_at', 'created_at'];

export function createNotificationRepository(db) {
  return {
    /**
     * Inserts a queued notification, or returns the existing row when the
     * idempotency key was already used. `created` tells the two cases apart.
     */
    async insertOrGet({ type, recipientEmail, referenceId, payload, idempotencyKey }) {
      const [inserted] = await db('notifications')
        .insert({
          type,
          recipient_email: recipientEmail,
          reference_id: referenceId ?? null,
          payload,
          idempotency_key: idempotencyKey,
        })
        .onConflict('idempotency_key')
        .ignore()
        .returning(COLUMNS);
      if (inserted) return { notification: inserted, created: true };

      const existing = await db('notifications').where({ idempotency_key: idempotencyKey }).first(COLUMNS);
      return { notification: existing, created: false };
    },

    async markSent(id) {
      const [row] = await db('notifications')
        .where({ id })
        .update({ status: 'sent', sent_at: db.fn.now(), error: null, attempts: db.raw('attempts + 1') })
        .returning(COLUMNS);
      return row;
    },

    async markFailed(id, error) {
      const [row] = await db('notifications')
        .where({ id })
        .update({ status: 'failed', error: String(error).slice(0, 1000), attempts: db.raw('attempts + 1') })
        .returning(COLUMNS);
      return row;
    },
  };
}
