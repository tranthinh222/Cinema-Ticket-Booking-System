// Integration tests for user administration: the real app, over HTTP, on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, skip, startAuthApi } from './support/auth-api.js';

async function setup(t) {
  const api = await startAuthApi(t);
  const { accessToken: admin, user } = await api.signIn('admin@cinema.local');
  const cinemas = Object.fromEntries((await api.db('cinemas').select('slug', 'id')).map(({ slug, id }) => [slug, id]));
  return { api, admin, adminId: user.id, saoMai: cinemas['cinema-demo-sao-mai'], haiAu: cinemas['cinema-demo-hai-au'] };
}

test('only admins reach the user administration endpoints', { skip }, async (t) => {
  const { api } = await setup(t);
  const customerId = await api.userId('customer@cinema.local');
  const routes = [['GET', '/api/admin/users'], ['GET', `/api/admin/users/${customerId}`], ['PATCH', `/api/admin/users/${customerId}`]];
  for (const [method, path] of routes) {
    const body = method === 'PATCH' ? { role: 'admin' } : undefined;
    expectError(await api.request(method, path, { body }), 401, 'AUTH_REQUIRED');
    for (const email of ['customer@cinema.local', 'staff.saomai@cinema.local', 'manager.saomai@cinema.local']) {
      const { accessToken } = await api.signIn(email);
      expectError(await api.request(method, path, { token: accessToken, body }), 403, 'FORBIDDEN');
    }
  }
  assert.equal((await api.db('users').where({ id: customerId }).first()).role, 'customer');
});

