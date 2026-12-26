import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { createApp } from '../src/app.js';
import { verifyAccessToken } from '../src/auth/tokens.js';
import { loadAuthConfig } from '../src/config/env.js';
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

test('login against the seeded users on PostgreSQL', {
  skip: !connection && 'Set AUTH_TEST_DATABASE_URL to a local test database',
}, async (t) => {
  const target = new URL(connection);
  assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');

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
  const schema = `auth_login_${randomUUID().replaceAll('-', '')}`;
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [prerequisites, cinemas, rooms, users, tokens]) {
    await migration.up(trx);
  }
  await seedCinemas(trx);
  await seedUsers(trx);

  const server = createApp({ database: trx }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const login = (email, password) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const config = loadAuthConfig();

  // Every seeded role can sign in; the token carries the role and cinema.
  const manager = await trx('users').where({ role: 'manager' }).first();
  for (const email of ['admin@cinema.local', 'Manager.SaoMai@cinema.local', 'staff.saomai@cinema.local', 'customer@cinema.local']) {
    const response = await login(email, 'Cinema@123');
    assert.equal(response.status, 200, email);
    const body = await response.json();
    const principal = await verifyAccessToken(body.access_token, { config });
    assert.equal(principal.role, body.user.role);
    assert.equal(principal.cinema_id, body.user.cinema_id);
    if (body.user.role === 'manager') assert.equal(principal.cinema_id, manager.cinema_id);
  }

  // Unverified customer: right password, but not allowed yet.
  const unverified = await login('customer.unverified@cinema.local', 'Cinema@123');
  assert.equal(unverified.status, 403);
  assert.equal((await unverified.json()).code, 'EMAIL_NOT_VERIFIED');

  // Disabled account.
  await trx('users').where({ email: 'staff.saomai@cinema.local' }).update({ disabled_at: trx.fn.now() });
  assert.equal((await login('staff.saomai@cinema.local', 'Cinema@123')).status, 403);

  // Four wrong passwords are counted, the fifth locks the account in the database.
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    assert.equal((await login('customer@cinema.local', 'wrong')).status, 401);
  }
  assert.equal((await trx('users').where({ email: 'customer@cinema.local' }).first()).failed_login_count, 4);
  const locked = await login('customer@cinema.local', 'wrong');
  assert.equal(locked.status, 423);
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
  const lockedRow = await trx('users').where({ email: 'customer@cinema.local' }).first();
  assert.equal(lockedRow.failed_login_count, 0);
  assert.ok(lockedRow.locked_until > new Date());
  assert.equal((await login('customer@cinema.local', 'Cinema@123')).status, 423);

  // Once the lock has expired, the right password works and clears the lock.
  await trx('users').where({ id: lockedRow.id }).update({ locked_until: trx.raw("now() - interval '1 second'"), failed_login_count: 2 });
  assert.equal((await login('customer@cinema.local', 'Cinema@123')).status, 200);
  const cleared = await trx('users').where({ id: lockedRow.id }).first();
  assert.equal(cleared.failed_login_count, 0);
  assert.equal(cleared.locked_until, null);
});
