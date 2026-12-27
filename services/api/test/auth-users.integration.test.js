import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import knex from 'knex';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemas from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import * as users from '../src/db/migrations/20261204000000_create_users.js';
import * as tokens from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { demoUsers, seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';

const connection = process.env.AUTH_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);

test('users and token tables on PostgreSQL', { skip: !connection && 'Set AUTH_TEST_DATABASE_URL to a local test database' }, async (t) => {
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
  const schema = `auth_users_${randomUUID().replaceAll('-', '')}`;
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);

  for (const migration of [prerequisites, cinemas, rooms, users, tokens]) {
    await migration.up(trx);
  }
  await seedCinemas(trx);
  await seedUsers(trx);
  await seedUsers(trx); // idempotent

  const seeded = await trx('users').orderBy('id');
  assert.equal(seeded.length, demoUsers.length);
  assert.deepEqual(new Set(seeded.map(({ role }) => role)), new Set(['customer', 'staff', 'manager', 'admin']));
  for (const user of seeded) {
    assert.equal(user.cinema_id === null, ['customer', 'admin'].includes(user.role));
    assert.ok(await bcrypt.compare('Cinema@123', user.password_hash));
  }
  assert.equal(seeded.filter(({ email_verified_at }) => email_verified_at === null).length, 1);

  const rejects = (promise, code) => assert.rejects(trx.transaction((sp) => promise(sp)), { code });
  const customer = seeded.find(({ role }) => role === 'customer');
  const staff = seeded.find(({ role }) => role === 'staff');
  const base = { password_hash: 'x', full_name: 'Test' };

  // users
  await rejects((sp) => sp('users').insert({ ...base, email: customer.email.toUpperCase() }), '23505'); // citext
  await rejects((sp) => sp('users').insert({ ...base, email: 's@test.local', role: 'staff' }), '23514');
  await rejects((sp) => sp('users').insert({ ...base, email: 'a@test.local', role: 'admin', cinema_id: staff.cinema_id }), '23514');
  await rejects((sp) => sp('users').insert({ ...base, email: 'r@test.local', role: 'root' }), '22P02');
  await rejects((sp) => sp('users').where({ id: customer.id }).update({ failed_login_count: -1 }), '23514');

  // refresh_tokens
  const expires = trx.raw("now() + interval '7 days'");
  const [parent] = await trx('refresh_tokens')
    .insert({ user_id: customer.id, token_hash: 'h1', family_id: 'f1', expires_at: expires })
    .returning('id');
  await trx('refresh_tokens').insert({
    user_id: customer.id, token_hash: 'h2', family_id: 'f1', previous_token_id: parent.id, expires_at: expires,
  });
  const child = (overrides) => ({
    user_id: customer.id, token_hash: randomUUID(), family_id: 'f1', previous_token_id: parent.id, expires_at: expires, ...overrides,
  });
  await rejects((sp) => sp('refresh_tokens').insert(child()), '23505'); // parent rotated twice
  await rejects((sp) => sp('refresh_tokens').insert(child({ family_id: 'f2', previous_token_id: parent.id + 1 })), '23503');
  await rejects((sp) => sp('refresh_tokens').insert(child({ user_id: staff.id, previous_token_id: parent.id + 1 })), '23503');
  await rejects((sp) => sp('refresh_tokens').insert(child({ previous_token_id: null, token_hash: 'h1' })), '23505');
  await rejects((sp) => sp('refresh_tokens').insert(child({ previous_token_id: null, expires_at: trx.raw('now()') })), '23514');

  // user_tokens
  const userToken = { user_id: customer.id, type: 'verify_email', token_hash: 'u1', expires_at: expires };
  await trx('user_tokens').insert(userToken);
  await rejects((sp) => sp('user_tokens').insert(userToken), '23505');
  await rejects((sp) => sp('user_tokens').insert({ ...userToken, token_hash: 'u2', type: 'magic_link' }), '22P02');
  await rejects((sp) => sp('user_tokens').insert({ ...userToken, token_hash: 'u3', expires_at: trx.raw('now()') }), '23514');

  // Rollback removes the auth tables and types; re-applying works.
  await tokens.down(trx);
  await users.down(trx);
  for (const relation of ['users', 'refresh_tokens', 'user_tokens']) {
    const { rows: [result] } = await trx.raw('SELECT to_regclass(?) AS relation', [`${schema}.${relation}`]);
    assert.equal(result.relation, null);
  }
  await users.up(trx);
  await tokens.up(trx);
});
