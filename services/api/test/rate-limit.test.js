import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import knex from 'knex';
import { createApp } from '../src/app.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { defaultRateLimits, rateLimit, rateLimitsFromEnv } from '../src/middlewares/rateLimit.js';

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run((path, options) => fetch(base + path, options));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('rateLimit counts requests per client and window, then answers 429', async () => {
  let clock = 0;
  const app = express();
  app.use(rateLimit({
    windowMs: 10_000,
    max: 2,
    now: () => clock,
    keyGenerator: (req) => req.get('x-client') ?? 'anonymous',
  }));
  app.get('/', (req, res) => res.json({ ok: true }));
  app.use(errorHandler);

  await withServer(app, async (request) => {
    const as = (client) => request('/', { headers: { 'x-client': client } });

    const first = await as('a');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('ratelimit-limit'), '2');
    assert.equal(first.headers.get('ratelimit-remaining'), '1');
    assert.equal(first.headers.get('ratelimit-reset'), '10');
    assert.equal((await as('a')).status, 200);

    const blocked = await as('a');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('retry-after'), '10');
    assert.equal(blocked.headers.get('ratelimit-remaining'), '0');
    assert.deepEqual(await blocked.json(), { error: 'Too many requests, please try again later', code: 'RATE_LIMITED' });

    // Another client has its own budget.
    assert.equal((await as('b')).status, 200);

    // A new window starts a new budget.
    clock = 4_000;
    assert.equal((await as('a')).headers.get('retry-after'), '6');
    clock = 10_000;
    assert.equal((await as('a')).status, 200);
  });
});

test('rateLimit keeps memory bounded and validates its options', async () => {
  let clock = 0;
  const limiter = rateLimit({ windowMs: 1_000, max: 1, maxKeys: 2, now: () => clock, keyGenerator: (req) => req.key });
  const call = (key) => {
    const headers = {};
    let error;
    try {
      limiter({ key }, { set: (values) => Object.assign(headers, values) }, () => {});
    } catch (caught) {
      error = caught;
    }
    return { headers, error };
  };
  assert.equal(call('a').error, undefined);
  assert.equal(call('a').error.status, 429);
  call('b');
  call('c'); // evicts the oldest key ("a")
  assert.equal(call('a').error, undefined, 'evicted key starts again');
  clock = 5_000;
  assert.equal(call('b').error, undefined, 'expired window is swept');

  assert.throws(() => rateLimit({ max: 0 }), TypeError);
  assert.throws(() => rateLimit({ windowMs: 1.5 }), TypeError);
  assert.throws(() => rateLimit({ keyGenerator: 'ip' }), TypeError);
});

test('rateLimitsFromEnv is off in tests and supports overrides', () => {
  assert.equal(rateLimitsFromEnv({ NODE_ENV: 'test' }), null);
  assert.equal(rateLimitsFromEnv({ RATE_LIMIT_DISABLED: 'true' }), null);
  const limits = rateLimitsFromEnv({ RATE_LIMIT_AUTH_MAX: '5', RATE_LIMIT_HOLDS_MAX: 'abc' });
  assert.equal(limits.auth.max, 5);
  assert.equal(limits.auth.windowMs, defaultRateLimits.auth.windowMs);
  assert.equal(limits.holds.max, defaultRateLimits.holds.max);
  assert.deepEqual(Object.keys(limits).sort(), ['auth', 'checkIn', 'global', 'holds']);
});

test('the API applies rate limits, JSON size cap, and request IDs before parsing bodies', async () => {
  // No query reaches the database in this test; knex connects lazily.
  const database = knex({ client: 'pg' });
  try {
    const app = createApp({
      database,
      jsonLimit: '1kb',
      logLevel: 'silent',
      rateLimits: {
        global: { windowMs: 60_000, max: 4 },
        auth: { windowMs: 60_000, max: 2 },
        holds: { windowMs: 60_000, max: 1 },
        checkIn: { windowMs: 60_000, max: 1 },
      },
    });

    await withServer(app, async (request) => {
      const post = (path, body, headers) => request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });

      // Validation still runs (400) until the auth budget is used up.
      const first = await post('/api/auth/login', {}, { 'x-request-id': 'req-dos-001' });
      assert.equal(first.status, 400);
      assert.equal(first.headers.get('x-request-id'), 'req-dos-001');
      assert.equal((await post('/api/auth/login', {})).status, 400);
      const blocked = await post('/api/auth/login', {});
      assert.equal(blocked.status, 429);
      assert.equal((await blocked.json()).code, 'AUTH_RATE_LIMITED');

      // The global budget (4) was spent by the three login attempts plus this one.
      const health = await request('/api/health');
      assert.equal(health.status, 200);
      assert.ok(health.headers.get('x-request-id'), 'generates x-request-id when absent');
      const global = await request('/api/health');
      assert.equal(global.status, 429);
      assert.equal((await global.json()).code, 'RATE_LIMITED');
    });

    const small = createApp({ database, jsonLimit: '1kb', logLevel: 'silent' });
    await withServer(small, async (request) => {
      const response = await request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@example.test', password: 'x'.repeat(4_000) }),
      });
      assert.equal(response.status, 413);
      assert.equal(response.headers.get('x-powered-by'), null);
    });

    const holdsOnly = createApp({ database, logLevel: 'silent', rateLimits: { holds: { windowMs: 60_000, max: 1 } } });
    await withServer(holdsOnly, async (request) => {
      const hold = () => request('/api/showtimes/1/holds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seat_ids: [] }),
      });
      assert.equal((await hold()).status, 400, 'first request reaches validation');
      const blocked = await hold();
      assert.equal(blocked.status, 429);
      assert.equal((await blocked.json()).code, 'HOLD_RATE_LIMITED');
    });

    const checkInOnly = createApp({ database, logLevel: 'silent', rateLimits: { checkIn: { windowMs: 60_000, max: 1 } } });
    await withServer(checkInOnly, async (request) => {
      const scan = () => request('/api/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal((await scan()).status, 401, 'first request reaches auth');
      const blocked = await scan();
      assert.equal(blocked.status, 429);
      assert.equal((await blocked.json()).code, 'CHECK_IN_RATE_LIMITED');
    });
  } finally {
    await database.destroy();
  }
});
