import { Router } from 'express';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { paginate } from '../middlewares/paginate.js';
import { cinemaScopeTargets, scopeToCinema } from '../middlewares/scopeToCinema.js';
import { validate } from '../middlewares/validate.js';
import { showtimeInput, showtimeListQuery, showtimeParams, showtimePatch } from './schemas.js';
import { createShowtimeStore } from './store.js';

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function createShowtimeRouter(database, { store = createShowtimeStore(database), tokenOptions } = {}) {
  const router = Router();
  const targets = cinemaScopeTargets(database);
  const authenticate = createAuthenticate(tokenOptions);
  const manage = [authenticate, authorize('admin', 'manager')];
  const operations = [noStore, authenticate, authorize('admin', 'manager', 'staff')];

  router.get('/showtimes', paginate, validate({ query: showtimeListQuery }), async (req, res) => {
    res.json(await store.listShowtimes(res.locals.validated.query, res.locals.pagination));
  });

  router.get('/showtimes/:id', validate({ params: showtimeParams }), async (req, res) => {
    res.json(await store.getShowtime(res.locals.validated.params.id));
  });

  // Confirmed, active tickets for door operations (scoped to the caller's cinema).
  router.get(
    '/showtimes/:id/attendees',
    ...operations,
    validate({ params: showtimeParams }),
    scopeToCinema(),
    async (req, res) => {
      res.json(await store.listAttendees(res.locals.validated.params.id, res.locals.cinemaScope));
    },
  );

  // Managers can only use rooms of their own cinema; admins can use any room.
  router.post(
    '/showtimes',
    ...manage,
    validate({ body: showtimeInput }),
    scopeToCinema({ resolveTarget: ({ body }) => targets.room(body.room_id) }),
    async (req, res) => {
      res.status(201).json(await store.createShowtime(res.locals.validated.body));
    },
  );

  // Edits fields, opens the sale (status on_sale), transitions to started/completed, or cancels.
  router.patch(
    '/showtimes/:id',
    ...manage,
    validate({ params: showtimeParams, body: showtimePatch }),
    scopeToCinema({
      resolveTarget: ({ params }) => database('showtimes').where({ id: params.id }).first('cinema_id'),
    }),
    async (req, res) => {
      const { params, body } = res.locals.validated;
      res.json(await store.updateShowtime(params.id, body));
    },
  );

  return router;
}
