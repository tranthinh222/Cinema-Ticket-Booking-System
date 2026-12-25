// Zero-dependency HTTP benchmark + optional EXPLAIN ANALYZE runner.
//
// Usage (HTTP latency / RPS):
//   node scripts/benchmark-showtimes.mjs --base http://localhost:3000 --showtime 1 --concurrency 20 --requests 200
//
// Usage (with PostgreSQL EXPLAIN ANALYZE for report evidence):
//   node scripts/benchmark-showtimes.mjs --base http://localhost:3000 --showtime 1 --db postgres://postgres:postgres@localhost:5432/cinema_api
//
// Disable rate limiting (RATE_LIMIT_DISABLED=true) on a local API instance when measuring raw
// throughput; run once WITH rate limiting enabled to prove 429 protection.

import { performance } from 'node:perf_hooks';

function parseArgs(argv) {
  const args = { base: 'http://localhost:3000', showtime: '1', concurrency: 20, requests: 200, db: null };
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

async function bench(label, url, { concurrency, requests, targetP95Ms = null }) {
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
        const res = await fetch(url);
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
  const verdict = targetP95Ms === null ? '' : (p95 < targetP95Ms ? ` [PASS < ${targetP95Ms} ms]` : ` [FAIL >= ${targetP95Ms} ms]`);

  console.log(`\n=== ${label}${verdict} ===`);
  console.log(`URL: ${url}`);
  console.log(`Requests: ${requests}, Concurrency: ${concurrency}, Total: ${elapsedMs.toFixed(1)} ms, RPS: ${rps.toFixed(1)}`);
  console.log(
    `Latency (ms): p50=${p50.toFixed(1)}, p95=${p95.toFixed(1)}, p99=${p99.toFixed(1)}, max=${latencies.at(-1)?.toFixed(1) ?? '0.0'}`,
  );
  console.log(`Statuses: ${JSON.stringify(Object.fromEntries(statuses))}`);
}

async function runExplainPlans(connectionString, showtimeId) {
  const { default: knex } = await import('knex');
  const db = knex({ client: 'pg', connection: connectionString, pool: { min: 0, max: 1 } });
  try {
    const id = Number(showtimeId) || 1;
    const sample = await db('showtimes').where({ id }).first('room_id', 'starts_at', 'ends_at')
      ?? await db('showtimes').orderBy('id').first('id', 'room_id', 'starts_at', 'ends_at');

    if (!sample) {
      console.log('\n[EXPLAIN ANALYZE] Skipped: showtimes table is empty.');
      return;
    }

    const plans = [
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
const opts = { concurrency: args.concurrency, requests: args.requests };

await bench('Health check', `${base}/api/health`, opts);
await bench('List on-sale showtimes (target p95 < 200 ms)', `${base}/api/showtimes?status=on_sale&limit=20`, { ...opts, targetP95Ms: 200 });
await bench('Showtime seat map (target p95 < 100 ms)', `${base}/api/showtimes/${encodeURIComponent(args.showtime)}/seats`, { ...opts, targetP95Ms: 100 });

if (args.db) {
  await runExplainPlans(args.db, args.showtime);
}
