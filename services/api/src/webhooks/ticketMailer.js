import { getNotificationConfig } from '../config/env.js';
import { notificationHeaders } from '../notifications/headers.js';

const DEFAULT_TIMEOUT_MS = 5000;

function toIsoDateTime(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

/**
 * Decoupled client for sending e_ticket emails via services/notification.
 * Never logs or leaks NOTIFICATION_API_KEY or the service token in thrown errors.
 */
export function createTicketMailer({ config, request = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return async function sendETicketEmail({ booking, showtime, seats, tickets = [], requestId } = {}) {
    const settings = config ?? getNotificationConfig();
    const { url, clientOrigin } = settings;
    const baseUrl = String(url).replace(/\/+$/, '');
    const origin = String(clientOrigin).replace(/\/+$/, '');

    const seatLabels = seats.map((seat) => `${seat.row_label}${seat.column_number}`);
    const headers = await notificationHeaders(settings, requestId ? { 'x-request-id': requestId } : {});

    const response = await request(`${baseUrl}/api/notifications/emails`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'e_ticket',
        to: booking.customer_email,
        referenceId: booking.id,
        idempotencyKey: `e_ticket:booking:${booking.id}`,
        data: {
          customerName: booking.customer_name,
          bookingCode: booking.code,
          movieTitle: showtime.movie_title,
          cinemaName: showtime.cinema_name,
          roomName: showtime.room_name,
          startsAt: toIsoDateTime(showtime.starts_at),
          seats: seatLabels,
          totalAmount: booking.total_amount,
          fullRefundDeadline: new Date(new Date(showtime.starts_at).getTime() - 24 * 3_600_000).toISOString(),
          cancellationDeadline: new Date(new Date(showtime.starts_at).getTime() - 3 * 3_600_000).toISOString(),
          manageUrl: booking.user_id
            ? `${origin}/booking-history`
            : `${origin}/guest-bookings`,
          tickets: tickets.map((ticket) => ({
            seat: `${ticket.row_label}${ticket.column_number}`,
            qrToken: ticket.qr_token,
          })),
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    await response.body?.cancel?.().catch(() => {});
    if (!response.ok) {
      throw new Error(`Notification service answered ${response.status}`);
    }
  };
}

export function createCancellationMailer({ config, request = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return async function sendCancellationEmail({ booking, refundAmount, refundPercent, refundPending = false }) {
    const settings = config ?? getNotificationConfig();
    const response = await request(`${String(settings.url).replace(/\/+$/, '')}/api/notifications/emails`, {
      method: 'POST',
      headers: await notificationHeaders(settings),
      body: JSON.stringify({
        type: 'booking_cancelled', to: booking.customer_email, referenceId: booking.id,
        idempotencyKey: `booking_cancelled:booking:${booking.id}`,
        data: { customerName: booking.customer_name, bookingCode: booking.code,
          movieTitle: booking.movie_title, startsAt: toIsoDateTime(booking.starts_at), refundAmount, refundPercent, refundPending },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel?.().catch(() => {});
    if (!response.ok) throw new Error(`Notification service answered ${response.status}`);
  };
}
