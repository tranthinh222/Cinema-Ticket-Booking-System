import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { createAdminBookingStore } from '../src/admin-bookings/store.js';
import { createApp } from '../src/app.js';
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from '../src/auth/tokens.js';
import { up as installPrerequisites } from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import { up as createCinemas } from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import { up as createRooms } from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { up as createMovies } from '../src/db/migrations/20261203000300_create_movie_catalog.js';
import { up as createUsers } from '../src/db/migrations/20261204000000_create_users.js';
import { up as createTokens } from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import { up as createShowtimes } from '../src/db/migrations/20261205000000_create_showtimes.js';
import { up as createSeatHolds } from '../src/db/migrations/20261205000100_create_seat_holds_and_showtime_seats.js';
import { up as createBookings } from '../src/db/migrations/20261206000000_create_booking_and_ticket_tables.js';
import { up as removeRefunds } from '../src/db/migrations/20261220000001_remove_refunds.js';
import { up as addRefunds } from '../src/db/migrations/20261227000000_add_booking_refunds.js';
import { up as addManualRefunds } from '../src/db/migrations/20261229000000_add_manual_refunds.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { seed as seedBookings } from '../src/db/seeds/20261206000000_bookings.js';

const connection = process.env.ADMIN_BOOKINGS_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);
const path = '/api/admin/bookings';
const sameTime = '2026-12-20T10:00:00.000Z';

function verifyTestDatabase() {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_(?:test|admin_bookings_test(?:_[a-z0-9_]+)?)$/);
  assert.equal(Boolean(url.search || url.hash), false);
}

async function setup(trx) {
  const schema = 'admin_booking_' + randomUUID().replaceAll('-', '');
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [
    installPrerequisites, createCinemas, createRooms, createMovies, createUsers, createTokens,
    createShowtimes, createSeatHolds, createBookings, removeRefunds, addRefunds, addManualRefunds,
  ]) {
    await migration(trx);
  }

  await seedCinemas(trx);
  await trx('movies').insert({
    title: 'Booking fixture movie', slug: 'booking-fixture-movie',
    duration_minutes: 90, age_rating: 'P', status: 'now_showing',
  });
  const password = randomBytes(24).toString('hex');
  const original = process.env.SEED_USER_PASSWORD;
  try {
    process.env.SEED_USER_PASSWORD = password;
    await seedUsers(trx);
  } finally {
    if (original === undefined) delete process.env.SEED_USER_PASSWORD;
    else process.env.SEED_USER_PASSWORD = original;
  }
  await seedBookings(trx);

  await trx('bookings').update({ created_at: sameTime });
  const [confirmed, pending, cancelled] = await trx('bookings').orderBy('id');
  const showtimeA = await trx('showtimes').where({ id: confirmed.showtime_id }).first();
  const cinemaB = await trx('cinemas').whereNot({ id: showtimeA.cinema_id }).first();
  const roomB = await trx('rooms').where({ cinema_id: cinemaB.id }).first();
  const [showtimeB] = await trx('showtimes').insert({
    movie_id: showtimeA.movie_id, cinema_id: cinemaB.id, room_id: roomB.id,
    format: showtimeA.format, starts_at: showtimeA.starts_at, ends_at: showtimeA.ends_at,
  }).returning('id');
  const [holdB] = await trx('seat_holds').insert({
    showtime_id: showtimeB.id, token_hash: randomUUID(), expires_at: showtimeA.starts_at,
  }).returning('id');
  const [bookingB] = await trx('bookings').insert({
    code: 'OTHER-CINEMA', showtime_id: showtimeB.id, hold_id: holdB.id,
    customer_name: 'Fixture guest', customer_email: 'guest@example.test', customer_phone: '0000000000',
    seats_amount: 0, combos_amount: 0, total_amount: 0, created_at: sameTime,
  }).returning('*');
  const cinemaA = await trx('cinemas').where({ id: showtimeA.cinema_id }).first();
  const combo = await trx('booking_combos').where({ booking_id: confirmed.id }).first();
  await trx('combos').where({ id: combo.combo_id }).update({ price: combo.unit_price + 10000 });
  await trx('ticket_prices').update({ price: 92000 });

  // The same physical seat can appear in another showtime with a different snapshot.
  const seat = await trx('showtime_seats').where({ showtime_id: showtimeA.id }).orderBy('seat_id').first();
  const [secondShowtime] = await trx('showtimes').insert({
    movie_id: showtimeA.movie_id, cinema_id: cinemaA.id, room_id: showtimeA.room_id,
    format: showtimeA.format, starts_at: showtimeA.starts_at, ends_at: showtimeA.ends_at,
  }).returning('id');
  await trx('showtime_seats').insert({ ...seat, showtime_id: secondShowtime.id, row_label: 'Z' });

  return { cinemaA, cinemaB, confirmed, pending, cancelled, bookingB, combo, password };
}

