import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { adminWriteAccess, createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { signAccessToken } from '../src/auth/tokens.js';
import { up as installPrerequisites } from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import { up as createCinemas } from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import { up as createRooms } from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { up as createMovies } from '../src/db/migrations/20261203000300_create_movie_catalog.js';
import { up as createUsers } from '../src/db/migrations/20261204000000_create_users.js';
import { up as createTokens } from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';

const connection = process.env.AUTHORIZATION_TEST_DATABASE_URL
  || (process.env.CI === 'true' ? process.env.DATABASE_URL : undefined);
const api = '/api';
const cinemaInput = { name: 'New cinema', slug: 'new-cinema', city: 'Test city', address: 'Test address' };
const roomInput = { name: 'New room', total_rows: 2, total_columns: 5 };
const seatInput = { row_label: 'A', column_number: 2 };
const priceInput = { format: '2D', seat_type: 'standard', day_type: 'weekday', price: 45000 };
const genreInput = { name: 'New genre', slug: 'new-genre' };
const movieInput = { title: 'New movie', slug: 'new-movie', duration_minutes: 90, age_rating: 'P' };

async function insert(database, table, data) {
  const [row] = await database(table).insert(data).returning('*');
  return row;
}

async function prepareFixtures(trx) {
  const schema = 'authz_' + randomUUID().replaceAll('-', '');
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  for (const migration of [installPrerequisites, createCinemas, createRooms, createMovies, createUsers, createTokens]) {
    await migration(trx);
  }

  async function location(label) {
    const cinema = await insert(trx, 'cinemas', {
      ...cinemaInput, name: 'Cinema ' + label.toUpperCase(), slug: 'cinema-' + label,
    });
    const room = await insert(trx, 'rooms', { ...roomInput, cinema_id: cinema.id });
    const seat = await insert(trx, 'seats', { ...seatInput, room_id: room.id, column_number: 1 });
    const price = await insert(trx, 'ticket_prices', { ...priceInput, cinema_id: cinema.id });
    const cinemaPath = api + '/cinemas/' + cinema.id;
    const roomPath = cinemaPath + '/rooms/' + room.id;
    return { cinema, room, seat, price, cinemaPath, roomPath, seatsPath: roomPath + '/seats' };
  }

  const a = await location('a');
  const b = await location('b');
  const emptyCinema = await insert(trx, 'cinemas', { ...cinemaInput, slug: 'empty-cinema' });
  const emptyRoom = await insert(trx, 'rooms', { ...roomInput, name: 'Empty room', cinema_id: a.cinema.id });
  const genre = await insert(trx, 'genres', { name: 'Fixture genre', slug: 'fixture-genre' });
  const spareGenre = await insert(trx, 'genres', { name: 'Unused genre', slug: 'unused-genre' });
  const movie = await insert(trx, 'movies', { ...movieInput, title: 'Fixture movie', slug: 'fixture-movie' });
  await trx('movie_genres').insert({ movie_id: movie.id, genre_id: genre.id });
  const combo = await insert(trx, 'combos', { name: 'Fixture combo', price: 25000 });
  const password = randomBytes(24).toString('hex');
  const passwordHash = await hashPassword(password);
  const users = {};
  for (const [name, role, cinemaId] of [
    ['customer', 'customer', null],
    ['staff-a', 'staff', a.cinema.id], ['staff-b', 'staff', b.cinema.id],
    ['manager-a', 'manager', a.cinema.id], ['manager-b', 'manager', b.cinema.id],
    ['admin', 'admin', null],
  ]) {
    users[name] = await insert(trx, 'users', {
      email: name + '@example.test', full_name: name, role, cinema_id: cinemaId,
      password_hash: passwordHash, email_verified_at: trx.fn.now(),
    });
  }

  return { a, b, emptyCinema, emptyRoom, genre, spareGenre, movie, combo, users, password };
}

// Keep the policy matrix explicit so the test will still catch missing or
// accidentally unguarded registrations if a production router is refactored.
function adminOperations({ a, b, emptyCinema, emptyRoom, genre, spareGenre, movie, combo }) {
  return [
    ['POST', api + '/cinemas', 201, cinemaInput],
    ['PATCH', a.cinemaPath, 200, { address: 'Updated address' }],
    ['DELETE', api + '/cinemas/' + emptyCinema.id, 204],
    ['POST', a.cinemaPath + '/rooms', 201, { ...roomInput, name: 'Added room' }],
    ['PATCH', a.roomPath, 200, { supports_3d: true }],
    ['DELETE', a.cinemaPath + '/rooms/' + emptyRoom.id, 204],
    ['POST', a.seatsPath, 201, seatInput],
    ['PATCH', a.seatsPath + '/' + a.seat.id, 200, { seat_type: 'vip' }],
    ['PATCH', a.seatsPath, 200, { seats: [{ id: a.seat.id, column_number: 3 }] }],
    ['DELETE', b.seatsPath + '/' + b.seat.id, 204],
    ['POST', api + '/ticket-prices', 201, { ...priceInput, cinema_id: b.cinema.id, day_type: 'weekend' }],
    ['PATCH', api + '/ticket-prices/' + a.price.id, 200, { price: 48000 }],
    ['DELETE', api + '/ticket-prices/' + b.price.id, 204],
    ['POST', api + '/combos', 201, { name: 'Added combo', price: 15000 }],
    ['PATCH', api + '/combos/' + combo.id, 200, { is_active: false }],
    ['DELETE', api + '/combos/' + combo.id, 204],
    ['POST', api + '/movies', 201, { ...movieInput, genre_ids: [genre.id] }],
    ['PATCH', api + '/movies/' + movie.id, 200, { duration_minutes: 110 }],
    ['DELETE', api + '/movies/' + movie.id, 204],
    ['POST', api + '/genres', 201, genreInput],
    ['PATCH', api + '/genres/' + genre.id, 200, { name: 'Updated genre' }],
    ['DELETE', api + '/genres/' + spareGenre.id, 204],
  ];
}

async function snapshot(trx) {
  const tables = ['cinemas', 'rooms', 'seats', 'ticket_prices', 'combos', 'movies', 'genres', 'movie_genres'];
  const rows = {};
  for (const table of tables) {
    rows[table] = await trx(table).orderBy(table === 'movie_genres' ? ['movie_id', 'genre_id'] : 'id');
  }
  return rows;
}

test('Core API authorization and resource relationships on PostgreSQL', {
  skip: !connection && 'Set AUTHORIZATION_TEST_DATABASE_URL to a dedicated local PostgreSQL test database',
}, async (t) => {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol), 'Expected a PostgreSQL URL');
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_(?:test|authorization_test(?:_[a-z0-9_]+)?)$/);
  assert.equal(Boolean(url.search || url.hash), false, 'Use the URL without query or fragment');
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');

  const db = knex({ client: 'pg', connection });
  let trx;
  let server;
  try {
    trx = await db.transaction();
    const fixture = await prepareFixtures(trx);
    const { a, b, emptyRoom, movie, genre, combo, users, password } = fixture;
    const app = createApp({
      database: trx,
      cinemaWriteAccess: adminWriteAccess,
      catalogWriteAccess: adminWriteAccess,
      movieWriteAccess: adminWriteAccess,
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    async function request(method, path, status, { token, body, label } = {}) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(token && { Authorization: 'Bearer ' + token }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      const message = [label, method, path].filter(Boolean).join(' ');
      assert.equal(response.status, status, message);
      if (status === 401) assert.equal(response.headers.get('www-authenticate'), 'Bearer', message);
      if (status === 204) {
        assert.equal(await response.text(), '', message);
        return;
      }
      return response.json();
    }

    const tokens = {};
    for (const [name, user] of Object.entries(users)) {
      const login = await request('POST', api + '/auth/login', 200, { body: { email: user.email, password }, label: name });
      assert.ok(typeof login.access_token === 'string' && login.access_token.length > 0, 'Login should issue an access token');
      tokens[name] = login.access_token;
    }
    // These edge cases cannot be seeded as users because the DB enforces an
    // assignment for staff and managers. Only this process signs their tokens.
    for (const role of ['staff', 'manager']) {
      const { accessToken } = await signAccessToken({ ...users[role + '-a'], cinema_id: null });
      tokens[role + '-unassigned'] = accessToken;
    }
    const admin = tokens.admin;
    const operations = adminOperations(fixture);

    await t.test('profile uses the authenticated subject for every seeded role', async () => {
      assert.equal((await request('GET', api + '/auth/me', 401)).code, 'AUTH_REQUIRED');
      for (const [name, expected] of Object.entries(users)) {
        const me = await request('GET', api + '/auth/me?id=' + users.admin.id, 200, { token: tokens[name] });
        assert.equal(me.id, expected.id);
        assert.equal(me.role, expected.role);
        assert.equal(me.cinema_id, expected.cinema_id);
        assert.equal(Object.hasOwn(me, 'password_hash'), false);
      }
    });

    await t.test('public reads remain available and nested counts follow the selected parent', async () => {
      for (const path of [
        api + '/cinemas', a.cinemaPath, a.cinemaPath + '/rooms', a.roomPath, b.seatsPath, b.seatsPath + '/' + b.seat.id,
        api + '/ticket-prices', api + '/ticket-prices/' + b.price.id, api + '/combos', api + '/combos/' + combo.id,
        api + '/movies', api + '/movies/autocomplete?q=fixture', api + '/movies/' + movie.slug,
        api + '/genres', api + '/genres/' + genre.slug, '/', api + '/health', '/openapi.json',
      ]) {
        await request('GET', path, 200);
      }
      // Public selection by cinema is a catalog filter, independent of the caller's assignment.
      const token = tokens['manager-a'];
      const layout = await request('GET', b.seatsPath + '?page=1&limit=1', 200, { token });
      assert.deepEqual(layout.data.map(({ id }) => id), [b.seat.id]);
      assert.equal(layout.pagination.total, 1);
      const prices = await request('GET', api + '/ticket-prices?cinema_id=' + b.cinema.id + '&limit=1', 200, { token });
      assert.deepEqual(prices.data.map(({ id }) => id), [b.price.id]);
      assert.equal(prices.pagination.total, 1);
      assert.equal((await fetch(base + '/docs', { redirect: 'manual' })).status, 302);
      const swagger = await fetch(base + '/docs/');
      assert.equal(swagger.status, 200);
      await swagger.text();
    });

    await t.test('real routers reject invalid or expired tokens before any business write', async () => {
      const { accessToken: expired } = await signAccessToken(users.admin, { now: Date.now() - 16 * 60_000 });
      const before = await snapshot(trx);
      for (const [token, code] of [['invalid', 'INVALID_TOKEN'], [expired, 'TOKEN_EXPIRED']]) {
        const profile = await request('GET', api + '/auth/me', 401, { token });
        assert.equal(profile.code, code);
        for (const [path, body] of [
          [api + '/cinemas', cinemaInput], [api + '/combos', { name: 'Denied', price: 15000 }],
          [api + '/genres', genreInput],
        ]) {
          const denied = await request('POST', path, 401, { token, body });
          assert.equal(denied.code, code);
        }
      }
      assert.deepEqual(await snapshot(trx), before);
    });

    await t.test('all admin mutations deny anonymous and other roles and leave tables unchanged', async () => {
      const before = await snapshot(trx);
      for (const [label, token] of [['anonymous', undefined], ...Object.entries(tokens).filter(([name]) => name !== 'admin')]) {
        for (const [method, path, , body] of operations) {
          const denied = await request(method, path, token ? 403 : 401, { label, token, body });
          assert.equal(denied.code, token ? 'FORBIDDEN' : 'AUTH_REQUIRED', label + ' ' + method + ' ' + path);
        }
        assert.deepEqual(await snapshot(trx), before, label + ' changed the database');
      }
    });

    await t.test('authenticated mutations respect real cinema-room-seat relationships', async () => {
      const before = await snapshot(trx);
      const wrongRoom = a.cinemaPath + '/rooms/' + b.room.id;
      const sameCinemaWrongSeat = a.cinemaPath + '/rooms/' + emptyRoom.id + '/seats/' + a.seat.id;
      for (const [method, path, body] of [
        ['PATCH', wrongRoom, { supports_3d: true }], ['DELETE', wrongRoom],
        ['POST', wrongRoom + '/seats', seatInput],
        ['PATCH', a.seatsPath + '/' + b.seat.id, { is_active: false }],
        ['PATCH', a.seatsPath, { seats: [{ id: b.seat.id, is_active: false }] }],
        ['DELETE', sameCinemaWrongSeat],
      ]) {
        await request(method, path, 404, { token: admin, body });
      }
      await request('PATCH', a.roomPath, 400, { token: admin, body: { cinema_id: b.cinema.id } });
      assert.deepEqual(await snapshot(trx), before);
    });

    await t.test('validates room pagination and requires an existing parent cinema', async () => {
      const invalidPage = await request('GET', a.cinemaPath + '/rooms?limit=0', 400);
      assert.equal(invalidPage.code, 'VALIDATION_ERROR');
      assert.ok(invalidPage.details.some(({ source }) => source === 'query'));
      await request('GET', api + '/cinemas/2147483647/rooms', 404);

      const { data, pagination } = await request('GET', a.cinemaPath + '/rooms?page=2&limit=1', 200);
      assert.deepEqual(data.map(({ id, cinema_id }) => [id, cinema_id]), [[emptyRoom.id, a.cinema.id]]);
      assert.deepEqual(pagination, { page: 2, limit: 1, offset: 1, total: 2, totalPages: 2 });
    });

    await t.test('rejects invalid ticket-price HTTP input and missing resources', async () => {
      const prices = api + '/ticket-prices';
      const before = await snapshot(trx);
      for (const [method, path, source, body] of [
        ['GET', prices + '?seat_type=regular', 'query'],
        ['GET', prices + '/0', 'params'],
        ['POST', prices, 'body', { ...priceInput, price: 1.5 }],
        ['PATCH', prices + '/' + a.price.id, 'body', {}],
      ]) {
        const error = await request(method, path, 400, { token: admin, body });
        assert.equal(error.code, 'VALIDATION_ERROR');
        assert.ok(error.details.some(detail => detail.source === source), method + ' ' + path);
      }
      const missing = prices + '/2147483647';
      await request('GET', missing, 404);
      await request('PATCH', missing, 404, { token: admin, body: { price: 46000 } });
      await request('DELETE', missing, 404, { token: admin });
      assert.deepEqual(await snapshot(trx), before);
    });

    await t.test('maps PostgreSQL ticket-price conflicts to HTTP 409 for admins', async () => {
      const prices = api + '/ticket-prices';
      const before = await snapshot(trx);
      for (const [method, path, body, message] of [
        ['POST', prices, { ...priceInput, cinema_id: a.cinema.id },
          'A price already exists for this scope, format, seat and day'],
        ['PATCH', prices + '/' + b.price.id, { cinema_id: a.cinema.id },
          'A price already exists for this scope, format, seat and day'],
        ['POST', prices, { ...priceInput, cinema_id: 2147483647 }, 'Resource reference conflict'],
      ]) {
        // These SQL constraint failures abort the active savepoint.
        // Recover it before sending another request on the fixture transaction.
        await trx.raw('SAVEPOINT ticket_price_conflict');
        try {
          assert.deepEqual(await request(method, path, 409, { token: admin, body }), { error: message });
        } finally {
          await trx.raw('ROLLBACK TO SAVEPOINT ticket_price_conflict');
          await trx.raw('RELEASE SAVEPOINT ticket_price_conflict');
        }
        assert.deepEqual(await snapshot(trx), before);
      }
    });

    await t.test('admin performs valid writes on all production mutation routes', async () => {
      for (const [method, path, status, body] of operations) {
        await request(method, path, status, { token: admin, body });
      }
      assert.equal((await trx('cinemas').where('id', a.cinema.id).first()).address, 'Updated address');
      assert.equal((await trx('rooms').where('id', a.room.id).first()).supports_3d, true);
      assert.equal((await trx('seats').where('id', a.seat.id).first()).column_number, 3);
      assert.equal(await trx('seats').where('id', b.seat.id).first(), undefined);
      assert.equal((await trx('ticket_prices').where('id', a.price.id).first()).price, 48000);
      assert.equal(await trx('combos').where('id', combo.id).first(), undefined);
      assert.equal((await trx('movies').where('id', movie.id).first()).duration_minutes, 110);
      assert.ok((await trx('movies').where('id', movie.id).first()).deleted_at);
      assert.equal((await trx('genres').where('id', genre.id).first()).name, 'Updated genre');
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
