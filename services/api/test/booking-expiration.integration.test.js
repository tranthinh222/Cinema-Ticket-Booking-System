import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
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
import { createBookingExpirationStore } from '../src/bookings/expiration.js';
import { createPaymentWebhookStore } from '../src/webhooks/store.js';

const connection = process.env.BOOKINGS_TEST_DATABASE_URL || process.env.DATABASE_URL;

function hashToken(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

test(
  'booking expiration job expires overdue pending bookings, safely releases seats, and blocks late webhooks',
  { skip: !connection && 'Set BOOKINGS_TEST_DATABASE_URL or DATABASE_URL to a local test database' },
  async (t) => {
    const target = new URL(connection);
    assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');

    const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    const schema = `bookings_expire_${randomUUID().replaceAll('-', '')}`;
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
    const seats = await db('seats').where({ room_id: room.id, is_active: true }).orderBy('id').limit(4);
    const [showtime] = await db('showtimes')
      .insert({
        movie_id: movie.id,
        room_id: room.id,
        cinema_id: room.cinema_id,
        format: '2D',
        starts_at: '2026-12-27T19:00:00+07:00',
        ends_at: '2026-12-27T21:00:00+07:00',
        status: 'on_sale',
      })
      .returning('*');

    await db.raw(
      `INSERT INTO showtime_seats (showtime_id, seat_id, room_id, row_label, column_number, span, seat_type)
       SELECT ?, id, room_id, row_label, column_number, span, seat_type
       FROM seats WHERE room_id = ? AND is_active`,
      [showtime.id, room.id],
    );

    const pastTime = new Date(Date.now() - 60_000);
    const futureTime = new Date(Date.now() + 10 * 60_000);

    // 1. Overdue pending booking (seats[0])
    const [expiredHold] = await db('seat_holds')
      .insert({
        showtime_id: showtime.id,
        user_id: null,
        token_hash: hashToken('expired-hold-token'),
        expires_at: pastTime,
      })
      .returning('*');
    await db('showtime_seats')
      .where({ showtime_id: showtime.id, seat_id: seats[0].id })
      .update({ status: 'held', hold_id: expiredHold.id });
    const [overdueBooking] = await db('bookings')
      .insert({
        code: 'EXP00001',
        user_id: null,
        showtime_id: showtime.id,
        hold_id: expiredHold.id,
        customer_name: 'Overdue Guest',
        customer_email: 'overdue@example.com',
        customer_phone: '0901000001',
        status: 'pending',
        seats_amount: 95000,
        combos_amount: 0,
        total_amount: 95000,
        payment_transaction_id: 9001,
        payment_amount: 95000,
      })
      .returning('*');

    // 2. Active pending booking (seats[1])
    const [activeHold] = await db('seat_holds')
      .insert({
        showtime_id: showtime.id,
        user_id: null,
        token_hash: hashToken('active-hold-token'),
        expires_at: futureTime,
      })
      .returning('*');
    await db('showtime_seats')
      .where({ showtime_id: showtime.id, seat_id: seats[1].id })
      .update({ status: 'held', hold_id: activeHold.id });
    const [activeBooking] = await db('bookings')
      .insert({
        code: 'ACT00002',
        user_id: null,
        showtime_id: showtime.id,
        hold_id: activeHold.id,
        customer_name: 'Active Guest',
        customer_email: 'active@example.com',
        customer_phone: '0901000002',
        status: 'pending',
        seats_amount: 95000,
        combos_amount: 0,
        total_amount: 95000,
        payment_transaction_id: 9002,
        payment_amount: 95000,
      })
      .returning('*');

    // 3. Confirmed booking whose hold expired later (seats[2])
    const [confirmedHold] = await db('seat_holds')
      .insert({
        showtime_id: showtime.id,
        user_id: null,
        token_hash: hashToken('confirmed-hold-token'),
        expires_at: pastTime,
        released_at: pastTime,
      })
      .returning('*');
    await db('showtime_seats')
      .where({ showtime_id: showtime.id, seat_id: seats[2].id })
      .update({ status: 'sold', hold_id: null });
    const [confirmedBooking] = await db('bookings')
      .insert({
        code: 'CNF00003',
        user_id: null,
        showtime_id: showtime.id,
        hold_id: confirmedHold.id,
        customer_name: 'Confirmed Guest',
        customer_email: 'confirmed@example.com',
        customer_phone: '0901000003',
        status: 'confirmed',
        confirmed_at: pastTime,
        seats_amount: 95000,
        combos_amount: 0,
        total_amount: 95000,
        payment_transaction_id: 9003,
        payment_amount: 95000,
      })
      .returning('*');

    // 4. Overdue pending booking whose seat was already re-held by a newer hold (seats[3])
    const [staleHold] = await db('seat_holds')
      .insert({
        showtime_id: showtime.id,
        user_id: null,
        token_hash: hashToken('stale-hold-token'),
        expires_at: pastTime,
      })
      .returning('*');
    const [newerHold] = await db('seat_holds')
      .insert({
        showtime_id: showtime.id,
        user_id: null,
        token_hash: hashToken('newer-hold-token'),
        expires_at: futureTime,
      })
      .returning('*');
    await db('showtime_seats')
      .where({ showtime_id: showtime.id, seat_id: seats[3].id })
      .update({ status: 'held', hold_id: newerHold.id });
    const [reheldOverdueBooking] = await db('bookings')
      .insert({
        code: 'EXP00004',
        user_id: null,
        showtime_id: showtime.id,
        hold_id: staleHold.id,
        customer_name: 'Reheld Guest',
        customer_email: 'reheld@example.com',
        customer_phone: '0901000004',
        status: 'pending',
        seats_amount: 95000,
        combos_amount: 0,
        total_amount: 95000,
        payment_transaction_id: 9004,
        payment_amount: 95000,
      })
      .returning('*');

    const expirationStore = createBookingExpirationStore(db);
    const runResult = await expirationStore.expirePendingBookings({ limit: 50 });

    assert.equal(runResult.expiredCount, 2);
    assert.equal(runResult.releasedSeatsCount, 1);
    assert.deepEqual(
      runResult.bookings.map((b) => b.id).sort((a, b) => a - b),
      [overdueBooking.id, reheldOverdueBooking.id].sort((a, b) => a - b),
    );

    const bookingRows = await db('bookings').orderBy('id');
    const byId = new Map(bookingRows.map((row) => [row.id, row]));
    assert.equal(byId.get(overdueBooking.id).status, 'expired');
    assert.equal(byId.get(reheldOverdueBooking.id).status, 'expired');
    assert.equal(byId.get(activeBooking.id).status, 'pending');
    assert.equal(byId.get(confirmedBooking.id).status, 'confirmed');

    const seatRows = await db('showtime_seats')
      .where({ showtime_id: showtime.id })
      .whereIn('seat_id', seats.map((s) => s.id));
    const seatById = new Map(seatRows.map((row) => [row.seat_id, row]));
    assert.equal(seatById.get(seats[0].id).status, 'available');
    assert.equal(seatById.get(seats[0].id).hold_id, null);
    assert.equal(seatById.get(seats[1].id).status, 'held');
    assert.equal(seatById.get(seats[1].id).hold_id, activeHold.id);
    assert.equal(seatById.get(seats[2].id).status, 'sold');
    assert.equal(seatById.get(seats[3].id).status, 'held');
    assert.equal(seatById.get(seats[3].id).hold_id, newerHold.id);

    const releasedOldHold = await db('seat_holds').where({ id: expiredHold.id }).first();
    assert.ok(releasedOldHold.released_at);

    // 5. Late payment.succeeded webhook arriving after booking expired is safely ignored
    const webhookStore = createPaymentWebhookStore(db, {
      sendETicketEmail: async () => {
        throw new Error('Should not send email for expired booking');
      },
    });
    const webhookResult = await webhookStore.handlePaymentEvent({
      eventId: 'evt-late-9001',
      type: 'payment.succeeded',
      transactionId: 9001,
      bookingId: overdueBooking.id,
      amount: 95000,
    });
    assert.equal(webhookResult.outcome, 'ignored');
    assert.equal(webhookResult.reason, 'BOOKING_NOT_PENDING');
    assert.equal(webhookResult.booking_status, 'expired');
    const ticketsForExpired = await db('tickets').where({ booking_id: overdueBooking.id });
    assert.equal(ticketsForExpired.length, 0);
  },
);
