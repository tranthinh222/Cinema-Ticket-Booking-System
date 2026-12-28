import 'dotenv/config';
import pino from 'pino';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/knex.js';
import { createPaymentStore } from './repositories/paymentStore.js';
import { createPaymentExpirationWorker } from './services/paymentExpirationWorker.js';
import { createWebhookRetryWorker } from './services/webhookRetryWorker.js';
import { createSepayReconciliationWorker } from './services/sepayReconciliation.js';

const env = loadEnv();
const db = createDb();
const store = createPaymentStore(db, { defaultExpiryMinutes: env.PAYMENT_EXPIRY_MINUTES });
const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'payment' },
});

const app = createApp({
  db,
  store,
  paymentExpiryMinutes: env.PAYMENT_EXPIRY_MINUTES,
  webhookUrl: env.API_WEBHOOK_URL,
  webhookSecret: env.WEBHOOK_HMAC_SECRET,
  internalApiKeyHash: env.INTERNAL_API_KEY_HASH,
  publicBaseUrl: env.PUBLIC_PAYMENT_URL,
  allowedReturnOrigins: env.ALLOWED_RETURN_ORIGINS,
  paymentProvider: env.PAYMENT_PROVIDER,
  sepayConfig: {
    environment: env.SEPAY_ENV,
    bankCode: env.SEPAY_BANK_CODE,
    accountNumber: env.SEPAY_BANK_ACCOUNT_NUMBER,
    vaNumber: env.SEPAY_VA_NUMBER,
    prefix: env.SEPAY_PAYMENT_CODE_PREFIX,
    webhookSecret: env.SEPAY_WEBHOOK_SECRET,
  },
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
  logger,
});

const paymentExpirationWorker = createPaymentExpirationWorker({
  store,
  intervalMs: env.PAYMENT_EXPIRY_INTERVAL_MS,
  limit: env.PAYMENT_EXPIRY_BATCH_SIZE,
  expiryMinutes: env.PAYMENT_EXPIRY_MINUTES,
  logger,
});
const sepayReconciliationWorker = env.PAYMENT_PROVIDER === 'sepay' && env.SEPAY_RECONCILE_INTERVAL_MS > 0
  ? createSepayReconciliationWorker({
    store,
    config: {
      environment: env.SEPAY_ENV, bankAccountId: env.SEPAY_BANK_ACCOUNT_ID,
      bankCode: env.SEPAY_BANK_CODE, accountNumber: env.SEPAY_BANK_ACCOUNT_NUMBER,
      vaNumber: env.SEPAY_VA_NUMBER, prefix: env.SEPAY_PAYMENT_CODE_PREFIX, apiToken: env.SEPAY_API_TOKEN,
    },
    webhookUrl: env.API_WEBHOOK_URL,
    webhookSecret: env.WEBHOOK_HMAC_SECRET,
    intervalMs: env.SEPAY_RECONCILE_INTERVAL_MS,
    logger,
  }) : null;

if (env.WEBHOOK_HMAC_SECRET && env.WEBHOOK_RETRY_INTERVAL_MS > 0) {
  webhookRetryWorker.start();
}

if (env.PAYMENT_EXPIRY_INTERVAL_MS > 0) {
  paymentExpirationWorker.start();
}
sepayReconciliationWorker?.start();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, `Payment service running on http://localhost:${env.PORT}`);
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  logger.info({ signal }, 'Shutting down payment service');

  const forceTimer = setTimeout(() => {
    logger.error('Forced exit after shutdown timeout');
    process.exit(1);
  }, 10_000);
  forceTimer.unref?.();

  try {
    await Promise.all([
      webhookRetryWorker.stop(),
      paymentExpirationWorker.stop(),
      sepayReconciliationWorker?.stop(),
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeIdleConnections?.();
      }),
    ]);
    await db.destroy();
    clearTimeout(forceTimer);
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'Error during graceful shutdown');
    clearTimeout(forceTimer);
    process.exit(1);
  }
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
