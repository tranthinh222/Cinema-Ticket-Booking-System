import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import express from 'express';
import { createApp } from '../src/app.js';
import { createAuthModule } from '../src/auth/router.js';
import { signAccessToken, verifyAccessToken } from '../src/auth/tokens.js';
import { loadAuthConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const passwordHash = await bcrypt.hash('Cinema@123', 4);
const admin = {
  id: 1, email: 'admin@cinema.local', password_hash: passwordHash, full_name: 'Quản trị viên mẫu', phone: null,
  role: 'admin', cinema_id: null, email_verified_at: new Date(), locked_until: null, disabled_at: null,
};

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

async function loginServer(t) {
  const store = {
    findUserByEmail: async (email) => (email === admin.email ? admin : undefined),
    recordFailedLogin: async () => null,
    resetFailedLogins: async () => {},
    insertRefreshToken: async () => {},
  };
  const fixture = express();
  fixture.use(express.json());
  fixture.use('/api/auth', createAuthModule(null, { store, tokenOptions: { config } }).router);
  fixture.use(errorHandler);
  const request = await serve(fixture, t);
  return (body) => request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('POST /api/auth/login returns a token that is never cached', async (t) => {
  const login = await loginServer(t);
  const response = await login({ email: 'ADMIN@cinema.local', password: 'Cinema@123' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('set-cookie'), /^refresh_token=[\w-]{43}; Max-Age=604800; Path=\/api\/auth; Expires=.+; HttpOnly; Secure; SameSite=Strict$/);
  const body = await response.json();
  assert.equal(body.token_type, 'Bearer');
  assert.equal(body.expires_in, 900);
  assert.equal(body.user.email, 'admin@cinema.local');
  assert.deepEqual(await verifyAccessToken(body.access_token, { config }), { id: 1, role: 'admin', cinema_id: null });
  assert.doesNotMatch(JSON.stringify(body), /password_hash|locked_until/);
});

test('POST /api/auth/login rejects wrong credentials with 401', async (t) => {
  const login = await loginServer(t);
  for (const body of [{ email: 'admin@cinema.local', password: 'wrong' }, { email: 'x@cinema.local', password: 'Cinema@123' }]) {
    const response = await login(body);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' });
  }
});

test('POST /api/auth/login validates the body', async (t) => {
  const login = await loginServer(t);
  for (const body of [{}, { email: 'admin@cinema.local' }, { email: 'bad', password: 'x' },
    { email: 'admin@cinema.local', password: 'Cinema@123', role: 'admin' }]) {
    const response = await login(body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'VALIDATION_ERROR');
  }
  const malformed = await login('{"email":');
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).code, 'INVALID_JSON');
});

test('the app documents the login endpoint', async (t) => {
  const request = await serve(createApp(), t);
  const document = await (await request('/openapi.json')).json();
  const login = document.paths['/api/auth/login'].post;
  assert.deepEqual(Object.keys(login.responses).sort(), ['200', '400', '401', '403', '423']);
  assert.ok(document.components.schemas.LoginResponse);
});

test('GET /api/auth/me returns the signed-in user from the database', async (t) => {
  const rows = new Map([[1, admin], [2, { ...admin, id: 2, email: 'gone@cinema.local', disabled_at: new Date() }]]);
  const store = { findUserById: async (id) => rows.get(id) };
  const fixture = express();
  fixture.use('/api/auth', createAuthModule(null, { store, tokenOptions: { config } }).router);
  fixture.use(errorHandler);
  const request = await serve(fixture, t);
  const me = async (id) => {
    const { accessToken } = await signAccessToken({ id, role: 'admin' }, { config });
    return request('/api/auth/me', { headers: { authorization: `Bearer ${accessToken}` } });
  };

  const response = await me(1);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    id: 1, email: 'admin@cinema.local', full_name: 'Quản trị viên mẫu', phone: null,
    role: 'admin', cinema_id: null, email_verified: true,
  });

  const disabled = await me(2);
  assert.equal(disabled.status, 403);
  assert.equal((await disabled.json()).code, 'ACCOUNT_DISABLED');

  const deleted = await me(3);
  assert.equal(deleted.status, 401);
  assert.equal((await deleted.json()).code, 'INVALID_TOKEN');

  const anonymous = await request('/api/auth/me');
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).code, 'AUTH_REQUIRED');
});

test('the app documents /api/auth/me with the bearer scheme', async (t) => {
  const request = await serve(createApp(), t);
  const document = await (await request('/openapi.json')).json();
  assert.deepEqual(document.paths['/api/auth/me'].get.security, [{ bearerAuth: [] }]);
  assert.deepEqual(document.components.securitySchemes.bearerAuth.scheme, 'bearer');
});
