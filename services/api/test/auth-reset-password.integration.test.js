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

test('forgot and reset password on PostgreSQL', {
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
  const schema = `auth_reset_${randomUUID().replaceAll('-', '')}`;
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
    sendVerificationEmail: async () => {},
    sendPasswordResetEmail: async (user, token) => { emails.push({ to: user.email, token }); },
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const passCooldown = () => trx('user_tokens').update({ created_at: trx.raw("created_at - interval '2 minutes'") });
  const email = 'customer@cinema.local';
  const login = (password) => post('/login', { email, password });
  const user = await trx('users').where({ email }).first();

  // A signed-in session exists before the reset.
  assert.equal((await login('Cinema@123')).status, 200);
  await trx('refresh_tokens').insert({
    user_id: user.id, token_hash: 'session-before-reset', family_id: randomUUID(), expires_at: trx.raw("now() + interval '1 day'"),
  });

  // Unknown emails get the same answer and nothing is stored or sent.
  assert.equal((await post('/forgot-password', { email: 'nobody@example.com' })).status, 202);
  assert.equal(emails.length, 0);

  // A request stores only the hash of a 30-minute token.
  assert.equal((await post('/forgot-password', { email: 'Customer@Cinema.local' })).status, 202);
  assert.equal(emails.length, 1);
  const [row] = await trx('user_tokens').where({ user_id: user.id, type: 'reset_password' });
  assert.notEqual(row.token_hash, emails[0].token);
  const minutes = (new Date(row.expires_at) - new Date(row.created_at)) / 60_000;
  assert.ok(minutes > 29 && minutes <= 30, `token lives ${minutes} minutes`);

  // During the cooldown no new email is sent; after it, a new link replaces the first.
  assert.equal((await post('/forgot-password', { email })).status, 202);
  assert.equal(emails.length, 1);
  await passCooldown();
  assert.equal((await post('/forgot-password', { email })).status, 202);
  assert.equal(emails.length, 2);
  assert.equal((await post('/reset-password', { token: emails[0].token, password: 'NewPass@123' })).status, 400);

  // An expired link is refused.
  await trx('user_tokens').where({ user_id: user.id, type: 'reset_password' }).whereNull('used_at')
    .update({ created_at: trx.raw("now() - interval '2 hours'"), expires_at: trx.raw("now() - interval '1 hour'") });
  const expired = await post('/reset-password', { token: emails[1].token, password: 'NewPass@123' });
  assert.equal(expired.status, 400);
  assert.equal((await expired.json()).code, 'INVALID_RESET_TOKEN');

  // A locked account can still reset, and the reset lifts the lock.
  await trx('users').where({ id: user.id }).update({ locked_until: trx.raw("now() + interval '10 minutes'"), failed_login_count: 3 });
  await post('/forgot-password', { email });
  assert.equal(emails.length, 3);
  const reset = await post('/reset-password', { token: emails[2].token, password: 'NewPass@123' });
  assert.equal(reset.status, 200);

  // The new password works, the old one does not, and every session was signed out.
  assert.equal((await login('Cinema@123')).status, 401);
  assert.equal((await login('NewPass@123')).status, 200);
  const before = await trx('refresh_tokens').where({ user_id: user.id, token_hash: 'session-before-reset' }).first();
  assert.ok(before.revoked_at, 'sessions from before the reset are revoked');
  const updated = await trx('users').where({ id: user.id }).first();
  assert.equal(updated.failed_login_count, 0);
  assert.equal(updated.locked_until, null);

  // The link works once.
  assert.equal((await post('/reset-password', { token: emails[2].token, password: 'Another@123' })).status, 400);
  assert.equal((await login('NewPass@123')).status, 200);

  // Opening the link proves the email: an unverified account becomes verified.
  const unverified = 'customer.unverified@cinema.local';
  await post('/forgot-password', { email: unverified });
  assert.equal(emails.at(-1).to, unverified);
  assert.equal((await post('/reset-password', { token: emails.at(-1).token, password: 'NewPass@123' })).status, 200);
  assert.equal((await post('/login', { email: unverified, password: 'NewPass@123' })).status, 200);

  // Disabled accounts get no email, and a link issued before disabling stops working.
  const staff = 'staff.saomai@cinema.local';
  await post('/forgot-password', { email: staff });
  const staffToken = emails.at(-1).token;
  await trx('users').where({ email: staff }).update({ disabled_at: trx.fn.now() });
  assert.equal((await post('/reset-password', { token: staffToken, password: 'NewPass@123' })).status, 400);
  const sentBefore = emails.length;
  await passCooldown();
  await post('/forgot-password', { email: staff });
  assert.equal(emails.length, sentBefore);
});
