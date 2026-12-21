import { Router } from 'express';
import { z } from 'zod';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { scopeToCinema } from '../middlewares/scopeToCinema.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { checkInBody, checkInReasons, checkInTicket } from './schemas.js';
import { createCheckInStore } from './store.js';

const tag = 'Check-in';

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

function registerOperations(registry, shared) {
  const ticket = checkInTicket.meta({ id: 'CheckInTicket' });
  const body = { content: { 'application/json': { schema: checkInBody } } };
  const common = {
    method: 'post',
    tags: [tag],
    security: [{ bearerAuth: [] }],
    request: { body },
  };
  const errors = {
    400: jsonResponse('Invalid QR token', shared.validationError),
    401: { description: 'Authentication required' },
    403: { description: 'Only staff, managers and admins with an assigned cinema' },
    404: jsonResponse('Ticket not found in your cinema', shared.apiError.extend({ code: z.literal('TICKET_NOT_FOUND') })),
    429: { description: 'Too many requests' },
  };

  registry.registerPath({
    ...common,
    path: '/api/check-in/lookup',
    summary: 'Preview a ticket by QR token before checking it in',
    description: 'Read-only. check_in.allowed tells whether the ticket can enter now; check_in.reason explains why not.',
    responses: { ...errors, 200: jsonResponse('Ticket preview', ticket) },
  });
  registry.registerPath({
    ...common,
    path: '/api/check-in',
    summary: 'Check in a ticket (mark it as used)',
    description: 'A ticket can be checked in once, only while it is active, its booking is confirmed and the showtime has not ended or been cancelled.',
    responses: {
      ...errors,
      200: jsonResponse('Ticket checked in', ticket),
      409: jsonResponse('Ticket cannot be checked in', shared.apiError.extend({ code: z.enum(checkInReasons) })),
    },
  });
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

  return { router, registerOperations };
}
