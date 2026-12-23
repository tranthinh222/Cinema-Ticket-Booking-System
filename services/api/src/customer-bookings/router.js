import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { paginate, paginationQuerySchema } from '../middlewares/paginate.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { createCustomerBookingStore } from './store.js';

const path = '/bookings/mine';
const query = paginationQuerySchema.strict();
const booking = z.object({
  code: z.string(),
  status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']),
  created_at: z.iso.datetime(),
  total_amount: z.number().int().nonnegative(),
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
}

export function createCustomerBookingModule(database) {
  const router = Router();
  const store = createCustomerBookingStore(database);
  router.get(path, (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, authenticate, authorize('customer'), validate({ query }), paginate, async (req, res) => {
    res.json(await store.list(req.user.id, res.locals.pagination));
  });
  return { router, registerOperations };
}
