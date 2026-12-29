import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '../errors/httpError.js';
import { createPaymentClient } from '../bookings/paymentClient.js';
import { createCancellationMailer } from '../webhooks/ticketMailer.js';
import { cancellationEligibility } from './policy.js';

const missing = () => new HttpError(404, 'Không tìm thấy đặt chỗ.', { code: 'BOOKING_NOT_FOUND' });
const conflict = () => new HttpError(409, 'Đặt chỗ không thể hủy lúc này.', { code: 'CANCELLATION_UNAVAILABLE' });

function samePhone(left, right) {
  const a = Buffer.from(String(left).replace(/\D/g, ''));
  const b = Buffer.from(String(right).replace(/\D/g, ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

async function findBooking(db, code, { phone, userId, lockTickets = false } = {}) {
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
    .first('b.id', 'b.code', 'b.user_id', 'b.customer_name', 'b.customer_email', 'b.customer_phone', 'b.status', 'b.cancelled_at',
      'b.seats_amount', 'b.combos_amount', 'b.total_amount', 'b.showtime_id', 'b.hold_id',
      'b.payment_transaction_id', 'b.refund_amount', 'b.refund_percent', 'b.refunded_at', 'b.manual_refund_reference',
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
  const tickets = db('tickets').where({ booking_id: booking.id }).select('checked_in_at');
  if (lockTickets) tickets.forUpdate();
  booking.checked_in = (await tickets).some((ticket) => ticket.checked_in_at != null);
  return booking;
}

function publicBooking(booking, now) {
  const accountBooking = booking.user_id != null;
  const cancellation = cancellationEligibility(booking, now);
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
    refundAmount: booking.refund_amount,
    refundPercent: booking.refund_percent,
    refundedAt: booking.refunded_at,
    refundSimulated: booking.manual_refund_reference?.toUpperCase().startsWith('DEMO-') ?? false,
    cancellation: {
      ...cancellation,
      fullRefundDeadline: new Date(new Date(booking.starts_at).getTime() - 24 * 3_600_000).toISOString(),
      deadline: new Date(new Date(booking.starts_at).getTime() - 3 * 3_600_000).toISOString(),
    },
  };
}

export function createGuestBookingStore(database, {
  now = () => new Date(), paymentClient = createPaymentClient(),
  sendCancellationEmail = createCancellationMailer(), logger = console, seatEvents,
} = {}) {
  async function cancelBooking(code, credentials) {
    const candidate = await findBooking(database, code, credentials);
    if (credentials.userId != null && candidate.user_id !== credentials.userId) throw missing();
    if (credentials.phone !== undefined && candidate.user_id != null) throw missing();
    const result = await database.transaction(async (trx) => {
      await trx.raw('SELECT pg_advisory_xact_lock(?, ?)', [20712, candidate.id]);
      const booking = await findBooking(trx, code, { ...credentials, lockTickets: true });
      if (credentials.userId != null && booking.user_id !== credentials.userId) throw missing();
      const quote = cancellationEligibility(booking, now());
      if (!quote.eligible) throw conflict();
      let refundedAt = null;
      if (quote.refundAmount > 0) {
        if (!booking.payment_transaction_id) throw new HttpError(409, 'Không tìm thấy giao dịch thanh toán để hoàn tiền.', { code: 'PAYMENT_NOT_FOUND' });
        try {
          const payment = await paymentClient.refundPayment({ transactionId: booking.payment_transaction_id, bookingId: booking.id, refundAmount: quote.refundAmount });
          refundedAt = payment.refunded_at;
        } catch (error) {
          if (error.code !== 'REFUND_UNAVAILABLE') throw error;
        }
      } else if (quote.refundPercent > 0) {
        refundedAt = now();
      }
      const [updated] = await trx('bookings').where({ id: booking.id }).update({
        status: 'cancelled', cancelled_at: trx.fn.now(),
        cancel_reason: credentials.userId != null ? 'Khách hàng yêu cầu hủy' : 'Khách vãng lai yêu cầu hủy',
        refund_amount: quote.refundAmount, refund_percent: quote.refundPercent || null, refunded_at: refundedAt,
        updated_at: trx.fn.now(),
      }).returning('cancelled_at');
      await trx('tickets').where({ booking_id: booking.id, status: 'active' }).update({ status: 'cancelled' });
      await trx('seat_holds').where({ id: booking.hold_id }).whereNull('released_at')
        .update({ released_at: trx.fn.now() });
      await trx('showtime_seats').where({ showtime_id: booking.showtime_id })
        .whereIn('seat_id', trx('booking_seats').where({ booking_id: booking.id }).select('seat_id'))
        .whereIn('status', ['held', 'sold'])
        .update({ status: 'available', hold_id: null, updated_at: trx.fn.now() });
      return { booking, view: publicBooking({ ...booking, status: 'cancelled', cancelled_at: updated.cancelled_at,
        checked_in: false, refund_amount: quote.refundAmount, refund_percent: quote.refundPercent || null, refunded_at: refundedAt }, now()) };
    });
    seatEvents?.publish({
      showtimeId: result.booking.showtime_id,
      reason: 'released',
      status: 'available',
    });
    try {
      await sendCancellationEmail({ booking: result.booking, refundAmount: result.view.refundAmount,
        refundPercent: result.view.refundPercent ?? 0, refundPending: result.view.refundAmount > 0 && !result.view.refundedAt });
    } catch (error) {
      logger.warn?.({ err: error, bookingId: result.booking.id }, 'Failed to send cancellation email');
    }
    return result.view;
  }
  return {
    async lookup(code, userId = null) {
      return publicBooking(await findBooking(database, code, { userId }), now());
    },
    async cancel(code, phone) {
      return cancelBooking(code, { phone });
    },
    cancelForCustomer(code, userId) { return cancelBooking(code, { userId }); },
  };
}
