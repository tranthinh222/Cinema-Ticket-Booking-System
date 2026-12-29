import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { check, discover, markdown, scenarios, summarize, target } from './benchmark.mjs';

const origin = 'http://127.0.0.1:3000';

test('reject non-loopback URLs, aliases, credentials and path injection', () => {
  for (const url of ['https://example.com', 'http://localhost:3000', origin + '@example.com',
    'http://127.1:3000', origin + '/x', 'http://127.0.0.1:65536']) {
    assert.throws(() => target(url, '/api/health'));
  }
  for (const path of ['/api/auth/login', '/api/showtimes', '/api/movies/../health',
    '/api/movies/autocomplete', '//example.com', '/api/movies?x=1']) {
    assert.throws(() => target(origin, path));
  }
});

async function fixture(t, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

test('discover movie slug from seed response using GET', async t => {
  const local = await fixture(t, (req, res) => {
    assert.equal(req.method, 'GET');
    res.end(JSON.stringify({
      '/api/health': { status: 'ok' },
      '/api/movies': { data: [{ slug: 'phim-1' }] },
      '/api/movies/phim-1': { slug: 'phim-1' },
      '/api/cinemas': { data: [{ slug: 'rap' }] },
    }[req.url]));
  });
  assert.deepEqual(await discover(local), ['/api/health', '/api/movies', '/api/movies/phim-1', '/api/cinemas']);
});

test('preflight rejects empty data, redirects and error responses', async t => {
  let status = 200;
  let hits = 0;
  const local = await fixture(t, (_, res) => {
    hits++;
    res.writeHead(status, { location: '/api/health' });
    res.end('{"data":[]}');
  });
  await assert.rejects(check(local, '/api/movies'), /seed/);
  for (status of [302, 401, 403, 404, 429, 500]) {
    await assert.rejects(check(local, '/api/health'), new RegExp('HTTP ' + status));
  }
  assert.equal(hits, 7);
});

test('offline API fails before measuring', async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const local = 'http://127.0.0.1:' + server.address().port;
  server.close();
  await once(server, 'close');
  await assert.rejects(discover(local), { code: 'ECONNREFUSED' });
});

test('nearest rank P95, successful RPS, HTTP failures and overlapping timeouts', () => {
  const row = summarize('/api/health', scenarios[0], {
    requests: { total: 101, sent: 103 }, duration: 5, throughput: { total: 500 },
    statusCodeStats: { 200: { count: 100 }, 429: { count: 1 } }, errors: 2, timeouts: 1, non2xx: 1,
  }, Array.from({ length: 100 }, (_, i) => 100 - i));
  assert.equal(row.p95Ms, 95);
  assert.equal(row.errorPct, 2.913);
  assert.equal(row.okRps, 20);
  assert.equal(row.valid, false);
  assert.match(markdown({ meta: {}, rows: [row] }), /200=100, 429=1/);
});
