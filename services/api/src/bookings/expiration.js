/**
 * Expires pending bookings whose seat holds have elapsed or been released,
 * safely returning still-held seats back to available without affecting newer holds or sold seats.
 */
export function createBookingExpirationStore(database, { seatEvents } = {}) {
  return {
    async expirePendingBookings({ limit = 50 } = {}) {
      const outcome = await database.transaction(async (trx) => {
        const dueResult = await trx.raw(
          `SELECT b.id, b.code, b.showtime_id, b.hold_id, b.payment_transaction_id
           FROM bookings b
           INNER JOIN seat_holds h ON h.id = b.hold_id
           WHERE b.status = 'pending'
             AND (h.expires_at <= now() OR h.released_at IS NOT NULL)
           ORDER BY h.expires_at ASC, b.id ASC
           LIMIT ?
           FOR UPDATE OF b SKIP LOCKED`,
          [limit],
        );

        const dueRows = dueResult.rows ?? [];
        if (dueRows.length === 0) {
          return {
            expiredCount: 0,
            releasedSeatsCount: 0,
            bookings: [],
          };
        }

        const bookingIds = dueRows.map((row) => row.id);
        const expiredBookings = await trx('bookings')
          .whereIn('id', bookingIds)
          .andWhere({ status: 'pending' })
          .update({
            status: 'expired',
            updated_at: trx.fn.now(),
          })
          .returning(['id', 'code', 'showtime_id', 'hold_id', 'payment_transaction_id', 'status']);

        if (expiredBookings.length === 0) {
          return {
            expiredCount: 0,
            releasedSeatsCount: 0,
            bookings: [],
          };
        }

        const expiredBookingIds = expiredBookings.map((booking) => booking.id);
        const expiredHoldIds = [...new Set(expiredBookings.map((booking) => booking.hold_id))];

        const releaseResult = await trx.raw(
          `UPDATE showtime_seats ss
           SET status = 'available', hold_id = NULL, updated_at = now()
           FROM bookings b
           WHERE b.id = ANY(?::int[])
             AND b.status = 'expired'
             AND ss.showtime_id = b.showtime_id
             AND ss.hold_id = b.hold_id
             AND ss.status = 'held'`,
          [expiredBookingIds],
        );

        await trx('seat_holds')
          .whereIn('id', expiredHoldIds)
          .whereNull('released_at')
          .update({
            released_at: trx.fn.now(),
          });

        return {
          expiredCount: expiredBookings.length,
          releasedSeatsCount: releaseResult?.rowCount ?? 0,
          bookings: expiredBookings,
        };
      });

      if (outcome.releasedSeatsCount > 0) {
        const showtimeIds = [...new Set(outcome.bookings.map((booking) => booking.showtime_id))];
        for (const showtimeId of showtimeIds) {
          seatEvents?.publish({
            showtimeId,
            reason: 'expired',
            status: 'available',
          });
        }
      }
      return outcome;
    },
  };
}
