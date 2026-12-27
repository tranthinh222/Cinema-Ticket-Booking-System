import { HttpError } from '../errors/httpError.js';
import { createPaginationMetadata } from '../middlewares/paginate.js';

const summaryColumns = [
  'b.id', 'b.code', 'b.status', 'b.created_at', 'b.total_amount',
  'c.id as cinema_id', 'c.name as cinema_name',
];

function toSummary(row) {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    created_at: row.created_at,
    total_amount: row.total_amount,
    cinema: { id: row.cinema_id, name: row.cinema_name },
  };
}

export function createAdminBookingStore(database) {
  function scopedBookings(scope, connection = database) {
    const query = connection('bookings as b')
      .join('showtimes as s', 's.id', 'b.showtime_id')
      .join('cinemas as c', 'c.id', 's.cinema_id');
    return scope.apply(query, 's.cinema_id');
  }

  return {
    list({ code, status, cinema_id: cinemaId }, pagination, scope) {
      // Keep the count and page on the same snapshot, even when a booking changes status.
      return database.transaction(async (trx) => {
        const query = scopedBookings(scope, trx);
        if (code !== undefined) query.where('b.code', code);
        if (status !== undefined) query.where('b.status', status);
        if (cinemaId !== undefined) query.where('s.cinema_id', cinemaId);
        const [{ count }] = await query.clone().count('b.id as count');
        const rows = await query.select(summaryColumns)
          .orderBy('b.created_at', 'desc').orderBy('b.id', 'desc')
          .limit(pagination.limit).offset(pagination.offset);
        return {
          data: rows.map(toSummary),
          pagination: createPaginationMetadata(pagination, Number(count)),
        };
      }, { isolationLevel: 'repeatable read', readOnly: true });
    },

    async get(id, scope) {
      const row = await scopedBookings(scope)
        .join('movies as m', 'm.id', 's.movie_id')
        .join('rooms as r', 'r.id', 's.room_id')
        .where('b.id', id)
        .first(
          ...summaryColumns,
          's.id as showtime_id', 's.starts_at', 's.format', 'm.title as movie_title', 'r.name as room_name',
          'b.seats_amount', 'b.combos_amount', 'b.confirmed_at', 'b.cancelled_at',
          'b.refund_amount', 'b.refund_percent', 'b.refunded_at',
        );
      if (!row) throw new HttpError(404, 'Resource not found', { code: 'NOT_FOUND' });

      // Read prices captured with the booking and positions from the showtime snapshot.
      const seats = await database('booking_seats as bs')
        .join('showtime_seats as ss', function () {
          this.on('ss.showtime_id', 'bs.showtime_id').andOn('ss.seat_id', 'bs.seat_id');
        })
        .where('bs.booking_id', row.id)
        .select('ss.row_label', 'ss.column_number', 'ss.span', 'bs.seat_type', 'bs.price as unit_price')
        .orderByRaw('length(ss.row_label), ss.row_label COLLATE "C"').orderBy('ss.column_number');
      const combos = await database('booking_combos as bc')
        .join('combos as c', 'c.id', 'bc.combo_id')
        .where('bc.booking_id', row.id)
        .select('c.name', 'bc.quantity', 'bc.unit_price').orderBy('bc.combo_id');

      return {
        ...toSummary(row),
        showtime: {
          id: row.showtime_id,
          starts_at: row.starts_at,
          format: row.format,
          movie_title: row.movie_title,
          room_name: row.room_name,
        },
        seats_amount: row.seats_amount,
        combos_amount: row.combos_amount,
        seats,
        combos,
        confirmed_at: row.confirmed_at,
        cancelled_at: row.cancelled_at,
        refund_amount: row.refund_amount,
        refund_percent: row.refund_percent,
        refunded_at: row.refunded_at,
      };
    },
  };
}
