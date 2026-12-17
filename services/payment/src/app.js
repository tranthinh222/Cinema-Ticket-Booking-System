import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { createPaymentStore } from './repositories/paymentStore.js';
import { createHealthRouter } from './routes/health.js';
import { createPaymentsRouter } from './routes/payments.js';

/**
 * Builds the Express app for the payment service with security headers,
 * structured JSON logging with cross-service requestId propagation, and
 * dependency injection for tests.
 */
export function createApp({
  db,
  store = db ? createPaymentStore(db) : undefined,
  internalApiKeyHash = process.env.INTERNAL_API_KEY_HASH,
  publicBaseUrl = process.env.PUBLIC_PAYMENT_URL || 'http://localhost:3001',
  logLevel = process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL || 'info'),
} = {}) {
  const app = express();

  const logger = pino({
    level: logLevel,
    base: { service: 'payment' },
  });

  app.disable('x-powered-by');
  app.use(helmet());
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
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.use('/health', createHealthRouter({ db }));
  app.use(
    '/payments',
    createPaymentsRouter({
      store,
      internalApiKeyHash,
      publicBaseUrl,
    }),
  );

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
