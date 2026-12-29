import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createAuthModule } from '../src/auth/router.js';
import { verifyGoogleIdToken } from '../src/auth/google.js';
import { verifyAccessToken } from '../src/auth/tokens.js';
import { loadAuthConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const clientId = '123456-test.apps.googleusercontent.com';
const accessConfig = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const { privateKey, publicKey } = await generateKeyPair('RS256');
const { privateKey: wrongKey } = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' }] });

function credential(overrides = {}) {
  const { audience = clientId, expiry = '5m', signingKey = privateKey, ...claims } = overrides;
  return new SignJWT({
    sub: 'google-user-1', email: 'customer@example.com', email_verified: true,
    name: 'Khách Google', ...claims,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer('https://accounts.google.com').setAudience(audience)
    .setIssuedAt().setExpirationTime(expiry).sign(signingKey);
}

async function serve(t, store) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthModule(null, {
    store, tokenOptions: { config: accessConfig }, googleClientId: clientId,
    verifyGoogleToken: (token, audience) => verifyGoogleIdToken(token, audience, keys),
  }).router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (token) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/google`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credential: token }),
  });
}

test('valid Google ID token signs in a customer with the normal access token and refresh cookie', async (t) => {
  const seen = [];
  const post = await serve(t, {
    findOrCreateGoogleCustomer: async (identity) => {
      seen.push(identity);
      return { user: {
        id: 42, email: identity.email, full_name: identity.fullName,
        role: 'customer', cinema_id: null, email_verified_at: new Date(), disabled_at: null,
      } };
    },
    insertRefreshToken: async (session) => seen.push(session),
  });
  const response = await post(await credential());
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /^refresh_token=[\w-]{43}; Max-Age=604800; Path=\/api\/auth;/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(await verifyAccessToken(body.access_token, { config: accessConfig }),
    { id: 42, role: 'customer', cinema_id: null });
  assert.equal(body.user.email, 'customer@example.com');
  assert.deepEqual(seen[0], {
    sub: 'google-user-1', email: 'customer@example.com', fullName: 'Khách Google', allowEmailLink: false,
  });
  assert.equal(seen[1].userId, 42);
});

test('invalid, expired and wrong-audience Google tokens return 401 without creating a session', async (t) => {
  let calls = 0;
  const post = await serve(t, {
    findOrCreateGoogleCustomer: async () => { calls++; return { user: {} }; },
    insertRefreshToken: async () => { calls++; },
  });
  for (const token of ['invalid-token', await credential({ signingKey: wrongKey }),
    await credential({ expiry: Math.floor(Date.now() / 1000) - 60 }), await credential({ audience: 'other-client' }),
    await credential({ email_verified: false })]) {
    const response = await post(token);
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, 'INVALID_GOOGLE_TOKEN');
  }
  assert.equal(calls, 0);
});
