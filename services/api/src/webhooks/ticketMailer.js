import { getNotificationConfig } from '../config/env.js';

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
 * Never logs or leaks NOTIFICATION_API_KEY in thrown errors.
 */
export function createTicketMailer({ config, request = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return async function sendETicketEmail({ booking, showtime, seats, tickets = [], requestId } = {}) {
    const { url, apiKey, clientOrigin } = config ?? getNotificationConfig();
    const baseUrl = String(url).replace(/\/+$/, '');
    const origin = String(clientOrigin).replace(/\/+$/, '');

    const seatLabels = seats.map((seat) => `${seat.row_label}${seat.column_number}`);
    const headers = {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    };
    if (requestId) {
      headers['x-request-id'] = requestId;
    }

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
