import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { requireServiceToken } from '../src/middlewares/serviceToken.js';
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
    assert.deepEqual(env.SERVICE_TOKEN_PUBLIC_KEYS, []);
    assert.equal(env.SERVICE_TOKEN_AUDIENCE, 'cinema-notification');
    assert.deepEqual(env.SERVICE_TOKEN_ISSUERS, ['cinema-api']);
  });

  test('reads escaped PEM line breaks and several keys and issuers', () => {
    const pem = (body) => `-----BEGIN PUBLIC KEY-----\\n${body}\\n-----END PUBLIC KEY-----`;
    const env = loadEnv({
      NOTIFICATION_API_KEY: 'first-key-1234567',
      SERVICE_TOKEN_PUBLIC_KEYS: `${pem('AAAA')},${pem('BBBB')}`,
      SERVICE_TOKEN_ISSUERS: 'cinema-api, cinema-payment',
    });
    assert.deepEqual(env.SERVICE_TOKEN_PUBLIC_KEYS, [
      '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----',
      '-----BEGIN PUBLIC KEY-----\nBBBB\n-----END PUBLIC KEY-----',
    ]);
    assert.deepEqual(env.SERVICE_TOKEN_ISSUERS, ['cinema-api', 'cinema-payment']);
  });

  test('rejects an empty issuer list', () => {
    assert.throws(
      () => loadEnv({ NOTIFICATION_API_KEY: 'first-key-1234567', SERVICE_TOKEN_ISSUERS: ' , ' }),
      /SERVICE_TOKEN_ISSUERS/,
    );
  });

  test('rejects a missing or short API key', () => {
    assert.throws(() => loadEnv({}), /NOTIFICATION_API_KEY/);
    assert.throws(() => loadEnv({ NOTIFICATION_API_KEY: 'short' }), /at least 16/);
  });
});

describe('requireServiceToken', () => {
  test('refuses to start without keys, without issuers or with a non-Ed25519 key', () => {
    const { publicKey: rsa } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const { publicKey: ed } = generateKeyPairSync('ed25519');
    const edPem = ed.export({ type: 'spki', format: 'pem' });

    assert.throws(() => requireServiceToken({ publicKeys: [], issuers: ['cinema-api'] }), /public key/);
    assert.throws(() => requireServiceToken({ publicKeys: [edPem], issuers: [] }), /issuer/);
    assert.throws(() => requireServiceToken({ publicKeys: ['not a key'], issuers: ['cinema-api'] }), /PEM/);
    assert.throws(
      () => requireServiceToken({ publicKeys: [rsa.export({ type: 'spki', format: 'pem' })], issuers: ['cinema-api'] }),
      /Ed25519 public key, got rsa/,
    );
    assert.equal(typeof requireServiceToken({ publicKeys: [edPem], issuers: ['cinema-api'] }), 'function');
  });
});