test('admin booking reads on local PostgreSQL', {
  skip: !connection && 'Set ADMIN_BOOKINGS_TEST_DATABASE_URL to a dedicated local test database',
}, async (t) => {
  verifyTestDatabase();
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');

  const db = knex({ client: 'pg', connection });
  let trx;
  let server;
  try {
    trx = await db.transaction();
    const { cinemaA, cinemaB, confirmed, pending, cancelled, bookingB, combo, password } = await setup(trx);
    server = createApp({ database: trx, refundDemoMode: true }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    async function login(email) {
      const response = await fetch(base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(response.status, 200, 'Fixture login for ' + email);
      const { access_token: token } = await response.json();
      return token;
    }

    const admin = await login('admin@cinema.local');
    const manager = await login('manager.saomai@cinema.local');
    const staff = await login('staff.saomai@cinema.local');
    const customer = await login('customer@cinema.local');
    const { accessToken: otherManager } = await signAccessToken({ id: 99, role: 'manager', cinema_id: cinemaB.id });
    const { accessToken: unassigned } = await signAccessToken({ id: 99, role: 'manager', cinema_id: null });

    async function get(route, { token, status = 200 } = {}) {
      const response = await fetch(base + route, {
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      });
      assert.equal(response.status, status, route);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return response.json();
    }

    await t.test('authenticates both reads and rejects forbidden roles or missing assignments', async () => {
      const { accessToken: expired } = await signAccessToken({ id: 99, role: 'admin' }, {
        now: Date.now() - (ACCESS_TOKEN_TTL_SECONDS + 60) * 1000,
      });
      for (const route of [path, path + '/' + confirmed.id]) {
        assert.equal((await get(route, { status: 401 })).code, 'AUTH_REQUIRED');
        assert.equal((await get(route, { token: 'invalid', status: 401 })).code, 'INVALID_TOKEN');
        assert.equal((await get(route, { token: expired, status: 401 })).code, 'TOKEN_EXPIRED');
        for (const token of [staff, customer, unassigned]) {
          assert.equal((await get(route, { token, status: 403 })).code, 'FORBIDDEN');
        }
      }
    });

    await t.test('admin can filter by cinema and status, or search by exact trimmed code', async () => {
      const all = await get(path, { token: admin });
      assert.equal(all.pagination.total, 4);
      const filtered = await get(path + '?cinema_id=' + cinemaB.id + '&status=pending', { token: admin });
      assert.deepEqual(filtered.data.map(row => row.id), [bookingB.id]);
      assert.equal(filtered.pagination.total, 1);
      const cancelledList = await get(path + '?status=cancelled', { token: admin });
      assert.deepEqual(cancelledList.data.map(row => row.id), [cancelled.id]);
      assert.equal(cancelledList.pagination.total, 1);

      const match = await get(path + '?code=%20DEMOBK01%20', { token: admin });
      assert.deepEqual(match.data, [{
        id: confirmed.id, code: confirmed.code, status: 'confirmed', created_at: sameTime,
        total_amount: confirmed.total_amount, refund_pending: false, cinema: { id: cinemaA.id, name: cinemaA.name },
      }]);
      for (const query of ['code=DEMOBK', 'code=demobk01', 'code=DEMOBK01&status=pending']) {
        const result = await get(path + '?' + query, { token: admin });
        assert.deepEqual(result.data, []);
        assert.equal(result.pagination.total, 0);
      }
    });

    await t.test('scopes list totals and detail to the assigned cinema and rejects cinema filters', async () => {
      const page = await get(path + '?page=2&limit=1', { token: manager });
      assert.deepEqual(page.data.map(row => row.id), [pending.id]);
      assert.deepEqual(page.pagination, { page: 2, limit: 1, offset: 1, total: 3, totalPages: 3 });
      const filtered = await get(path + '?status=pending', { token: manager });
      assert.deepEqual(filtered.data.map(row => row.id), [pending.id]);
      assert.equal(filtered.pagination.total, 1);
      const foreignCode = await get(path + '?code=OTHER-CINEMA', { token: manager });
      assert.deepEqual(foreignCode.data, []);
      assert.equal(foreignCode.pagination.total, 0);

      const secondCinema = await get(path, { token: otherManager });
      assert.deepEqual(secondCinema.data.map(row => row.id), [bookingB.id]);
      assert.equal(secondCinema.pagination.total, 1);
      for (const cinemaId of [cinemaA.id, cinemaB.id]) {
        const result = await get(path + '?cinema_id=' + cinemaId, { token: manager, status: 403 });
        assert.equal(result.code, 'FORBIDDEN');
      }
      assert.equal((await get(path + '/' + confirmed.id, { token: manager })).id, confirmed.id);
      const outside = await get(path + '/' + bookingB.id, { token: manager, status: 404 });
      assert.deepEqual(outside, { error: 'Resource not found', code: 'NOT_FOUND' });
      assert.deepEqual(await get(path + '/2147483647', { token: manager, status: 404 }), outside);
      assert.deepEqual(await get(path + '/' + confirmed.id, { token: otherManager, status: 404 }), outside);
    });

    await t.test('sorts tied timestamps by descending id and preserves totals past the last page', async () => {
      const first = await get(path + '?limit=2', { token: admin });
      const second = await get(path + '?page=2&limit=2', { token: admin });
      const last = await get(path + '?page=3&limit=2', { token: admin });
      assert.deepEqual(first.data.concat(second.data).map(row => row.id), [bookingB.id, cancelled.id, pending.id, confirmed.id]);
      assert.deepEqual(last.data, []);
      assert.deepEqual(last.pagination, { page: 3, limit: 2, offset: 4, total: 4, totalPages: 2 });
    });

    await t.test('returns an allowlisted detail with saved prices and Core lifecycle only', async () => {
      const result = await get(path + '/' + confirmed.id, { token: admin });
      const showtime = await trx('showtimes').where({ id: confirmed.showtime_id }).first();
      const room = await trx('rooms').where({ id: showtime.room_id }).first();
      const savedCombo = await trx('combos').where({ id: combo.combo_id }).first();
      assert.deepEqual(result, {
        id: confirmed.id, code: confirmed.code, status: 'confirmed', created_at: sameTime,
        total_amount: confirmed.total_amount, refund_pending: false, cinema: { id: cinemaA.id, name: cinemaA.name },
        showtime: {
          id: showtime.id, starts_at: showtime.starts_at.toISOString(), format: showtime.format,
          movie_title: 'Booking fixture movie', room_name: room.name,
        },
        seats_amount: confirmed.seats_amount, combos_amount: confirmed.combos_amount,
        seats: [1, 2].map(column_number => ({
          row_label: 'A', column_number, span: 1, seat_type: 'standard', unit_price: 65000,
        })),
        combos: [{ name: savedCombo.name, quantity: combo.quantity, unit_price: combo.unit_price }],
        confirmed_at: confirmed.confirmed_at.toISOString(), cancelled_at: null,
        refund_amount: 0, refund_percent: null, refunded_at: null, manual_refund_reference: null, refund_demo_enabled: true,
        customer_name: confirmed.customer_name, customer_email: confirmed.customer_email, customer_phone: confirmed.customer_phone,
      });

      // A pending booking may already have a payment reference and amount.
      assert.ok(pending.payment_transaction_id && pending.payment_amount);
      const unpaid = await get(path + '/' + pending.id, { token: admin });
      assert.equal(unpaid.status, 'pending');
      assert.equal(unpaid.confirmed_at, null);
      assert.deepEqual(unpaid.combos, []);
      assert.equal(Object.hasOwn(unpaid, 'payment_transaction_id'), false);
      const cancelledDetail = await get(path + '/' + cancelled.id, { token: manager });
      assert.equal(cancelledDetail.status, 'cancelled');
      assert.equal(cancelledDetail.cancelled_at, cancelled.cancelled_at.toISOString());
      await trx('bookings').where({ id: cancelled.id }).update({ refund_amount: Math.floor(cancelled.total_amount * 0.7), refund_percent: 70, refunded_at: trx.fn.now() });
      const refundedDetail = await get(path + '/' + cancelled.id, { token: manager });
      assert.equal(refundedDetail.refund_amount, Math.floor(cancelled.total_amount * 0.7));
      assert.equal(refundedDetail.refund_percent, 70);
      assert.ok(refundedDetail.refunded_at);

      const empty = await get(path + '/' + bookingB.id, { token: admin });
      assert.deepEqual(empty.seats, []);
      assert.deepEqual(empty.combos, []);
    });

    await t.test('lists pending manual refunds and records a transfer once within cinema scope', async () => {
      const amount = Math.floor(cancelled.total_amount * 0.7);
      await trx('bookings').where({ id: cancelled.id }).update({ refund_amount: amount, refund_percent: 70, refunded_at: null });
      const pendingRefunds = await get(path + '?refund=pending', { token: manager });
      assert.deepEqual(pendingRefunds.data.map(row => row.id), [cancelled.id]);
      assert.equal(pendingRefunds.data[0].refund_pending, true);

      async function record(token, reference, expectedStatus) {
        const response = await fetch(base + path + '/' + cancelled.id + '/manual-refund', {
          method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference }),
        });
        assert.equal(response.status, expectedStatus);
        return response.json();
      }
      assert.equal((await record(otherManager, 'BANK-REF-1', 404)).code, 'NOT_FOUND');
      assert.equal((await record(manager, '', 400)).code, 'VALIDATION_ERROR');
      const completed = await record(manager, 'BANK-REF-1', 200);
      assert.equal(completed.manual_refund_reference, 'BANK-REF-1');
      assert.ok(completed.refunded_at);
      assert.deepEqual((await get(path + '?refund=pending', { token: manager })).data, []);
      assert.deepEqual((await get(path + '?refund=completed', { token: manager })).data.map(row => row.id), [cancelled.id]);
      assert.equal((await record(manager, 'BANK-REF-1', 200)).manual_refund_reference, 'BANK-REF-1');
      assert.equal((await record(manager, 'OTHER-REF', 409)).code, 'REFUND_NOT_PENDING');
      const saved = await trx('bookings').where({ id: cancelled.id }).first('manual_refund_by', 'manual_refund_reference');
      assert.ok(saved.manual_refund_by);
      assert.equal(saved.manual_refund_reference, 'BANK-REF-1');
    });

    await t.test('accepts a clearly marked simulated refund only in demo mode', async () => {
      await trx('bookings').where({ id: cancelled.id }).update({ refunded_at: null, manual_refund_reference: null, manual_refund_by: null });
      const response = await fetch(base + path + '/' + cancelled.id + '/manual-refund', {
        method: 'POST', headers: { Authorization: 'Bearer ' + manager, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: 'DEMO-REFUND-123' }),
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).manual_refund_reference, 'DEMO-REFUND-123');
      assert.equal((await get(path + '/' + cancelled.id, { token: manager })).manual_refund_reference, 'DEMO-REFUND-123');
    });

    await t.test('validates list filters, pagination and detail ids', async () => {
      for (const suffix of [
        '?page=0', '?limit=101', '?page=9007199254740991&limit=100',
        '?status=paid', '?status=refunded', '?status=pending&status=confirmed', '?cinema_id=2147483648',
        '?code=%20', '?code=%00', '?sort=status',
        '/0', '/1.5', '/2147483648', '/abc',
      ]) {
        const result = await get(path + suffix, { token: admin, status: 400 });
        assert.equal(result.code, 'VALIDATION_ERROR', suffix);
      }
    });

    await t.test('filters expired bookings and counts only the manager’s assigned cinema', async () => {
      const updated = await trx('bookings').whereIn('id', [pending.id, bookingB.id]).update({ status: 'expired' });
      assert.equal(updated, 2);

      const global = await get(path + '?status=expired', { token: admin });
      assert.equal(global.pagination.total, 2);
      assert.deepEqual(global.data.map(row => row.id), [bookingB.id, pending.id]);

      const scoped = await get(path + '?status=expired&limit=1', { token: manager });
      assert.deepEqual(scoped.pagination, { page: 1, limit: 1, offset: 0, total: 1, totalPages: 1 });
      assert.deepEqual(scoped.data.map(({ id, status }) => ({ id, status })), [{ id: pending.id, status: 'expired' }]);
    });
  } finally {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
    } finally {
      try {
        if (trx) await trx.rollback();
      } finally {
        await db.destroy();
      }
    }
  }
});

