// Security test, spec 3.1 (CSRF): the refresh cookie is the only credential a browser sends
// by itself, so the two endpoints that read it refuse any request whose Origin is not listed.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

process.env.JWT_ACCESS_SECRET ??= 'security-csrf-test-secret-'.padEnd(40, 'x');
const { createApp } = await import('../src/app.js');

const site = 'https://cinema.example';
const devServer = 'http://localhost:5173';
const cookie = `refresh_token=${'a'.repeat(43)}`;

// Any database use fails at once and is recorded: a refused request must stop before it.
function stubDatabase() {
  const reached = [];
  const database = new Proxy(() => {}, {
    apply() { reached.push('query'); throw new Error('database reached'); },
    get(target, key) {
      if (key === 'then') return undefined;
      reached.push(String(key));
      throw new Error('database reached');
    },
  });
  return { database, reached };
}

async function serve(t) {
  const { database, reached } = stubDatabase();
  const server = createApp({ database, allowedOrigins: [site, devServer], logLevel: 'silent' }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const request = (path, headers = {}, init = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: 'POST', ...init, headers,
  });
  return { request, reached };
}

test('refresh and logout refuse foreign, look-alike and missing origins', async (t) => {
  const { request, reached } = await serve(t);
  const origins = [
    ['another site', { origin: 'https://evil.example' }],
    ['subdomain look-alike', { origin: 'https://cinema.example.evil.example' }],
    ['parent domain', { origin: 'https://example' }],
    ['plain http', { origin: 'http://cinema.example' }],
    ['other port', { origin: 'http://localhost:5174' }],
    ['trailing slash', { origin: `${site}/` }],
    ['sandboxed frame', { origin: 'null' }],
    ['referer only', { referer: `${site}/account` }],
    ['no origin', {}],
  ];
  for (const path of ['/api/auth/refresh', '/api/auth/logout']) {
    for (const [name, headers] of origins) {
      const response = await request(path, { ...headers, cookie });
      assert.equal(response.status, 403, `${path} ${name}`);
      assert.equal((await response.json()).code, 'ORIGIN_NOT_ALLOWED', `${path} ${name}`);
      assert.equal(response.headers.get('set-cookie'), null, `${path} ${name}`);
    }
  }
  assert.deepEqual(reached, [], 'the session must not be looked up or revoked');
});

test('the origin check holds whatever method override or content type is sent', async (t) => {
  const { request, reached } = await serve(t);
  for (const headers of [
    { 'content-type': 'application/x-www-form-urlencoded' },
    { 'content-type': 'text/plain' },
    { 'x-http-method-override': 'GET' },
  ]) {
    const response = await request('/api/auth/refresh', { ...headers, origin: 'https://evil.example', cookie }, { body: 'a=1' });
    assert.equal(response.status, 403, JSON.stringify(headers));
  }
  assert.deepEqual(reached, []);
});

test('listed origins get past the check and reach the session', async (t) => {
  const { request } = await serve(t);
  for (const origin of [site, devServer]) {
    // Without a cookie the session step answers, which proves the origin was accepted.
    const response = await request('/api/auth/refresh', { origin });
    assert.equal(response.status, 401, origin);
    assert.equal((await response.json()).code, 'REFRESH_TOKEN_MISSING');
    assert.equal((await request('/api/auth/logout', { origin })).status, 204, origin);
  }
});

test('the refresh endpoints only accept POST', async (t) => {
  const { request } = await serve(t);
  for (const method of ['GET', 'HEAD']) {
    for (const path of ['/api/auth/refresh', '/api/auth/logout']) {
      const response = await request(path, { origin: site, cookie }, { method });
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal(response.headers.get('set-cookie'), null);
    }
  }
});

// A page on another site can only send "simple" requests without a CORS preflight:
// form-encoded, multipart or text/plain bodies. The API reads JSON only, so such a
// request carries no usable body and stops at validation, before any database access.
const simpleBodies = [
  ['form', 'application/x-www-form-urlencoded', 'email=customer%40cinema.local&password=Cinema%40123'],
  ['multipart', 'multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="email"\r\n\r\ncustomer@cinema.local\r\n--x--\r\n'],
  ['text/plain JSON', 'text/plain', JSON.stringify({ email: 'customer@cinema.local', password: 'Cinema@123' })],
];

test('public JSON endpoints ignore cross-site form and text/plain posts', async (t) => {
  const { request, reached } = await serve(t);
  for (const path of [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/verify-email',
    '/api/auth/resend-verification',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/showtimes/1/holds',
    '/api/bookings',
    '/api/guest-bookings/ABC123/cancel',
  ]) {
    for (const [name, type, body] of simpleBodies) {
      const response = await request(path, { origin: 'https://evil.example', 'content-type': type }, { body });
      assert.equal(response.status, 400, `${path} ${name}`);
      assert.equal(response.headers.get('set-cookie'), null, `${path} ${name}`);
      assert.equal(response.headers.get('access-control-allow-origin'), null, `${path} ${name}`);
    }
  }
  assert.deepEqual(reached, [], 'nothing may be read or written');
});

test('bearer endpoints refuse a cross-site post that has no Authorization header', async (t) => {
  const { request, reached } = await serve(t);
  for (const path of ['/api/check-in', '/api/check-in/lookup', '/api/showtimes']) {
    for (const [name, type, body] of simpleBodies) {
      const response = await request(path, { origin: 'https://evil.example', 'content-type': type, cookie }, { body });
      assert.equal(response.status, 401, `${path} ${name}`);
      assert.equal((await response.json()).code, 'AUTH_REQUIRED', `${path} ${name}`);
    }
  }
  assert.deepEqual(reached, []);
});
