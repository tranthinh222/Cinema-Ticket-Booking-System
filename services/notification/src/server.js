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
const app = createApp({ db, emailService, apiKeys: env.NOTIFICATION_API_KEY });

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
