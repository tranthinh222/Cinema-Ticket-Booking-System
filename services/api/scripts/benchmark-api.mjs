// Zero-dependency HTTP benchmark + optional EXPLAIN ANALYZE runner for the entire Core API (Tuần 4 — hiệu năng API).
//
// Usage (public endpoints only):
//   node scripts/benchmark-api.mjs --base http://localhost:3000 --showtime 1 --concurrency 20 --requests 200
//
// Usage (public + authenticated endpoints + PostgreSQL EXPLAIN ANALYZE):
//   node scripts/benchmark-api.mjs `
//     --base http://localhost:3000 `
//     --showtime 1 `
//     --email admin@cinema.local `
//     --password "<SEED_USER_PASSWORD>" `
//     --db "postgres://postgres:postgres@localhost:5432/cinema_api"
//
// Disable rate limiting (RATE_LIMIT_DISABLED=true) on a local API instance when measuring raw
// throughput; run once WITH rate limiting enabled to prove 429 protection.

import { performance } from 'node:perf_hooks';

function parseArgs(argv) {
  const args = {
    base: 'http://localhost:3000',
    showtime: '1',
    concurrency: 20,
    requests: 200,
    db: null,
    email: null,
    password: null,
  };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, '');
    const value = argv[i + 1];
    if (!key || value === undefined) continue;
    if (key === 'concurrency' || key === 'requests') args[key] = Math.max(1, Number(value) || args[key]);
    else args[key] = value;
  }
  return args;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

async function loginForToken(base, email, password) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Login failed (HTTP ${res.status}): ${body}`);
  }
  const data = await res.json();
  if (!data?.access_token) {
    throw new Error('Login response did not contain access_token');
  }
  return data.access_token;
}

async function bench({ label, path, url, headers = {}, concurrency, requests, targetP95Ms = null }) {
  const latencies = [];
  const statuses = new Map();
  let next = 0;
  const start = performance.now();

  async function worker() {
    while (true) {
      const idx = next++;
      if (idx >= requests) return;
      const t0 = performance.now();
      try {
        const res = await fetch(url, { headers });
        await res.text();
        statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
      } catch {
        statuses.set('ERR', (statuses.get('ERR') ?? 0) + 1);
      }
      latencies.push(performance.now() - t0);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedMs = performance.now() - start;
  latencies.sort((a, b) => a - b);
  const rps = (requests / elapsedMs) * 1000;
  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const p99 = percentile(latencies, 99);
  const max = latencies.at(-1) ?? 0;
  const hasErrors = [...statuses.keys()].some((code) => code !== 200);
  const passed = targetP95Ms === null ? null : (!hasErrors && p95 < targetP95Ms);
  const verdict = targetP95Ms === null ? '' : (passed ? ` [PASS < ${targetP95Ms} ms]` : ` [FAIL >= ${targetP95Ms} ms]`);

  console.log(`\n=== ${label}${verdict} ===`);
  console.log(`URL: ${url}`);
  console.log(`Requests: ${requests}, Concurrency: ${concurrency}, Total: ${elapsedMs.toFixed(1)} ms, RPS: ${rps.toFixed(1)}`);
  console.log(`Latency (ms): p50=${p50.toFixed(1)}, p95=${p95.toFixed(1)}, p99=${p99.toFixed(1)}, max=${max.toFixed(1)}`);
  console.log(`Statuses: ${JSON.stringify(Object.fromEntries(statuses))}`);

  return {
    path,
    targetP95Ms,
    p50: p50.toFixed(1),
    p95: p95.toFixed(1),
    p99: p99.toFixed(1),
    max: max.toFixed(1),
    rps: rps.toFixed(1),
    statuses: Object.fromEntries(statuses),
    result: targetP95Ms === null ? '—' : (passed ? 'PASS' : 'FAIL'),
  };
}

function printMarkdownSummary(results) {
  console.log('\n=== Markdown Summary Table (copy into docs/api-performance.md) ===');
  console.log('| Endpoint | Mục tiêu p95 | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | RPS | Status | Kết quả |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of results) {
    const target = r.targetP95Ms === null ? '*(tham chiếu)*' : `\`< ${r.targetP95Ms} ms\``;
    const statusText = Object.entries(r.statuses).map(([code, count]) => `\`${code}\` (${count})`).join(', ');
    console.log(`| \`GET ${r.path}\` | ${target} | ${r.p50} | **${r.p95}** | ${r.p99} | ${r.max} | ${r.rps} | ${statusText} | **${r.result}** |`);
  }
}

