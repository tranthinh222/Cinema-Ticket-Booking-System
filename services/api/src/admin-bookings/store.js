import { HttpError } from '../errors/httpError.js';
import { createPaginationMetadata } from '../middlewares/paginate.js';

const summaryColumns = [
  'b.id', 'b.code', 'b.status', 'b.created_at', 'b.total_amount', 'b.refund_amount', 'b.refunded_at',
  'c.id as cinema_id', 'c.name as cinema_name',
];

function toSummary(row) {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    created_at: row.created_at,
    total_amount: row.total_amount,
    refund_pending: row.status === 'cancelled' && row.refund_amount > 0 && row.refunded_at == null,
    cinema: { id: row.cinema_id, name: row.cinema_name },
  };
}

export function createAdminBookingStore(database, { refundDemoMode = false } = {}) {
  function scopedBookings(scope, connection = database) {
    const query = connection('bookings as b')
      .join('showtimes as s', 's.id', 'b.showtime_id')
      .join('cinemas as c', 'c.id', 's.cinema_id');
    return scope.apply(query, 's.cinema_id');
  }

  return {
    list({ code, status, refund, cinema_id: cinemaId }, pagination, scope) {
      // Keep the count and page on the same snapshot, even when a booking changes status.
      return database.transaction(async (trx) => {
        const query = scopedBookings(scope, trx);
        if (code !== undefined) query.where('b.code', code);
        if (status !== undefined) query.where('b.status', status);
        if (refund === 'pending') query.where('b.status', 'cancelled').where('b.refund_amount', '>', 0).whereNull('b.refunded_at');
        if (refund === 'completed') query.where('b.status', 'cancelled').where('b.refund_amount', '>', 0).whereNotNull('b.refunded_at');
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
          'b.manual_refund_reference', 'b.customer_name', 'b.customer_email', 'b.customer_phone',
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
        manual_refund_reference: row.manual_refund_reference,
        refund_demo_enabled: refundDemoMode,
        customer_name: row.customer_name,
        customer_email: row.customer_email,
        customer_phone: row.customer_phone,
      };
    },

    async confirmManualRefund(id, scope, userId, reference) {
      if (/^DEMO-/i.test(reference) && !refundDemoMode) {
        throw new HttpError(403, 'Mã hoàn tiền mô phỏng không được phép trong môi trường này.', { code: 'DEMO_REFUND_DISABLED' });
      }
      return database.transaction(async (trx) => {
        const booking = await scopedBookings(scope, trx).where('b.id', id).forUpdate('b')
          .first('b.id', 'b.status', 'b.refund_amount', 'b.refunded_at', 'b.manual_refund_reference');
        if (!booking) throw new HttpError(404, 'Resource not found', { code: 'NOT_FOUND' });
        if (booking.manual_refund_reference === reference && booking.refunded_at) {
          return { id, refunded_at: booking.refunded_at, manual_refund_reference: reference };
        }
        if (booking.status !== 'cancelled' || booking.refund_amount <= 0 || booking.refunded_at) {
          throw new HttpError(409, 'Khoản hoàn không còn chờ xử lý.', { code: 'REFUND_NOT_PENDING' });
        }
        const [updated] = await trx('bookings').where({ id }).update({
          refunded_at: trx.fn.now(), manual_refund_reference: reference, manual_refund_by: userId,
          updated_at: trx.fn.now(),
        }).returning(['refunded_at', 'manual_refund_reference']);
        return { id, ...updated };
      });
    },
  };
}
