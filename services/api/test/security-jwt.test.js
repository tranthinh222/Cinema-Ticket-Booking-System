// Security test, spec 3.1 (JWT): every route documented with the bearer scheme must refuse
// a forged, expired or edited access token with 401, before any business logic runs.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

// The app reads the signing key from the environment.
process.env.JWT_ACCESS_SECRET ??= 'security-jwt-test-secret-'.padEnd(40, 'x');

const { adminWriteAccess, createApp } = await import('../src/app.js');
const { signAccessToken } = await import('../src/auth/tokens.js');
const { forgedAdminTokens } = await import('./support/forged-tokens.js');

// Any database use fails at once: a refused token must never get that far.
const reached = [];
const database = new Proxy(() => {}, {
  apply() { reached.push('query'); throw new Error('database reached'); },
  get(target, key) {
    if (key === 'then') return undefined;
    reached.push(String(key));
    throw new Error('database reached');
  },
});

async function serve(t) {
  const app = createApp({
    database,
    cinemaWriteAccess: adminWriteAccess,
    catalogWriteAccess: adminWriteAccess,
    movieWriteAccess: adminWriteAccess,
    logLevel: 'silent',
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const document = await (await fetch(`${base}/openapi.json`)).json();
  const routes = Object.entries(document.paths).flatMap(([path, operations]) => Object.entries(operations)
    .filter(([, operation]) => operation.security?.some((scheme) => 'bearerAuth' in scheme))
    .map(([method]) => [method.toUpperCase(), path.replace(/\{\w+\}/g, '1')]));
  const request = (method, path, token) => fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
  });
  return { routes, request };
}

test('the bearer routes cover sign-in, bookings, admin and check-in', async (t) => {
  const { routes } = await serve(t);
  const paths = new Set(routes.map(([method, path]) => `${method} ${path}`));
  for (const route of ['GET /api/auth/me', 'GET /api/admin/bookings', 'GET /api/bookings/mine', 'POST /api/cinemas', 'POST /api/check-in']) {
    assert.ok(paths.has(route), route);
  }
});

test('forged, expired and edited tokens are refused with 401 on every bearer route', async (t) => {
  const { routes, request } = await serve(t);
  const forged = await forgedAdminTokens();
  for (const [name, token] of Object.entries(forged)) {
    for (const [method, path] of routes) {
      const response = await request(method, path, token);
      assert.equal(response.status, 401, `${name}: ${method} ${path}`);
      const { code } = await response.json();
      assert.equal(code, name === 'expired' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN', `${name}: ${method} ${path}`);
      assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    }
  }
  assert.deepEqual(reached, [], 'no refused token may reach the database');
});

test('a genuine token gets past authentication on the same routes', async (t) => {
  const { routes, request } = await serve(t);
  const { accessToken } = await signAccessToken({ id: 1, role: 'admin' });
  for (const [method, path] of routes) {
    // Validation, role checks or the stubbed database answer instead: never 401.
    assert.notEqual((await request(method, path, accessToken)).status, 401, `${method} ${path}`);
  }
});
