import { createPaginationMetadata } from '../middlewares/paginate.js';
import { cancellationEligibility } from '../guest-bookings/policy.js';

export function createCustomerBookingStore(database) {
  return {
    list(userId, pagination) {
      return database.transaction(async (trx) => {
        const owned = trx('bookings as b').where('b.user_id', userId);
        const [{ count }] = await owned.clone().count('b.id as count');
        const rows = await owned.clone()
          .join('showtimes as s', 's.id', 'b.showtime_id')
          .join('movies as m', 'm.id', 's.movie_id')
          .join('cinemas as c', 'c.id', 's.cinema_id')
          .join('rooms as r', 'r.id', 's.room_id')
          .select('b.id', 'b.code', 'b.status', 'b.created_at', 'b.total_amount', 'b.refund_amount', 'b.refund_percent', 'b.refunded_at', 'b.manual_refund_reference',
            trx.raw('EXISTS (SELECT 1 FROM tickets t WHERE t.booking_id = b.id AND t.checked_in_at IS NOT NULL) AS checked_in'),
            's.starts_at', 's.format', 'm.title as movie_title', 'c.name as cinema_name', 'r.name as room_name')
          .orderBy('b.created_at', 'desc').orderBy('b.id', 'desc')
          .limit(pagination.limit).offset(pagination.offset);

        const seats = rows.length ? await trx('booking_seats as bs')
          .join('showtime_seats as ss', function () {
            this.on('ss.showtime_id', 'bs.showtime_id').andOn('ss.seat_id', 'bs.seat_id');
          })
          .whereIn('bs.booking_id', rows.map(({ id }) => id))
          .select('bs.booking_id', 'ss.row_label', 'ss.column_number', 'bs.seat_type')
          .orderByRaw('length(ss.row_label), ss.row_label COLLATE "C"').orderBy('ss.column_number') : [];
        const seatsByBooking = Map.groupBy(seats, ({ booking_id }) => booking_id);

        const now = new Date();
        return {
          data: rows.map(({ id, code, status, created_at, total_amount, refund_amount, refund_percent, refunded_at, manual_refund_reference, checked_in, ...showtime }) => ({
            code,
            status,
            created_at,
            total_amount,
            refund_amount,
            refund_percent,
            refunded_at,
            refund_simulated: manual_refund_reference?.toUpperCase().startsWith('DEMO-') ?? false,
            cancellation: { ...cancellationEligibility({ starts_at: showtime.starts_at, status, checked_in, total_amount }, now),
              fullRefundDeadline: new Date(new Date(showtime.starts_at).getTime() - 24 * 3_600_000).toISOString(),
              deadline: new Date(new Date(showtime.starts_at).getTime() - 3 * 3_600_000).toISOString() },
            showtime,
            seats: (seatsByBooking.get(id) ?? []).map(({ row_label, column_number, seat_type }) => ({
              label: `${row_label}${column_number}`,
              seat_type,
            })),
          })),
          pagination: createPaginationMetadata(pagination, Number(count)),
        };
      }, { isolationLevel: 'repeatable read', readOnly: true });
    },
  };
}
