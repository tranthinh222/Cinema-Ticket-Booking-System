import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAuthConfig, loadHttpConfig } from '../src/config/env.js';

const secret = 'a'.repeat(32);

test('auth config requires a JWT secret of at least 32 bytes', () => {
  assert.throws(() => loadAuthConfig({}), /JWT_ACCESS_SECRET is required/);
  assert.throws(() => loadAuthConfig({ JWT_ACCESS_SECRET: 'a'.repeat(31) }), /at least 32 bytes/);
  // Multi-byte characters count by bytes, not by characters.
  assert.ok(loadAuthConfig({ JWT_ACCESS_SECRET: 'ă'.repeat(16) }));
});

test('auth config applies issuer and audience defaults', () => {
  const config = loadAuthConfig({ JWT_ACCESS_SECRET: secret });
  assert.equal(config.issuer, 'cinema-api');
  assert.equal(config.audience, 'cinema-client');
  assert.deepEqual(config.accessSecret, new TextEncoder().encode(secret));
  assert.ok(Object.isFrozen(config));
});

test('auth config accepts custom issuer and audience', () => {
  const config = loadAuthConfig({ JWT_ACCESS_SECRET: secret, JWT_ISSUER: 'issuer', JWT_AUDIENCE: 'audience' });
  assert.equal(config.issuer, 'issuer');
  assert.equal(config.audience, 'audience');
  assert.throws(() => loadAuthConfig({ JWT_ACCESS_SECRET: secret, JWT_ISSUER: '  ' }), /JWT_ISSUER/);
});

test('auth config errors never echo the secret', () => {
  assert.throws(
    () => loadAuthConfig({ JWT_ACCESS_SECRET: 'short-secret-value' }),
    (error) => !error.message.includes('short-secret-value'),
  );
});

test('allowed origins default to the client origin and are normalized', () => {
  assert.deepEqual(loadHttpConfig({}).allowedOrigins, ['http://localhost:5173']);
  assert.deepEqual(loadHttpConfig({ CLIENT_ORIGIN: 'https://cinema.example/app/' }).allowedOrigins, ['https://cinema.example']);
  assert.deepEqual(
    loadHttpConfig({ CORS_ORIGINS: 'https://a.example, https://b.example:8443/,https://a.example' }).allowedOrigins,
    ['https://a.example', 'https://b.example:8443'],
  );
});

test('allowed origins refuse wildcards and other schemes', () => {
  for (const CORS_ORIGINS of ['*', 'javascript:alert(1)', 'cinema.example']) {
    assert.throws(() => loadHttpConfig({ CORS_ORIGINS }), /CORS_ORIGINS/, CORS_ORIGINS);
  }
});
