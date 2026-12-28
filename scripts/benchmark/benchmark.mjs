import { get } from 'node:http';
import autocannon from 'autocannon';

export const scenarios = [
  { name: 'smoke', connections: 1, duration: 5 },
  { name: 'baseline', connections: 5, duration: 10 },
  { name: 'moderate', connections: 10, duration: 15 },
];

export function target(origin, path) {
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin)?.[1];
  if (!port || Number(port) > 65535) throw Error('Chỉ chấp nhận HTTP trên 127.0.0.1');
  if (!/^\/api\/(health|cinemas|movies(\/[a-z0-9]+(-[a-z0-9]+)*)?)$/.test(path)
      || path === '/api/movies/autocomplete') throw Error('Endpoint không hợp lệ');
  return origin + path;
}

// Native HTTP, no proxy or redirect handling.
export async function check(origin, path) {
  const url = target(origin, path);
  const body = await new Promise((resolve, reject) => {
    get(url, { agent: false, signal: AbortSignal.timeout(5000) }, async res => {
      try {
        if (res.statusCode !== 200) throw Error(path + ' HTTP ' + res.statusCode);
        let raw = '';
        for await (const chunk of res.setEncoding('utf8')) raw += chunk;
        resolve(JSON.parse(raw));
      } catch (error) {
        res.destroy();
        reject(error);
      }
    }).on('error', reject);
  });
  const valid = path === '/api/health' ? body?.status === 'ok'
    : path.startsWith('/api/movies/') ? body?.slug === path.split('/').at(-1)
    : Array.isArray(body?.data) && Boolean(body.data[0]?.slug);
  if (!valid) throw Error(path + ' thiếu dữ liệu seed hoặc sai định dạng');
  return body;
}

export async function discover(origin) {
  await check(origin, '/api/health');
  const movies = await check(origin, '/api/movies');
  const detail = '/api/movies/' + movies.data[0].slug;
  await check(origin, detail);
  await check(origin, '/api/cinemas');
  return ['/api/health', '/api/movies', detail, '/api/cinemas'];
}

const round = n => Number(n.toFixed(3));

export function summarize(path, scenario, result, times) {
  times.sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(times.length * p / 100) - 1] ?? null;
  const { duration, errors, timeouts, non2xx, statusCodeStats } = result;
  const total = result.requests.total + errors;
  const ok = statusCodeStats[200]?.count ?? 0;
  return {
    scenario: scenario.name, method: 'GET', endpoint: path, connections: scenario.connections,
    seconds: duration, sent: result.requests.sent, total, ok, okRps: round(ok / duration),
    avgMs: ok ? round(times.reduce((a, b) => a + b, 0) / ok) : null,
    p50Ms: percentile(50), p95Ms: percentile(95), p99Ms: percentile(99),
    bytesPerSec: round(result.throughput.total / duration),
    http: Object.entries(statusCodeStats).map(([code, s]) => code + '=' + s.count).join(', '),
    non2xx, errors, timeouts, errorPct: total ? round(100 * (total - ok) / total) : null,
    valid: ok > 0 && ok === total && duration >= scenario.duration,
  };
}

export function measure(origin, path, scenario) {
  const url = target(origin, path);
  const times = [];
  return new Promise((resolve, reject) => {
    const run = autocannon({
      url, method: 'GET', connections: scenario.connections, duration: scenario.duration,
      pipelining: 1, connectionRate: 1, timeout: 4, bailout: 1, excludeErrorStats: true,
    }, (error, result) => {
      if (error) reject(error);
      else resolve(summarize(path, scenario, result, times));
    });
    run.on('response', (_, code, bytes, ms) => {
      if (code !== 200) run.stop();
      else times.push(round(ms));
    });
    run.on('reqError', () => run.stop());
  });
}

export function markdown({ meta, rows }) {
  const line = cells => '| ' + cells.map(v => v ?? 'N/A').join(' | ') + ' |';
  const table = fields => {
    const columns = ['scenario', 'endpoint', ...fields];
    return [line(columns), line(columns.map(() => '---')),
      ...rows.map(row => line(columns.map(key => row[key]))), ''];
  };
  return ['# Autocannon · Core API local', '',
    ...Object.entries(meta).map(([k, v]) => '- ' + k + ' = ' + v), '',
    '## GET · Độ trễ và thông lượng', '',
    ...table(['connections', 'seconds', 'okRps', 'avgMs', 'p50Ms', 'p95Ms', 'p99Ms', 'bytesPerSec']),
    '## Phản hồi và lỗi', '',
    ...table(['sent', 'total', 'ok', 'http', 'non2xx', 'errors', 'timeouts', 'errorPct', 'valid']),
  ].join('\n');
}
