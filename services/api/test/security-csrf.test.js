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
