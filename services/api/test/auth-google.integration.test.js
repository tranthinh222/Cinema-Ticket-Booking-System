import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import express from 'express';
import { createAuthModule } from '../src/auth/router.js';
import { loadAuthConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemas from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import * as users from '../src/db/migrations/20261204000000_create_users.js';
import * as tokens from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import * as google from '../src/db/migrations/20261228000000_add_google_login.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';

const connection = process.env.AUTH_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);
const origin = 'http://localhost:5173';

test('Google sign-in creates and links only customer accounts in PostgreSQL', {
  skip: !connection && 'Set AUTH_TEST_DATABASE_URL to a local test database',
}, async (t) => {
  assert.match(new URL(connection).hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');
  const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
  const trx = await db.transaction();
  t.after(async () => {
    try { await trx.rollback(); } finally { await db.destroy(); }
  });
  const schema = `auth_google_${randomUUID().replaceAll('-', '')}`;
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [prerequisites, cinemas, rooms, users, tokens, google]) await migration.up(trx);
  await seedCinemas(trx);
  await seedUsers(trx);

  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthModule(trx, {
    tokenOptions: { config: loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') }) },
    googleClientId: '123456-test.apps.googleusercontent.com', allowedOrigins: [origin],
    verifyGoogleToken: async (credential) => ({ sub: credential, email: identity.email,
      email_verified: true, name: 'Khách Google', hd: identity.hd }),
  }).router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const post = (path, credential, cookie) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: credential ? JSON.stringify({ credential }) : undefined,
  });

  const identity = { email: 'new-google@example.com' };
  const created = await post('/google', 'google-sub-1');
  assert.equal(created.status, 200);
  const cookie = created.headers.get('set-cookie').split(';')[0];
  const newUser = await trx('users').where({ email: identity.email }).first();
  assert.equal(newUser.role, 'customer');
  assert.equal(newUser.password_hash, null);
  assert.equal(newUser.google_sub, 'google-sub-1');
  assert.ok(newUser.email_verified_at);
  assert.equal((await post('/refresh', null, cookie)).status, 200);
  assert.equal((await post('/google', 'google-sub-1')).status, 200);
  assert.equal((await trx('users').where({ google_sub: 'google-sub-1' }).count().first()).count, '1');

  identity.email = 'customer@cinema.local';
  assert.equal((await post('/google', 'google-sub-2')).status, 403);
  identity.hd = 'cinema.local';
  const linked = await post('/google', 'google-sub-2');
  assert.equal(linked.status, 200);
  assert.equal((await trx('users').where({ email: identity.email }).first()).google_sub, 'google-sub-2');
  const passwordLogin = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: identity.email, password: 'Cinema@123' }),
  });
  assert.equal(passwordLogin.status, 200);
  assert.equal((await post('/google', 'different-sub')).status, 401);

  identity.email = 'admin@cinema.local';
  assert.equal((await post('/google', 'admin-sub')).status, 403);
  await trx('users').where({ id: newUser.id }).update({ role: 'admin' });
  identity.email = 'new-google@example.com';
  assert.equal((await post('/google', 'google-sub-1')).status, 403);

  await trx('users').where({ email: 'customer@cinema.local' }).update({ disabled_at: trx.fn.now() });
  identity.email = 'customer@cinema.local';
  assert.equal((await post('/google', 'google-sub-2')).status, 403);
});
