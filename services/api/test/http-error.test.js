import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { HttpError } from '../src/errors/httpError.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (path) => fetch(`http://127.0.0.1:${server.address().port}${path}`);
}

test('HttpError keeps status, code and headers', () => {
  const error = new HttpError(401, 'Sign in required', { code: 'AUTH_REQUIRED', headers: { 'WWW-Authenticate': 'Bearer' } });
  assert.ok(error instanceof Error);
  assert.equal(error.status, 401);
  assert.equal(error.code, 'AUTH_REQUIRED');
  assert.deepEqual(error.headers, { 'WWW-Authenticate': 'Bearer' });
  assert.equal(new HttpError(404, 'Missing').code, undefined);
  for (const status of [200, 399, 600, 4.5, '401']) {
    assert.throws(() => new HttpError(status, 'x'), TypeError);
  }
});

test('error handler sends HttpError code and headers', async (t) => {
  const fixture = express();
  fixture.get('/coded', () => {
    throw new HttpError(401, 'Sign in required', { code: 'AUTH_REQUIRED', headers: { 'WWW-Authenticate': 'Bearer' } });
  });
  fixture.get('/plain', () => {
    throw new HttpError(403, 'Forbidden');
  });
  fixture.get('/server', () => {
    throw new HttpError(503, 'Database password is wrong', { code: 'DB_DOWN' });
  });
  fixture.use(errorHandler);
  const request = await serve(fixture, t);

  const coded = await request('/coded');
  assert.equal(coded.status, 401);
  assert.equal(coded.headers.get('www-authenticate'), 'Bearer');
  assert.deepEqual(await coded.json(), { error: 'Sign in required', code: 'AUTH_REQUIRED' });

  const plain = await request('/plain');
  assert.equal(plain.status, 403);
  assert.deepEqual(await plain.json(), { error: 'Forbidden' });

  // Server errors stay masked, even when thrown as HttpError.
  const server = await request('/server');
  assert.equal(server.status, 503);
  assert.deepEqual(await server.json(), { error: 'Service Unavailable' });
});
