import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { signAccessToken } from '../src/auth/tokens.js';
import { loadAuthConfig } from '../src/config/env.js';
import { createAuthenticate } from '../src/middlewares/authenticate.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { createUserModule } from '../src/users/router.js';
import { planAccessChange } from '../src/users/service.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const now = new Date('2026-12-25T10:00:00Z');
const row = (fields) => ({
  id: 7, email: 'staff@example.com', full_name: 'Staff', phone: null, role: 'staff', cinema_id: 1,
  cinema_name: 'Rạp 1', email_verified_at: now, locked_until: null, disabled_at: null, created_at: now, ...fields,
});

async function serve(t, store) {
  const app = express();
  app.use(express.json());
  app.use('/api', createUserModule(null, { store, authenticate: createAuthenticate({ config }), clock: () => now }).router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return async (method, path, { as, body } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (as) headers.authorization = `Bearer ${(await signAccessToken(as, { config })).accessToken}`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: await response.json().catch(() => null) };
  };
}

const customer = { id: 3, role: 'customer', cinema_id: null };
const admin = { id: 1, role: 'admin', cinema_id: null };

test('a signed-in user updates their own name and phone only', async (t) => {
  const calls = [];
  const request = await serve(t, {
    updateProfile: async (id, body) => { calls.push({ id, body }); return row({ id, role: 'customer', cinema_id: null, cinema_name: null, ...body }); },
  });
  const updated = await request('PATCH', '/users/me', { as: customer, body: { full_name: '  Lan  ', phone: '' } });
  assert.equal(updated.status, 200);
  assert.equal(updated.headers.get('cache-control'), 'no-store');
  assert.deepEqual(calls, [{ id: 3, body: { full_name: 'Lan', phone: null } }]);
  assert.equal(updated.body.full_name, 'Lan');
  assert.equal('password_hash' in updated.body, false);

  for (const body of [{}, { role: 'admin' }, { email: 'x@example.com' }, { phone: '12345' }, { full_name: '' }]) {
    assert.equal((await request('PATCH', '/users/me', { as: customer, body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await request('PATCH', '/users/me', { body: { full_name: 'Lan' } })).status, 401);
  assert.equal(calls.length, 1);
});

test('a disabled account cannot update its profile', async (t) => {
  const request = await serve(t, {
    updateProfile: async () => undefined,
    findUser: async () => row({ disabled_at: now }),
  });
  const response = await request('PATCH', '/users/me', { as: customer, body: { full_name: 'Lan' } });
  assert.equal(response.status, 403);
  assert.equal(response.body.code, 'ACCOUNT_DISABLED');
});

test('changing the password needs the current one and signs out every session', async (t) => {
  const passwordHash = await hashPassword('old-password');
  let saved;
  const request = await serve(t, {
    findPasswordHash: async () => ({ password_hash: passwordHash, disabled_at: null }),
    updatePassword: async (id, hash) => { saved = { id, hash }; return true; },
  });
  const wrong = await request('PUT', '/users/me/password', {
    as: customer, body: { current_password: 'not-it', new_password: 'new-password' },
  });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'INVALID_CURRENT_PASSWORD');
  assert.equal(saved, undefined);

  for (const body of [
    { current_password: 'old-password', new_password: 'short' },
    { current_password: 'old-password', new_password: 'old-password' },
    { new_password: 'new-password' },
  ]) {
    assert.equal((await request('PUT', '/users/me/password', { as: customer, body })).status, 400, JSON.stringify(body));
  }

  const changed = await request('PUT', '/users/me/password', {
    as: customer, body: { current_password: 'old-password', new_password: 'new-password' },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.sessions_revoked, true);
  assert.equal(saved.id, 3);
  assert.ok(await verifyPassword('new-password', saved.hash));
});

test('only admins reach user administration', async (t) => {
  let reached = false;
  const request = await serve(t, { list: async () => { reached = true; }, findUser: async () => { reached = true; } });
  for (const as of [undefined, customer, { id: 4, role: 'manager', cinema_id: 1 }, { id: 5, role: 'staff', cinema_id: 1 }]) {
    const expected = as ? 403 : 401;
    assert.equal((await request('GET', '/admin/users', { as })).status, expected);
    assert.equal((await request('GET', '/admin/users/7', { as })).status, expected);
    assert.equal((await request('PATCH', '/admin/users/7', { as, body: { disabled: true } })).status, expected);
  }
  assert.equal(reached, false);
});

test('admins list users with search, filters and pagination', async (t) => {
  let received;
  const request = await serve(t, {
    list: async (query, pagination) => {
      received = { query, pagination };
      return { data: [], pagination: { page: 2, limit: 5, offset: 5, total: 5, totalPages: 1 } };
    },
  });
  const response = await request('GET', '/admin/users?q=%20lan%20&role=staff&status=active&cinema_id=2&page=2&limit=5', { as: admin });
  assert.equal(response.status, 200);
  assert.deepEqual(received, {
    query: { q: 'lan', role: 'staff', status: 'active', cinema_id: 2, page: 2, limit: 5 },
    pagination: { page: 2, limit: 5, offset: 5 },
  });
  for (const query of ['role=owner', 'status=locked', 'limit=101', 'cinema_id=x', 'sort=email']) {
    assert.equal((await request('GET', `/admin/users?${query}`, { as: admin })).status, 400, query);
  }
});

test('admins read one user, and an unknown id is 404', async (t) => {
  const request = await serve(t, { findUser: async (id) => (id === 7 ? row({ locked_until: new Date(now.getTime() + 60_000) }) : undefined) });
  const found = await request('GET', '/admin/users/7', { as: admin });
  assert.equal(found.status, 200);
  assert.deepEqual(found.body, {
    id: 7, email: 'staff@example.com', full_name: 'Staff', phone: null, role: 'staff', cinema_id: 1,
    cinema_name: 'Rạp 1', email_verified: true, disabled: false, locked: true, created_at: now.toISOString(),
  });
  assert.equal((await request('GET', '/admin/users/8', { as: admin })).body.code, 'NOT_FOUND');
});

test('admins change access through the locked row, but never their own', async (t) => {
  const plans = [];
  const request = await serve(t, {
    updateAccess: async (id, decide) => {
      if (id !== 7) return undefined;
      const current = { id: 7, role: 'customer', cinema_id: null, disabled_at: null };
      const plan = await decide(current, { cinemaExists: async (cinemaId) => cinemaId === 2 });
      plans.push(plan);
      return row({ ...current, ...plan.changes, cinema_name: plan.changes.cinema_id ? 'Rạp 2' : null });
    },
  });
  const promoted = await request('PATCH', '/admin/users/7', { as: admin, body: { role: 'manager', cinema_id: 2 } });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.body.role, 'manager');
  assert.deepEqual(plans.at(-1), { changes: { role: 'manager', cinema_id: 2 }, revokeSessions: true });

  for (const [body, code] of [
    [{ role: 'staff' }, 'CINEMA_REQUIRED'],
    [{ role: 'staff', cinema_id: 9 }, 'CINEMA_NOT_FOUND'],
    [{ cinema_id: 2 }, 'CINEMA_NOT_ALLOWED'],
  ]) {
    const response = await request('PATCH', '/admin/users/7', { as: admin, body });
    assert.equal(response.status, 400, code);
    assert.equal(response.body.code, code);
  }
  for (const body of [{ role: 'customer' }, { disabled: true }]) {
    const response = await request('PATCH', '/admin/users/1', { as: admin, body });
    assert.equal(response.status, 409);
    assert.equal(response.body.code, 'CANNOT_CHANGE_OWN_ACCESS');
  }
  assert.equal((await request('PATCH', '/admin/users/1', { as: admin, body: { role: 'admin' } })).status, 404);
  assert.equal((await request('PATCH', '/admin/users/7', { as: admin, body: {} })).status, 400);
  assert.equal((await request('PATCH', '/admin/users/7', { as: admin, body: { role: 'owner' } })).status, 400);
});

test('planAccessChange writes only what changes and signs out when access shrinks', async () => {
  const cinemaExists = async () => true;
  const staff = { role: 'staff', cinema_id: 1, disabled_at: null };
  const plan = (current, body) => planAccessChange(current, body, { cinemaExists, now });

  assert.deepEqual(await plan(staff, { role: 'staff', cinema_id: 1 }), { changes: {}, revokeSessions: false });
  assert.deepEqual(await plan(staff, { cinema_id: 2 }), { changes: { cinema_id: 2 }, revokeSessions: true });
  // Leaving a cinema role clears the cinema, as the database requires.
  assert.deepEqual(await plan(staff, { role: 'customer' }), { changes: { role: 'customer', cinema_id: null }, revokeSessions: true });
  assert.deepEqual(await plan(staff, { disabled: true }), { changes: { disabled_at: now }, revokeSessions: true });
  assert.deepEqual(await plan({ ...staff, disabled_at: now }, { disabled: true }), { changes: {}, revokeSessions: false });
  assert.deepEqual(await plan({ ...staff, disabled_at: now }, { disabled: false }), { changes: { disabled_at: null }, revokeSessions: false });
});
