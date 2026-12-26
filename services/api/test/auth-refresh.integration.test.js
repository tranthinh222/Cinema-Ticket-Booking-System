import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { createApp } from '../src/app.js';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemas from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import * as users from '../src/db/migrations/20261204000000_create_users.js';
import * as tokens from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';

const connection = process.env.AUTH_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);
process.env.JWT_ACCESS_SECRET ??= 'integration-test-secret-'.padEnd(40, 'x');
const origin = 'http://localhost:5173';

test('refresh token sessions on PostgreSQL', {
  skip: !connection && 'Set AUTH_TEST_DATABASE_URL to a local test database',
}, async (t) => {
  assert.match(new URL(connection).hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');
  const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
  const trx = await db.transaction();
  t.after(async () => {
    try {
      await trx.rollback();
    } finally {
      await db.destroy();
    }
  });
  // Everything happens in a throwaway schema inside a transaction that is rolled back.
  const schema = `auth_refresh_${randomUUID().replaceAll('-', '')}`;
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [prerequisites, cinemas, rooms, users, tokens]) await migration.up(trx);
  await seedCinemas(trx);
  await seedUsers(trx);

  const server = createApp({ database: trx, allowedOrigins: [origin] }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const post = (path, { cookie, body } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', ...(cookie && { cookie: `refresh_token=${cookie}` }) },
    body: body && JSON.stringify(body),
  });
  const cookieOf = (response) => /^refresh_token=([^;]+)/.exec(response.headers.get('set-cookie'))?.[1];
  const login = async (email = 'customer@cinema.local') => cookieOf(await post('/login', { body: { email, password: 'Cinema@123' } }));
  const refresh = (cookie) => post('/refresh', { cookie });
  const live = async (userId) => Number((await trx('refresh_tokens').where({ user_id: userId })
    .whereNull('revoked_at').where('expires_at', '>', trx.fn.now()).count().first()).count);
  const customer = await trx('users').where({ email: 'customer@cinema.local' }).first();

  // Sign-in stores a hash, never the cookie value.
  const first = await login();
  const [row] = await trx('refresh_tokens').where({ user_id: customer.id });
  assert.notEqual(row.token_hash, first);
  assert.equal(row.previous_token_id, null);

  // Rotation: a new cookie in the same family, linked to the old one.
  const rotated = await refresh(first);
  assert.equal(rotated.status, 200);
  const second = cookieOf(rotated);
  const chain = await trx('refresh_tokens').where({ user_id: customer.id }).orderBy('id');
  assert.equal(chain.length, 2);
  assert.equal(chain[1].family_id, chain[0].family_id);
  assert.equal(chain[1].previous_token_id, chain[0].id);
  assert.ok(chain[0].revoked_at);

  // Another device signs in: a separate family.
  const otherDevice = await login();
  assert.equal(await live(customer.id), 2);

  // Replaying the old cookie ends that sign-in, including the newest token, but not the other device.
  const replay = await refresh(first);
  assert.equal(replay.status, 401);
  assert.equal((await replay.json()).code, 'REFRESH_TOKEN_REUSED');
  assert.equal((await refresh(second)).status, 401);
  assert.equal(await live(customer.id), 1);
  assert.equal((await refresh(otherDevice)).status, 200);

  // Logout revokes the session; its cookie no longer works.
  const third = await login();
  assert.equal((await post('/logout', { cookie: third })).status, 204);
  assert.equal((await refresh(third)).status, 401);

  // An expired token is refused.
  const fourth = await login();
  await trx('refresh_tokens').whereNull('revoked_at').update({
    created_at: trx.raw("now() - interval '8 days'"), expires_at: trx.raw("now() - interval '1 day'"),
  });
  assert.equal((await (await refresh(fourth)).json()).code, 'INVALID_REFRESH_TOKEN');

  // A disabled account cannot refresh, and its session is revoked.
  const fifth = await login();
  await trx('users').where({ id: customer.id }).update({ disabled_at: trx.fn.now() });
  assert.equal((await refresh(fifth)).status, 403);
  assert.equal(await live(customer.id), 0);

  // A new role is in the next access token at once.
  const staffToken = await login('manager.saomai@cinema.local');
  const manager = await trx('users').where({ email: 'manager.saomai@cinema.local' }).first();
  await trx('users').where({ id: manager.id }).update({ role: 'staff' });
  assert.equal((await (await refresh(staffToken)).json()).user.role, 'staff');
});
