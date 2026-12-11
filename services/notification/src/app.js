import express from 'express';
import { requireApiKey } from './middlewares/apiKey.js';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { createEmailsRouter } from './routes/emails.js';
import { createHealthRouter } from './routes/health.js';

/**
 * Builds the Express app. Dependencies are injected so tests can run
 * without PostgreSQL or an SMTP server.
 */
export function createApp({ db, emailService, apiKeys } = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use('/health', createHealthRouter({ db }));

  if (emailService) {
    // Internal API: only other services (holding the shared API key) may call it.
    app.use('/api/notifications/emails', requireApiKey(apiKeys), createEmailsRouter({ emailService }));
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
