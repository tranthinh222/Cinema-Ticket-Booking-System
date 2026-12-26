// Security test, spec 3.1 (JWT, CSRF): the access token is read from the Authorization
// header only. A token in a cookie, the query string or the body is ignored, so a browser
// never sends it on its own and a token never ends up in URLs or logs.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { loadAuthConfig } from '../src/config/env.js';
import { signAccessToken } from '../src/auth/tokens.js';
import { createAuthenticate } from '../src/middlewares/authenticate.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'token-transport-secret-'.padEnd(40, 'x') });

async function serve(t) {
  const app = express();
  app.use(express.json());
  app.post('/protected', createAuthenticate({ config }), (req, res) => res.json(req.user));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (headers = {}, { query = '', body } = {}) => fetch(`http://127.0.0.1:${server.address().port}/protected${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body ?? {}),
  });
}

test('a token in the Authorization header is accepted', async (t) => {
  const request = await serve(t);
  const { accessToken } = await signAccessToken({ id: 5, role: 'customer' }, { config });
  const response = await request({ authorization: `Bearer ${accessToken}` });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: 5, role: 'customer', cinema_id: null });
});

test('a token anywhere else is ignored', async (t) => {
  const request = await serve(t);
  const { accessToken } = await signAccessToken({ id: 5, role: 'admin' }, { config });
  for (const [name, headers, options] of [
    ['cookie', { cookie: `access_token=${accessToken}; token=${accessToken}` }],
    ['query string', {}, { query: `?access_token=${accessToken}&token=${accessToken}` }],
    ['body', {}, { body: { access_token: accessToken, token: accessToken } }],
    ['custom header', { 'x-access-token': accessToken }],
  ]) {
    const response = await request(headers, options);
    assert.equal(response.status, 401, name);
    assert.equal((await response.json()).code, 'AUTH_REQUIRED', name);
  }
});

test('other schemes and malformed headers are refused', async (t) => {
  const request = await serve(t);
  const { accessToken } = await signAccessToken({ id: 5, role: 'admin' }, { config });
  for (const authorization of [
    accessToken,
    `Basic ${accessToken}`,
    `Token ${accessToken}`,
    `Bearer${accessToken}`,
    `Bearer ${accessToken} ${accessToken}`,
    `Bearer ${accessToken},Bearer ${accessToken}`,
    `Bearer "${accessToken}"`,
    'Bearer ',
  ]) {
    const response = await request({ authorization });
    assert.equal(response.status, 401, authorization);
    assert.equal((await response.json()).code, 'INVALID_TOKEN', authorization);
  }
});

test('refusals do not echo the token or explain which check failed', async (t) => {
  const request = await serve(t);
  const { accessToken } = await signAccessToken({ id: 5, role: 'admin' }, { config });
  const response = await request({ authorization: `Bearer ${accessToken.slice(0, -2)}xx` });
  const text = await response.text();
  assert.equal(response.status, 401);
  assert.deepEqual(JSON.parse(text), { error: 'Invalid access token', code: 'INVALID_TOKEN' });
  assert.ok(!text.includes(accessToken.split('.')[1]));
});
