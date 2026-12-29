import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, discover, markdown, measure, scenarios } from './benchmark.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--smoke')) {
  console.error('Chỉ nhận --smoke. Không nhận URL hoặc endpoint tùy chỉnh.');
  process.exit(1);
}

const project = 'cinema-bench-' + randomBytes(8).toString('hex');
const env = { ...process.env, COMPOSE_DISABLE_ENV_FILE: '1' };
delete env.DOCKER_CONTEXT;
env.DOCKER_HOST = process.platform === 'win32'
  ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock';
for (const key of ['DB', 'JWT', 'NOTIFICATION', 'PAYMENT', 'WEBHOOK', 'SEED']) {
  env['BENCH_' + key] = randomBytes(32).toString('hex');
}

function compose(...command) {
  return execFileSync('docker', ['compose', '-p', project, '-f', 'docker/compose.benchmark.yml', ...command],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

async function benchmark() {
  const binding = compose('port', 'api', '3000');
  const origin = 'http://' + binding;
  const paths = await discover(origin);
  const meta = {
    startedUTC: new Date().toISOString(), project, origin, mode: args.length ? 'smoke' : 'full',
    sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    node: process.version, autocannon: createRequire(import.meta.url)('autocannon/package.json').version,
    host: process.platform + '/' + process.arch, compose: compose('version', '--short'),
    apiNode: compose('exec', '-T', 'api', 'node', '-v'),
    postgres: compose('exec', '-T', 'postgres', 'postgres', '--version'),
    pipelining: 1, connectionRate: 1, timeoutSeconds: 4, status: 'INCOMPLETE',
  };
  const rows = [];
  mkdirSync('test-results', { recursive: true });
  const file = 'test-results/' + project;
  for (const scenario of args.length ? scenarios.slice(0, 1) : scenarios) {
    for (const path of paths) {
      if (rows.length) await sleep(scenario.name === 'moderate' ? 40000 : 3000);
      console.log(scenario.name, path);
      await check(origin, path);
      const row = await measure(origin, path, scenario);
      rows.push(row);
      if (!row.valid) meta.status = 'STOPPED';
      else if (rows.length === paths.length * (args.length ? 1 : scenarios.length)) meta.status = 'PASS';
      meta.updatedUTC = new Date().toISOString();
      writeFileSync(file + '.json', JSON.stringify({ meta, rows }, null, 2) + '\n');
      writeFileSync(file + '.md', markdown({ meta, rows }));
      console.table([row]);
      if (!row.valid) throw Error('Dừng do lỗi hoặc thiếu phản hồi. Xem ' + file + '.md');
    }
  }
  console.log(file + '.md', file + '.json');
}

let started = false;
try {
  console.log(project);
  compose('config', '--quiet');
  if (compose('ps', '-a', '-q')) throw Error('Compose project đã tồn tại');
  started = true;
  compose('up', '-d', '--build', '--wait', '--wait-timeout', '200');
  await benchmark();
} catch (error) {
  console.error('BLOCKED:', error.message);
  process.exitCode = 1;
} finally {
  if (started) compose('stop');
}
