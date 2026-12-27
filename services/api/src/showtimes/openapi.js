import { z } from 'zod';
import { jsonResponse } from '../openapi/schemas.js';
import { showtimeInput, showtimeListQuery, showtimeParams, showtimePatch } from './schemas.js';

const timestamp = z.union([z.string(), z.date()]);
const format = z.enum(['2D', '3D', 'IMAX']);
const status = z.enum(['scheduled', 'on_sale', 'started', 'completed', 'cancelled']);

const showtime = z.object({
  id: z.number().int(),
  movie_id: z.number().int(),
  room_id: z.number().int(),
  cinema_id: z.number().int(),
  format,
  starts_at: timestamp,
  ends_at: timestamp,
  status,
  created_at: timestamp,
  updated_at: timestamp,
});

const showtimeWithNames = showtime.extend({
  movie_title: z.string(),
  movie_slug: z.string(),
  movie_poster_url: z.string().nullable(),
  duration_minutes: z.number().int(),
  age_rating: z.string().nullable(),
  room_name: z.string(),
  cinema_name: z.string(),
  cinema_city: z.string().nullable(),
});

const attendee = z.object({
  ticket_id: z.number().int(),
  booking_code: z.string(),
  customer_name: z.string(),
  customer_phone: z.string(),
  customer_email: z.string(),
  seat_id: z.number().int(),
  row_label: z.string(),
  column_number: z.number().int(),
  span: z.number().int(),
  seat_type: z.enum(['standard', 'vip', 'couple']),
  checked_in_at: timestamp.nullable(),
  checked_in_by: z.object({ id: z.number().int(), full_name: z.string().nullable() }).nullable(),
});

const errorCodes = (shared, ...codes) => shared.apiError.extend({ code: z.enum(codes) });

export function registerShowtimeOperations(registry, shared) {
  const output = showtime.meta({ id: 'Showtime' });
  const detail = showtimeWithNames.meta({ id: 'ShowtimeDetail' });
  const body = (schema) => ({ body: { content: { 'application/json': { schema } } } });
  const writeErrors = {
    400: jsonResponse('Invalid request', shared.validationError),
    401: { description: 'Authentication required' },
    403: { description: 'Only admins and managers (own cinema)' },
  };

  registry.registerPath({
    method: 'get',
    path: '/api/showtimes',
    tags: ['Showtimes'],
    summary: 'List showtimes (public)',
    description: 'Supports filtering by movie_id, cinema_id, format (2D/3D/IMAX), status, from (inclusive) and to (exclusive). Overdue on_sale/started showtimes advance automatically.',
    request: { query: showtimeListQuery },
    responses: {
      200: jsonResponse('Showtime page', z.object({ data: z.array(detail), pagination: shared.pagination })),
      400: jsonResponse('Invalid query', shared.validationError),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/showtimes/{id}',
    tags: ['Showtimes'],
    summary: 'Get one showtime (public)',
    request: { params: showtimeParams },
    responses: {
      200: jsonResponse('Showtime', detail),
      404: jsonResponse('Showtime not found', errorCodes(shared, 'SHOWTIME_NOT_FOUND')),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/showtimes/{id}/attendees',
    tags: ['Showtimes'],
    security: [{ bearerAuth: [] }],
    summary: 'List confirmed active attendees and check-in counts for a showtime',
    description: 'Scoped to the caller cinema for staff and managers; admins can inspect any cinema.',
    request: { params: showtimeParams },
    responses: {
      200: jsonResponse('Attendee list', z.object({
        showtime: detail,
        summary: z.object({
          total: z.number().int(),
          checked_in: z.number().int(),
          not_checked_in: z.number().int(),
        }),
        data: z.array(attendee.meta({ id: 'ShowtimeAttendee' })),
      })),
      400: jsonResponse('Invalid showtime id', shared.validationError),
      401: { description: 'Authentication required' },
      403: { description: 'Only staff, managers and admins' },
      404: jsonResponse('Showtime not found in your cinema', errorCodes(shared, 'SHOWTIME_NOT_FOUND')),
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/api/showtimes',
    tags: ['Showtimes'],
    security: [{ bearerAuth: [] }],
    summary: 'Schedule a showtime',
    description: 'ends_at = starts_at + movie duration. The room must be free (15 minutes turnaround) and support the format.',
    request: body(showtimeInput),
    responses: {
      ...writeErrors,
      201: jsonResponse('Showtime created', output),
      404: jsonResponse('Room or movie not found', errorCodes(shared, 'ROOM_NOT_FOUND', 'MOVIE_NOT_FOUND', 'NOT_FOUND')),
      409: jsonResponse('Room busy', errorCodes(shared, 'SHOWTIME_OVERLAP')),
      422: jsonResponse('Format or time not allowed', errorCodes(shared, 'FORMAT_NOT_SUPPORTED', 'STARTS_IN_PAST')),
    },
  });
  registry.registerPath({
    method: 'patch',
    path: '/api/showtimes/{id}',
    tags: ['Showtimes'],
    security: [{ bearerAuth: [] }],
    summary: 'Edit, open the sale, start, complete or cancel a showtime',
    description: 'status cannot be combined with other fields. Allowed transitions: scheduled -> on_sale/cancelled, on_sale -> started/cancelled, started -> completed.',
    request: { params: showtimeParams, ...body(showtimePatch) },
    responses: {
      ...writeErrors,
      200: jsonResponse('Showtime updated', output),
      404: jsonResponse('Showtime not found', errorCodes(shared, 'SHOWTIME_NOT_FOUND', 'ROOM_NOT_FOUND', 'MOVIE_NOT_FOUND', 'NOT_FOUND')),
      409: jsonResponse('Not allowed now', errorCodes(shared,
        'SHOWTIME_NOT_EDITABLE', 'INVALID_STATUS_TRANSITION', 'SHOWTIME_OVERLAP', 'ROOM_HAS_NO_SEATS')),
      422: jsonResponse('Format or time not allowed', errorCodes(shared, 'FORMAT_NOT_SUPPORTED', 'STARTS_IN_PAST')),
    },
  });
}
