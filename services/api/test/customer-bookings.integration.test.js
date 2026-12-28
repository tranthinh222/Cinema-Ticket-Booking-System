import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { createApp } from '../src/app.js';
import { up as prerequisites } from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import { up as cinemas } from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import { up as rooms } from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { up as movies } from '../src/db/migrations/20261203000300_create_movie_catalog.js';
import { up as users } from '../src/db/migrations/20261204000000_create_users.js';
import { up as createTokens } from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import { up as showtimes } from '../src/db/migrations/20261205000000_create_showtimes.js';
import { up as holds } from '../src/db/migrations/20261205000100_create_seat_holds_and_showtime_seats.js';
import { up as bookings } from '../src/db/migrations/20261206000000_create_booking_and_ticket_tables.js';
import { up as removeRefunds } from '../src/db/migrations/20261220000001_remove_refunds.js';
import { up as addRefunds } from '../src/db/migrations/20261227000000_add_booking_refunds.js';
import { up as addManualRefunds } from '../src/db/migrations/20261229000000_add_manual_refunds.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { seed as seedBookings } from '../src/db/seeds/20261206000000_bookings.js';
import { createGuestBookingStore } from '../src/guest-bookings/store.js';

const connection = process.env.CUSTOMER_BOOKINGS_TEST_DATABASE_URL;
const path = '/api/bookings/mine';
const ownerEmail = 'customer@cinema.local';
const otherEmail = 'other-customer@example.test';
const emptyEmail = 'empty-customer@example.test';
const createdAt = '2026-12-20T10:00:00.000Z';

async function setup(trx, password) {
  const schema = 'customer_history_' + randomUUID().replaceAll('-', '');
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migrate of [prerequisites, cinemas, rooms, movies, users, createTokens, showtimes, holds, bookings, removeRefunds, addRefunds, addManualRefunds]) {
    await migrate(trx);
  }
  await seedCinemas(trx);
  await trx('movies').insert({
    title: 'Phim lịch sử đặt vé', slug: 'history-test-movie',
    duration_minutes: 90, age_rating: 'P', status: 'now_showing',
  });
  const originalPassword = process.env.SEED_USER_PASSWORD;
  try {
    process.env.SEED_USER_PASSWORD = password;
    await seedUsers(trx);
  } finally {
    if (originalPassword === undefined) delete process.env.SEED_USER_PASSWORD;
    else process.env.SEED_USER_PASSWORD = originalPassword;
  }
  const owner = await trx('users').where({ email: ownerEmail }).first();
  const [other] = await trx('users').insert([otherEmail, emptyEmail].map((email) => ({
    email, full_name: 'Khách thử nghiệm', role: 'customer',
    password_hash: owner.password_hash, email_verified_at: trx.fn.now(),
  }))).returning('id');

  await seedBookings(trx);
  await trx('bookings').update({ created_at: createdAt });
  const confirmed = await trx('bookings').where({ code: 'DEMOBK01' }).first();
  const showtime = await trx('showtimes').where({ id: confirmed.showtime_id }).first();
  const [otherHold] = await trx('seat_holds').insert({
    user_id: other.id, showtime_id: showtime.id, token_hash: randomUUID(),
    expires_at: trx.raw("now() - interval '1 hour'"), released_at: trx.fn.now(),
  }).returning('id');
  await trx('bookings').insert({
    code: 'OTHER-CUSTOMER', user_id: other.id, showtime_id: showtime.id, hold_id: otherHold.id,
    customer_name: owner.full_name, customer_email: owner.email, customer_phone: owner.phone,
    status: 'expired', seats_amount: 0, total_amount: 0, created_at: createdAt,
  });
  await trx('bookings').where({ code: 'DEMOBK02' }).update({ customer_email: owner.email });
  // Catalog changes must not change the total captured by an existing booking.
  await trx('ticket_prices').update({ price: 99000 });
  await trx('combos').update({ price: 88000 });
  return { owner, confirmed, showtime };
}

