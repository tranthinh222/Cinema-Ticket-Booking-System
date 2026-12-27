import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import knex from 'knex';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemas from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import * as movieCatalog from '../src/db/migrations/20261203000300_create_movie_catalog.js';
import * as users from '../src/db/migrations/20261204000000_create_users.js';
import * as tokens from '../src/db/migrations/20261204000100_create_refresh_tokens_and_user_tokens.js';
import * as showtimes from '../src/db/migrations/20261205000000_create_showtimes.js';
import * as seatHolds from '../src/db/migrations/20261205000100_create_seat_holds_and_showtime_seats.js';
import * as bookingsMigration from '../src/db/migrations/20261206000000_create_booking_and_ticket_tables.js';
import { seed as seedCinemaSetup } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedMovieCatalog } from '../src/db/seeds/20261203000300_movie_catalog.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { createSeatHoldStore } from '../src/seat-holds/store.js';
import { createBookingStore } from '../src/bookings/store.js';
import { HttpError } from '../src/errors/httpError.js';

const connection = process.env.BOOKINGS_TEST_DATABASE_URL || process.env.DATABASE_URL;

test(
  'booking creation store against PostgreSQL seat_holds, ticket_prices, and combos',
  { skip: !connection && 'Set BOOKINGS_TEST_DATABASE_URL or DATABASE_URL to a local test database' },
  async (t) => {
    const target = new URL(connection);
    assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');
    const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    const schema = `bookings_create_${randomUUID().replaceAll('-', '')}`;
    await db.raw('CREATE SCHEMA ??', [schema]);
    await db.raw('SET search_path TO ??, public', [schema]);

    t.after(async () => {
      try {
        await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
      } finally {
        await db.destroy();
      }
    });

    for (const migration of [
      prerequisites,
      cinemas,
      rooms,
      movieCatalog,
      users,
      tokens,
      showtimes,
      seatHolds,
      bookingsMigration,
    ]) {
      await migration.up(db);
    }

    await seedCinemaSetup(db);
    await seedMovieCatalog(db);
    await seedUsers(db);

    const movie = await db('movies').first('id');
    const room = await db('rooms').first('id', 'cinema_id');
    const seats = await db('seats').where({ room_id: room.id, is_active: true }).limit(2);
    const combo = await db('combos').where({ is_active: true }).first('id', 'price');
    const [showtime] = await db('showtimes')
      .insert({
        movie_id: movie.id,
        room_id: room.id,
        cinema_id: room.cinema_id,
        format: '2D',
        starts_at: '2026-12-23T19:00:00+07:00',
        ends_at: '2026-12-23T21:00:00+07:00',
        status: 'on_sale',
      })
      .returning('*');

    await db.raw(
      `INSERT INTO showtime_seats (showtime_id, seat_id, room_id, row_label, column_number, span, seat_type)
       SELECT ?, id, room_id, row_label, column_number, span, seat_type
       FROM seats WHERE room_id = ? AND is_active`,
      [showtime.id, room.id],
    );

    const holdStore = createSeatHoldStore(db);
    const guestHold = await holdStore.holdSeats({
      showtimeId: showtime.id,
      userId: null,
      seatIds: [seats[0].id],
    });

    const bookingStore = createBookingStore(db, {
      paymentClient: {
        async createPayment({ bookingId, amount }) {
          return {
            transaction: { id: 900 + bookingId, status: 'pending', amount },
            checkoutUrl: `http://localhost:3001/payments/${900 + bookingId}?token=test`,
          };
        },
      },
    });

    await assert.rejects(
      bookingStore.createBooking({
        holdId: guestHold.id,
        holdToken: 'wrong-token',
        combos: [],
        customer: { full_name: 'Wrong Token', email: 'w@example.com', phone: '0901234567' },
      }),
      (err) => err instanceof HttpError && err.status === 404 && err.code === 'HOLD_NOT_FOUND',
    );

    const created = await bookingStore.createBooking({
      holdId: guestHold.id,
      holdToken: guestHold.token,
      combos: combo ? [{ combo_id: combo.id, quantity: 1 }] : [],
      customer: { full_name: 'Guest User', email: 'guest@example.com', phone: '0901234567' },
    });
    assert.equal(created.created, true);
    assert.equal(created.booking.status, 'pending');
    assert.equal(created.seats.length, 1);

    const replay = await bookingStore.createBooking({
      holdId: guestHold.id,
      holdToken: guestHold.token,
      combos: [],
      customer: { full_name: 'Guest User', email: 'guest@example.com', phone: '0901234567' },
    });
    assert.equal(replay.created, false);
    assert.equal(replay.booking.id, created.booking.id);

    const user = await db('users').first('id');
    const userHold = await holdStore.holdSeats({
      showtimeId: showtime.id,
      userId: user.id,
      seatIds: [seats[1].id],
    });

    await assert.rejects(
      bookingStore.createBooking({
        holdId: userHold.id,
        holdToken: userHold.token,
        userId: null,
        combos: [],
        customer: { full_name: 'Intruder', email: 'i@example.com', phone: '0901234567' },
      }),
      (err) => err instanceof HttpError && err.status === 403 && err.code === 'HOLD_FORBIDDEN',
    );

    await holdStore.releaseHold(userHold.id, userHold.token);
    await assert.rejects(
      bookingStore.createBooking({
        holdId: userHold.id,
        holdToken: userHold.token,
        userId: user.id,
        combos: [],
        customer: { full_name: 'Owner', email: 'o@example.com', phone: '0901234567' },
      }),
      (err) => err instanceof HttpError && err.status === 409 && err.code === 'HOLD_EXPIRED',
    );
  },
);
