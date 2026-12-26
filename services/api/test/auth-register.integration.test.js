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

test('register, verify and resend on PostgreSQL', {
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
  const schema = `auth_register_${randomUUID().replaceAll('-', '')}`;
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [prerequisites, cinemas, rooms, users, tokens]) {
    await migration.up(trx);
  }
  await seedCinemas(trx);
  await seedUsers(trx);

  const emails = [];
  const server = createApp({
    database: trx,
    sendVerificationEmail: async (user, token) => { emails.push({ to: user.email, token }); },
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const account = { email: 'new.customer@example.com', password: 'Cinema@123', full_name: 'Khách mới' };
  const login = () => post('/login', { email: account.email, password: account.password });
  const passCooldown = () => trx('user_tokens').update({ created_at: trx.raw("created_at - interval '2 minutes'") });

  // Register, then sign in only after verification.
  const created = await post('/register', account);
  assert.equal(created.status, 201);
  const { user } = await created.json();
  assert.equal(user.role, 'customer');
  const stored = await trx('users').where({ id: user.id }).first();
  assert.notEqual(stored.password_hash, account.password);
  assert.equal((await login()).status, 403);

  // The email is unique whatever its case, and the failed insert changes nothing.
  assert.equal((await post('/register', { ...account, email: 'NEW.Customer@example.com' })).status, 409);
  assert.equal((await trx('user_tokens').where({ user_id: user.id })).length, 1);

  // Only the hash is stored.
  const [{ token }] = emails;
  const [row] = await trx('user_tokens').where({ user_id: user.id });
  assert.notEqual(row.token_hash, token);

  // Resend: ignored during the cooldown, then replaces the first link.
  assert.equal((await post('/resend-verification', { email: account.email })).status, 202);
  assert.equal(emails.length, 1);
  await passCooldown();
  assert.equal((await post('/resend-verification', { email: account.email })).status, 202);
  assert.equal(emails.length, 2);
  assert.equal((await post('/verify-email', { token })).status, 400);

  // An expired link is refused.
  await trx('user_tokens').where({ user_id: user.id }).update({
    created_at: trx.raw("now() - interval '25 hours'"), expires_at: trx.raw("now() - interval '1 hour'"),
  });
  assert.equal((await post('/verify-email', { token: emails[1].token })).status, 400);
  assert.equal((await login()).status, 403);

  // A fresh link verifies the account; opening it twice is harmless.
  await post('/resend-verification', { email: account.email });
  assert.equal(emails.length, 3);
  assert.equal((await post('/verify-email', { token: emails[2].token })).status, 200);
  assert.equal((await post('/verify-email', { token: emails[2].token })).status, 200);
  assert.equal((await login()).status, 200);

  // Nothing is sent to verified or unknown accounts.
  await passCooldown();
  for (const email of [account.email, 'nobody@example.com']) {
    assert.equal((await post('/resend-verification', { email })).status, 202);
  }
  assert.equal(emails.length, 3);
});
