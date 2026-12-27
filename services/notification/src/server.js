import 'dotenv/config';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/knex.js';
import { createMailer, createTransport } from './mail/transport.js';
import { createNotificationRepository } from './repositories/notificationRepository.js';
import { createEmailService } from './services/emailService.js';

const env = loadEnv();
const db = createDb();
const mailer = createMailer({ transport: createTransport(env), from: env.MAIL_FROM });
const emailService = createEmailService({ repository: createNotificationRepository(db), mailer });
const serviceToken = {
  publicKeys: env.SERVICE_TOKEN_PUBLIC_KEYS,
  audience: env.SERVICE_TOKEN_AUDIENCE,
  issuers: env.SERVICE_TOKEN_ISSUERS,
};
if (serviceToken.publicKeys.length === 0) {
  console.warn('SERVICE_TOKEN_PUBLIC_KEYS is not set: internal calls are checked by API key only');
}
const app = createApp({ db, emailService, apiKeys: env.NOTIFICATION_API_KEY, serviceToken });

const server = app.listen(env.PORT, () => {
  console.log(`Notification service running on http://localhost:${env.PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
