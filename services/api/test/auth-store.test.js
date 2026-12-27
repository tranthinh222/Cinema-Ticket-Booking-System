import assert from 'node:assert/strict';
import { test } from 'node:test';
import knex from 'knex';
import { createAuthStore, LOCK_MINUTES, MAX_FAILED_LOGINS, toPublicUser } from '../src/auth/store.js';
import { publicUserSchema } from '../src/auth/schemas.js';

const row = {
  id: 4,
  email: 'customer@cinema.local',
  password_hash: '$2b$10$secret',
  full_name: 'Khách hàng mẫu',
  phone: '0900000001',
  role: 'customer',
  cinema_id: null,
  email_verified_at: new Date('2026-12-04T00:00:00Z'),
  failed_login_count: 2,
  locked_until: null,
  disabled_at: null,
};

test('toPublicUser exposes only public fields', () => {
  const user = toPublicUser(row);
  assert.deepEqual(user, {
    id: 4,
    email: 'customer@cinema.local',
    full_name: 'Khách hàng mẫu',
    phone: '0900000001',
    role: 'customer',
    cinema_id: null,
    email_verified: true,
  });
  assert.ok(publicUserSchema.safeParse(user).success);
  assert.doesNotMatch(JSON.stringify(user), /password|secret|failed_login|locked|disabled/);
});

test('toPublicUser reports unverified emails and missing optional fields', () => {
  const user = toPublicUser({ ...row, email_verified_at: null, phone: undefined, cinema_id: undefined });
  assert.equal(user.email_verified, false);
  assert.equal(user.phone, null);
  assert.equal(user.cinema_id, null);
});

test('store queries use bound parameters and select sign-in columns', () => {
  // A query builder without a connection is enough to inspect the generated SQL.
  const queries = [];
  const builder = knex({ client: 'pg' });
  const database = (table) => {
    const query = builder(table);
    const first = query.first.bind(query);
    query.first = (...columns) => {
      const built = first(...columns).toSQL();
      queries.push(built);
      return built;
    };
    return query;
  };
  const store = createAuthStore(database);

  store.findUserByEmail("x' OR 1=1 --");
  store.findUserById(9);
  const [byEmail, byId] = queries;
  assert.match(byEmail.sql, /from "users" where "email" = \? limit \?/);
  assert.deepEqual(byEmail.bindings, ["x' OR 1=1 --", 1]);
  assert.match(byEmail.sql, /"password_hash"/);
  assert.doesNotMatch(byEmail.sql, /failed_login_count/);
  assert.match(byId.sql, /where "id" = \?/);
  assert.deepEqual(byId.bindings, [9, 1]);
});

test('failed logins are counted and locked in one atomic update', async () => {
  const builder = knex({ client: 'pg' });
  let sql;
  const database = Object.assign((table) => {
    const query = builder(table);
    query.update = (...args) => {
      sql = builder.queryBuilder().from(table).where(query._statements[0].column, query._statements[0].value)
        .update(...args).toSQL();
      return Promise.resolve([{ locked_until: null }]);
    };
    return query;
  }, { raw: builder.raw.bind(builder), fn: builder.fn });

  assert.equal(await createAuthStore(database).recordFailedLogin(4), null);
  assert.match(sql.sql, /^update "users" set "failed_login_count" = CASE WHEN failed_login_count \+ 1 >= \? THEN 0/);
  assert.match(sql.sql, /"locked_until" = CASE WHEN failed_login_count \+ 1 >= \? THEN now\(\) \+ make_interval\(mins => \?\)/);
  assert.match(sql.sql, /where "id" = \? returning "locked_until"$/);
  assert.deepEqual(sql.bindings, [MAX_FAILED_LOGINS, MAX_FAILED_LOGINS, LOCK_MINUTES, 4]);
});
