import 'dotenv/config';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/knex.js';
import { createPaymentStore } from './repositories/paymentStore.js';
import { createWebhookRetryWorker } from './services/webhookRetryWorker.js';

const env = loadEnv();
const db = createDb();
const store = createPaymentStore(db);

const app = createApp({
  db,
  store,
  webhookUrl: env.API_WEBHOOK_URL,
  webhookSecret: env.WEBHOOK_HMAC_SECRET,
  internalApiKeyHash: env.INTERNAL_API_KEY_HASH,
  publicBaseUrl: env.PUBLIC_PAYMENT_URL,
  webhookMaxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
  webhookMaxTotalAttempts: env.WEBHOOK_MAX_TOTAL_ATTEMPTS,
});

const webhookRetryWorker = createWebhookRetryWorker({
  store,
  targetUrl: env.API_WEBHOOK_URL,
  webhookSecret: env.WEBHOOK_HMAC_SECRET,
  intervalMs: env.WEBHOOK_RETRY_INTERVAL_MS,
  limit: env.WEBHOOK_RETRY_BATCH_SIZE,
  maxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
  maxTotalAttempts: env.WEBHOOK_MAX_TOTAL_ATTEMPTS,
});

if (env.WEBHOOK_HMAC_SECRET && env.WEBHOOK_RETRY_INTERVAL_MS > 0) {
  webhookRetryWorker.start();
}

const server = app.listen(env.PORT, () => {
  console.log(`Payment service running on http://localhost:${env.PORT}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await webhookRetryWorker.stop();
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
