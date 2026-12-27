import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { createAuthModule } from '../src/auth/router.js';
import { verifyAccessToken } from '../src/auth/tokens.js';
import { hashToken } from '../src/auth/verification.js';
import { loadAuthConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const origin = 'http://localhost:5173';
const user = { id: 3, email: 'c@example.com', full_name: 'C', phone: null, role: 'customer', cinema_id: null, email_verified_at: new Date() };
const token = 'a'.repeat(43);

async function serve(t, store) {
  const app = express();
  app.use('/api/auth', createAuthModule(null, { store, tokenOptions: { config }, allowedOrigins: [origin] }).router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (path, { cookie, from = origin } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST',
    headers: { ...(from && { origin: from }), ...(cookie && { cookie: `refresh_token=${cookie}` }) },
  });
}

const cookieValue = (response) => /^refresh_token=([^;]*)/.exec(response.headers.get('set-cookie'))?.[1];
const cleared = (response) => /^refresh_token=; Path=\/api\/auth; Expires=Thu, 01 Jan 1970/.test(response.headers.get('set-cookie'));

test('refresh rotates the cookie and returns a fresh access token', async (t) => {
  const calls = [];
  const request = await serve(t, {
    rotateRefreshToken: async (hash, next) => { calls.push({ hash, next }); return { status: 'rotated', user }; },
  });
  const response = await request('/refresh', { cookie: token });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.user.id, 3);
  assert.equal((await verifyAccessToken(body.access_token, { config })).role, 'customer');
  const next = cookieValue(response);
  assert.match(next, /^[\w-]{43}$/);
  assert.notEqual(next, token);
  assert.equal(calls[0].hash, hashToken(token));
  assert.equal(calls[0].next.tokenHash, hashToken(next));
});

test('refresh refuses reused, unknown, malformed, missing and disabled sessions', async (t) => {
  const outcomes = { [hashToken('r'.repeat(43))]: 'reused', [hashToken('d'.repeat(43))]: 'disabled' };
  const request = await serve(t, { rotateRefreshToken: async (hash) => ({ status: outcomes[hash] ?? 'invalid' }) });
  for (const [cookie, status, code] of [
    ['r'.repeat(43), 401, 'REFRESH_TOKEN_REUSED'],
    ['d'.repeat(43), 403, 'ACCOUNT_DISABLED'],
    [token, 401, 'INVALID_REFRESH_TOKEN'],
    ['not-a-token', 401, 'INVALID_REFRESH_TOKEN'],
    [undefined, 401, 'REFRESH_TOKEN_MISSING'],
  ]) {
    const response = await request('/refresh', { cookie });
    assert.equal(response.status, status, code);
    assert.equal((await response.json()).code, code);
    assert.ok(cleared(response), code);
  }
});

test('refresh and logout refuse other or missing origins before touching the session', async (t) => {
  let touched = false;
  const request = await serve(t, {
    rotateRefreshToken: async () => { touched = true; return { status: 'rotated', user }; },
    revokeSession: async () => { touched = true; },
  });
  for (const path of ['/refresh', '/logout']) {
    for (const from of ['https://evil.example', null]) {
      const response = await request(path, { cookie: token, from });
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, 'ORIGIN_NOT_ALLOWED');
      assert.equal(response.headers.get('set-cookie'), null);
    }
  }
  assert.equal(touched, false);
});

test('logout revokes the session by hash and always clears the cookie', async (t) => {
  const revoked = [];
  const request = await serve(t, { revokeSession: async (hash) => { revoked.push(hash); } });
  const response = await request('/logout', { cookie: token });
  assert.equal(response.status, 204);
  assert.ok(cleared(response));
  assert.deepEqual(revoked, [hashToken(token)]);

  for (const cookie of [undefined, 'garbage']) {
    const anonymous = await request('/logout', { cookie });
    assert.equal(anonymous.status, 204);
    assert.ok(cleared(anonymous));
  }
  assert.equal(revoked.length, 1);
});