test('customer booking history over HTTP and PostgreSQL', {
  skip: !connection && 'Set CUSTOMER_BOOKINGS_TEST_DATABASE_URL to a dedicated local test database',
}, async (t) => {
  const url = new URL(connection);
  assert.match(url.protocol, /^postgres(?:ql)?:$/);
  assert.match(url.hostname, /^(?:localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_customer_bookings_test(?:_[a-z0-9_]+)?$/);
  assert.equal(Boolean(url.search || url.hash), false);
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
  const password = randomBytes(24).toString('hex');
  const database = knex({ client: 'pg', connection });
  let trx;
  let server;
  t.after(async () => {
    try {
      if (server) await new Promise((resolve) => server.close(resolve));
      await trx?.rollback();
    } finally {
      await database.destroy();
    }
  });
  trx = await database.transaction();
  const { owner, confirmed, showtime } = await setup(trx, password);
  const refunds = [];
  const emails = [];
  const cancellationStore = createGuestBookingStore(trx, {
    paymentClient: { refundPayment: async (payload) => { refunds.push(payload); return { refunded_at: new Date().toISOString() }; } },
    sendCancellationEmail: async (payload) => { emails.push(payload); },
  });
  server = createApp({ database: trx, cancellationStore }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;

  async function login(email) {
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).access_token;
  }

  async function history(token, suffix = '', status = 200) {
    const response = await fetch(base + path + suffix, {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.status, status);
    return response.json();
  }

  async function lookup(code, accessToken, status) {
    const response = await fetch(`${base}/api/guest-bookings/${code}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }

  const token = await login(ownerEmail);
  await t.test('requires a session and limits the endpoint to customers', async () => {
    assert.equal((await history(null, '?limit=0', 401)).code, 'AUTH_REQUIRED');
    for (const email of ['admin@cinema.local', 'manager.saomai@cinema.local', 'staff.saomai@cinema.local']) {
      assert.equal((await history(await login(email), '?limit=0', 403)).code, 'FORBIDDEN');
    }
  });

  await t.test('bounds pagination and rejects client-supplied ownership fields', async () => {
    for (const query of ['?page=0', '?limit=101', '?page=1&page=2', '?page=9007199254740991&limit=100',
      '?user_id=' + owner.id, '?email=' + ownerEmail]) {
      assert.equal((await history(token, query, 400)).code, 'VALIDATION_ERROR');
    }
  });

  await t.test('only includes bookings owned by the session subject in pages and totals', async () => {
    const first = await history(token, '?limit=1');
    const second = await history(token, '?page=2&limit=1');
    const last = await history(token, '?page=3&limit=1');
    assert.deepEqual([...first.data, ...second.data].map(({ code, status }) => [code, status]), [
      ['DEMOBK03', 'cancelled'], ['DEMOBK01', 'confirmed'],
    ]);
    for (const [index, page] of [first, second, last].entries()) {
      assert.deepEqual(page.pagination, { page: index + 1, limit: 1, offset: index, total: 2, totalPages: 2 });
    }
    assert.deepEqual(last.data, []);
    const other = await history(await login(otherEmail));
    assert.deepEqual(other.data.map(({ code, status }) => [code, status]), [['OTHER-CUSTOMER', 'expired']]);
    assert.equal(other.pagination.total, 1);
    assert.deepEqual(await history(await login(emptyEmail)), {
      data: [], pagination: { page: 1, limit: 20, offset: 0, total: 0, totalPages: 0 },
    });
  });

  await t.test('looks up an account booking only for its owner', async () => {
    assert.equal((await lookup('DEMOBK01', null, 404)).code, 'BOOKING_NOT_FOUND');
    assert.equal((await lookup('DEMOBK01', await login(otherEmail), 404)).code, 'BOOKING_NOT_FOUND');
    const owned = await lookup('DEMOBK01', token, 200);
    assert.equal(owned.code, 'DEMOBK01');
    assert.equal(owned.accountBooking, true);
    assert.equal(typeof owned.cancellation.eligible, 'boolean');
    assert.equal(Object.hasOwn(owned, 'customer_phone'), false);
    assert.equal((await lookup('OTHER-CUSTOMER', token, 404)).code, 'BOOKING_NOT_FOUND');
    const guest = await lookup('DEMOBK02', token, 200);
    assert.equal(guest.accountBooking, false);
  });

  await t.test('returns only the history DTO and preserves saved amounts and seat positions', async () => {
    const { data: [, row] } = await history(token);
    const room = await trx('rooms').where({ id: showtime.room_id }).first('name');
    const cinema = await trx('cinemas').where({ id: showtime.cinema_id }).first('name');
    assert.deepEqual(row, {
      code: 'DEMOBK01',
      status: 'confirmed',
      created_at: createdAt,
      total_amount: confirmed.total_amount,
      refund_amount: 0,
      refund_percent: null,
      refunded_at: null,
      refund_simulated: false,
      cancellation: {
        eligible: false, refundPercent: 0, refundAmount: 0,
        fullRefundDeadline: new Date(showtime.starts_at.getTime() - 24 * 3_600_000).toISOString(),
        deadline: new Date(showtime.starts_at.getTime() - 3 * 3_600_000).toISOString(),
      },
      showtime: {
        starts_at: showtime.starts_at.toISOString(), format: showtime.format,
        movie_title: 'Phim lịch sử đặt vé', room_name: room.name, cinema_name: cinema.name,
      },
      seats: [{ label: 'A1', seat_type: 'standard' }, { label: 'A2', seat_type: 'standard' }],
    });
  });

  await t.test('only the owner cancels an unchecked paid booking, with one refund', async () => {
    const start = new Date(Date.now() + 40 * 24 * 3_600_000);
    await trx('showtimes').where({ id: showtime.id }).update({ starts_at: start, ends_at: new Date(start.getTime() + 90 * 60_000) });
    async function cancel(code, accessToken) {
      return fetch(`${base}/api/bookings/mine/${code}/cancel`, {
        method: 'POST', headers: { Authorization: `Bearer ${accessToken}` },
      });
    }
    assert.equal((await cancel(confirmed.code, await login(otherEmail))).status, 404);
    assert.equal((await cancel(confirmed.code, token)).status, 409);
    await trx('tickets').where({ booking_id: confirmed.id }).update({ checked_in_at: null, checked_in_by: null });
    assert.equal((await cancel(confirmed.code, token)).status, 200);
    const saved = await trx('bookings').where({ id: confirmed.id }).first();
    assert.equal(saved.status, 'cancelled');
    assert.equal(saved.refund_amount, confirmed.total_amount);
    assert.equal(saved.refund_percent, 100);
    assert.ok(saved.refunded_at);
    assert.equal((await trx('tickets').where({ booking_id: confirmed.id, status: 'active' }).count('id as count').first()).count, '0');
    assert.equal(refunds.length, 1);
    assert.equal(emails.length, 1);
    assert.equal((await cancel(confirmed.code, token)).status, 409);
    assert.equal(refunds.length, 1);
    const admin = await trx('users').where({ role: 'admin' }).first('id');
    await trx('bookings').where({ id: confirmed.id }).update({ manual_refund_reference: 'DEMO-REFUND-123', manual_refund_by: admin.id });
    const updatedHistory = await history(token);
    assert.equal(updatedHistory.data.find(({ code }) => code === confirmed.code).refund_simulated, true);
    assert.equal((await cancellationStore.lookup(confirmed.code, owner.id)).refundSimulated, true);
  });
});

test('OpenAPI publishes protected customer history and cancellation', async (t) => {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/openapi.json');
  assert.equal(response.status, 200);
  const { paths } = await response.json();
  assert.deepEqual(Object.keys(paths[path]), ['get']);
  assert.deepEqual(paths[path].get.security, [{ bearerAuth: [] }]);
  assert.deepEqual(paths[path].get.parameters.map(({ name }) => name).sort(), ['limit', 'page']);
  assert.deepEqual(Object.keys(paths[path].get.responses), ['200', '400', '401', '403']);
  assert.deepEqual(paths[`${path}/{code}/cancel`].post.security, [{ bearerAuth: [] }]);
});
