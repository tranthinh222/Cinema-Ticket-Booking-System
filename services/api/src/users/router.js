import { Router } from 'express';
import { authenticate as defaultAuthenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { passwordChangeBody, profilePatchBody } from './schemas.js';
import { createUserService } from './service.js';
import { createUserStore } from './store.js';

// Personal data: never cache it (spec 3.1).
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function createUserModule(database, {
  store = createUserStore(database), authenticate = defaultAuthenticate, clock,
} = {}) {
  const service = createUserService({ store, clock });
  const router = Router();

  router.patch('/users/me', noStore, authenticate, validate({ body: profilePatchBody }), async (req, res) => {
    res.json(await service.updateProfile(req.user.id, res.locals.validated.body));
  });

  router.put('/users/me/password', noStore, authenticate, validate({ body: passwordChangeBody }), async (req, res) => {
    res.json(await service.changePassword(req.user.id, res.locals.validated.body));
  });

  return { router };
}
