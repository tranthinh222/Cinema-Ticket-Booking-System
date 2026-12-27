import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { signAccessToken } from '../src/auth/tokens.js';
import { loadAuthConfig } from '../src/config/env.js';
import { createAuthenticate } from '../src/middlewares/authenticate.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });

async function protectedServer(t) {
  const fixture = express();
  fixture.get('/private', createAuthenticate({ config }), (req, res) => res.json(req.user));
  fixture.use(errorHandler);
  const server = fixture.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (authorization) => fetch(`http://127.0.0.1:${server.address().port}/private`, {
    headers: authorization === undefined ? {} : { authorization },
  });
}

async function expect401(response, code) {
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('www-authenticate'), 'Bearer');
  assert.equal((await response.json()).code, code);
}

test('a valid bearer token sets req.user', async (t) => {
  const request = await protectedServer(t);
  const { accessToken } = await signAccessToken({ id: 5, role: 'staff', cinema_id: 1 }, { config });
  const response = await request(`Bearer ${accessToken}`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: 5, role: 'staff', cinema_id: 1 });
});

test('a missing Authorization header is AUTH_REQUIRED', async (t) => {
  const request = await protectedServer(t);
  await expect401(await request(), 'AUTH_REQUIRED');
});

test('other schemes and malformed headers are INVALID_TOKEN', async (t) => {
  const request = await protectedServer(t);
  const { accessToken } = await signAccessToken({ id: 5, role: 'staff', cinema_id: 1 }, { config });
  for (const header of [accessToken, `Basic ${accessToken}`, 'Bearer', 'Bearer ', `Bearer ${accessToken} extra`, 'Bearer a.b']) {
    await expect401(await request(header), 'INVALID_TOKEN');
  }
});

test('expired and forged tokens are rejected', async (t) => {
  const request = await protectedServer(t);
  const expired = await signAccessToken({ id: 5, role: 'staff', cinema_id: 1 }, { config, now: Date.now() - 20 * 60_000 });
  await expect401(await request(`Bearer ${expired.accessToken}`), 'TOKEN_EXPIRED');

  const other = loadAuthConfig({ JWT_ACCESS_SECRET: 'some-other-secret-'.padEnd(40, 'z') });
  const forged = await signAccessToken({ id: 1, role: 'admin' }, { config: other });
  await expect401(await request(`Bearer ${forged.accessToken}`), 'INVALID_TOKEN');
});
