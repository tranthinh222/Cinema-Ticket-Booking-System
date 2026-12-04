import express from 'express';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { createHealthRouter } from './routes/health.js';

/**
 * Builds the Express app. Dependencies are injected so tests can run
 * without PostgreSQL or an SMTP server.
 */
export function createApp({ db } = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use('/health', createHealthRouter({ db }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
