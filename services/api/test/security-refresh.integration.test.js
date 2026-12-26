// Security test, spec 3.1 (refresh token): attacks on the refresh cookie, run against
// PostgreSQL because the defence (row lock + token family) lives in the database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { decodeJwt } from 'jose';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemas from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import * as users from '../src/db/migrations/20261204000000_create_users.js';
import * as tokens from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';

const connection = process.env.AUTH_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);
process.env.JWT_ACCESS_SECRET ??= 'security-refresh-test-secret-'.padEnd(40, 'x');
const { createApp } = await import('../src/app.js');
const origin = 'http://localhost:5173';

// Each test gets its own schema. The parallel case needs real concurrent transactions,
// so the schema is created and dropped instead of living in one rolled-back transaction.
async function setup(t) {
  assert.match(new URL(connection).hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');
  const schema = `auth_security_${randomUUID().replaceAll('-', '')}`;
  const db = knex({ client: 'pg', connection, searchPath: [schema, 'public'], pool: { min: 0, max: 4 } });
  t.after(async () => {
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    } finally {
      await db.destroy();
    }
  });
  // Extensions are database-wide: install them in public, never in the schema dropped below,
  // or other test files running at the same time would lose them.
  for (const name of ['btree_gist', 'citext']) {
    try {
      await db.raw('CREATE EXTENSION IF NOT EXISTS ?? WITH SCHEMA public', [name]);
    } catch (error) {
      if (!['23505', '42710'].includes(error.code)) throw error;
    }
  }
  await db.raw('CREATE SCHEMA ??', [schema]);
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    for (const migration of [prerequisites, cinemas, rooms, users, tokens]) await migration.up(trx);
    await seedCinemas(trx);
    await seedUsers(trx);
  });

  const server = createApp({ database: db, allowedOrigins: [origin], logLevel: 'silent' }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, { cookie, body } = {}) => fetch(`${base}/api/auth${path}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', ...(cookie && { cookie: `refresh_token=${cookie}` }) },
    body: body && JSON.stringify(body),
  });
  const me = (accessToken) => fetch(`${base}/api/auth/me`, { headers: { authorization: `Bearer ${accessToken}` } });
  const cookieOf = (response) => /^refresh_token=([^;]+)/.exec(response.headers.get('set-cookie'))?.[1];
  const login = () => post('/login', { body: { email: 'customer@cinema.local', password: 'Cinema@123' } });
  const customer = await db('users').where({ email: 'customer@cinema.local' }).first();
  const live = async () => Number((await db('refresh_tokens').where({ user_id: customer.id })
    .whereNull('revoked_at').count().first()).count);
  return { db, post, me, cookieOf, login, live };
}

const skip = !connection && 'Set AUTH_TEST_DATABASE_URL to a local test database';

test('the refresh cookie set at sign-in cannot be read by scripts or sent cross-site', { skip }, async (t) => {
  const { db, login } = await setup(t);
  const response = await login();
  assert.equal(response.status, 200);
  const header = response.headers.get('set-cookie');
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/auth', 'Max-Age=604800']) {
    assert.ok(header.split('; ').includes(attribute), attribute);
  }
  const value = /^refresh_token=([^;]+)/.exec(header)[1];
  const stored = await db('refresh_tokens').select('token_hash');
  assert.ok(stored.every(({ token_hash: hash }) => hash !== value && !hash.includes(value)), 'only the hash is stored');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('a stolen cookie used after the victim refreshed ends the whole sign-in', { skip }, async (t) => {
  const { post, cookieOf, login, live } = await setup(t);
  const stolen = cookieOf(await login());
  const victim = cookieOf(await post('/refresh', { cookie: stolen }));

  const attack = await post('/refresh', { cookie: stolen });
  assert.equal(attack.status, 401);
  assert.equal((await attack.json()).code, 'REFRESH_TOKEN_REUSED');
  assert.equal(cookieOf(attack), undefined, 'no new cookie for the attacker');
  assert.equal((await post('/refresh', { cookie: victim })).status, 401, 'the victim signs in again');
  assert.equal(await live(), 0);
});

test('an attacker who refreshes first is cut off when the victim comes back', { skip }, async (t) => {
  const { post, cookieOf, login, live } = await setup(t);
  const stolen = cookieOf(await login());
  const attacker = cookieOf(await post('/refresh', { cookie: stolen }));
  assert.ok(attacker);

  const victim = await post('/refresh', { cookie: stolen });
  assert.equal((await victim.json()).code, 'REFRESH_TOKEN_REUSED');
  const next = await post('/refresh', { cookie: attacker });
  assert.equal(next.status, 401);
  assert.equal((await next.json()).code, 'REFRESH_TOKEN_REUSED');
  assert.equal(await live(), 0);
});

test('two parallel refreshes with one cookie rotate it once and count the other as reuse', { skip }, async (t) => {
  const { post, cookieOf, login, live } = await setup(t);
  const cookie = cookieOf(await login());
  const responses = await Promise.all([post('/refresh', { cookie }), post('/refresh', { cookie })]);
  const statuses = responses.map((response) => response.status).sort();
  assert.deepEqual(statuses, [200, 401]);
  const refused = responses.find((response) => response.status === 401);
  assert.equal((await refused.json()).code, 'REFRESH_TOKEN_REUSED');
  // The reuse revokes the family, so the token the winner received is dead too.
  assert.equal(await live(), 0);
});

test('signing out kills the refresh cookie; the access token lapses within 15 minutes', { skip }, async (t) => {
  const { post, me, cookieOf, login } = await setup(t);
  const response = await login();
  const { access_token: accessToken } = await response.json();
  const cookie = cookieOf(response);

  assert.equal((await post('/logout', { cookie })).status, 204);
  assert.equal((await post('/refresh', { cookie })).status, 401);
  // Access tokens are stateless: still valid until exp, which is why they live 15 minutes
  // and stay in memory only (accepted risk, see docs/auth-security-testing.md).
  assert.equal((await me(accessToken)).status, 200);
  const { iat, exp } = decodeJwt(accessToken);
  assert.equal(exp - iat, 15 * 60);
});
