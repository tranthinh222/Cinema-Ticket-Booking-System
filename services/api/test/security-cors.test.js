// Security test, spec 3.1 (CORS): only listed origins may read API responses or send
// credentials. Since the refresh cookie needs `credentials: include`, the API must never
// answer with a wildcard and must refuse preflights from any other site.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

process.env.JWT_ACCESS_SECRET ??= 'security-cors-test-secret-'.padEnd(40, 'x');
const { createApp } = await import('../src/app.js');

const site = 'https://cinema.example';
const foreign = ['https://evil.example', 'https://cinema.example.evil.example', 'http://cinema.example', 'null'];

async function serve(t) {
  const server = createApp({ allowedOrigins: [site], logLevel: 'silent' }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const preflight = (path, origin, method = 'POST', headers = 'authorization,content-type') => fetch(`${base}${path}`, {
    method: 'OPTIONS',
    headers: { origin, 'access-control-request-method': method, 'access-control-request-headers': headers },
  });
  const request = (path, origin, init = {}) => fetch(`${base}${path}`, { ...init, headers: { ...(origin && { origin }), ...init.headers } });
  return { preflight, request };
}

const routes = [
  ['/api/auth/refresh', 'POST'],
  ['/api/auth/login', 'POST'],
  ['/api/bookings', 'POST'],
  ['/api/admin/bookings', 'GET'],
  ['/api/holds/1', 'DELETE'],
];

test('preflights from the listed origin allow credentials and the Authorization header', async (t) => {
  const { preflight } = await serve(t);
  for (const [path, method] of routes) {
    const response = await preflight(path, site, method);
    assert.equal(response.status, 204, path);
    assert.equal(response.headers.get('access-control-allow-origin'), site, path);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true', path);
    assert.match(response.headers.get('access-control-allow-headers'), /authorization/i, path);
    assert.match(response.headers.get('vary'), /origin/i, path);
  }
});

// The cors package still lists methods and headers, but a browser rejects any preflight
// whose Access-Control-Allow-Origin does not name the requesting page: that header decides.
test('preflights from other origins are not granted an origin', async (t) => {
  const { preflight } = await serve(t);
  for (const origin of foreign) {
    for (const [path, method] of routes) {
      const response = await preflight(path, origin, method);
      assert.equal(response.headers.get('access-control-allow-origin'), null, `${origin} ${path}`);
      assert.match(response.headers.get('vary'), /origin/i, `${origin} ${path}`);
    }
  }
});

test('other origins cannot read responses, errors included', async (t) => {
  const { request } = await serve(t);
  for (const origin of foreign) {
    for (const [path, init] of [
      ['/api/health', {}],
      ['/api/auth/me', {}],
      ['/api/auth/refresh', { method: 'POST' }],
      ['/api/no-such-route', {}],
    ]) {
      const response = await request(path, origin, init);
      assert.equal(response.headers.get('access-control-allow-origin'), null, `${origin} ${path}`);
    }
  }
});

test('no response ever carries a wildcard origin', async (t) => {
  const { request, preflight } = await serve(t);
  for (const origin of [site, ...foreign, undefined]) {
    for (const response of [
      await request('/api/health', origin),
      await request('/api/auth/me', origin),
      await preflight('/api/auth/login', origin ?? site),
    ]) {
      assert.notEqual(response.headers.get('access-control-allow-origin'), '*', String(origin));
    }
  }
});

test('the listed origin can read error responses too', async (t) => {
  const { request } = await serve(t);
  const response = await request('/api/auth/me', site);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('access-control-allow-origin'), site);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
});