async function runExplainPlans(connectionString, showtimeId) {
  const { default: knex } = await import('knex');
  const db = knex({ client: 'pg', connection: connectionString, pool: { min: 0, max: 1 } });
  try {
    const id = Number(showtimeId) || 1;
    const sample = await db('showtimes').where({ id }).first('id', 'room_id', 'starts_at', 'ends_at')
      ?? await db('showtimes').orderBy('id').first('id', 'room_id', 'starts_at', 'ends_at');

    const plans = [
      {
        label: 'Movie catalog list (status=now_showing, ordered by release_date)',
        sql: `
          EXPLAIN (ANALYZE, BUFFERS)
          SELECT id, title, slug, status, release_date
          FROM movies
          WHERE deleted_at IS NULL AND status = 'now_showing'
          ORDER BY release_date DESC NULLS LAST, id
          LIMIT 20
        `,
        bindings: [],
      },
      {
        label: 'Movie autocomplete (ILIKE with GIN trigram index)',
        sql: `
          EXPLAIN (ANALYZE, BUFFERS)
          SELECT id, title, slug
          FROM movies
          WHERE deleted_at IS NULL AND title ILIKE '%a%'
          ORDER BY lower(title), id
          LIMIT 10
        `,
        bindings: [],
      },
      ...(sample ? [
        {
          label: 'Public showtime list (status=on_sale, ordered by starts_at)',
          sql: `
            EXPLAIN (ANALYZE, BUFFERS)
            SELECT s.id, s.movie_id, s.room_id, s.cinema_id, s.format, s.starts_at, s.ends_at, s.status,
                   m.title, r.name, c.name
            FROM showtimes s
            JOIN movies m ON m.id = s.movie_id
            JOIN rooms r ON r.id = s.room_id
            JOIN cinemas c ON c.id = s.cinema_id
            WHERE s.status = 'on_sale'
            ORDER BY s.starts_at, s.id
            LIMIT 20
          `,
          bindings: [],
        },
        {
          label: 'Room overlap check (active showtimes in room)',
          sql: `
            EXPLAIN (ANALYZE, BUFFERS)
            SELECT id FROM showtimes
            WHERE room_id = ?
              AND status <> 'cancelled'
              AND starts_at < ?::timestamptz + interval '105 minutes'
              AND ends_at + interval '15 minutes' > ?::timestamptz
            LIMIT 1
          `,
          bindings: [sample.room_id, sample.starts_at, sample.starts_at],
        },
        {
          label: 'Showtime seat map with effective hold status',
          sql: `
            EXPLAIN (ANALYZE, BUFFERS)
            SELECT ss.seat_id, ss.row_label, ss.column_number, ss.span, ss.seat_type,
                   CASE WHEN ss.status = 'held' AND (h.released_at IS NOT NULL OR h.expires_at <= now())
                        THEN 'available' ELSE ss.status END AS status
            FROM showtime_seats ss
            LEFT JOIN seat_holds h ON h.id = ss.hold_id
            WHERE ss.showtime_id = ?
            ORDER BY ss.row_label, ss.column_number
          `,
          bindings: [sample.id ?? id],
        },
        {
          label: 'Showtime attendees list (confirmed active tickets)',
          sql: `
            EXPLAIN (ANALYZE, BUFFERS)
            SELECT t.id, b.code, b.customer_name, ss.row_label, ss.column_number, t.checked_in_at
            FROM tickets t
            JOIN bookings b ON b.id = t.booking_id
            JOIN showtime_seats ss ON ss.showtime_id = t.showtime_id AND ss.seat_id = t.seat_id
            WHERE t.showtime_id = ? AND t.status = 'active' AND b.status = 'confirmed'
            ORDER BY ss.row_label, ss.column_number, t.id
          `,
          bindings: [sample.id ?? id],
        },
      ] : []),
      {
        label: 'Admin bookings list (ordered by created_at DESC)',
        sql: `
          EXPLAIN (ANALYZE, BUFFERS)
          SELECT b.id, b.code, b.status, b.created_at, b.total_amount, c.id AS cinema_id, c.name AS cinema_name
          FROM bookings b
          JOIN showtimes s ON s.id = b.showtime_id
          JOIN cinemas c ON c.id = s.cinema_id
          ORDER BY b.created_at DESC, b.id DESC
          LIMIT 20
        `,
        bindings: [],
      },
      {
        label: 'Sales report CTE (revenue & occupancy by day/movie/cinema)',
        sql: `
          EXPLAIN (ANALYZE, BUFFERS)
          WITH selected AS (
            SELECT s.id, s.movie_id, s.cinema_id, (s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
                   m.title AS movie_title, c.name AS cinema_name
            FROM showtimes s
            JOIN movies m ON m.id = s.movie_id
            JOIN cinemas c ON c.id = s.cinema_id
            WHERE (s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '2026-12-01'::date AND '2026-12-31'::date
          ), capacity AS (
            SELECT ss.showtime_id, count(*)::integer AS seats FROM showtime_seats ss
            JOIN selected s ON s.id = ss.showtime_id GROUP BY ss.showtime_id
          ), sold AS (
            SELECT t.showtime_id, count(*)::integer AS tickets FROM tickets t
            JOIN selected s ON s.id = t.showtime_id
            WHERE t.status = 'active' GROUP BY t.showtime_id
          ), money AS (
            SELECT b.showtime_id, coalesce(sum(pe.amount), 0)::bigint AS revenue
            FROM payment_events pe JOIN bookings b ON b.id = pe.booking_id
            JOIN selected s ON s.id = b.showtime_id
            WHERE pe.outcome = 'applied' AND pe.type = 'payment.succeeded' GROUP BY b.showtime_id
          )
          SELECT s.day::text, s.movie_title, s.cinema_name,
                 coalesce(capacity.seats, 0) AS capacity,
                 coalesce(sold.tickets, 0) AS tickets,
                 coalesce(money.revenue, 0) AS revenue
          FROM selected s
          LEFT JOIN capacity ON capacity.showtime_id = s.id
          LEFT JOIN sold ON sold.showtime_id = s.id
          LEFT JOIN money ON money.showtime_id = s.id
          ORDER BY s.day, s.movie_title, s.cinema_name
        `,
        bindings: [],
      },
    ];

    for (const plan of plans) {
      console.log(`\n=== EXPLAIN ANALYZE: ${plan.label} ===`);
      const { rows } = await db.raw(plan.sql, plan.bindings);
      for (const row of rows) {
        console.log(row['QUERY PLAN']);
      }
    }
  } finally {
    await db.destroy();
  }
}

