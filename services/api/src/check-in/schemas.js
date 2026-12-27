import { z } from 'zod';

// QR tokens are opaque URL-safe strings (random base64url / hex / uuid).
const qrToken = z.string().trim().min(8).max(200).regex(/^[A-Za-z0-9_-]+$/);

export const checkInBody = z.strictObject({ qr_token: qrToken });

export const checkInReasons = [
'TICKET_CANCELLED',
  'BOOKING_NOT_CONFIRMED',
  'SHOWTIME_CANCELLED',
  'SHOWTIME_ENDED',
  'ALREADY_CHECKED_IN',
];

const timestamp = z.union([z.string(), z.date()]);

export const checkInTicket = z.object({
  ticket_id: z.number().int(),
  status: z.enum(['active', 'cancelled']),
  checked_in_at: timestamp.nullable(),
  checked_in_by: z.object({ id: z.number().int(), full_name: z.string().nullable() }).nullable(),
  booking: z.object({
    code: z.string(),
    status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']),
    customer_name: z.string(),
  }),
  seat: z.object({
    seat_id: z.number().int(),
    row_label: z.string(),
    column_number: z.number().int(),
    span: z.number().int(),
    seat_type: z.enum(['standard', 'vip', 'couple']),
  }),
  showtime: z.object({
    id: z.number().int(),
    starts_at: timestamp,
    ends_at: timestamp,
    format: z.enum(['2D', '3D', 'IMAX']),
    status: z.enum(['scheduled', 'on_sale', 'started', 'completed', 'cancelled']),
    movie_title: z.string(),
    room_name: z.string(),
    cinema_id: z.number().int(),
    cinema_name: z.string(),
  }),
  // Whether this ticket can be checked in right now and, if not, why.
  check_in: z.object({
    allowed: z.boolean(),
    reason: z.enum(checkInReasons).nullable(),
  }),
});