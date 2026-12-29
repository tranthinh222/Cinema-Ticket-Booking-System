import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

// The default app reads the signing key from the environment.
process.env.JWT_ACCESS_SECRET ??= 'admin-writes-test-secret-'.padEnd(40, 'x');

const { default: app } = await import('../src/app.js');
const { signAccessToken } = await import('../src/auth/tokens.js');
const { cinemaWrites } = await import('../src/cinema/router.js');
const { catalogs } = await import('../src/catalog/schemas.js');

const writes = [
  ...cinemaWrites.map(({ method, path }) => [method.toUpperCase(), `/api${path.replace(/:\w+/g, '1')}`]),
  ...catalogs.flatMap(({ path }) => [['POST', `/api${path}`], ['PATCH', `/api${path}/1`], ['DELETE', `/api${path}/1`]]),
  ...['movies', 'genres'].flatMap((resource) => [['POST', `/api/${resource}`], ['PATCH', `/api/${resource}/1`], ['DELETE', `/api/${resource}/1`]]),
];

async function serve(t) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (method, path, token) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: method === 'DELETE' ? undefined : '{}',
  });
}

test('admin writes require a signed-in user', async (t) => {
  const request = await serve(t);
  for (const [method, path] of writes) {
    const response = await request(method, path);
    assert.equal(response.status, 401, `${method} ${path}`);
    assert.equal((await response.json()).code, 'AUTH_REQUIRED');
  }
});

test('admin writes are forbidden to every role but admin', async (t) => {
  const request = await serve(t);
  for (const role of ['customer', 'staff', 'manager']) {
    const { accessToken } = await signAccessToken({ id: 9, role, cinema_id: role === 'customer' ? null : 1 });
    for (const [method, path] of writes) {
      const response = await request(method, path, accessToken);
      assert.equal(response.status, 403, `${role} ${method} ${path}`);
      assert.equal((await response.json()).code, 'FORBIDDEN');
    }
  }
});

test('an admin token passes the guards and reaches validation', async (t) => {
  const request = await serve(t);
  const { accessToken } = await signAccessToken({ id: 1, role: 'admin' });
  // The empty body fails validation before any database access: 400, not 401/403.
  for (const [method, path] of writes.filter(([method]) => method === 'POST')) {
    assert.equal((await request(method, path, accessToken)).status, 400, path);
  }
});

test('protected operations are marked with the bearer scheme in OpenAPI', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const document = await (await fetch(`http://127.0.0.1:${server.address().port}/openapi.json`)).json();
  const protectedReads = new Set([
    '/api/auth/me',
    '/api/admin/bookings',
    '/api/admin/bookings/{id}',
    '/api/admin/users',
    '/api/admin/users/{id}',
    '/api/bookings/mine',
    '/api/showtimes/{id}/attendees',
  ]);
  const publicGuestWrites = new Set(['/api/showtimes/{id}/holds', '/api/holds/{id}', '/api/guest-bookings/{code}/cancel', '/api/assistant/chat']);
  for (const [path, operations] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      const protectedWrite = method !== 'get'
        && !path.startsWith('/api/auth/')
        && !path.startsWith('/api/webhooks/')
        && !publicGuestWrites.has(path);
      const protectedRead = method === 'get' && protectedReads.has(path);
      const sessionRoute = ['/api/auth/refresh', '/api/auth/logout'].includes(path);
      assert.equal(Boolean(operation.security), protectedWrite || protectedRead || sessionRoute, `${method} ${path}`);
    }
  }
});