test('rejects simulated refund references when demo mode is off', async () => {
  const store = createAdminBookingStore({}, { refundDemoMode: false });
  await assert.rejects(store.confirmManualRefund(1, null, 1, 'DEMO-REFUND-123'),
    { status: 403, code: 'DEMO_REFUND_DISABLED' });
});

test('booking pagination uses one snapshot across a concurrent status update', {
  skip: !connection && 'Set ADMIN_BOOKINGS_TEST_DATABASE_URL to a dedicated local test database',
}, async (t) => {
  verifyTestDatabase();
  const schema = 'admin_booking_snapshot_' + randomUUID().replaceAll('-', '');
  const db = knex({ client: 'pg', connection, searchPath: [schema] });
  try {
    // Committed fixtures let the reader and writer use independent connections.
    await db.schema.createSchema(schema);
    await db.raw(`
      CREATE TABLE cinemas (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE showtimes (id integer PRIMARY KEY, cinema_id integer REFERENCES cinemas);
      CREATE TABLE bookings (
        id integer PRIMARY KEY, code text, status text, created_at timestamptz, total_amount integer,
        refund_amount integer NOT NULL DEFAULT 0, refunded_at timestamptz,
        showtime_id integer REFERENCES showtimes
      );
      INSERT INTO cinemas VALUES (1, 'Fixture cinema');
      INSERT INTO showtimes VALUES (1, 1);
      INSERT INTO bookings (id, code, status, created_at, total_amount, showtime_id)
        VALUES (1, 'SNAPSHOT', 'pending', now(), 65000, 1);
    `);

    let updateCount = 0;
    // Knex creates a separate client from this prototype for transactions.
    const clientPrototype = Object.getPrototypeOf(db.client);
    const runQuery = clientPrototype.query;
    t.mock.method(clientPrototype, 'query', async function (connection, query) {
      const result = await runQuery.call(this, connection, query);
      if (this.config === db.client.config && updateCount === 0 && /select count\("b"\."id"\)/i.test(query.sql)) {
        // Let PostgreSQL commit the update after COUNT completes, but before the
        // store issues its SELECT. Return the genuine COUNT result to the store.
        updateCount = await db('bookings').where({ id: 1 }).update({ status: 'expired' });
      }
      return result;
    });

    const store = createAdminBookingStore(db);
    const list = () => store.list(
      { status: 'pending' }, { page: 1, limit: 20, offset: 0 },
      { apply: (query, column) => query.where(column, 1) },
    );
    const current = await list();
    assert.equal(updateCount, 1);
    assert.equal(current.pagination.total, 1);
    assert.deepEqual(current.data.map(({ id, status }) => ({ id, status })), [{ id: 1, status: 'pending' }]);

    const next = await list();
    assert.equal(next.pagination.total, 0);
    assert.deepEqual(next.data, []);
  } finally {
    try {
      await db.schema.dropSchemaIfExists(schema, true);
    } finally {
      await db.destroy();
    }
  }
});
