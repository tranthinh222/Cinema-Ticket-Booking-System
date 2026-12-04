import 'dotenv/config';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/knex.js';

const env = loadEnv();
const db = createDb();
const app = createApp({ db });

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
