import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { createDocumentationRouter } from './openapi/router.js';
import { createPaymentStore } from './repositories/paymentStore.js';
import { createHealthRouter } from './routes/health.js';
import { createPaymentsRouter } from './routes/payments.js';
import { createSepayWebhookHandler } from './routes/sepayWebhook.js';

function parseAllowedOrigins(raw) {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return ['http://localhost:5173'];
}

/**
 * Builds the Express app for the payment service with security headers,
 * structured JSON logging with cross-service requestId propagation, and
 * dependency injection for tests.
 */
export function createApp({
  db,
  paymentExpiryMinutes = Number(process.env.PAYMENT_EXPIRY_MINUTES) || 10,
  store = db ? createPaymentStore(db, { defaultExpiryMinutes: paymentExpiryMinutes }) : undefined,
  webhookUrl = process.env.API_WEBHOOK_URL || 'http://localhost:3000/api/webhooks/payment',
  webhookSecret = process.env.WEBHOOK_HMAC_SECRET,
  internalApiKeyHash = process.env.INTERNAL_API_KEY_HASH,
  publicBaseUrl = process.env.PUBLIC_PAYMENT_URL || 'http://localhost:3001',
  allowedReturnOrigins = parseAllowedOrigins(process.env.ALLOWED_RETURN_ORIGINS),
  paymentProvider = process.env.PAYMENT_PROVIDER || 'mock',
  sepayConfig = {
    environment: process.env.SEPAY_ENV || 'sandbox',
    bankCode: process.env.SEPAY_BANK_CODE,
    accountNumber: process.env.SEPAY_BANK_ACCOUNT_NUMBER,
    vaNumber: process.env.SEPAY_VA_NUMBER,
    prefix: process.env.SEPAY_PAYMENT_CODE_PREFIX || 'SR',
    webhookSecret: process.env.SEPAY_WEBHOOK_SECRET,
  },
  checkoutTokenSecret,
  nodeEnv = process.env.NODE_ENV || 'development',
  webhookMaxAttempts = Number(process.env.WEBHOOK_MAX_ATTEMPTS) || 3,
  webhookMaxTotalAttempts = Number(process.env.WEBHOOK_MAX_TOTAL_ATTEMPTS) || 8,
  webhookRetryDelaysMs,
  webhookBaseNextRetryDelayMs,
  fetchFn,
  logLevel = process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL || 'info'),
  logStream,
} = {}) {
  const app = express();
  const resolvedAllowedOrigins = parseAllowedOrigins(allowedReturnOrigins);
  const firstInternalHash = Array.isArray(internalApiKeyHash) ? internalApiKeyHash[0] : internalApiKeyHash;
  const resolvedCheckoutTokenSecret =
    checkoutTokenSecret !== undefined
      ? checkoutTokenSecret
      : firstInternalHash || process.env.WEBHOOK_HMAC_SECRET || null;

  const logger = pino({
    level: logLevel,
    base: { service: 'payment' },
    // Keep credentials out of request logs.
    redact: {
      paths: ['req.headers["x-api-key"]', 'req.headers.authorization', 'req.headers.cookie', 'req.headers["x-sepay-signature"]'],
      censor: '[REDACTED]',
    },
  }, logStream);

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          formAction: ["'self'", ...resolvedAllowedOrigins],
          imgSrc: ["'self'", 'data:', 'https://vietqr.app'],
          upgradeInsecureRequests: nodeEnv === 'production' ? [] : null,
        },
      },
    }),
  );
  app.use(
    pinoHttp({
      logger,
      genReqId(req, res) {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && incoming.trim() ? incoming.trim() : crypto.randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      customProps(req) {
        return { requestId: req.id };
      },
    }),
  );
  app.post('/payments/webhooks/sepay', ...createSepayWebhookHandler({
    store,
    config: { ...sepayConfig, enabled: paymentProvider === 'sepay' },
    webhookUrl,
    webhookSecret,
    fetchFn,
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.use('/health', createHealthRouter({ db }));
  app.use(
    '/payments',
    createPaymentsRouter({
      store,
      webhookUrl,
      webhookSecret,
      internalApiKeyHash,
      publicBaseUrl,
      allowedReturnOrigins: resolvedAllowedOrigins,
      checkoutTokenSecret: resolvedCheckoutTokenSecret,
      paymentProvider,
      sepayConfig,
      webhookMaxAttempts,
      webhookMaxTotalAttempts,
      webhookRetryDelaysMs,
      webhookBaseNextRetryDelayMs,
      paymentExpiryMinutes,
      fetchFn,
    }),
  );
  app.use(createDocumentationRouter({ serverUrl: publicBaseUrl }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
