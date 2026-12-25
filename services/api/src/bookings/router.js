import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors/httpError.js';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { createBookingBody, createBookingResponse } from './schemas.js';
import { createBookingStore } from './store.js';

function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

function registerOperations(registry, shared) {
  registry.registerPath({
    method: 'post',
    path: '/api/bookings',
    tags: ['Bookings'],
    summary: 'Create a pending booking from held seats and initiate payment',
    description:
      'Works for both authenticated customers (Bearer JWT) and guests. Validates the hold via X-Hold-Token or body.hold_token, recalculates pricing server-side, persists the booking idempotently per hold_id, and returns a checkout_url from the payment service.',
    security: [{ bearerAuth: [] }, {}],
    request: {
      headers: z.object({
        'x-hold-token': z.string().optional(),
      }),
      body: {
        required: true,
        content: { 'application/json': { schema: createBookingBody } },
      },
    },
    responses: {
      200: jsonResponse('Existing pending booking replayed idempotently', createBookingResponse),
      201: jsonResponse('Booking created and payment initiated', createBookingResponse),
      400: jsonResponse('Invalid booking input or missing/conflicting hold token', shared.validationError),
      403: jsonResponse('Hold belongs to a different user', shared.apiError.extend({ code: z.literal('HOLD_FORBIDDEN') })),
      404: jsonResponse('Hold or showtime not found', shared.apiError),
      409: jsonResponse('Hold expired, seats unavailable, or booking already finalized', shared.apiError),
      422: jsonResponse('Ticket pricing is not configured for this showtime', shared.apiError),
      502: jsonResponse('Payment service rejected transaction', shared.apiError),
      503: jsonResponse('Payment service unavailable or not configured', shared.apiError),
    },
  });
}

export function createBookingModule(database, { store = createBookingStore(database), tokenOptions } = {}) {
  const router = Router();
  const authenticate = createAuthenticate(tokenOptions);
  const optionalUser = (req, res, next) => (req.get('authorization') ? authenticate(req, res, next) : next());

  router.post(
    '/bookings',
    noStore,
    optionalUser,
    validate({ body: createBookingBody }),
    async (req, res) => {
      const { body } = res.locals.validated;
      const headerHoldToken = req.get('X-Hold-Token')?.trim();
      const bodyHoldToken = body.hold_token?.trim();

      if (headerHoldToken && bodyHoldToken && headerHoldToken !== bodyHoldToken) {
        throw new HttpError(400, 'Conflicting hold token between X-Hold-Token header and body', {
          code: 'VALIDATION_ERROR',
        });
      }

      const holdToken = headerHoldToken || bodyHoldToken;
      if (!holdToken) {
        throw new HttpError(400, 'X-Hold-Token header or hold_token is required', {
          code: 'HOLD_TOKEN_REQUIRED',
        });
      }

      const result = await store.createBooking({
        holdId: body.hold_id,
        holdToken,
        userId: req.user?.id ?? null,
        combos: body.combos,
        customer: body.customer,
        returnUrl: body.return_url,
        requestId: req.get('x-request-id'),
      });

      res.status(result.created ? 201 : 200).json({
        booking: result.booking,
        seats: result.seats,
        combos: result.combos,
        payment: result.payment,
      });
    },
  );

  return { router, registerOperations };
}
