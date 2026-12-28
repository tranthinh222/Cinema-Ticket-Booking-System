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
import { up as addShowtimeIndexes } from '../src/db/migrations/20261225000000_add_showtime_indexes.js';
import { seed as seedCinemas } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { seed as seedBookings } from '../src/db/seeds/20261206000000_bookings.js';
import { MAX_SEATS_PER_HOLD } from '../src/seat-holds/schemas.js';
import { TURNAROUND_MINUTES } from '../src/showtimes/store.js';

// Unlike the other integration tests this one commits its fixture into a throw-away
// schema, because the race test needs several real connections at the same time.
const connection = process.env.SHOWTIMES_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);

function verifyTestDatabase() {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_(?:test|showtimes_test(?:_[a-z0-9_]+)?)$/);
  assert.equal(Boolean(url.search || url.hash), false);
}

const DURATION = 90;
const minute = 60_000;

test('showtimes and seat holds on local PostgreSQL', {
  skip: !connection && 'Set SHOWTIMES_TEST_DATABASE_URL to a dedicated local test database',
}, async (t) => {
  verifyTestDatabase();
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');

  const schema = 'showtimes_' + randomUUID().replaceAll('-', '');
  const db = knex({ client: 'pg', connection, searchPath: [schema, 'public'], pool: { min: 0, max: 10 } });
  let server;
  try {
    const password = randomBytes(24).toString('hex');
    await db.transaction(async (trx) => {
      await trx.raw('CREATE SCHEMA ??', [schema]);
      for (const migration of [
        installPrerequisites,
        createCinemas,
        createRooms,
        createMovies,
        createUsers,
        createTokens,
        createShowtimes,
        createSeatHolds,
        createBookings,
        removeRefunds,
        addShowtimeIndexes,
      ]) {
        await migration(trx);
      }
      await seedCinemas(trx);
      await trx('movies').insert({
        title: 'Showtime fixture movie', slug: 'showtime-fixture-movie',
        duration_minutes: DURATION, age_rating: 'P', status: 'now_showing',
      });
      const original = process.env.SEED_USER_PASSWORD;
      try {
        process.env.SEED_USER_PASSWORD = password;
        await seedUsers(trx);
      } finally {
        if (original === undefined) delete process.env.SEED_USER_PASSWORD;
        else process.env.SEED_USER_PASSWORD = original;
      }
      await seedBookings(trx);
    });

    const movie = await db('movies').first('id');
    const saoMai = await db('cinemas').where({ slug: 'cinema-demo-sao-mai' }).first('id');
    const haiAu = await db('cinemas').where({ slug: 'cinema-demo-hai-au' }).first('id');
    const room = await db('rooms').where({ cinema_id: saoMai.id }).first('id');
    const imaxRoom = await db('rooms').where({ cinema_id: haiAu.id, screen_type: 'imax' }).first('id');
    const seats = await db('seats').where({ room_id: room.id, is_active: true }).orderBy('id').pluck('id');
    const seededBooking = await db('bookings').where({ code: 'DEMOBK01' }).first('showtime_id');

    server = createApp({ database: db, logLevel: 'silent' }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const call = async (method, path, { token, body, headers } = {}) => {
      const response = await fetch(base + '/api' + path, {
        method,
        headers: {
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: 'Bearer ' + token }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    async function login(email) {
      const { status, body } = await call('POST', '/auth/login', { body: { email, password } });
      assert.equal(status, 200, 'Fixture login for ' + email);
      return body.access_token;
    }
    const admin = await login('admin@cinema.local');
    const manager = await login('manager.saomai@cinema.local');
    const staff = await login('staff.saomai@cinema.local');
    const customer = await login('customer@cinema.local');

    // Whole minutes, two days ahead, so the test never depends on the current time.
    const startsAt = new Date(Math.ceil((Date.now() + 2 * 24 * 60 * minute) / minute) * minute);
    const at = (minutes) => new Date(startsAt.getTime() + minutes * minute).toISOString();
    const schedule = (token, overrides = {}) => call('POST', '/showtimes', {
      token, body: { movie_id: movie.id, room_id: room.id, format: '2D', starts_at: at(0), ...overrides },
    });
    let showtimeId;

    await t.test('schedules a showtime whose end follows the movie duration', async () => {
      const { status, body } = await schedule(admin);
      assert.equal(status, 201);
      assert.equal(body.status, 'scheduled');
      assert.equal(body.cinema_id, saoMai.id);
      assert.equal(new Date(body.ends_at) - new Date(body.starts_at), DURATION * minute);
      showtimeId = body.id;
    });

    await t.test('refuses overlapping, past and unsupported showtimes', async () => {
      const overlap = await schedule(admin, { starts_at: at(60) });
      assert.equal(overlap.status, 409);
      assert.equal(overlap.body.code, 'SHOWTIME_OVERLAP');
      const tooTight = await schedule(manager, { starts_at: at(DURATION + TURNAROUND_MINUTES - 5) });
      assert.equal(tooTight.body.code, 'SHOWTIME_OVERLAP');
      const before = await schedule(admin, { starts_at: at(-DURATION) });
      assert.equal(before.body.code, 'SHOWTIME_OVERLAP', 'ends inside the turnaround of the next showtime');

      const next = await schedule(manager, { starts_at: at(DURATION + TURNAROUND_MINUTES) });
      assert.equal(next.status, 201, 'exactly after the turnaround is allowed');

      const past = await schedule(admin, { starts_at: new Date(Date.now() - 60 * minute).toISOString() });
      assert.equal(past.status, 422);
      assert.equal(past.body.code, 'STARTS_IN_PAST');
      const imax = await schedule(admin, { format: 'IMAX', starts_at: at(24 * 60) });
      assert.equal(imax.status, 422);
      assert.equal(imax.body.code, 'FORMAT_NOT_SUPPORTED');

      const moved = await call('PATCH', `/showtimes/${next.body.id}`, { token: admin, body: { starts_at: at(30) } });
      assert.equal(moved.body.code, 'SHOWTIME_OVERLAP', 'editing checks the room as well');
    });

    await t.test('keeps managers inside their cinema', async () => {
      const foreign = await schedule(manager, { room_id: imaxRoom.id, format: 'IMAX', starts_at: at(24 * 60) });
      assert.equal(foreign.status, 404);
      assert.equal((await schedule(customer)).status, 403);
      assert.equal((await schedule(null)).status, 401);
    });

    await t.test('holding seats needs the sale to be open', async () => {
      const early = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[0]] } });
      assert.equal(early.status, 409);
      assert.equal(early.body.code, 'SHOWTIME_NOT_ON_SALE');
    });

    await t.test('opening the sale snapshots every active seat', async () => {
      const opened = await call('PATCH', `/showtimes/${showtimeId}`, { token: manager, body: { status: 'on_sale' } });
      assert.equal(opened.status, 200);
      assert.equal(opened.body.status, 'on_sale');

      const map = await call('GET', `/showtimes/${showtimeId}/seats`);
      assert.equal(map.status, 200);
      assert.equal(map.body.data.length, seats.length);
      assert.ok(map.body.data.every((seat) => seat.status === 'available'));

      const edit = await call('PATCH', `/showtimes/${showtimeId}`, { token: admin, body: { starts_at: at(10) } });
      assert.equal(edit.status, 409);
      assert.equal(edit.body.code, 'SHOWTIME_NOT_EDITABLE');
    });

    await t.test('public list supports format filtering and carries names', async () => {
      const imaxShow = await schedule(admin, { room_id: imaxRoom.id, format: 'IMAX', starts_at: at(300) });
      assert.equal(imaxShow.status, 201);
      await call('PATCH', `/showtimes/${imaxShow.body.id}`, { token: admin, body: { status: 'on_sale' } });

      const onlyImax = await call('GET', `/showtimes?status=on_sale&format=IMAX&movie_id=${movie.id}`);
      assert.equal(onlyImax.status, 200);
      assert.equal(onlyImax.body.pagination.total, 1);
      assert.equal(onlyImax.body.data[0].id, imaxShow.body.id);

      const only2d = await call('GET', `/showtimes?status=on_sale&format=2D&movie_id=${movie.id}&from=${encodeURIComponent(at(-10))}&to=${encodeURIComponent(at(60))}`);
      assert.equal(only2d.status, 200);
      assert.equal(only2d.body.pagination.total, 1);
      const [item] = only2d.body.data;
      assert.equal(item.id, showtimeId);
      assert.equal(item.movie_title, 'Showtime fixture movie');
      assert.ok(item.room_name);
      assert.ok(item.cinema_name);

      const detail = await call('GET', `/showtimes/${showtimeId}`);
      assert.equal(detail.body.movie_title, 'Showtime fixture movie');
      assert.equal((await call('GET', '/showtimes/999999')).status, 404);
    });

    await t.test('lists confirmed attendees scoped by cinema', async () => {
      assert.equal((await call('GET', `/showtimes/${seededBooking.showtime_id}/attendees`)).status, 401);
      assert.equal((await call('GET', `/showtimes/${seededBooking.showtime_id}/attendees`, { token: customer })).status, 403);

      const ok = await call('GET', `/showtimes/${seededBooking.showtime_id}/attendees`, { token: staff });
      assert.equal(ok.status, 200);
      assert.deepEqual(ok.body.summary, { total: 2, checked_in: 1, not_checked_in: 1 });
      assert.equal(ok.body.data.length, 2);
      assert.ok(ok.body.data.every((item) => item.booking_code === 'DEMOBK01'));

      const other = await schedule(admin, { room_id: imaxRoom.id, format: 'IMAX', starts_at: at(600) });
      const foreign = await call('GET', `/showtimes/${other.body.id}/attendees`, { token: manager });
      assert.equal(foreign.status, 404, 'manager cannot inspect another cinema');
      const adminView = await call('GET', `/showtimes/${other.body.id}/attendees`, { token: admin });
      assert.equal(adminView.status, 200);
      assert.deepEqual(adminView.body.summary, { total: 0, checked_in: 0, not_checked_in: 0 });
    });

    await t.test('advances overdue showtimes to started and completed on read', async () => {
      const [startedRow] = await db('showtimes').insert({
        movie_id: movie.id,
        room_id: room.id,
        cinema_id: saoMai.id,
        format: '2D',
        starts_at: new Date(Date.now() - 30 * minute),
        ends_at: new Date(Date.now() + 60 * minute),
        status: 'on_sale',
      }).returning('id');
      const [completedRow] = await db('showtimes').insert({
        movie_id: movie.id,
        room_id: room.id,
        cinema_id: saoMai.id,
        format: '2D',
        starts_at: new Date(Date.now() - 180 * minute),
        ends_at: new Date(Date.now() - 90 * minute),
        status: 'on_sale',
      }).returning('id');

      const started = await call('GET', `/showtimes/${startedRow.id}`);
      assert.equal(started.body.status, 'started');
      const completed = await call('GET', `/showtimes/${completedRow.id}`);
      assert.equal(completed.body.status, 'completed');
    });

    await t.test('holds seats all-or-nothing for guests and users', async () => {
      const guest = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[0], seats[1]] } });
      assert.equal(guest.status, 201);
      assert.ok(guest.body.token.length >= 32);
      assert.deepEqual(guest.body.seat_ids, [seats[0], seats[1]]);
      assert.equal((await db('seat_holds').where({ id: guest.body.id }).first()).user_id, null);

      const stored = await db('seat_holds').where({ id: guest.body.id }).first('token_hash');
      assert.notEqual(stored.token_hash, guest.body.token, 'only the hash is stored');

      const user = await call('POST', `/showtimes/${showtimeId}/holds`, { token: customer, body: { seat_ids: [seats[2]] } });
      assert.equal(user.status, 201);
      assert.ok((await db('seat_holds').where({ id: user.body.id }).first()).user_id);

      const taken = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[1], seats[3]] } });
      assert.equal(taken.status, 409);
      assert.equal(taken.body.code, 'SEATS_UNAVAILABLE');
      const map = (await call('GET', `/showtimes/${showtimeId}/seats`)).body.data;
      assert.equal(map.find((seat) => seat.seat_id === seats[3]).status, 'available', 'nothing was held');
      assert.equal(map.find((seat) => seat.seat_id === seats[0]).status, 'held');

      const tooMany = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: seats.slice(0, MAX_SEATS_PER_HOLD + 1) } });
      assert.equal(tooMany.status, 400);
      const unknown = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [999999] } });
      assert.equal(unknown.body.code, 'SEAT_NOT_FOUND');
      const badToken = await call('POST', `/showtimes/${showtimeId}/holds`, { token: 'x.y.z', body: { seat_ids: [seats[5]] } });
      assert.equal(badToken.status, 401, 'a bearer token, when sent, must be valid');

      const missing = await call('DELETE', `/holds/${guest.body.id}`);
      assert.equal(missing.body.code, 'HOLD_TOKEN_REQUIRED');
      const wrong = await call('DELETE', `/holds/${guest.body.id}`, { headers: { 'X-Hold-Token': user.body.token } });
      assert.equal(wrong.status, 404);
      const released = await call('DELETE', `/holds/${guest.body.id}`, { headers: { 'X-Hold-Token': guest.body.token } });
      assert.equal(released.status, 204);
      const after = (await call('GET', `/showtimes/${showtimeId}/seats`)).body.data;
      assert.equal(after.find((seat) => seat.seat_id === seats[0]).status, 'available');
    });

    await t.test('streams realtime seat updates via SSE when seats are held and released', async () => {
      const missing = await call('GET', '/showtimes/999999/seats/stream');
      assert.equal(missing.status, 404);
      assert.equal(missing.body.code, 'SHOWTIME_NOT_FOUND');

      const controller = new AbortController();
      const response = await fetch(`${base}/api/showtimes/${showtimeId}/seats/stream`, {
        signal: controller.signal,
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type') || '', /text\/event-stream/i);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      async function nextEvent() {
        while (true) {
          const idx = buffer.indexOf('\n\n');
          if (idx !== -1) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const lines = block.split('\n').filter((line) => line && !line.startsWith(':') && !line.startsWith('retry:'));
            if (lines.length === 0) continue;
            let event = 'message';
            let data = '';
            for (const line of lines) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) data += line.slice(5).trim();
            }
            return { event, data: data ? JSON.parse(data) : null };
          }
          const { value, done } = await reader.read();
          if (done) throw new Error('SSE stream ended unexpectedly');
          buffer += decoder.decode(value, { stream: true });
        }
      }

      try {
        const connected = await nextEvent();
        assert.equal(connected.event, 'connected');
        assert.equal(connected.data.showtime_id, showtimeId);

        const hold = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[4]] } });
        assert.equal(hold.status, 201);

        const heldEvent = await nextEvent();
        assert.equal(heldEvent.event, 'seats_updated');
        assert.equal(heldEvent.data.reason, 'held');
        assert.deepEqual(heldEvent.data.seat_ids, [seats[4]]);

        const released = await call('DELETE', `/holds/${hold.body.id}`, { headers: { 'X-Hold-Token': hold.body.token } });
        assert.equal(released.status, 204);

        const releasedEvent = await nextEvent();
        assert.equal(releasedEvent.event, 'seats_updated');
        assert.equal(releasedEvent.data.reason, 'released');
        assert.deepEqual(releasedEvent.data.seat_ids, [seats[4]]);
      } finally {
        controller.abort();
      }
    });

    await t.test('only one of many parallel requests gets the same seat', async () => {
      const seat = seats[6];
      const results = await Promise.all(Array.from({ length: 8 }, () =>
        call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seat, seats[7]] } })));
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409, 409, 409, 409, 409, 409, 409]);
      const holders = await db('showtime_seats').where({ showtime_id: showtimeId, seat_id: seat }).pluck('hold_id');
      assert.equal(holders.length, 1);
    });

    await t.test('an expired hold frees its seats without any clean-up job', async () => {
      const hold = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[8]] } });
      assert.equal(hold.status, 201);
      await db('seat_holds').where({ id: hold.body.id }).update({ expires_at: db.raw("now() - interval '1 second'") });
      const map = (await call('GET', `/showtimes/${showtimeId}/seats`)).body.data;
      assert.equal(map.find((seat) => seat.seat_id === seats[8]).status, 'available');
      const again = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[8]] } });
      assert.equal(again.status, 201);
    });

    await t.test('cancelling stops sales and frees the room slot', async () => {
      const cancelled = await call('PATCH', `/showtimes/${showtimeId}`, { token: admin, body: { status: 'cancelled' } });
      assert.equal(cancelled.status, 200);
      const hold = await call('POST', `/showtimes/${showtimeId}/holds`, { body: { seat_ids: [seats[9]] } });
      assert.equal(hold.body.code, 'SHOWTIME_NOT_ON_SALE');
      const reopen = await call('PATCH', `/showtimes/${showtimeId}`, { token: admin, body: { status: 'on_sale' } });
      assert.equal(reopen.body.code, 'INVALID_STATUS_TRANSITION');
      assert.equal((await schedule(admin)).status, 201, 'the cancelled slot can be reused');
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    } finally {
      await db.destroy();
    }
  }
});
