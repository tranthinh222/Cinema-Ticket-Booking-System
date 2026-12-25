import express from 'express';
import cors from 'cors';
import routes from './routes/index.js';
import db from './db/knex.js';
import { createAdminBookingModule } from './admin-bookings/router.js';
import { getHttpConfig } from './config/env.js';
import { createAuthModule } from './auth/router.js';
import { createBookingModule } from './bookings/router.js';
import { createCatalogModule } from './catalog/router.js';
import { cinemaReads, cinemaWrites, createCinemaRouter, registerCinemaOperations } from './cinema/router.js';
import { createCustomerBookingModule } from './customer-bookings/router.js';
import { authenticate } from './middlewares/authenticate.js';
import { authorize } from './middlewares/authorize.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { createMovieCatalogRouter } from './movie-catalog/router.js';
import { createDocumentationRouter } from './openapi/router.js';
import { createSeatHoldRouter } from './seat-holds/router.js';
import { createShowtimeRouter } from './showtimes/router.js';
import { createCheckInModule } from './check-in/router.js';
import { createGuestBookingRouter } from './guest-bookings/router.js';
import { createReportsRouter } from './reports/router.js';
import { createPaymentWebhookModule } from './webhooks/router.js';

export function createApp({
  database = db,
  cinemaWriteAccess,
  catalogWriteAccess,
  movieWriteAccess,
  sendVerificationEmail,
  bookingStore,
  paymentWebhookStore,
  webhookConfig,
  allowedOrigins = getHttpConfig().allowedOrigins,
} = {}) {
  const app = express();
  const auth = createAuthModule(database, { sendVerificationEmail, allowedOrigins });
  const catalog = createCatalogModule(database, catalogWriteAccess);
  const checkIn = createCheckInModule(database);
  const adminBookings = createAdminBookingModule(database);
  const bookings = createBookingModule(database, bookingStore ? { store: bookingStore } : undefined);
  const customerBookings = createCustomerBookingModule(database);
  const paymentWebhooks = createPaymentWebhookModule(database, {
    ...(paymentWebhookStore ? { store: paymentWebhookStore } : {}),
    ...(webhookConfig !== undefined ? { webhookConfig } : {}),
  });
  const documentation = [
    adminBookings.registerOperations,
    bookings.registerOperations,
    customerBookings.registerOperations,
    paymentWebhooks.registerOperations,
    ...auth.documentation,
    registerCinemaOperations(cinemaReads),
    ...catalog.documentation,
  ];
  if (cinemaWriteAccess !== undefined) {
    documentation.push(registerCinemaOperations(cinemaWrites, { protectedWrites: true }));
  }

  // Never `*`: the refresh cookie needs credentials, so only listed origins may read responses.
  app.use(cors({ origin: [...allowedOrigins], credentials: true }));
  app.use(express.json({
    verify(req, _res, buf) {
      req.rawBody = buf.toString('utf8');
    },
  }));
  app.get('/', (req, res) => {
    res.json({ message: 'Cinema API is running' });
  });
  app.use('/api/auth', auth.router);
  app.use('/api', adminBookings.router);
  app.use('/api', customerBookings.router);
  app.use('/api', routes, createCinemaRouter(database, cinemaWriteAccess));
  app.use('/api', catalog.router);
  app.use('/api', createMovieCatalogRouter({ database, writeAccess: movieWriteAccess }));
  app.use('/api', createShowtimeRouter(database));
  app.use('/api', createSeatHoldRouter(database));
  app.use('/api', checkIn.router);
  app.use('/api', bookings.router);
  app.use('/api', paymentWebhooks.router);
  app.use('/api', createGuestBookingRouter(database));
  app.use('/api', createReportsRouter(database));
  app.use(createDocumentationRouter(documentation));
  app.use(errorHandler);
  return app;
}

// Setting up cinemas, rooms, seats, prices and combos is an admin task (spec 2.1).
// Managers will get access to their own cinema through scopeToCinema.
export const adminWriteAccess = Object.freeze({ authenticate, authorize: authorize('admin') });

export default createApp({ cinemaWriteAccess: adminWriteAccess, catalogWriteAccess: adminWriteAccess, movieWriteAccess: adminWriteAccess });