test('admins list users with search, filters and pagination', { skip }, async (t) => {
  const { api, admin, saoMai } = await setup(t);
  const list = async (query = '') => {
    const response = await api.request('GET', `/api/admin/users${query}`, { token: admin });
    assert.equal(response.status, 200, `${query}: ${JSON.stringify(response.body)}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.body;
  };

  const all = await list();
  assert.equal(all.pagination.total, 5);
  assert.ok(all.data.every((user) => user.password_hash === undefined && 'locked' in user && 'disabled' in user));

  assert.deepEqual((await list('?q=SAOMAI')).data.map((user) => user.email).sort(),
    ['manager.saomai@cinema.local', 'staff.saomai@cinema.local']);
  assert.equal((await list('?q=Kh%C3%A1ch')).pagination.total, 2, 'matches the full name too');
  assert.equal((await list('?q=%25')).pagination.total, 0, 'a % is searched literally');
  assert.deepEqual((await list('?role=staff')).data.map((user) => user.email), ['staff.saomai@cinema.local']);
  assert.equal((await list(`?cinema_id=${saoMai}`)).pagination.total, 2);

  await api.db('users').where({ email: 'customer@cinema.local' }).update({ disabled_at: api.db.fn.now() });
  assert.deepEqual((await list('?status=disabled')).data.map((user) => user.email), ['customer@cinema.local']);
  assert.equal((await list('?status=active&role=customer')).pagination.total, 1);

  const page = await list('?limit=2&page=2');
  assert.equal(page.data.length, 2);
  assert.deepEqual(page.pagination, { page: 2, limit: 2, offset: 2, total: 5, totalPages: 3 });
});

test('the user list validates its query', { skip }, async (t) => {
  const { api, admin } = await setup(t);
  for (const query of ['?role=owner', '?status=locked', '?cinema_id=abc', '?cinema_id=0', '?limit=101', '?page=0', '?q=', '?sort=email']) {
    expectError(await api.request('GET', `/api/admin/users${query}`, { token: admin }), 400, 'VALIDATION_ERROR');
  }
});

test('admins read one user; unknown and malformed ids are refused', { skip }, async (t) => {
  const { api, admin, saoMai } = await setup(t);
  const staffId = await api.userId('staff.saomai@cinema.local');
  const response = await api.request('GET', `/api/admin/users/${staffId}`, { token: admin });
  assert.equal(response.status, 200);
  assert.equal(response.body.email, 'staff.saomai@cinema.local');
  assert.equal(response.body.cinema_id, saoMai);
  assert.equal(response.body.cinema_name, 'Rạp mẫu Sao Mai');
  assert.equal(response.body.disabled, false);

  expectError(await api.request('GET', '/api/admin/users/999999', { token: admin }), 404, 'NOT_FOUND');
  expectError(await api.request('PATCH', '/api/admin/users/999999', { token: admin, body: { disabled: true } }), 404, 'NOT_FOUND');
  for (const id of ['abc', '0', '-1', '99999999999']) {
    expectError(await api.request('GET', `/api/admin/users/${id}`, { token: admin }), 400, 'VALIDATION_ERROR');
  }
});

test('promoting a customer to staff assigns a cinema and ends their sessions', { skip }, async (t) => {
  const { api, admin, saoMai, haiAu } = await setup(t);
  const customer = await api.signIn('customer@cinema.local');
  const path = `/api/admin/users/${customer.user.id}`;

  const promoted = await api.request('PATCH', path, { token: admin, body: { role: 'staff', cinema_id: saoMai } });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.body.role, 'staff');
  assert.equal(promoted.body.cinema_id, saoMai);
  assert.equal(await api.liveSessions(customer.user.id), 0, 'the old token carried the old role');

  // The next sign-in carries the new role and cinema.
  const staff = await api.signIn('customer@cinema.local');
  assert.equal(staff.user.role, 'staff');

  const moved = await api.request('PATCH', path, { token: admin, body: { cinema_id: haiAu } });
  assert.equal(moved.body.cinema_id, haiAu);
  assert.equal(moved.body.cinema_name, 'Rạp mẫu Hải Âu');

  // Back to customer: the cinema is cleared by itself.
  const demoted = await api.request('PATCH', path, { token: admin, body: { role: 'customer' } });
  assert.equal(demoted.body.role, 'customer');
  assert.equal(demoted.body.cinema_id, null);
});

test('access changes validate the cinema rules', { skip }, async (t) => {
  const { api, admin, saoMai } = await setup(t);
  const customerId = await api.userId('customer@cinema.local');
  const path = `/api/admin/users/${customerId}`;
  expectError(await api.request('PATCH', path, { token: admin, body: { role: 'manager' } }), 400, 'CINEMA_REQUIRED');
  expectError(await api.request('PATCH', path, { token: admin, body: { role: 'staff', cinema_id: 999999 } }), 400, 'CINEMA_NOT_FOUND');
  expectError(await api.request('PATCH', path, { token: admin, body: { cinema_id: saoMai } }), 400, 'CINEMA_NOT_ALLOWED');
  for (const body of [{}, { role: 'owner' }, { disabled: 'yes' }, { cinema_id: 'one' }, { email: 'x@example.com' }]) {
    expectError(await api.request('PATCH', path, { token: admin, body }), 400, 'VALIDATION_ERROR');
  }
  const row = await api.db('users').where({ id: customerId }).first();
  assert.equal(row.role, 'customer');
  assert.equal(row.cinema_id, null);
});

test('disabling an account blocks it at once and enabling restores sign-in', { skip }, async (t) => {
  const { api, admin } = await setup(t);
  const customer = await api.signIn('customer@cinema.local');
  const path = `/api/admin/users/${customer.user.id}`;

  const disabled = await api.request('PATCH', path, { token: admin, body: { disabled: true } });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.body.disabled, true);
  assert.equal(await api.liveSessions(customer.user.id), 0);
  expectError(await api.request('GET', '/api/auth/me', { token: customer.accessToken }), 403, 'ACCOUNT_DISABLED');
  expectError(await api.request('POST', '/api/auth/login', {
    body: { email: 'customer@cinema.local', password: 'Cinema@123' },
  }), 403, 'ACCOUNT_DISABLED');

  const enabled = await api.request('PATCH', path, { token: admin, body: { disabled: false } });
  assert.equal(enabled.body.disabled, false);
  await api.signIn('customer@cinema.local');
});

test('an admin cannot demote or disable themselves (409)', { skip }, async (t) => {
  const { api, admin, adminId } = await setup(t);
  const path = `/api/admin/users/${adminId}`;
  for (const body of [{ role: 'customer' }, { disabled: true }, { role: 'manager', cinema_id: 1 }]) {
    expectError(await api.request('PATCH', path, { token: admin, body }), 409, 'CANNOT_CHANGE_OWN_ACCESS');
  }
  const row = await api.db('users').where({ id: adminId }).first();
  assert.equal(row.role, 'admin');
  assert.equal(row.disabled_at, null);
  // Changes that keep the admin's access are allowed.
  assert.equal((await api.request('PATCH', path, { token: admin, body: { role: 'admin' } })).status, 200);
});
