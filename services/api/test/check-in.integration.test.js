import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { createApp } from '../src/app.js';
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
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { seed as seedBookings } from '../src/db/seeds/20261206000000_bookings.js';

// Same safety rules as the other integration tests: local, dedicated test database only.
const connection = process.env.CHECK_IN_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);

function verifyTestDatabase() {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_(?:test|check_in_test(?:_[a-z0-9_]+)?)$/);
  assert.equal(Boolean(url.search || url.hash), false);
}

// One sold seat with an active ticket in its own showtime.
async function createTicket(trx, { roomId, cinemaId, movieId, startsAt, endsAt, qrToken, code }) {
  const [showtime] = await trx('showtimes').insert({
    movie_id: movieId, room_id: roomId, cinema_id: cinemaId, format: '2D',
    starts_at: startsAt, ends_at: endsAt, status: 'on_sale',
  }).returning('id');
  const seat = await trx('seats').where({ room_id: roomId }).orderBy('id').first();
  await trx('showtime_seats').insert({
    showtime_id: showtime.id, seat_id: seat.id, room_id: roomId, row_label: seat.row_label,
    column_number: seat.column_number, span: seat.span, seat_type: seat.seat_type, status: 'sold',
  });
  const [hold] = await trx('seat_holds').insert({
    showtime_id: showtime.id, token_hash: randomUUID(), expires_at: startsAt, released_at: trx.fn.now(),
  }).returning('id');
  const [booking] = await trx('bookings').insert({
    code, showtime_id: showtime.id, hold_id: hold.id,
    customer_name: 'Fixture guest', customer_email: 'guest@example.test', customer_phone: '0900000009',
    status: 'confirmed', seats_amount: 65000, combos_amount: 0, total_amount: 65000, confirmed_at: trx.fn.now(),
  }).returning('id');
  await trx('booking_seats').insert({
    booking_id: booking.id, showtime_id: showtime.id, seat_id: seat.id, seat_type: seat.seat_type, price: 65000,
  });
  await trx('tickets').insert({ booking_id: booking.id, showtime_id: showtime.id, seat_id: seat.id, qr_token: qrToken });
}

