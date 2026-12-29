import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { paginate, paginationQuerySchema } from '../middlewares/paginate.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { createCustomerBookingStore } from './store.js';
import { createGuestBookingStore } from '../guest-bookings/store.js';

const path = '/bookings/mine';
const query = paginationQuerySchema.strict();
const cancelParams = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/) }).strict();
const booking = z.object({
  code: z.string(),
  status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']),
  created_at: z.iso.datetime(),
  total_amount: z.number().int().nonnegative(),
  refund_amount: z.number().int().nonnegative(),
  refund_percent: z.union([z.literal(70), z.literal(100)]).nullable(),
  refunded_at: z.iso.datetime().nullable(),
  refund_simulated: z.boolean(),
  cancellation: z.object({ eligible: z.boolean(), refundPercent: z.number(), refundAmount: z.number(), fullRefundDeadline: z.iso.datetime(), deadline: z.iso.datetime() }),
  showtime: z.object({
    starts_at: z.iso.datetime(),
    format: z.enum(['2D', '3D', 'IMAX']),
    movie_title: z.string(),
    cinema_name: z.string(),
    room_name: z.string(),
  }),
  seats: z.array(z.object({
    label: z.string(),
    seat_type: z.enum(['standard', 'vip', 'couple']),
  })),
}).meta({ id: 'CustomerBookingHistoryItem' });

function registerOperations(registry, shared) {
  registry.registerPath({
    method: 'get',
    path: '/api' + path,
    tags: ['Customer bookings'],
    summary: "List the authenticated customer's bookings",
    description: 'Requires the customer role. Bookings are sorted by created_at descending, then id descending.',
    security: [{ bearerAuth: [] }],
    request: { query },
    responses: {
      200: jsonResponse('Booking history page', z.object({
        data: z.array(booking),
        pagination: shared.pagination,
      })),
      400: jsonResponse('Invalid pagination parameters', shared.validationError),
      401: jsonResponse('Authentication required or invalid session', shared.apiError),
      403: jsonResponse('Customer role required', shared.apiError),
    },
  });
  registry.registerPath({
    method: 'post', path: '/api/bookings/mine/{code}/cancel', tags: ['Customer bookings'],
    summary: 'Cancel an owned booking and record a policy-based refund',
    security: [{ bearerAuth: [] }], request: { params: cancelParams },
    responses: { 200: jsonResponse('Cancelled booking', z.object({ code: z.string(), status: z.literal('cancelled'), refundAmount: z.number(), refundPercent: z.number().nullable(), refundedAt: z.iso.datetime().nullable() })),
      401: jsonResponse('Authentication required', shared.apiError), 404: jsonResponse('Booking not found', shared.apiError), 409: jsonResponse('Cancellation unavailable', shared.apiError) },
  });
}

export function createCustomerBookingModule(database, { seatEvents, cancellationStore = createGuestBookingStore(database, { seatEvents }) } = {}) {
  const router = Router();
  const store = createCustomerBookingStore(database);
  router.get(path, (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, authenticate, authorize('customer'), validate({ query }), paginate, async (req, res) => {
    res.json(await store.list(req.user.id, res.locals.pagination));
  });
  router.post(`${path}/:code/cancel`, authenticate, authorize('customer'), validate({ params: cancelParams }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await cancellationStore.cancelForCustomer(res.locals.validated.params.code, req.user.id));
  });
  return { router, registerOperations };
}
