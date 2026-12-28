import { extendZodWithOpenApi, OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

extendZodWithOpenApi(z);

const PG_INT4_MAX = 2_147_483_647;

function jsonContent(description, schema) {
  return {
    description,
    content: {
      'application/json': { schema },
    },
  };
}

/**
 * Generates the OpenAPI 3.1.0 specification for @cinema/payment, including
 * HTTP endpoints and outgoing HMAC-signed webhook contracts.
 */
export function generateOpenApiDocument({ serverUrl = 'http://localhost:3001' } = {}) {
  const registry = new OpenAPIRegistry();

  registry.registerComponent('securitySchemes', 'InternalApiKey', {
    type: 'apiKey',
    in: 'header',
    name: 'x-api-key',
    description:
      'Server-to-server internal API key whose SHA-256 hex digest matches INTERNAL_API_KEY_HASH.',
  });

  registry.registerComponent('securitySchemes', 'CheckoutTokenQuery', {
    type: 'apiKey',
    in: 'query',
    name: 'token',
    description:
      'HMAC-SHA256 checkout token embedded in checkoutUrl when checkout token protection is enabled.',
  });

  const errorResponseSchema = z
    .object({
      error: z.object({
        code: z.string(),
        message: z.string(),
      }),
    })
    .meta({ id: 'ErrorResponse' });

  const validationErrorResponseSchema = z
    .object({
      error: z.object({
        code: z.literal('VALIDATION_ERROR'),
        message: z.string(),
        details: z.array(
          z.object({
            path: z.string(),
            message: z.string(),
          }),
        ),
      }),
    })
    .meta({ id: 'ValidationErrorResponse' });

  const healthResponseSchema = z
    .object({
      status: z.literal('ok'),
      service: z.literal('payment'),
    })
    .meta({ id: 'HealthResponse' });

  const healthUnavailableResponseSchema = z
    .object({
      status: z.literal('error'),
      database: z.literal('unreachable'),
    })
    .meta({ id: 'HealthUnavailableResponse' });

  const paymentStatusSchema = z
    .enum(['pending', 'succeeded', 'failed', 'expired'])
    .meta({ id: 'PaymentStatus' });

  const paymentTransactionSchema = z
    .object({
      id: z.number().int().positive(),
      booking_id: z.number().int().positive(),
      amount: z.number().int().positive(),
      status: paymentStatusSchema,
      idempotency_key: z.string(),
      return_url: z.url({ protocol: /^https?$/ }),
      expires_at: z.iso.datetime().nullable(),
      paid_at: z.iso.datetime().nullable(),
      refund_amount: z.number().int().nonnegative(),
      refunded_at: z.iso.datetime().nullable(),
      created_at: z.iso.datetime(),
      updated_at: z.iso.datetime(),
    })
    .meta({ id: 'PaymentTransaction' });

  const createPaymentRequestSchema = z
    .object({
      bookingId: z.number().int().positive().max(PG_INT4_MAX),
      amount: z.number().int().positive().max(PG_INT4_MAX),
      idempotencyKey: z.string().min(4).max(128).optional(),
      returnUrl: z.url({ protocol: /^https?$/ }),
      expiresAt: z.iso.datetime({ offset: true }).optional(),
    })
    .meta({ id: 'CreatePaymentRequest' });

  const createPaymentResponseSchema = z
    .object({
      transaction: paymentTransactionSchema,
      checkoutUrl: z.url({ protocol: /^https?$/ }),
    })
    .meta({ id: 'CreatePaymentResponse' });

  const transactionResponseSchema = z
    .object({
      transaction: paymentTransactionSchema,
    })
    .meta({ id: 'TransactionResponse' });

  const completePaymentRequestSchema = z
    .object({
      outcome: z.enum(['succeeded', 'failed']),
      token: z.string().optional(),
    })
    .meta({ id: 'CompletePaymentRequest' });

  const webhookDeliverySummarySchema = z
    .object({
      delivered: z.boolean(),
      eventId: z.string().nullable(),
      alreadyProcessed: z.boolean().optional(),
    })
    .meta({ id: 'WebhookDeliverySummary' });

  const completePaymentResponseSchema = z
    .object({
      transaction: paymentTransactionSchema,
      webhookDelivery: webhookDeliverySummarySchema.nullable(),
    })
    .meta({ id: 'CompletePaymentResponse' });

  const retryWebhooksRequestSchema = z
    .object({
      limit: z.number().int().min(1).max(100).default(20).optional(),
    })
    .meta({ id: 'RetryWebhooksRequest' });

  const webhookRetryResultSchema = z
    .object({
      delivered: z.boolean(),
      skipped: z.boolean().optional(),
      exhausted: z.boolean().optional(),
      reason: z.string().optional(),
      deliveryId: z.number().int().positive(),
      eventId: z.string(),
      attempts: z.number().int().nonnegative(),
      statusCode: z.number().int().nullable().optional(),
      error: z.string().nullable().optional(),
    })
    .meta({ id: 'WebhookRetryResult' });

  const retryWebhooksResponseSchema = z
    .object({
      retriedCount: z.number().int().nonnegative(),
      results: z.array(webhookRetryResultSchema),
    })
    .meta({ id: 'RetryWebhooksResponse' });

  const outgoingWebhookPayloadSchema = z
    .object({
      event_id: z.string(),
      type: z.enum(['payment.succeeded', 'payment.failed']),
      transaction_id: z.number().int().positive(),
      booking_id: z.number().int().positive(),
      amount: z.number().int().positive(),
      status: z.enum(['succeeded', 'failed']),
      paid_at: z.iso.datetime().nullable(),
    })
    .meta({ id: 'OutgoingPaymentWebhookPayload' });

  const transactionIdParam = z.object({
    id: z.string().regex(/^\d+$/, 'Positive integer transaction ID'),
  });

  const checkoutTokenQuery = z.object({
    token: z.string().optional(),
  });

  registry.registerPath({
    method: 'get',
    path: '/health',
    tags: ['Health'],
    summary: 'Check payment service health',
    description:
      'Returns service status and verifies PostgreSQL connectivity when a database handle is configured.',
    responses: {
      200: jsonContent('Payment service is healthy', healthResponseSchema),
      503: jsonContent('Payment database is unreachable', healthUnavailableResponseSchema),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/payments',
    tags: ['Payments'],
    summary: 'Create or replay a payment transaction',
    description:
      'Server-to-server endpoint called by the Core API. Idempotently creates a pending transaction using idempotencyKey (or Idempotency-Key header) and returns a signed mock checkout URL.',
    security: [{ InternalApiKey: [] }],
    request: {
      headers: z.object({
        'idempotency-key': z.string().min(4).max(128).optional(),
      }),
      body: {
        required: true,
        content: {
          'application/json': { schema: createPaymentRequestSchema },
        },
      },
    },
    responses: {
      201: jsonContent('New pending transaction created', createPaymentResponseSchema),
      200: jsonContent('Idempotent replay of existing transaction', createPaymentResponseSchema),
      400: jsonContent('Validation error or conflicting idempotencyKey header/body', validationErrorResponseSchema),
      401: jsonContent('Missing or invalid internal API key', errorResponseSchema),
      409: jsonContent('IDEMPOTENCY_KEY_CONFLICT — key reused with different parameters', errorResponseSchema),
      503: jsonContent('PAYMENT_STORE_UNAVAILABLE or INTERNAL_AUTH_NOT_CONFIGURED', errorResponseSchema),
    },
  });

  registry.registerPath({
    method: 'post', path: '/payments/refunds', tags: ['Payments'],
    summary: 'Record an idempotent simulated refund for a successful transaction',
    security: [{ InternalApiKey: [] }],
    request: { body: { required: true, content: { 'application/json': { schema: z.object({
      transactionId: z.number().int().positive().max(PG_INT4_MAX),
      bookingId: z.number().int().positive().max(PG_INT4_MAX),
      refundAmount: z.number().int().positive().max(PG_INT4_MAX),
    }) } } } },
    responses: {
      201: jsonContent('Refund recorded', z.object({ transaction: paymentTransactionSchema, alreadyRefunded: z.literal(false) })),
      200: jsonContent('Idempotent replay', z.object({ transaction: paymentTransactionSchema, alreadyRefunded: z.literal(true) })),
      400: jsonContent('Validation error', validationErrorResponseSchema),
      401: jsonContent('Internal key required', errorResponseSchema),
      404: jsonContent('Transaction not found', errorResponseSchema),
      409: jsonContent('Transaction or refund conflict', errorResponseSchema),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/payments/{id}',
    tags: ['Payments'],
    summary: 'Get transaction JSON or render checkout HTML',
    description:
      'Content-negotiated endpoint. Requests preferring JSON (Accept: application/json) require x-api-key and return the transaction record. Browser requests (Accept: text/html) validate the checkout token query parameter and render the mock or SePay checkout page (transitioning overdue pending transactions to expired).',
    security: [{ InternalApiKey: [] }, { CheckoutTokenQuery: [] }],
    request: {
      params: transactionIdParam,
      query: checkoutTokenQuery,
    },
    responses: {
      200: {
        description: 'Transaction JSON or mock checkout HTML page',
        content: {
          'application/json': { schema: transactionResponseSchema },
          'text/html': { schema: z.string() },
        },
      },
      400: jsonContent('INVALID_TRANSACTION_ID', errorResponseSchema),
      401: jsonContent('Missing or invalid internal API key for JSON inspection', errorResponseSchema),
      403: jsonContent('INVALID_CHECKOUT_TOKEN', errorResponseSchema),
      404: jsonContent('TRANSACTION_NOT_FOUND', errorResponseSchema),
      503: jsonContent('PAYMENT_STORE_UNAVAILABLE or INTERNAL_AUTH_NOT_CONFIGURED', errorResponseSchema),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/payments/{id}/status',
    tags: ['Payments'],
    summary: 'Poll SePay checkout status without reloading the page',
    security: [{ CheckoutTokenQuery: [] }],
    request: { params: transactionIdParam, query: checkoutTokenQuery },
    responses: {
      200: jsonContent('Current checkout state', z.object({
        status: z.enum(['pending', 'succeeded', 'failed', 'expired']),
        label: z.string(),
        awaitingCore: z.boolean(),
        confirmed: z.boolean(),
        keepPolling: z.boolean(),
        returnUrl: z.url({ protocol: /^https?$/ }),
      })),
      403: { description: 'Invalid or missing checkout token' },
      404: { description: 'SePay checkout or transaction not found' },
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/payments/{id}/complete',
    tags: ['Payments'],
    summary: 'Complete a mock payment transaction and dispatch HMAC webhook',
    description:
      'Records outcome (succeeded or failed) atomically, logs an outbox row in webhook_deliveries, and dispatches an HMAC-SHA256 signed webhook to API_WEBHOOK_URL with immediate retries. Form submissions receive a 303 redirect to return_url; JSON callers receive the updated transaction and sanitized webhook delivery status.',
    security: [{ CheckoutTokenQuery: [] }, {}],
    request: {
      params: transactionIdParam,
      query: checkoutTokenQuery,
      body: {
        required: true,
        content: {
          'application/json': { schema: completePaymentRequestSchema },
          'application/x-www-form-urlencoded': { schema: completePaymentRequestSchema },
        },
      },
    },
    responses: {
      200: jsonContent('Transaction finalized (JSON clients)', completePaymentResponseSchema),
      303: {
        description:
          'Redirect to return_url with transactionId and status query parameters (HTML form submissions)',
        headers: z.object({
          Location: z.url({ protocol: /^https?$/ }),
        }),
      },
      400: jsonContent(
        'VALIDATION_ERROR or INVALID_TRANSACTION_ID',
        z.union([validationErrorResponseSchema, errorResponseSchema]),
      ),
      403: jsonContent('INVALID_CHECKOUT_TOKEN', errorResponseSchema),
      404: jsonContent('TRANSACTION_NOT_FOUND', errorResponseSchema),
      409: jsonContent('TRANSACTION_EXPIRED or TRANSACTION_ALREADY_FINALIZED', errorResponseSchema),
      503: jsonContent('PAYMENT_STORE_UNAVAILABLE', errorResponseSchema),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/payments/webhooks/retry',
    tags: ['Webhooks'],
    summary: 'Manually trigger retry of due undelivered webhooks',
    description:
      'Internal endpoint that claims due rows in webhook_deliveries using FOR UPDATE SKIP LOCKED and retries HMAC-signed webhook delivery up to WEBHOOK_MAX_TOTAL_ATTEMPTS.',
    security: [{ InternalApiKey: [] }],
    request: {
      body: {
        required: false,
        content: {
          'application/json': { schema: retryWebhooksRequestSchema },
        },
      },
    },
    responses: {
      200: jsonContent('Retry batch completed', retryWebhooksResponseSchema),
      400: jsonContent('VALIDATION_ERROR', validationErrorResponseSchema),
      401: jsonContent('Missing or invalid internal API key', errorResponseSchema),
      503: jsonContent(
        'PAYMENT_STORE_UNAVAILABLE, INTERNAL_AUTH_NOT_CONFIGURED, or WEBHOOK_SECRET_NOT_CONFIGURED',
        errorResponseSchema,
      ),
    },
  });

  const componentSchemas = [
    errorResponseSchema,
    validationErrorResponseSchema,
    healthResponseSchema,
    healthUnavailableResponseSchema,
    paymentStatusSchema,
    paymentTransactionSchema,
    createPaymentRequestSchema,
    createPaymentResponseSchema,
    transactionResponseSchema,
    completePaymentRequestSchema,
    webhookDeliverySummarySchema,
    completePaymentResponseSchema,
    retryWebhooksRequestSchema,
    webhookRetryResultSchema,
    retryWebhooksResponseSchema,
    outgoingWebhookPayloadSchema,
  ].map((schema) => ({ type: 'schema', schema }));

  const normalizedServerUrl = String(serverUrl || 'http://localhost:3001').replace(/\/+$/, '');
  const document = new OpenApiGeneratorV31([...componentSchemas, ...registry.definitions]).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Cinema Payment Service API',
      version: '1.0.0',
      description:
        'Mock payment gateway and HMAC webhook delivery service for the Cinema Ticket Booking System.',
    },
    servers: [{ url: normalizedServerUrl, description: 'Payment service' }],
    tags: [
      { name: 'Health', description: 'Service and PostgreSQL readiness checks' },
      { name: 'Payments', description: 'Transaction initiation, mock checkout UI, and completion' },
      { name: 'Webhooks', description: 'HMAC-SHA256 webhook delivery and retry management' },
    ],
  });

  document.webhooks = {
    paymentOutcome: {
      post: {
        tags: ['Webhooks'],
        summary: 'Outgoing payment outcome webhook sent to Core API',
        description:
          'Signed with HMAC-SHA256 over `${timestamp}.${eventId}.${rawBody}` using WEBHOOK_HMAC_SECRET. Core API verifies headers within a 300-second replay window.',
        parameters: [
          {
            name: 'x-webhook-signature',
            in: 'header',
            required: true,
            schema: { type: 'string', example: 'sha256=3b8f...' },
            description: 'HMAC-SHA256 hex digest prefixed with `sha256=`.',
          },
          {
            name: 'x-webhook-timestamp',
            in: 'header',
            required: true,
            schema: { type: 'string', example: '1766764800' },
            description: 'Unix epoch timestamp in seconds.',
          },
          {
            name: 'x-webhook-id',
            in: 'header',
            required: true,
            schema: { type: 'string', example: 'evt-txn-42-payment.succeeded' },
            description: 'Deterministic event identifier (`evt-txn-{transactionId}-{eventType}`).',
          },
          {
            name: 'x-request-id',
            in: 'header',
            required: false,
            schema: { type: 'string' },
            description: 'Propagated correlation ID when available.',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/OutgoingPaymentWebhookPayload' },
            },
          },
        },
        responses: {
          200: { description: 'Webhook acknowledged by Core API (applied, ignored, or duplicate).' },
          401: { description: 'Signature or timestamp verification failed.' },
        },
      },
    },
  };

  return document;
}
