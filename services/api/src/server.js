import 'dotenv/config';
import { getAuthConfig, getBookingExpiryConfig, getHttpConfig, getNotificationConfig } from './config/env.js';

// Validate the environment before serving any request (spec 3.5).
getAuthConfig();
getNotificationConfig();
getHttpConfig();
const bookingExpiryConfig = getBookingExpiryConfig();

const [{ default: app }, { default: db }, { createBookingExpirationStore }, { createBookingExpirationWorker }] =
  await Promise.all([
    import('./app.js'),
    import('./db/knex.js'),
    import('./bookings/expiration.js'),
    import('./bookings/expirationWorker.js'),
  ]);
const PORT = process.env.PORT || 3000;

const bookingExpirationWorker = createBookingExpirationWorker({
  store: createBookingExpirationStore(db, { seatEvents: app.locals.seatEventHub }),
  intervalMs: bookingExpiryConfig.intervalMs,
  limit: bookingExpiryConfig.batchSize,
});

if (bookingExpiryConfig.intervalMs > 0) {
  bookingExpirationWorker.start();
}

const server = app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`Shutting down API service (${signal})`);

  const forceTimer = setTimeout(() => {
    console.error('Forced API exit after shutdown timeout');
    process.exit(1);
  }, 10_000);
  forceTimer.unref?.();

  try {
    app.locals.seatEventHub?.closeAll();
    await Promise.all([
      bookingExpirationWorker.stop(),
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        server.closeIdleConnections?.();
      }),
    ]);
    await db.destroy();
    clearTimeout(forceTimer);
    process.exit(0);
  } catch (error) {
    console.error('Error during API graceful shutdown:', error);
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
