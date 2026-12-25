import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { signWebhook } from '@cinema/shared/security';
import { createApp } from '../src/app.js';
import { createBookingStore } from '../src/bookings/store.js';
import { createCheckInStore } from '../src/check-in/store.js';
import { createSeatHoldStore } from '../src/seat-holds/store.js';
import { createPaymentWebhookStore } from '../src/webhooks/store.js';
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

const connection = process.env.BOOKINGS_TEST_DATABASE_URL || process.env.DATABASE_URL;
const WEBHOOK_SECRET = 'pg-integration-webhook-secret-32-bytes';

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  await once(server, 'listening');
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

function signedWebhookRequest(payload, { secret = WEBHOOK_SECRET, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const rawBody = JSON.stringify(payload);
  const { signature } = signWebhook({
    secret,
    timestamp,
    eventId: payload.event_id,
    body: rawBody,
  });
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-webhook-signature': signature,
      'x-webhook-timestamp': String(timestamp),
      'x-webhook-id': payload.event_id,
    },
    body: rawBody,
  };
}

test(
  'payment webhook confirms bookings, issues check-in-ready QR tickets, deduplicates, and releases failed seats on PostgreSQL',
  { skip: !connection && 'Set BOOKINGS_TEST_DATABASE_URL to a local test database' },
  async (t) => {
    const schema = `webhook_pg_${randomUUID().replaceAll('-', '')}`;
    const db = knex({
      client: 'pg',
      connection,
      pool: {
        min: 0,
        max: 2,
        afterCreate(conn, done) {
          conn.query(`SET search_path TO "${schema}", public`, (err) => done(err, conn));
        },
      },
    });

    const setupDb = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    await setupDb.raw('CREATE SCHEMA ??', [schema]);
    await setupDb.destroy();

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
    const [showtime] = await db('showtimes')
      .insert({
        movie_id: movie.id,
        room_id: room.id,
        cinema_id: room.cinema_id,
        format: '2D',
        starts_at: '2026-12-28T19:00:00+07:00',
        ends_at: '2026-12-28T21:00:00+07:00',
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
    const bookingStore = createBookingStore(db, {
      paymentClient: {
        async createPayment({ bookingId, amount }) {
          return {
            transaction: { id: 800 + bookingId, status: 'pending', amount },
            checkoutUrl: `http://localhost:3001/payments/${800 + bookingId}?token=test`,
          };
        },
      },
    });

    const sentEmails = [];
    const paymentWebhookStore = createPaymentWebhookStore(db, {
      sendETicketEmail: async (payload) => {
        sentEmails.push(payload);
      },
    });

    const app = createApp({
      database: db,
      bookingStore,
      paymentWebhookStore,
      webhookConfig: { secret: WEBHOOK_SECRET, toleranceSeconds: 300 },
    });
    const request = await serve(app, t);

    // Flow 1: payment.succeeded
    const hold1 = await holdStore.holdSeats({ showtimeId: showtime.id, userId: null, seatIds: [seats[0].id] });
    const created1 = await bookingStore.createBooking({
      holdId: hold1.id,
      holdToken: hold1.token,
      combos: [],
      customer: { full_name: 'Webhook PG Guest', email: 'pg-guest@example.com', phone: '0901234567' },
    });

    const okPayload = {
      event_id: `evt-txn-${created1.payment.transaction_id}-payment.succeeded`,
      type: 'payment.succeeded',
      transaction_id: created1.payment.transaction_id,
      booking_id: created1.booking.id,
      amount: created1.booking.total_amount,
      status: 'succeeded',
    };

    // Invalid signature & expired timestamp -> 401 and DB unchanged
    const badRes = await request('/api/webhooks/payment', signedWebhookRequest(okPayload, { secret: 'wrong-secret' }));
    assert.equal(badRes.status, 401);
    const staleRes = await request(
      '/api/webhooks/payment',
      signedWebhookRequest(okPayload, { timestamp: Math.floor(Date.now() / 1000) - 360 }),
    );
    assert.equal(staleRes.status, 401);
    assert.equal((await db('payment_events')).length, 0);

    // Valid signed webhook -> confirms booking, sells seat, issues ticket, sends e_ticket email
    const okRes = await request('/api/webhooks/payment', signedWebhookRequest(okPayload));
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.outcome, 'applied');
    assert.equal(okBody.booking_status, 'confirmed');
    assert.equal(okBody.tickets_created, 1);
    assert.equal(okBody.email_sent, true);

    const dbBooking1 = await db('bookings').where({ id: created1.booking.id }).first();
    assert.equal(dbBooking1.status, 'confirmed');
    assert.ok(dbBooking1.confirmed_at);

    const dbSeat1 = await db('showtime_seats').where({ showtime_id: showtime.id, seat_id: seats[0].id }).first();
    assert.equal(dbSeat1.status, 'sold');
    assert.equal(dbSeat1.hold_id, null);

    const dbTickets = await db('tickets').where({ booking_id: created1.booking.id });
    assert.equal(dbTickets.length, 1);
    assert.equal(dbTickets[0].status, 'active');

    // Cross-module compatibility with check-in lookup
    const checkInStore = createCheckInStore(db, { now: () => new Date('2026-12-23T12:00:00Z') });
    const checkInPreview = await checkInStore.lookup(dbTickets[0].qr_token, { apply: (q) => q });
    assert.equal(checkInPreview.booking.code, created1.booking.code);
    assert.equal(checkInPreview.check_in.allowed, true);

    // Replay same event_id -> duplicate: true, no duplicate ticket or email
    const replayRes = await request('/api/webhooks/payment', signedWebhookRequest(okPayload));
    assert.equal(replayRes.status, 200);
    assert.equal((await replayRes.json()).duplicate, true);
    assert.equal((await db('tickets').where({ booking_id: created1.booking.id })).length, 1);
    assert.equal(sentEmails.length, 1);

    // Flow 2: payment.failed cancels booking and frees the seat to be held again
    const hold2 = await holdStore.holdSeats({ showtimeId: showtime.id, userId: null, seatIds: [seats[1].id] });
    const created2 = await bookingStore.createBooking({
      holdId: hold2.id,
      holdToken: hold2.token,
      combos: [],
      customer: { full_name: 'Webhook PG Fail', email: 'pg-fail@example.com', phone: '0901234568' },
    });

    const failPayload = {
      event_id: `evt-txn-${created2.payment.transaction_id}-payment.failed`,
      type: 'payment.failed',
      transaction_id: created2.payment.transaction_id,
      booking_id: created2.booking.id,
      amount: created2.booking.total_amount,
      status: 'failed',
    };
    const failRes = await request('/api/webhooks/payment', signedWebhookRequest(failPayload));
    assert.equal(failRes.status, 200);
    assert.equal((await failRes.json()).booking_status, 'cancelled');

    const dbBooking2 = await db('bookings').where({ id: created2.booking.id }).first();
    assert.equal(dbBooking2.status, 'cancelled');
    assert.equal(dbBooking2.cancel_reason, 'payment_failed');

    const dbSeat2 = await db('showtime_seats').where({ showtime_id: showtime.id, seat_id: seats[1].id }).first();
    assert.equal(dbSeat2.status, 'available');
    assert.equal(dbSeat2.hold_id, null);

    const dbHold2 = await db('seat_holds').where({ id: hold2.id }).first();
    assert.ok(dbHold2.released_at);

    // Released seat can immediately be held again
    const reheld = await holdStore.holdSeats({ showtimeId: showtime.id, userId: null, seatIds: [seats[1].id] });
    assert.equal(reheld.seat_ids[0], seats[1].id);
  },
);