async function setup(trx) {
  const schema = 'check_in_' + randomUUID().replaceAll('-', '');
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [
    installPrerequisites, createCinemas, createRooms, createMovies, createUsers, createTokens,
    createShowtimes, createSeatHolds, createBookings, removeRefunds,
  ]) {
    await migration(trx);
  }
  await seedCinemas(trx);
  await trx('movies').insert({
    title: 'Check-in fixture movie', slug: 'check-in-fixture-movie',
    duration_minutes: 100, age_rating: 'P', status: 'now_showing',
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
  await seedBookings(trx); // demo-qr-token-001 (unused), -002 (used), -003 (cancelled)

  const movie = await trx('movies').first('id');
  const saoMai = await trx('cinemas').where({ slug: 'cinema-demo-sao-mai' }).first('id');
  const haiAu = await trx('cinemas').where({ slug: 'cinema-demo-hai-au' }).first('id');
  const saoMaiRoom = await trx('rooms').where({ cinema_id: saoMai.id }).first('id');
  const haiAuRoom = await trx('rooms').where({ cinema_id: haiAu.id }).first('id');
  const hour = 3_600_000;
  await createTicket(trx, {
    roomId: haiAuRoom.id, cinemaId: haiAu.id, movieId: movie.id, code: 'OTHER-CINEMA',
    startsAt: new Date(Date.now() + hour), endsAt: new Date(Date.now() + 3 * hour), qrToken: 'foreign-cinema-qr-001',
  });
  await createTicket(trx, {
    roomId: saoMaiRoom.id, cinemaId: saoMai.id, movieId: movie.id, code: 'ENDED-SHOW',
    startsAt: new Date(Date.now() - 4 * hour), endsAt: new Date(Date.now() - 2 * hour), qrToken: 'ended-showtime-qr-01',
  });
  const staff = await trx('users').where({ email: 'staff.saomai@cinema.local' }).first('id');
  return { password, staffId: staff.id };
}

test('ticket check-in on local PostgreSQL', {
  skip: !connection && 'Set CHECK_IN_TEST_DATABASE_URL to a dedicated local test database',
}, async (t) => {
  verifyTestDatabase();
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');

  const db = knex({ client: 'pg', connection });
  let trx;
  let server;
  try {
    trx = await db.transaction();
    const { password, staffId } = await setup(trx);
    server = createApp({ database: trx }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    async function login(email) {
      const response = await fetch(base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      assert.equal(response.status, 200, 'Fixture login for ' + email);
      return (await response.json()).access_token;
    }
    const post = (path, token, qrToken) => fetch(base + '/api' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify({ qr_token: qrToken }),
    });
    async function expectError(response, status, code) {
      assert.equal(response.status, status);
      assert.equal((await response.json()).code, code);
    }

    const staff = await login('staff.saomai@cinema.local');
    const manager = await login('manager.saomai@cinema.local');
    const admin = await login('admin@cinema.local');
    const customer = await login('customer@cinema.local');

    await t.test('previews a valid ticket without changing it', async () => {
      const response = await post('/check-in/lookup', staff, 'demo-qr-token-001');
      assert.equal(response.status, 200);
      const ticket = await response.json();
      assert.deepEqual(ticket.check_in, { allowed: true, reason: null });
      assert.equal(ticket.booking.code, 'DEMOBK01');
      assert.equal(ticket.checked_in_at, null);
      assert.equal((await trx('tickets').where({ qr_token: 'demo-qr-token-001' }).first()).checked_in_at, null);

      const used = await (await post('/check-in/lookup', staff, 'demo-qr-token-002')).json();
      assert.deepEqual(used.check_in, { allowed: false, reason: 'ALREADY_CHECKED_IN' });
      assert.equal(used.checked_in_by.id, staffId);
    });

    await t.test('checks a ticket in exactly once and records who did it', async () => {
      const response = await post('/check-in', staff, 'demo-qr-token-001');
      assert.equal(response.status, 200);
      const ticket = await response.json();
      assert.ok(ticket.checked_in_at);
      assert.equal(ticket.checked_in_by.id, staffId);
      assert.deepEqual(ticket.check_in, { allowed: false, reason: 'ALREADY_CHECKED_IN' });

      const row = await trx('tickets').where({ qr_token: 'demo-qr-token-001' }).first();
      assert.equal(row.checked_in_by, staffId);
      await expectError(await post('/check-in', manager, 'demo-qr-token-001'), 409, 'ALREADY_CHECKED_IN');
    });

    await t.test('refuses cancelled tickets and finished showtimes', async () => {
      await expectError(await post('/check-in', staff, 'demo-qr-token-003'), 409, 'TICKET_CANCELLED');
      await expectError(await post('/check-in', staff, 'ended-showtime-qr-01'), 409, 'SHOWTIME_ENDED');
      assert.equal((await trx('tickets').where({ qr_token: 'ended-showtime-qr-01' }).first()).checked_in_at, null);
    });

    await t.test('hides tickets of other cinemas from staff and managers', async () => {
      await expectError(await post('/check-in/lookup', staff, 'foreign-cinema-qr-001'), 404, 'TICKET_NOT_FOUND');
      await expectError(await post('/check-in', manager, 'foreign-cinema-qr-001'), 404, 'TICKET_NOT_FOUND');
      await expectError(await post('/check-in', staff, 'missing-ticket-qr'), 404, 'TICKET_NOT_FOUND');
      // Admins work across cinemas.
      assert.equal((await post('/check-in', admin, 'foreign-cinema-qr-001')).status, 200);
    });

    await t.test('requires an operations role', async () => {
      await expectError(await post('/check-in', null, 'demo-qr-token-001'), 401, 'AUTH_REQUIRED');
      await expectError(await post('/check-in', customer, 'demo-qr-token-001'), 403, 'FORBIDDEN');
      await expectError(await post('/check-in', staff, 'not a token'), 400, 'VALIDATION_ERROR');
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (trx && !trx.isCompleted()) await trx.rollback();
    await db.destroy();
  }
});
