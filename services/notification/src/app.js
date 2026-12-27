import express from 'express';
import { requireApiKey } from './middlewares/apiKey.js';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { requireServiceToken } from './middlewares/serviceToken.js';
import { createEmailsRouter } from './routes/emails.js';
import { createHealthRouter } from './routes/health.js';

/**
 * Builds the Express app. Dependencies are injected so tests can run
 * without PostgreSQL or an SMTP server.
 *
 * `serviceToken` ({ publicKeys, audience, issuers }) turns on Ed25519 service tokens:
 * internal calls then need both the API key and a valid token.
 */
export function createApp({ db, emailService, apiKeys, serviceToken } = {}) {
  const app = express();

  app.disable('x-powered-by');

  app.use('/health', createHealthRouter({ db }));

  if (emailService) {
    // Internal API: only other services may call it. Callers are checked before the
    // body is read, so unauthenticated requests never reach the JSON parser.
    const guards = [requireApiKey(apiKeys)];
    if (serviceToken?.publicKeys?.length) guards.push(requireServiceToken(serviceToken));
    app.use(
      '/api/notifications/emails',
      ...guards,
      express.json({ limit: '100kb' }),
      createEmailsRouter({ emailService }),
    );
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
