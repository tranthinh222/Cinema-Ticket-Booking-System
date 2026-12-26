import { Router } from 'express';
import { z } from 'zod';
import { authenticate as defaultAuthenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { paginate } from '../middlewares/paginate.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import {
  adminUserListQuery, adminUserParams, adminUserPatchBody, adminUserSchema,
  passwordChangeBody, passwordChangedSchema, profilePatchBody,
} from './schemas.js';
import { createUserService } from './service.js';
import { createUserStore } from './store.js';

// Personal data: never cache it (spec 3.1).
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

const jsonBody = (schema) => ({ body: { required: true, content: { 'application/json': { schema } } } });

function registerOperations(registry, shared) {
  const error = shared.apiError.extend({ code: z.string() });
  const invalid = jsonResponse('Invalid request', z.union([shared.validationError, shared.invalidJson]));
  const unauthorized = jsonResponse('Missing, invalid or expired token', error);
  const signedIn = { tags: ['Users'], security: [{ bearerAuth: [] }] };
  const admin = { tags: ['Admin users'], security: [{ bearerAuth: [] }] };
  const adminOnly = jsonResponse('Not an admin (FORBIDDEN)', error);

  registry.registerPath({
    ...signedIn,
    method: 'patch',
    path: '/api/users/me',
    summary: 'Update the signed-in user\'s name or phone',
    description: 'Email, role and cinema cannot be changed here. An empty or null phone removes it.',
    request: jsonBody(profilePatchBody),
    responses: {
      200: jsonResponse('Updated profile', adminUserSchema),
      400: invalid,
      401: unauthorized,
      403: jsonResponse('Account disabled (ACCOUNT_DISABLED)', error),
    },
  });
  registry.registerPath({
    ...signedIn,
    method: 'put',
    path: '/api/users/me/password',
    summary: 'Change the signed-in user\'s password',
    description: 'Requires the current password. Every session is signed out afterwards, this one included.',
    request: jsonBody(passwordChangeBody),
    responses: {
      200: jsonResponse('Password changed', passwordChangedSchema),
      400: jsonResponse('Invalid request, or wrong current password (INVALID_CURRENT_PASSWORD)',
        z.union([shared.validationError, shared.invalidJson, error])),
      401: unauthorized,
      403: jsonResponse('Account disabled (ACCOUNT_DISABLED)', error),
    },
  });
  registry.registerPath({
    ...admin,
    method: 'get',
    path: '/api/admin/users',
    summary: 'List user accounts',
    description: 'Newest first. q matches part of the email or full name, case-insensitively.',
    request: { query: adminUserListQuery },
    responses: {
      200: jsonResponse('User page', z.object({ data: z.array(adminUserSchema), pagination: shared.pagination })),
      400: jsonResponse('Invalid request', shared.validationError),
      401: unauthorized,
      403: adminOnly,
    },
  });
  registry.registerPath({
    ...admin,
    method: 'get',
    path: '/api/admin/users/{id}',
    summary: 'Read one user account',
    request: { params: adminUserParams },
    responses: {
      200: jsonResponse('User', adminUserSchema),
      400: jsonResponse('Invalid request', shared.validationError),
      401: unauthorized,
      403: adminOnly,
      404: jsonResponse('User not found (NOT_FOUND)', error),
    },
  });
  registry.registerPath({
    ...admin,
    method: 'patch',
    path: '/api/admin/users/{id}',
    summary: 'Change a user\'s role, cinema or status',
    description: 'Staff and managers need a cinema; customers and admins have none, so their cinema is cleared. '
      + 'Changing the role or cinema, or disabling the account, signs the user out of every session.',
    request: { params: adminUserParams, ...jsonBody(adminUserPatchBody) },
    responses: {
      200: jsonResponse('Updated user', adminUserSchema),
      400: jsonResponse('Invalid request, or CINEMA_REQUIRED, CINEMA_NOT_FOUND, CINEMA_NOT_ALLOWED',
        z.union([shared.validationError, shared.invalidJson, error])),
      401: unauthorized,
      403: adminOnly,
      404: jsonResponse('User not found (NOT_FOUND)', error),
      409: jsonResponse('An admin cannot demote or disable themselves (CANNOT_CHANGE_OWN_ACCESS)', error),
    },
  });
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

  return { router, registerOperations };
}
