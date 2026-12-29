import { Router } from 'express';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { createSeatEventHub } from './events.js';
import { holdBody, holdParams, showtimeParams } from './schemas.js';
import { createSeatHoldStore } from './store.js';

export function createSeatHoldRouter(
  database,
  {
    seatEvents = createSeatEventHub(),
    store = createSeatHoldStore(database, { seatEvents }),
    tokenOptions,
  } = {},
) {
  const router = Router();
  const authenticate = createAuthenticate(tokenOptions);

  // Responses carry hold tokens and live seat state: never cache them.
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/showtimes/:id/seats', validate({ params: showtimeParams }), async (req, res) => {
    res.json(await store.listShowtimeSeats(res.locals.validated.params.id));
  });

  // Guests can hold seats. A bearer token, when sent, must be valid and links the hold to that user.
  const optionalUser = (req, res, next) => (req.get('authorization') ? authenticate(req, res, next) : next());

  router.post('/showtimes/:id/holds', optionalUser, validate({ params: showtimeParams, body: holdBody }), async (req, res) => {
    const { params, body } = res.locals.validated;
    res.status(201).json(await store.holdSeats({
      showtimeId: params.id,
      userId: req.user?.id ?? null,
      seatIds: body.seat_ids,
    }));
  });

  router.delete('/holds/:id', validate({ params: holdParams }), async (req, res) => {
    await store.releaseHold(res.locals.validated.params.id, req.get('X-Hold-Token'));
    res.status(204).end();
  });

  return router;
}