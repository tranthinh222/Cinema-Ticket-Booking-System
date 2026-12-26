// Integration tests for sign-in and sessions: the real app, over HTTP, on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, skip, startAuthApi } from './support/auth-api.js';

test('each seeded role signs in, reads itself, refreshes and signs out', { skip }, async (t) => {
  const api = await startAuthApi(t);
  for (const [email, role, hasCinema] of [
    ['admin@cinema.local', 'admin', false],
    ['manager.saomai@cinema.local', 'manager', true],
    ['staff.saomai@cinema.local', 'staff', true],
    ['customer@cinema.local', 'customer', false],
  ]) {
    const login = await api.request('POST', '/api/auth/login', { body: { email, password: 'Cinema@123' } });
    assert.equal(login.status, 200, email);
    assert.equal(login.body.token_type, 'Bearer');
    assert.equal(login.body.expires_in, 900);
    assert.equal(login.body.user.role, role);
    assert.equal(login.body.user.cinema_id !== null, hasCinema, email);
    assert.equal(login.body.user.password_hash, undefined);
    assert.ok(login.cookie, 'a refresh cookie is set');

    const me = await api.request('GET', '/api/auth/me', { token: login.body.access_token });
    assert.equal(me.status, 200);
    assert.deepEqual(me.body, login.body.user);

    const refresh = await api.request('POST', '/api/auth/refresh', { cookie: login.cookie });
    assert.equal(refresh.status, 200);
    assert.notEqual(refresh.cookie, login.cookie);
    assert.equal(refresh.body.user.email, email);

    const logout = await api.request('POST', '/api/auth/logout', { cookie: refresh.cookie });
    assert.equal(logout.status, 204);
    assert.equal(await api.liveSessions(login.body.user.id), 0);
  }
});

test('sign-in validates the body', { skip }, async (t) => {
  const api = await startAuthApi(t);
  for (const body of [
    {},
    { email: 'customer@cinema.local' },
    { password: 'Cinema@123' },
    { email: 'not-an-email', password: 'Cinema@123' },
    { email: 'customer@cinema.local', password: '' },
    { email: 'customer@cinema.local', password: 'Cinema@123', role: 'admin' },
  ]) {
    expectError(await api.request('POST', '/api/auth/login', { body }), 400, 'VALIDATION_ERROR');
  }
  expectError(await api.request('POST', '/api/auth/login', { raw: '{"email":"x"' }), 400, 'INVALID_JSON');
});

test('a wrong password and an unknown email get the same 401', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const wrong = await api.request('POST', '/api/auth/login', { body: { email: 'customer@cinema.local', password: 'Wrong@123' } });
  const unknown = await api.request('POST', '/api/auth/login', { body: { email: 'nobody@cinema.local', password: 'Wrong@123' } });
  for (const response of [wrong, unknown]) {
    expectError(response, 401, 'INVALID_CREDENTIALS');
    assert.equal(response.cookie, undefined);
  }
  assert.deepEqual(wrong.body, unknown.body);
});

test('disabled and unverified accounts are refused with 403 after the right password', { skip }, async (t) => {
  const api = await startAuthApi(t);
  expectError(await api.request('POST', '/api/auth/login', {
    body: { email: 'customer.unverified@cinema.local', password: 'Cinema@123' },
  }), 403, 'EMAIL_NOT_VERIFIED');

  await api.db('users').where({ email: 'customer@cinema.local' }).update({ disabled_at: api.db.fn.now() });
  expectError(await api.request('POST', '/api/auth/login', {
    body: { email: 'customer@cinema.local', password: 'Cinema@123' },
  }), 403, 'ACCOUNT_DISABLED');
  // A wrong password still says nothing about the account state.
  expectError(await api.request('POST', '/api/auth/login', {
    body: { email: 'customer@cinema.local', password: 'Wrong@123' },
  }), 401, 'INVALID_CREDENTIALS');
});

