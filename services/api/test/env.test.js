import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAuthConfig } from '../src/config/env.js';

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
