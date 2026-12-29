import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import pino from 'pino';
import pinoHttp from 'pino-http';
import routes from './routes/index.js';
import db from './db/knex.js';
import { createAdminBookingModule } from './admin-bookings/router.js';
import { createAssistantRouter, registerAssistantOperations } from './assistant/router.js';
import { getHttpConfig } from './config/env.js';
import { createAuthModule } from './auth/router.js';
import { createBookingModule } from './bookings/router.js';
import { createCatalogModule } from './catalog/router.js';
import { createCheckInModule } from './check-in/router.js';
import { cinemaReads, cinemaWrites, createCinemaRouter, registerCinemaOperations } from './cinema/router.js';
import { createCustomerBookingModule } from './customer-bookings/router.js';
import { authenticate } from './middlewares/authenticate.js';
import { authorize } from './middlewares/authorize.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { applyRateLimits, rateLimitsFromEnv } from './middlewares/rateLimit.js';
import { createMovieCatalogRouter } from './movie-catalog/router.js';
import { createDocumentationRouter } from './openapi/router.js';
import { createSeatEventHub } from './seat-holds/events.js';
import { registerSeatHoldOperations } from './seat-holds/openapi.js';
import { createSeatHoldRouter } from './seat-holds/router.js';
import { registerShowtimeOperations } from './showtimes/openapi.js';
import { createShowtimeRouter } from './showtimes/router.js';
import { createGuestBookingRouter, registerGuestBookingOperations } from './guest-bookings/router.js';
import { createReportsRouter } from './reports/router.js';
import { createPaymentWebhookModule } from './webhooks/router.js';
import { createUserModule } from './users/router.js';

// TRUST_PROXY=1 when the API runs behind one reverse proxy (Render, Nginx) so that
// req.ip, and therefore rate limiting, uses the real client IP.
function trustProxySetting(value) {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') return true;
  const hops = Number(value);
  return Number.isSafeInteger(hops) ? hops : value;
}

export function createApp({
  database = db,
  cinemaWriteAccess,
  catalogWriteAccess,
  movieWriteAccess,
  sendVerificationEmail,
  sendPasswordResetEmail,
  bookingStore,
  cancellationStore,
  paymentWebhookStore,
  webhookConfig,
  seatEventHub,
  refundDemoMode = process.env.REFUND_DEMO_MODE === 'true',
  assistant,
  rateLimits = null,
  jsonLimit = '100kb',
  trustProxy = process.env.TRUST_PROXY,
  logLevel = process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL || 'info'),
  allowedOrigins = getHttpConfig().allowedOrigins,
} = {}) {
  const app = express();
  const logger = pino({
    level: logLevel,
    base: { service: 'api' },
    redact: ['req.headers.authorization', 'req.headers["x-hold-token"]', 'req.headers["x-webhook-signature"]', 'req.headers["x-api-key"]'],
  });
  const seatEvents = seatEventHub ?? createSeatEventHub();
  app.locals.seatEventHub = seatEvents;
  const auth = createAuthModule(database, { sendVerificationEmail, sendPasswordResetEmail, allowedOrigins });
  const catalog = createCatalogModule(database, catalogWriteAccess);
  const checkIn = createCheckInModule(database);
  const adminBookings = createAdminBookingModule(database, { refundDemoMode });
  const bookings = createBookingModule(database, bookingStore ? { store: bookingStore } : undefined);
  const customerBookings = createCustomerBookingModule(database, cancellationStore ? { cancellationStore } : { seatEvents });
  const users = createUserModule(database);
  const paymentWebhooks = createPaymentWebhookModule(database, {
    seatEvents,
    ...(paymentWebhookStore ? { store: paymentWebhookStore } : {}),
    ...(webhookConfig !== undefined ? { webhookConfig } : {}),
  });
  const documentation = [
    adminBookings.registerOperations,
    bookings.registerOperations,
    customerBookings.registerOperations,
    registerGuestBookingOperations,
    paymentWebhooks.registerOperations,
    ...auth.documentation,
    users.registerOperations,
    registerCinemaOperations(cinemaReads),
    ...catalog.documentation,
    registerShowtimeOperations,
    registerSeatHoldOperations,
    checkIn.registerOperations,
    registerAssistantOperations,
  ];
  if (cinemaWriteAccess !== undefined) {
    documentation.push(registerCinemaOperations(cinemaWrites, { protectedWrites: true }));
  }

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxySetting(trustProxy));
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
  // Never `*`: the refresh cookie needs credentials, so only listed origins may read responses.
  app.use(cors({ origin: [...allowedOrigins], credentials: true }));
  applyRateLimits(app, rateLimits);
  app.use(express.json({
    limit: jsonLimit,
    verify(req, _res, buf) {
      req.rawBody = buf.toString('utf8');
    },
  }));
  app.get('/', (req, res) => {
    res.json({ message: 'Cinema API is running' });
  });
  app.use('/api/auth', auth.router);
  app.use('/api', users.router);
  app.use('/api', adminBookings.router);
  app.use('/api', customerBookings.router);
  app.use('/api', routes, createCinemaRouter(database, cinemaWriteAccess));
  app.use('/api', catalog.router);
  app.use('/api', createMovieCatalogRouter({ database, writeAccess: movieWriteAccess }));
  app.use('/api', createShowtimeRouter(database));
  app.use('/api', createSeatHoldRouter(database, { seatEvents }));
  app.use('/api', checkIn.router);
  app.use('/api', bookings.router);
  app.use('/api', paymentWebhooks.router);
  app.use('/api', createGuestBookingRouter(database, cancellationStore ? { store: cancellationStore } : { seatEvents }));
  app.use('/api', createReportsRouter(database));
  app.use('/api', createAssistantRouter(database, assistant));
  app.use(createDocumentationRouter(documentation));
  app.use(errorHandler);
  return app;
}

// Setting up cinemas, rooms, seats, prices and combos is an admin task (spec 2.1).
// Managers will get access to their own cinema through scopeToCinema.
export const adminWriteAccess = Object.freeze({ authenticate, authorize: authorize('admin') });

export default createApp({
  cinemaWriteAccess: adminWriteAccess,
  catalogWriteAccess: adminWriteAccess,
  movieWriteAccess: adminWriteAccess,
  rateLimits: rateLimitsFromEnv(),
});