test('five wrong passwords lock the account with 423 and Retry-After', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const attempt = (password) => api.request('POST', '/api/auth/login', { body: { email: 'customer@cinema.local', password } });
  for (let i = 1; i <= 4; i += 1) expectError(await attempt('Wrong@123'), 401, 'INVALID_CREDENTIALS');

  const locked = await attempt('Wrong@123');
  expectError(locked, 423, 'ACCOUNT_LOCKED');
  const retryAfter = Number(locked.headers.get('retry-after'));
  assert.ok(retryAfter > 14 * 60 && retryAfter <= 15 * 60, `Retry-After ${retryAfter}`);

  // Even the right password is refused during the lock.
  expectError(await attempt('Cinema@123'), 423, 'ACCOUNT_LOCKED');

  // Once the lock has passed, the right password works and resets the counter.
  await api.db('users').where({ email: 'customer@cinema.local' }).update({ locked_until: api.db.raw("now() - interval '1 second'") });
  assert.equal((await attempt('Cinema@123')).status, 200);
  const row = await api.db('users').where({ email: 'customer@cinema.local' }).first('failed_login_count');
  assert.equal(row.failed_login_count, 0);
});

test('/api/auth/me needs a valid token and a live, enabled account', { skip }, async (t) => {
  const api = await startAuthApi(t);
  expectError(await api.request('GET', '/api/auth/me'), 401, 'AUTH_REQUIRED');
  expectError(await api.request('GET', '/api/auth/me', { token: 'a.b.c' }), 401, 'INVALID_TOKEN');

  const { accessToken, user } = await api.signIn('customer@cinema.local');
  // The token is still valid, but the account is read fresh on every call.
  await api.db('users').where({ id: user.id }).update({ disabled_at: api.db.fn.now() });
  expectError(await api.request('GET', '/api/auth/me', { token: accessToken }), 403, 'ACCOUNT_DISABLED');

  await api.db('refresh_tokens').where({ user_id: user.id }).delete();
  await api.db('user_tokens').where({ user_id: user.id }).delete();
  await api.db('users').where({ id: user.id }).delete();
  expectError(await api.request('GET', '/api/auth/me', { token: accessToken }), 401, 'INVALID_TOKEN');
});

test('refresh refuses missing, unknown, reused and disabled sessions', { skip }, async (t) => {
  const api = await startAuthApi(t);
  expectError(await api.request('POST', '/api/auth/refresh'), 401, 'REFRESH_TOKEN_MISSING');
  expectError(await api.request('POST', '/api/auth/refresh', { cookie: 'x'.repeat(43) }), 401, 'INVALID_REFRESH_TOKEN');

  const { cookie, user } = await api.signIn('customer@cinema.local');
  expectError(await api.request('POST', '/api/auth/refresh', { cookie, headers: { origin: 'https://evil.example' } }),
    403, 'ORIGIN_NOT_ALLOWED');
  const rotated = await api.request('POST', '/api/auth/refresh', { cookie });
  assert.equal(rotated.status, 200, 'the refused cross-site call did not use the cookie up');
  expectError(await api.request('POST', '/api/auth/refresh', { cookie }), 401, 'REFRESH_TOKEN_REUSED');

  const again = await api.signIn('customer@cinema.local');
  await api.db('users').where({ id: user.id }).update({ disabled_at: api.db.fn.now() });
  expectError(await api.request('POST', '/api/auth/refresh', { cookie: again.cookie }), 403, 'ACCOUNT_DISABLED');
  assert.equal(await api.liveSessions(user.id), 0);
});

test('logout ends only its own session and always answers 204', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const laptop = await api.signIn('customer@cinema.local');
  const phone = await api.signIn('customer@cinema.local');
  expectError(await api.request('POST', '/api/auth/logout', { cookie: laptop.cookie, headers: { origin: 'https://evil.example' } }),
    403, 'ORIGIN_NOT_ALLOWED');
  assert.equal(await api.liveSessions(laptop.user.id), 2);

  assert.equal((await api.request('POST', '/api/auth/logout', { cookie: laptop.cookie })).status, 204);
  assert.equal(await api.liveSessions(laptop.user.id), 1);
  assert.equal((await api.request('POST', '/api/auth/refresh', { cookie: phone.cookie })).status, 200);

  for (const cookie of [undefined, laptop.cookie, 'garbage']) {
    const response = await api.request('POST', '/api/auth/logout', { cookie });
    assert.equal(response.status, 204);
    assert.match(response.headers.get('set-cookie'), /^refresh_token=;/, 'the cookie is cleared');
  }
});
