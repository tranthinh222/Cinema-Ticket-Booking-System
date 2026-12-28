import { z } from 'zod';
import { jsonResponse } from '../openapi/schemas.js';
import { holdBody, holdParams, MAX_SEATS_PER_HOLD, showtimeParams } from './schemas.js';
import { HOLD_MINUTES } from './store.js';

const timestamp = z.union([z.string(), z.date()]);

const showtimeSeat = z.object({
  seat_id: z.number().int(),
  row_label: z.string(),
  column_number: z.number().int(),
  span: z.number().int(),
  seat_type: z.enum(['standard', 'vip', 'couple']),
  status: z.enum(['available', 'held', 'sold']),
});

const hold = z.object({
  id: z.number().int(),
  token: z.string().describe('Shown once. Send it as X-Hold-Token to release the hold or to create the booking.'),
  showtime_id: z.number().int(),
  seat_ids: z.array(z.number().int()),
  expires_at: timestamp,
});

const errorCodes = (shared, ...codes) => shared.apiError.extend({ code: z.enum(codes) });

export function registerSeatHoldOperations(registry, shared) {
  registry.registerPath({
    method: 'get',
    path: '/api/showtimes/{id}/seats',
    tags: ['Seat holds'],
    summary: 'Seat map of a showtime with live status (public)',
    description: 'A seat whose hold has expired or was released is reported as available.',
    request: { params: showtimeParams },
    responses: {
      200: jsonResponse('Seat map', z.object({ data: z.array(showtimeSeat.meta({ id: 'ShowtimeSeat' })) })),
      404: jsonResponse('Showtime not found', errorCodes(shared, 'SHOWTIME_NOT_FOUND')),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/showtimes/{id}/seats/stream',
    tags: ['Seat holds'],
    summary: 'Stream live seat status updates for a showtime via Server-Sent Events (public)',
    description:
      'Emits a connected event on open, periodic heartbeat comments, and seats_updated events whenever seats are held, released, expired, or booked.',
    request: { params: showtimeParams },
    responses: {
      200: {
        description: 'Server-Sent Events stream',
        content: { 'text/event-stream': { schema: z.string() } },
      },
      404: jsonResponse('Showtime not found', errorCodes(shared, 'SHOWTIME_NOT_FOUND')),
      429: jsonResponse('Too many concurrent stream connections from this IP', errorCodes(shared, 'SSE_CONNECTION_LIMIT')),
      503: jsonResponse('Stream capacity reached', errorCodes(shared, 'SSE_CAPACITY_REACHED')),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/showtimes/{id}/holds',
    tags: ['Seat holds'],
    summary: `Hold up to ${MAX_SEATS_PER_HOLD} seats for ${HOLD_MINUTES} minutes (guest or signed-in)`,
    description: 'All or nothing. A bearer token is optional; when sent it must be valid and links the hold to that user.',
    request: { params: showtimeParams, body: { content: { 'application/json': { schema: holdBody } } } },
    responses: {
      201: jsonResponse('Seats held', hold.meta({ id: 'SeatHold' })),
      400: jsonResponse('Invalid request', shared.validationError),
      404: jsonResponse('Showtime or seat not found', errorCodes(shared, 'SHOWTIME_NOT_FOUND', 'SEAT_NOT_FOUND')),
      409: jsonResponse('Not on sale or seats taken', errorCodes(shared, 'SHOWTIME_NOT_ON_SALE', 'SEATS_UNAVAILABLE')),
      429: { description: 'Too many hold requests' },
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/api/holds/{id}',
    tags: ['Seat holds'],
    summary: 'Release a hold',
    request: {
      params: holdParams,
      headers: z.object({ 'x-hold-token': z.string().describe('Token returned when the hold was created') }),
    },
    responses: {
      204: { description: 'Hold released' },
      400: jsonResponse('Missing token', errorCodes(shared, 'HOLD_TOKEN_REQUIRED', 'VALIDATION_ERROR')),
      404: jsonResponse('Unknown hold or wrong token', errorCodes(shared, 'HOLD_NOT_FOUND')),
    },
  });
}
