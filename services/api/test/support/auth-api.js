// Starts the real app on a throwaway PostgreSQL schema for the Auth/Users integration tests.
//
//   const api = await startAuthApi(t);
//   const { accessToken } = await api.signIn('admin@cinema.local');
//   const response = await api.request('GET', '/api/admin/users', { token: accessToken });
//
// Needs AUTH_TEST_DATABASE_URL (or DATABASE_URL in CI) pointing at a local database.
// Each call creates its own schema and drops it afterwards, so tests can run in any order.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import knex from 'knex';
import * as prerequisites from '../../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemas from '../../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import * as users from '../../src/db/migrations/20261204000000_create_users.js';
import * as tokens from '../../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import { seed as seedCinemas } from '../../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../../src/db/seeds/20261204000000_users.js';

export const connection = process.env.AUTH_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);
export const skip = !connection && 'Set AUTH_TEST_DATABASE_URL to a local test database';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'Cinema@123';

process.env.JWT_ACCESS_SECRET ??= 'auth-users-integration-secret-'.padEnd(40, 'x');

// Extensions are database-wide. Install them in public first: if a migration installed one
// inside the throwaway schema, dropping that schema would remove it for every other test file
// running at the same time. Two files racing to create one is fine: the loser just reuses it.
async function ensureExtensions(db) {
  for (const name of ['btree_gist', 'citext']) {
    try {
      await db.raw('CREATE EXTENSION IF NOT EXISTS ?? WITH SCHEMA public', [name]);
    } catch (error) {
      if (!['23505', '42710'].includes(error.code)) throw error;
    }
  }
}

export async function startAuthApi(t) {
  assert.match(new URL(connection).hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');
  const { createApp } = await import('../../src/app.js');
  const schema = `auth_api_${randomUUID().replaceAll('-', '')}`;
  const db = knex({ client: 'pg', connection, searchPath: [schema, 'public'], pool: { min: 0, max: 4 } });
  t.after(async () => {
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    } finally {
      await db.destroy();
    }
  });
  await ensureExtensions(db);
  await db.raw('CREATE SCHEMA ??', [schema]);
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    for (const migration of [prerequisites, cinemas, rooms, users, tokens]) await migration.up(trx);
    await seedCinemas(trx);
    await seedUsers(trx);
  });

  // Verification emails are captured instead of calling the notification service.
  const emails = [];
  const server = createApp({
    database: db,
    allowedOrigins: [ORIGIN],
    logLevel: 'silent',
    sendVerificationEmail: async (user, token) => { emails.push({ to: user.email, token }); },
  }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  // Sends JSON with the SPA's origin; `body` is serialised, `raw` is sent as is.
  async function request(method, path, { token, cookie, body, raw, headers = {} } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        ...((body !== undefined || raw !== undefined) && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
        ...(cookie && { cookie: `refresh_token=${cookie}` }),
        ...headers,
      },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      body: text ? JSON.parse(text) : null,
      cookie: /^refresh_token=([^;]*)/.exec(response.headers.get('set-cookie') ?? '')?.[1],
    };
  }

  async function signIn(email, password = PASSWORD) {
    const response = await request('POST', '/api/auth/login', { body: { email, password } });
    assert.equal(response.status, 200, `sign in as ${email}: ${JSON.stringify(response.body)}`);
    return { accessToken: response.body.access_token, cookie: response.cookie, user: response.body.user };
  }

  const userId = async (email) => (await db('users').where({ email }).first('id')).id;
  const liveSessions = async (id) => Number((await db('refresh_tokens').where({ user_id: id })
    .whereNull('revoked_at').count().first()).count);

  return { db, emails, request, signIn, userId, liveSessions };
}

// Asserts the status and, when given, the error code of a response.
export function expectError(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  if (code) assert.equal(response.body.code, code);
}
