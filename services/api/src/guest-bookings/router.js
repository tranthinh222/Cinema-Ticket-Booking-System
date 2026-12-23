import { Router } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { validate } from '../middlewares/validate.js';
import { createGuestBookingStore } from './store.js';
import { createGuestBookingRateLimit } from './rate-limit.js';

const params = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9-]{6,32}$/) }).strict();
const cancelBody = z.object({ phone: z.string().trim().regex(/^\+?[0-9]{9,15}$/) }).strict();

export function createGuestBookingRouter(database, { store = createGuestBookingStore(database) } = {}) {
  const router = Router();
  router.use(helmet({ contentSecurityPolicy: false }));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use('/guest-bookings/:code', createGuestBookingRateLimit());
  router.get('/guest-bookings/:code', validate({ params }), async (req, res) => {
    res.json(await store.lookup(res.locals.validated.params.code));
  });
  router.post('/guest-bookings/:code/cancel', validate({ params, body: cancelBody }), async (req, res) => {
    const { params: { code }, body: { phone } } = res.locals.validated;
    res.json(await store.cancel(code, phone));
  });
  return router;
}
