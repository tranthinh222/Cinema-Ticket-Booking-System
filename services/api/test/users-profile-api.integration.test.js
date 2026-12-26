// Integration tests for the signed-in user's profile and password: the real app, over HTTP, on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, skip, startAuthApi } from './support/auth-api.js';

test('a customer updates their name and phone, and /me shows it', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const { accessToken, user } = await api.signIn('customer@cinema.local');

  const updated = await api.request('PATCH', '/api/users/me', {
    token: accessToken, body: { full_name: '  Lan Anh  ', phone: '0912345678' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.headers.get('cache-control'), 'no-store');
  assert.equal(updated.body.full_name, 'Lan Anh');
  assert.equal(updated.body.phone, '0912345678');
  assert.equal(updated.body.email, user.email, 'the email is unchanged');
  assert.equal(updated.body.role, 'customer');

  const me = await api.request('GET', '/api/auth/me', { token: accessToken });
  assert.equal(me.body.full_name, 'Lan Anh');

  // An empty string or null removes the phone; one field alone is enough.
  for (const phone of ['', null]) {
    const cleared = await api.request('PATCH', '/api/users/me', { token: accessToken, body: { phone } });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.phone, null);
  }
  const row = await api.db('users').where({ id: user.id }).first();
  assert.equal(row.phone, null);
  assert.equal(row.full_name, 'Lan Anh');
});

test('staff edit their own profile and keep their cinema', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const staff = await api.signIn('staff.saomai@cinema.local');
  const updated = await api.request('PATCH', '/api/users/me', { token: staff.accessToken, body: { full_name: 'Nhân viên Sao Mai' } });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.id, staff.user.id);
  assert.equal(updated.body.cinema_id, staff.user.cinema_id, 'the cinema is kept');
  const customer = await api.db('users').where({ email: 'customer@cinema.local' }).first();
  assert.equal(customer.full_name, 'Khách hàng mẫu', 'nobody else changed');
});

test('profile updates refuse empty, invalid and protected fields with 400', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const { accessToken, user } = await api.signIn('customer@cinema.local');
  for (const body of [
    {},
    { full_name: '' },
    { full_name: 'x'.repeat(101) },
    { phone: '12345' },
    { phone: '0912 345 678' },
    { email: 'new@example.com' },
    { role: 'admin' },
    { cinema_id: 1 },
    { full_name: 'Lan Anh', role: 'admin' },
  ]) {
    expectError(await api.request('PATCH', '/api/users/me', { token: accessToken, body }), 400, 'VALIDATION_ERROR');
  }
  expectError(await api.request('PATCH', '/api/users/me', { token: accessToken, raw: '{' }), 400, 'INVALID_JSON');
  const row = await api.db('users').where({ id: user.id }).first();
  assert.equal(row.role, 'customer');
  assert.equal(row.full_name, 'Khách hàng mẫu');
});

test('profile updates need a valid token and an enabled account', { skip }, async (t) => {
  const api = await startAuthApi(t);
  expectError(await api.request('PATCH', '/api/users/me', { body: { full_name: 'X' } }), 401, 'AUTH_REQUIRED');
  expectError(await api.request('PATCH', '/api/users/me', { token: 'a.b.c', body: { full_name: 'X' } }), 401, 'INVALID_TOKEN');

  const { accessToken, user } = await api.signIn('customer@cinema.local');
  await api.db('users').where({ id: user.id }).update({ disabled_at: api.db.fn.now() });
  expectError(await api.request('PATCH', '/api/users/me', { token: accessToken, body: { full_name: 'X' } }), 403, 'ACCOUNT_DISABLED');
  assert.equal((await api.db('users').where({ id: user.id }).first()).full_name, 'Khách hàng mẫu');
});
