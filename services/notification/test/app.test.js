import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { startServer } from './helpers.js';

describe('health check', () => {
  let server;
  before(async () => {
    server = await startServer(createApp());
  });
  after(() => server.close());

  test('GET /health returns ok', async () => {
    const res = await server.request('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  test('unknown routes return 404 JSON', async () => {
    const res = await server.request('/nope');
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, 'NOT_FOUND');
  });

  test('GET /health returns 503 when the database is unreachable', async () => {
    const db = { raw: async () => { throw new Error('connection refused'); } };
    const failing = await startServer(createApp({ db }));
    try {
      const res = await failing.request('/health');
      assert.equal(res.status, 503);
    } finally {
      await failing.close();
    }
  });
});

describe('loadEnv', () => {
  test('applies defaults and splits API keys', () => {
    const env = loadEnv({ NOTIFICATION_API_KEY: 'first-key-1234567, second-key-7654321' });
    assert.equal(env.PORT, 3002);
    assert.equal(env.SMTP_SECURE, false);
    assert.deepEqual(env.NOTIFICATION_API_KEY, ['first-key-1234567', 'second-key-7654321']);
  });

  test('rejects a missing or short API key', () => {
    assert.throws(() => loadEnv({}), /NOTIFICATION_API_KEY/);
    assert.throws(() => loadEnv({ NOTIFICATION_API_KEY: 'short' }), /at least 16/);
  });
});
