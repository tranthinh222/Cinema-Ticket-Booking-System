import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { signAccessToken } from '../src/auth/tokens.js';
import { loadAuthConfig } from '../src/config/env.js';
import { createAuthenticate } from '../src/middlewares/authenticate.js';
import { authorize } from '../src/middlewares/authorize.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const authenticate = createAuthenticate({ config });

async function serve(t) {
  const fixture = express();
  fixture.get('/admin', authenticate, authorize('admin'), (req, res) => res.json({ ok: true }));
  fixture.get('/check-in', authenticate, authorize('staff', 'manager', 'admin'), (req, res) => res.json({ ok: true }));
  fixture.get('/array', authenticate, authorize(['customer']), (req, res) => res.json({ ok: true }));
  fixture.get('/no-authenticate', authorize('admin'), (req, res) => res.json({ ok: true }));
  fixture.use(errorHandler);
  const server = fixture.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return async (path, role) => {
    const headers = {};
    if (role) {
      const { accessToken } = await signAccessToken({ id: 1, role, cinema_id: ['staff', 'manager'].includes(role) ? 1 : null }, { config });
      headers.authorization = `Bearer ${accessToken}`;
    }
    return fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers });
  };
}

test('allowed roles pass and others get 403 FORBIDDEN', async (t) => {
  const request = await serve(t);
  const expectations = {
    '/admin': { admin: 200, manager: 403, staff: 403, customer: 403 },
    '/check-in': { admin: 200, manager: 200, staff: 200, customer: 403 },
    '/array': { admin: 403, manager: 403, staff: 403, customer: 200 },
  };
  for (const [path, byRole] of Object.entries(expectations)) {
    for (const [role, status] of Object.entries(byRole)) {
      const response = await request(path, role);
      assert.equal(response.status, status, `${role} ${path}`);
      if (status === 403) assert.equal((await response.json()).code, 'FORBIDDEN');
    }
  }
});

test('anonymous requests get 401 before any role check', async (t) => {
  const request = await serve(t);
  const response = await request('/admin');
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, 'AUTH_REQUIRED');
});

test('authorize without authenticate fails closed', async (t) => {
  const request = await serve(t);
  assert.equal((await request('/no-authenticate')).status, 401);
});

test('authorize rejects unknown or missing roles when routes are built', () => {
  assert.throws(() => authorize(), TypeError);
  assert.throws(() => authorize('root'), TypeError);
  assert.throws(() => authorize('admin', 'Admin'), TypeError);
});
