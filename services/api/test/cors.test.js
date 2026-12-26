import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

async function serve(t) {
  const server = createApp({ allowedOrigins: ['http://localhost:5173'] }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (origin, method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/api/health`, {
    method,
    headers: { origin, 'access-control-request-method': 'POST' },
  });
}

test('CORS allows credentials for the listed origin only', async (t) => {
  const request = await serve(t);
  const allowed = await request('http://localhost:5173');
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');

  for (const origin of ['https://evil.example', 'http://localhost:5174', 'null']) {
    for (const method of ['GET', 'OPTIONS']) {
      const response = await request(origin, method);
      assert.equal(response.headers.get('access-control-allow-origin'), null, `${method} ${origin}`);
    }
  }
});
