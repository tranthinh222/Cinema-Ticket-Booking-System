import { Router } from 'express';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { scopeToCinema } from '../middlewares/scopeToCinema.js';
import { validate } from '../middlewares/validate.js';
import { checkInBody } from './schemas.js';
import { createCheckInStore } from './store.js';

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}


// Staff scan the QR code on the e-ticket at the door. Managers and staff only see
// tickets of their own cinema (scopeToCinema); admins see every cinema.
export function createCheckInModule(database, { store = createCheckInStore(database), tokenOptions } = {}) {
  const router = Router();
  const guard = [noStore, createAuthenticate(tokenOptions), authorize('admin', 'manager', 'staff')];

  // POST (not GET) so the QR token never ends up in URLs, proxy logs or browser history.
  router.post('/check-in/lookup', ...guard, validate({ body: checkInBody }), scopeToCinema(), async (req, res) => {
    res.json(await store.lookup(res.locals.validated.body.qr_token, res.locals.cinemaScope));
  });

  router.post('/check-in', ...guard, validate({ body: checkInBody }), scopeToCinema(), async (req, res) => {
    res.json(await store.checkIn(res.locals.validated.body.qr_token, {
      userId: req.user.id,
      cinemaScope: res.locals.cinemaScope,
    }));
  });

  return { router };
}
