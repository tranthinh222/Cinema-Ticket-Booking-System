import { HttpError } from '../errors/httpError.js';

const reasonErrors = {
  TICKET_CANCELLED: [409, 'Ticket has been cancelled'],
  BOOKING_NOT_CONFIRMED: [409, 'Booking is not paid or confirmed'],
  SHOWTIME_CANCELLED: [409, 'Showtime has been cancelled'],
  SHOWTIME_ENDED: [409, 'Showtime has already ended'],
  ALREADY_CHECKED_IN: [409, 'Ticket has already been checked in'],
};

// A missing ticket and a ticket of another cinema get the same answer (no IDOR leak).
const ticketNotFound = () => new HttpError(404, 'Ticket not found', { code: 'TICKET_NOT_FOUND' });

// Pure rule used by both lookup and check-in. Returns null when the ticket may enter.
export function checkInBlocker(row, now = new Date()) {
  if (row.ticket_status !== 'active') return 'TICKET_CANCELLED';
  if (row.booking_status !== 'confirmed') return 'BOOKING_NOT_CONFIRMED';
  if (row.showtime_status === 'cancelled') return 'SHOWTIME_CANCELLED';
  if (new Date(row.ends_at).getTime() <= now.getTime()) return 'SHOWTIME_ENDED';
  if (row.checked_in_at) return 'ALREADY_CHECKED_IN';
  return null;
}

function ticketQuery(db) {
  return db('tickets as t')
    .join('bookings as b', 'b.id', 't.booking_id')
    .join('showtimes as s', 's.id', 't.showtime_id')
    .join('movies as m', 'm.id', 's.movie_id')
    .join('rooms as r', 'r.id', 's.room_id')
    .join('cinemas as c', 'c.id', 's.cinema_id')
    .join('showtime_seats as ss', function joinSeat() {
      this.on('ss.showtime_id', 't.showtime_id').andOn('ss.seat_id', 't.seat_id');
    })
    .leftJoin('users as u', 'u.id', 't.checked_in_by')
    .select(
      't.id as ticket_id', 't.status as ticket_status', 't.checked_in_at', 't.checked_in_by',
      'u.full_name as checked_in_by_name',
      'b.code as booking_code', 'b.status as booking_status', 'b.customer_name',
      'ss.seat_id', 'ss.row_label', 'ss.column_number', 'ss.span', 'ss.seat_type',
      's.id as showtime_id', 's.starts_at', 's.ends_at', 's.format', 's.status as showtime_status',
      'm.title as movie_title', 'r.name as room_name', 's.cinema_id', 'c.name as cinema_name',
    );
}

export function toCheckInTicket(row, now = new Date()) {
  const reason = checkInBlocker(row, now);
  return {
    ticket_id: row.ticket_id,
    status: row.ticket_status,
    checked_in_at: row.checked_in_at,
    checked_in_by: row.checked_in_by ? { id: row.checked_in_by, full_name: row.checked_in_by_name ?? null } : null,
    booking: { code: row.booking_code, status: row.booking_status, customer_name: row.customer_name },
    seat: {
      seat_id: row.seat_id,
      row_label: row.row_label,
      column_number: row.column_number,
      span: row.span,
      seat_type: row.seat_type,
    },
    showtime: {
      id: row.showtime_id,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      format: row.format,
      status: row.showtime_status,
      movie_title: row.movie_title,
      room_name: row.room_name,
      cinema_id: row.cinema_id,
      cinema_name: row.cinema_name,
    },
    check_in: { allowed: reason === null, reason },
  };
}

export function createCheckInStore(db, { now = () => new Date() } = {}) {
  return {
    // Read-only preview for the staff screen before confirming.
    async lookup(qrToken, cinemaScope) {
      const query = ticketQuery(db).where('t.qr_token', qrToken);
      const row = await cinemaScope.apply(query, 's.cinema_id').first();
      if (!row) throw ticketNotFound();
      return toCheckInTicket(row, now());
    },

    // Marks the ticket as used exactly once. The ticket row is locked so two
    // scanners at two doors cannot both let the same ticket in.
    checkIn(qrToken, { userId, cinemaScope }) {
      return db.transaction(async (trx) => {
        const lockQuery = trx('tickets as t')
          .join('showtimes as s', 's.id', 't.showtime_id')
          .where('t.qr_token', qrToken)
          .forUpdate('t');
        const locked = await cinemaScope.apply(lockQuery, 's.cinema_id').first('t.id');
        if (!locked) throw ticketNotFound();

        const row = await ticketQuery(trx).where('t.id', locked.id).first();
        const reason = checkInBlocker(row, now());
        if (reason) {
          const [status, message] = reasonErrors[reason];
          throw new HttpError(status, message, { code: reason });
        }

        await trx('tickets').where({ id: locked.id }).whereNull('checked_in_at')
          .update({ checked_in_at: trx.fn.now(), checked_in_by: userId });
        return toCheckInTicket(await ticketQuery(trx).where('t.id', locked.id).first(), now());
      });
    },
  };
}
