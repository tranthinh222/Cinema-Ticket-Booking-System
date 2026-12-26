import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '../errors/httpError.js';
import { cancellationEligibility } from './policy.js';

const missing = () => new HttpError(404, 'Không tìm thấy đặt chỗ.', { code: 'BOOKING_NOT_FOUND' });
const conflict = () => new HttpError(409, 'Đặt chỗ không thể hủy lúc này.', { code: 'CANCELLATION_UNAVAILABLE' });

function samePhone(left, right) {
  const a = Buffer.from(String(left).replace(/\D/g, ''));
  const b = Buffer.from(String(right).replace(/\D/g, ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

async function findBooking(db, code, { phone, userId } = {}) {
  const booking = await db('bookings as b')
    .join('showtimes as s', 's.id', 'b.showtime_id')
    .join('movies as m', 'm.id', 's.movie_id')
    .join('cinemas as c', 'c.id', 's.cinema_id')
    .join('rooms as r', 'r.id', 's.room_id')
    .where('b.code', code)
    .where((query) => {
      query.whereNull('b.user_id');
      if (userId != null) query.orWhere('b.user_id', userId);
    })
    .first('b.id', 'b.code', 'b.user_id', 'b.customer_phone', 'b.status', 'b.cancelled_at',
      'b.seats_amount', 'b.combos_amount', 'b.total_amount', 'b.showtime_id', 'b.hold_id',
      's.starts_at', 's.ends_at', 'm.title as movie_title', 'm.poster_url',
      'c.name as cinema_name', 'r.name as room_name');
  if (!booking || (phone !== undefined && !samePhone(booking.customer_phone, phone))) throw missing();
  booking.seats = await db('booking_seats as bs')
    .join('showtime_seats as ss', function joinSeats() {
      this.on('ss.showtime_id', '=', 'bs.showtime_id').andOn('ss.seat_id', '=', 'bs.seat_id');
    })
    .where('bs.booking_id', booking.id)
    .orderBy(['ss.row_label', 'ss.column_number'])
    .select('ss.row_label', 'ss.column_number', 'bs.seat_type', 'bs.price');
  booking.checked_in = Boolean(await db('tickets').where({ booking_id: booking.id }).whereNotNull('checked_in_at').first('id'));
  return booking;
}

function publicBooking(booking, now) {
  const accountBooking = booking.user_id != null;
  const cancellation = accountBooking ? { eligible: false } : cancellationEligibility(booking, now);
  return {
    code: booking.code,
    accountBooking,
    status: booking.status,
    checkedIn: booking.checked_in,
    cancelledAt: booking.cancelled_at,
    movieTitle: booking.movie_title,
    posterUrl: booking.poster_url,
    cinemaName: booking.cinema_name,
    roomName: booking.room_name,
    startsAt: booking.starts_at,
    endsAt: booking.ends_at,
    seats: booking.seats.map(({ row_label, column_number, seat_type, price }) => ({
      label: `${row_label}${column_number}`, type: seat_type, price,
    })),
    seatsAmount: booking.seats_amount,
    combosAmount: booking.combos_amount,
    totalAmount: booking.total_amount,
    cancellation: {
      ...cancellation,
      deadline: new Date(new Date(booking.starts_at).getTime() - 3 * 3_600_000).toISOString(),
    },
  };
}

export function createGuestBookingStore(database, { now = () => new Date() } = {}) {
  return {
    async lookup(code, userId = null) {
      return publicBooking(await findBooking(database, code, { userId }), now());
    },
    async cancel(code, phone) {
      const candidate = await findBooking(database, code, { phone });
      return database.transaction(async (trx) => {
        // Serialize repeated cancellation requests for the same booking.
        await trx.raw('SELECT pg_advisory_xact_lock(?, ?)', [20712, candidate.id]);
        const booking = await findBooking(trx, code, { phone });
        if (!cancellationEligibility(booking, now()).eligible) throw conflict();
        const [updated] = await trx('bookings').where({ id: booking.id }).update({
          status: 'cancelled', cancelled_at: trx.fn.now(),
          cancel_reason: 'Khách vãng lai yêu cầu hủy', updated_at: trx.fn.now(),
        }).returning('cancelled_at');
        await trx('tickets').where({ booking_id: booking.id, status: 'active' }).update({ status: 'cancelled' });
        await trx('seat_holds').where({ id: booking.hold_id }).whereNull('released_at')
          .update({ released_at: trx.fn.now() });
        await trx('showtime_seats').where({ showtime_id: booking.showtime_id })
          .whereIn('seat_id', trx('booking_seats').where({ booking_id: booking.id }).select('seat_id'))
          .whereIn('status', ['held', 'sold'])
          .update({ status: 'available', hold_id: null, updated_at: trx.fn.now() });
        return publicBooking({ ...booking, status: 'cancelled', cancelled_at: updated.cancelled_at, checked_in: false }, now());
      });
    },
  };
}
