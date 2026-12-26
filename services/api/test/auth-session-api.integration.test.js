// Integration tests for sign-in and sessions: the real app, over HTTP, on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skip, startAuthApi } from './support/auth-api.js';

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