const args = parseArgs(process.argv.slice(2));
const base = args.base.replace(/\/+$/, '');
const showtimeId = encodeURIComponent(args.showtime);
const opts = { concurrency: args.concurrency, requests: args.requests };

const endpoints = [
  { label: 'Health check', path: '/api/health', targetP95Ms: null },
  { label: 'List movies', path: '/api/movies?status=now_showing&limit=20', targetP95Ms: 200 },
  { label: 'Movie autocomplete', path: '/api/movies/autocomplete?q=a&limit=10', targetP95Ms: 200 },
  { label: 'List cinemas', path: '/api/cinemas?limit=20', targetP95Ms: 200 },
  { label: 'List ticket prices', path: '/api/ticket-prices?limit=50', targetP95Ms: 200 },
  { label: 'List combos', path: '/api/combos?is_active=true&limit=20', targetP95Ms: 200 },
  { label: 'List on-sale showtimes', path: '/api/showtimes?status=on_sale&limit=20', targetP95Ms: 200 },
  { label: 'Showtime seat map', path: `/api/showtimes/${showtimeId}/seats`, targetP95Ms: 100 },
];

const results = [];
for (const ep of endpoints) {
  results.push(await bench({ ...ep, url: `${base}${ep.path}`, ...opts }));
}

if (args.email && args.password) {
  const token = await loginForToken(base, args.email, args.password);
  const authHeaders = { Authorization: `Bearer ${token}` };
  const protectedEndpoints = [
    { label: 'Admin bookings list (auth)', path: '/api/admin/bookings?limit=20', targetP95Ms: 200 },
    { label: 'Showtime attendees (auth)', path: `/api/showtimes/${showtimeId}/attendees`, targetP95Ms: 200 },
    { label: 'Sales report CTE (auth)', path: '/api/reports/sales?from=2026-12-01&to=2026-12-31', targetP95Ms: 200 },
  ];
  for (const ep of protectedEndpoints) {
    results.push(await bench({ ...ep, url: `${base}${ep.path}`, headers: authHeaders, ...opts }));
  }
} else {
  console.log('\n[Note] Pass --email and --password to also benchmark authenticated endpoints (admin/bookings, attendees, reports/sales).');
}

printMarkdownSummary(results);

if (args.db) {
  await runExplainPlans(args.db, args.showtime);
}
