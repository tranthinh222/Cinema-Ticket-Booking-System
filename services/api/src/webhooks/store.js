import { randomBytes } from 'node:crypto';
import { HttpError } from '../errors/httpError.js';
import { createTicketMailer } from './ticketMailer.js';

export function generateQrToken() {
  return randomBytes(24).toString('base64url');
}

function getIgnoreReason(booking, { transactionId, amount }) {
  if (booking.status !== 'pending') {
    return 'BOOKING_NOT_PENDING';
  }
  if (booking.total_amount !== amount) {
    return 'AMOUNT_MISMATCH';
  }
  if (booking.payment_transaction_id !== null && booking.payment_transaction_id !== transactionId) {
    return 'TRANSACTION_MISMATCH';
  }
  return null;
}

/**
 * Processes verified payment webhook events idempotently using payment_events:
 * - payment.succeeded: confirms booking, marks showtime_seats as sold, creates tickets with QR tokens, sends e_ticket email
 * - payment.failed: cancels pending booking and releases held seats immediately
 */
export function createPaymentWebhookStore(
  database,
  { sendETicketEmail = createTicketMailer(), generateToken = generateQrToken, logger = console, seatEvents } = {},
) {
  return {
    async handlePaymentEvent({ eventId, type, transactionId, bookingId, amount, requestId }) {
      const outcomeResult = await database.transaction(async (trx) => {
        const existingByEvent = await trx('payment_events').where({ event_id: eventId }).first();
        if (existingByEvent) {
          const currentBooking = await trx('bookings').where({ id: existingByEvent.booking_id }).first('status');
          return {
            duplicate: true,
            outcome: existingByEvent.outcome,
            booking_id: existingByEvent.booking_id,
            ...(currentBooking ? { booking_status: currentBooking.status } : {}),
          };
        }

        const booking = await trx('bookings').where({ id: bookingId }).forUpdate().first();
        if (!booking) {
          throw new HttpError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' });
        }

        const existingApplied = await trx('payment_events')
          .where({ payment_transaction_id: transactionId, type, outcome: 'applied' })
          .first();
        if (existingApplied) {
          return {
            duplicate: true,
            outcome: 'applied',
            booking_id: booking.id,
            booking_status: booking.status,
          };
        }

        const ignoreReason = getIgnoreReason(booking, { transactionId, amount });
        if (ignoreReason) {
          await trx('payment_events').insert({
            event_id: eventId,
            booking_id: booking.id,
            payment_transaction_id: transactionId,
            amount,
            type,
            outcome: 'ignored',
          });
          return {
            duplicate: false,
            outcome: 'ignored',
            booking_id: booking.id,
            booking_status: booking.status,
            reason: ignoreReason,
          };
        }

        await trx('payment_events').insert({
          event_id: eventId,
          booking_id: booking.id,
          payment_transaction_id: transactionId,
          amount,
          type,
          outcome: 'applied',
        });

        if (type === 'payment.succeeded') {
          const [updatedBooking] = await trx('bookings')
            .where({ id: booking.id })
            .update({
              status: 'confirmed',
              confirmed_at: trx.fn.now(),
              payment_transaction_id: transactionId,
              payment_amount: amount,
              updated_at: trx.fn.now(),
            })
            .returning('*');

          const seatRows = await trx('booking_seats as bs')
            .join('showtime_seats as ss', function joinShowtimeSeat() {
              this.on('ss.showtime_id', '=', 'bs.showtime_id').andOn('ss.seat_id', '=', 'bs.seat_id');
            })
            .where('bs.booking_id', booking.id)
            .orderBy(['ss.row_label', 'ss.column_number'])
            .select('bs.seat_id', 'ss.row_label', 'ss.column_number');

          const seatIds = seatRows.map((seat) => seat.seat_id);
          if (seatIds.length > 0) {
            await trx('showtime_seats')
              .where({ showtime_id: booking.showtime_id })
              .whereIn('seat_id', seatIds)
              .update({
                status: 'sold',
                hold_id: null,
                updated_at: trx.fn.now(),
              });
          }

          let insertedTickets = [];
          if (seatRows.length > 0) {
            const ticketInserts = seatRows.map((seat) => ({
              booking_id: booking.id,
              showtime_id: booking.showtime_id,
              seat_id: seat.seat_id,
              status: 'active',
              qr_token: generateToken(),
            }));
            insertedTickets = await trx('tickets').insert(ticketInserts).returning('*');
          }

          const seatById = new Map(seatRows.map((seat) => [seat.seat_id, seat]));
          const enrichedTickets = insertedTickets.map((ticket) => {
            const seatMeta = seatById.get(ticket.seat_id);
            return {
              ...ticket,
              row_label: seatMeta?.row_label ?? '',
              column_number: seatMeta?.column_number ?? '',
            };
          });

          const showtimeMeta = await trx('showtimes as s')
            .join('movies as m', 'm.id', 's.movie_id')
            .join('cinemas as c', 'c.id', 's.cinema_id')
            .join('rooms as r', 'r.id', 's.room_id')
            .where('s.id', booking.showtime_id)
            .first(
              's.id',
              's.starts_at',
              'm.title as movie_title',
              'c.name as cinema_name',
              'r.name as room_name',
            );

          return {
            duplicate: false,
            outcome: 'applied',
            booking_id: booking.id,
            booking_status: 'confirmed',
            tickets_created: insertedTickets.length,
            seatEvent: seatIds.length > 0
              ? { showtimeId: booking.showtime_id, reason: 'booked', seatIds, status: 'sold' }
              : null,
            emailPayload:
              showtimeMeta && seatRows.length > 0
                ? {
                    booking: updatedBooking ?? { ...booking, status: 'confirmed' },
                    showtime: showtimeMeta,
                    seats: seatRows,
                    tickets: enrichedTickets,
                  }
                : null,
          };
        }

        await trx('bookings')
          .where({ id: booking.id })
          .update({
            status: 'cancelled',
            cancelled_at: trx.fn.now(),
            cancel_reason: 'payment_failed',
            payment_transaction_id: booking.payment_transaction_id ?? transactionId,
            updated_at: trx.fn.now(),
          });

        await trx('showtime_seats')
          .where({
            showtime_id: booking.showtime_id,
            hold_id: booking.hold_id,
            status: 'held',
          })
          .update({
            status: 'available',
            hold_id: null,
            updated_at: trx.fn.now(),
          });

        await trx('seat_holds')
          .where({ id: booking.hold_id })
          .whereNull('released_at')
          .update({
            released_at: trx.fn.now(),
          });

        return {
          duplicate: false,
          outcome: 'applied',
          booking_id: booking.id,
          booking_status: 'cancelled',
          tickets_created: 0,
          seatEvent: { showtimeId: booking.showtime_id, reason: 'released', status: 'available' },
        };
      });

      if (outcomeResult.seatEvent) {
        seatEvents?.publish(outcomeResult.seatEvent);
      }

      let emailSent;
      if (outcomeResult.emailPayload) {
        try {
          await sendETicketEmail({
            ...outcomeResult.emailPayload,
            requestId,
          });
          emailSent = true;
        } catch (error) {
          logger?.error?.(
            { err: error instanceof Error ? error.message : String(error), bookingId, eventId },
            'Failed to send e-ticket email after booking confirmation',
          );
          emailSent = false;
        }
      }

      return {
        received: true,
        duplicate: outcomeResult.duplicate,
        outcome: outcomeResult.outcome,
        booking_id: outcomeResult.booking_id,
        ...(outcomeResult.booking_status !== undefined ? { booking_status: outcomeResult.booking_status } : {}),
        ...(outcomeResult.tickets_created !== undefined ? { tickets_created: outcomeResult.tickets_created } : {}),
        ...(emailSent !== undefined ? { email_sent: emailSent } : {}),
        ...(outcomeResult.reason ? { reason: outcomeResult.reason } : {}),
      };
    },
  };
}
