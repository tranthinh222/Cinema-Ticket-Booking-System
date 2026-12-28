import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors/httpError.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import { paymentWebhookBody, paymentWebhookResponse } from './schemas.js';
import { createPaymentWebhookStore } from './store.js';
import { createWebhookVerifier } from './webhookAuth.js';

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

function registerOperations(registry, shared) {
  registry.registerPath({
    method: 'post',
    path: '/api/webhooks/payment',
    tags: ['Webhooks'],
    summary: 'Receive HMAC-signed payment outcome webhooks',
    description:
      'Verifies x-webhook-signature, x-webhook-timestamp (5-minute replay window), and x-webhook-id against the raw payload, deduplicates via payment_events, confirms/cancels the booking, issues QR tickets, and triggers e_ticket email delivery.',
    request: {
      headers: z.object({
        'x-webhook-signature': z.string(),
        'x-webhook-timestamp': z.string(),
        'x-webhook-id': z.string(),
      }),
      body: {
        required: true,
        content: { 'application/json': { schema: paymentWebhookBody } },
      },
    },
    responses: {
      200: jsonResponse('Webhook accepted (applied, ignored, or duplicate replay)', paymentWebhookResponse),
      400: jsonResponse('Invalid webhook payload', shared.validationError),
      401: jsonResponse('Missing, invalid, or expired HMAC signature', shared.apiError),
      404: jsonResponse('Referenced booking not found', shared.apiError),
      503: jsonResponse('Webhook HMAC secret is not configured', shared.apiError),
    },
  });
}

export function createPaymentWebhookModule(
  database,
  { seatEvents, store = createPaymentWebhookStore(database, { seatEvents }), webhookConfig, nowSeconds } = {},
) {
  const router = Router();
  const verifyWebhook = createWebhookVerifier({ config: webhookConfig, nowSeconds });

  router.post(
    '/webhooks/payment',
    noStore,
    verifyWebhook,
    validate({ body: paymentWebhookBody }),
    async (req, res) => {
      const { body } = res.locals.validated;

      if (req.webhook.eventId !== body.event_id) {
        throw new HttpError(401, 'Webhook event_id mismatch', {
          code: 'INVALID_WEBHOOK_SIGNATURE',
        });
      }

      const expectedStatus = body.type === 'payment.succeeded' ? 'succeeded' : 'failed';
      if (body.status !== expectedStatus) {
        throw new HttpError(400, `Webhook status ${body.status} does not match event type ${body.type}`, {
          code: 'VALIDATION_ERROR',
        });
      }

      const result = await store.handlePaymentEvent({
        eventId: body.event_id,
        type: body.type,
        transactionId: body.transaction_id,
        bookingId: body.booking_id,
        amount: body.amount,
        requestId: req.get('x-request-id'),
      });

      res.status(200).json(result);
    },
  );

  return { router, registerOperations };
}
