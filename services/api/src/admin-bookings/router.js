import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors/httpError.js';
import { authenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { paginate } from '../middlewares/paginate.js';
import { scopeToCinema } from '../middlewares/scopeToCinema.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { bookingDetail, bookingListQuery, bookingParams, bookingSummary } from './schemas.js';
import { createAdminBookingStore } from './store.js';

const path = '/admin/bookings';
const roles = authorize('admin', 'manager');

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

function registerOperations(registry, shared) {
  const errors = {
    400: jsonResponse('Invalid request', shared.validationError),
    401: { description: 'Authentication required' },
    403: { description: 'Role, cinema assignment or requested filter not permitted' },
  };
  const common = { method: 'get', tags: ['Admin bookings'], security: [{ bearerAuth: [] }] };

  registry.registerPath({
    ...common,
    path: '/api' + path,
    summary: 'List bookings in the permitted cinema scope',
    description: 'Sorted by created_at descending, then id descending. Code is an exact, case-sensitive match after trimming. Only admins may supply cinema_id.',
    request: { query: bookingListQuery },
    responses: {
      ...errors,
      200: jsonResponse('Booking page', z.object({ data: z.array(bookingSummary), pagination: shared.pagination })),
    },
  });
  registry.registerPath({
    ...common,
    path: '/api' + path + '/{id}',
    summary: 'Read one booking in the permitted cinema scope',
    request: { params: bookingParams },
    responses: {
      ...errors,
      200: jsonResponse('Booking detail', bookingDetail),
      404: jsonResponse('Booking not found in the permitted scope', shared.apiError.extend({ code: z.literal('NOT_FOUND') })),
    },
  });
}

export function createAdminBookingModule(database) {
  const router = Router();
  const store = createAdminBookingStore(database);

  router.get(path, noStore, authenticate, roles, validate({ query: bookingListQuery }),
    scopeToCinema(), paginate, async (req, res) => {
      const { validated: { query }, cinemaScope, pagination } = res.locals;
      if (req.user.role === 'manager' && query.cinema_id !== undefined) {
        throw new HttpError(403, 'Only admins may filter bookings by cinema', { code: 'FORBIDDEN' });
      }
      res.json(await store.list(query, pagination, cinemaScope));
    });

  router.get(path + '/:id', noStore, authenticate, roles, validate({ params: bookingParams }),
    scopeToCinema(), async (req, res) => {
      res.json(await store.get(res.locals.validated.params.id, res.locals.cinemaScope));
    });

  return { router, registerOperations };
}
