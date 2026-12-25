import { Router } from 'express';
import { authenticate as defaultAuthenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { paginate } from '../middlewares/paginate.js';
import { validate } from '../middlewares/validate.js';
import {
  adminUserListQuery, adminUserParams, adminUserPatchBody, passwordChangeBody, profilePatchBody,
} from './schemas.js';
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
  const admin = [noStore, authenticate, authorize('admin')];

  router.patch('/users/me', noStore, authenticate, validate({ body: profilePatchBody }), async (req, res) => {
    res.json(await service.updateProfile(req.user.id, res.locals.validated.body));
  });

  router.put('/users/me/password', noStore, authenticate, validate({ body: passwordChangeBody }), async (req, res) => {
    res.json(await service.changePassword(req.user.id, res.locals.validated.body));
  });

  router.get('/admin/users', ...admin, validate({ query: adminUserListQuery }), paginate, async (req, res) => {
    res.json(await service.listUsers(res.locals.validated.query, res.locals.pagination));
  });

  router.get('/admin/users/:id', ...admin, validate({ params: adminUserParams }), async (req, res) => {
    res.json(await service.getUser(res.locals.validated.params.id));
  });

  router.patch('/admin/users/:id', ...admin, validate({ params: adminUserParams, body: adminUserPatchBody }),
    async (req, res) => {
      const { params, body } = res.locals.validated;
      res.json(await service.updateAccess(req.user.id, params.id, body));
    });

  return { router };
}
