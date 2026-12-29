import { Router } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { createGuestBookingStore } from './store.js';
import { createGuestBookingRateLimit } from './rate-limit.js';
import { jsonResponse } from '../openapi/schemas.js';

const params = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/) }).strict();
const cancelBody = z.object({ phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/) }).strict();
const cancellationResponse = z.object({
  code: z.string(), status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']),
  totalAmount: z.number().int().nonnegative(), refundAmount: z.number().int().nonnegative(),
  refundPercent: z.number().nullable(), refundedAt: z.iso.datetime().nullable(), refundSimulated: z.boolean(),
  cancellation: z.object({ eligible: z.boolean(), refundPercent: z.number(), refundAmount: z.number(),
    fullRefundDeadline: z.iso.datetime(), deadline: z.iso.datetime() }),
}).passthrough();

export function registerGuestBookingOperations(registry, shared) {
  registry.registerPath({ method: 'get', path: '/api/guest-bookings/{code}', tags: ['Guest bookings'],
    summary: 'Look up a guest booking, or an owned booking with a customer token',
    request: { params }, responses: { 200: jsonResponse('Booking and cancellation quote', cancellationResponse),
      404: jsonResponse('Booking not found', shared.apiError), 429: jsonResponse('Rate limit exceeded', shared.apiError) } });
  registry.registerPath({ method: 'post', path: '/api/guest-bookings/{code}/cancel', tags: ['Guest bookings'],
    summary: 'Cancel a guest booking using its booking phone number',
    request: { params, body: { required: true, content: { 'application/json': { schema: cancelBody } } } },
    responses: { 200: jsonResponse('Cancelled booking and refund', cancellationResponse),
      404: jsonResponse('Booking not found', shared.apiError), 409: jsonResponse('Cancellation unavailable', shared.apiError),
      429: jsonResponse('Rate limit exceeded', shared.apiError) } });
}

export function createGuestBookingRouter(database, { seatEvents, store = createGuestBookingStore(database, { seatEvents }) } = {}) {
  const router = Router();
  router.use(helmet({ contentSecurityPolicy: false }));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use('/guest-bookings/:code', createGuestBookingRateLimit());
  router.get('/guest-bookings/:code', (req, res, next) => {
    if (req.get('authorization')) return authenticate(req, res, next);
    next();
  }, validate({ params }), async (req, res) => {
    const userId = req.user?.role === 'customer' ? req.user.id : null;
    res.json(await store.lookup(res.locals.validated.params.code, userId));
  });
  router.post('/guest-bookings/:code/cancel', validate({ params, body: cancelBody }), async (req, res) => {
    const { params: { code }, body: { phone } } = res.locals.validated;
    res.json(await store.cancel(code, phone));
  });
  return router;
}
