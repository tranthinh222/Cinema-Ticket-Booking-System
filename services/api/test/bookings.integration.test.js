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
import * as addRefunds from '../src/db/migrations/20261227000000_add_booking_refunds.js';
import * as addManualRefunds from '../src/db/migrations/20261229000000_add_manual_refunds.js';
import { seed as seedCinemaSetup } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedMovieCatalog } from '../src/db/seeds/20261203000300_movie_catalog.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { seed as seedBookings } from '../src/db/seeds/20261206000000_bookings.js';
import { createGuestBookingStore } from '../src/guest-bookings/store.js';
import { HttpError } from '../src/errors/httpError.js';

const connection = process.env.BOOKINGS_TEST_DATABASE_URL || process.env.DATABASE_URL;

test(
  'booking, ticket, combo, and payment_events tables on PostgreSQL',
  { skip: !connection && 'Set BOOKINGS_TEST_DATABASE_URL to a local test database' },
  async (t) => {
    const target = new URL(connection);
    assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/, 'Only run against a local database');

    const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    const trx = await db.transaction();
    t.after(async () => {
      try {
        await trx.rollback();
      } finally {
        await db.destroy();
      }
    });

    const schema = `bookings_${randomUUID().replaceAll('-', '')}`;
    await trx.raw('CREATE SCHEMA ??', [schema]);
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);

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
      addRefunds,
      addManualRefunds,
    ]) {
      await migration.up(trx);
    }

    await seedCinemaSetup(trx);
    await seedMovieCatalog(trx);
    await seedUsers(trx);
    await seedBookings(trx);

    // Verify demo showtime belongs to cinema-demo-sao-mai and a now_showing movie.
    const confirmed = await trx('bookings').where({ code: 'DEMOBK01' }).first();
    const pending = await trx('bookings').where({ code: 'DEMOBK02' }).first();
    const cancelled = await trx('bookings').where({ code: 'DEMOBK03' }).first();
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(pending.status, 'pending');
    assert.equal(cancelled.status, 'cancelled');

    const demoShowtime = await trx('showtimes').where({ id: confirmed.showtime_id }).first();
    const demoCinema = await trx('cinemas').where({ id: demoShowtime.cinema_id }).first();
    const demoMovie = await trx('movies').where({ id: demoShowtime.movie_id }).first();
    assert.equal(demoCinema.slug, 'cinema-demo-sao-mai');
    assert.equal(demoMovie.status, 'now_showing');

    const tickets = await trx('tickets').orderBy('qr_token');
    assert.equal(tickets.length, 3);
    assert.equal(tickets[0].status, 'active');
    assert.equal(tickets[0].checked_in_at, null);
    assert.equal(tickets[1].status, 'active');
    assert.notEqual(tickets[1].checked_in_at, null);
    assert.equal(tickets[2].status, 'cancelled');

    const combos = await trx('booking_combos');
    assert.equal(combos.length, 1);

    const events = await trx('payment_events');
    assert.equal(events.length, 2);

    // Mutate a held seat, re-run seedBookings, and confirm idempotency does not overwrite existing state.
    const pendingSeat = await trx('booking_seats').where({ booking_id: pending.id }).first();
    await trx('showtime_seats')
      .where({ showtime_id: pending.showtime_id, seat_id: pendingSeat.seat_id })
      .update({ status: 'available', hold_id: null });
    await seedBookings(trx);

    const seatAfterReseed = await trx('showtime_seats')
      .where({ showtime_id: pending.showtime_id, seat_id: pendingSeat.seat_id })
      .first();
    assert.equal(seatAfterReseed.status, 'available');

    const rejects = (promise, code) => assert.rejects(trx.transaction((sp) => promise(sp)), { code });

    // bookings constraints
    await rejects(
      (sp) =>
        sp('bookings').insert({
          code: 'BADTOTAL',
          showtime_id: confirmed.showtime_id,
          hold_id: confirmed.hold_id,
          customer_name: 'Test',
          customer_email: 't@test.local',
          customer_phone: '0900000000',
          seats_amount: 65000,
          combos_amount: 0,
          total_amount: 99999,
        }),
      '23514',
    );
    await rejects(
      (sp) =>
        sp('bookings').where({ id: pending.id }).update({ status: 'confirmed', confirmed_at: null }),
      '23514',
    );

    const [extraHold] = await trx('seat_holds')
      .insert({
        showtime_id: confirmed.showtime_id,
        token_hash: 'extra-hold-for-dup-test',
        expires_at: trx.raw("now() + interval '10 minutes'"),
      })
      .returning('id');
    await rejects(
      (sp) =>
        sp('bookings').insert({
          code: 'DUPHOLD1',
          showtime_id: confirmed.showtime_id,
          hold_id: confirmed.hold_id,
          customer_name: 'Test',
          customer_email: 't@test.local',
          customer_phone: '0900000000',
          seats_amount: 65000,
          combos_amount: 0,
          total_amount: 65000,
        }),
      '23505',
    );

    // booking_seats composite FK mismatch
    await rejects(
      (sp) =>
        sp('booking_seats').insert({
          booking_id: confirmed.id,
          showtime_id: confirmed.showtime_id + 1,
          seat_id: pendingSeat.seat_id,
          seat_type: 'standard',
          price: 65000,
        }),
      '23503',
    );

    // booking_combos CHECK constraints
    await rejects(
      (sp) =>
        sp('booking_combos').insert({
          booking_id: pending.id,
          combo_id: combos[0].combo_id,
          quantity: 0,
          unit_price: 65000,
        }),
      '23514',
    );
    await rejects(
      (sp) =>
        sp('booking_combos').insert({
          booking_id: pending.id,
          combo_id: combos[0].combo_id,
          quantity: 1,
          unit_price: -1,
        }),
      '23514',
    );

    // tickets CHECK and partial unique index
    await rejects(
      (sp) =>
        sp('tickets').where({ id: tickets[0].id }).update({ checked_in_at: trx.fn.now(), checked_in_by: null }),
      '23514',
    );
    await rejects(
      (sp) =>
        sp('tickets').insert({
          booking_id: confirmed.id,
          showtime_id: tickets[0].showtime_id,
          seat_id: tickets[0].seat_id,
          status: 'active',
          qr_token: 'dup-active-seat-qr',
        }),
      '23505',
    );
    // Cancelled ticket does not block a new active ticket on the same (showtime_id, seat_id).
    const cancelledSeat = await trx('booking_seats').where({ booking_id: cancelled.id }).first();
    await trx('tickets').insert({
      booking_id: cancelled.id,
      showtime_id: cancelled.showtime_id,
      seat_id: cancelledSeat.seat_id,
      status: 'active',
      qr_token: `reissued-qr-${extraHold.id}`,
    });

    // payment_events partial unique index
    await rejects(
      (sp) =>
        sp('payment_events').insert({
          event_id: 'dup-applied-event',
          booking_id: confirmed.id,
          payment_transaction_id: 1,
          amount: confirmed.total_amount,
          type: 'payment.succeeded',
          outcome: 'applied',
        }),
      '23505',
    );
    await trx('payment_events').insert({
      event_id: 'ignored-dup-event',
      booking_id: confirmed.id,
      payment_transaction_id: 1,
      amount: confirmed.total_amount,
      type: 'payment.succeeded',
      outcome: 'ignored',
    });

    // Cancelling a paid guest booking records one simulated refund and releases its seat.
    await trx('bookings').where({ id: pending.id }).update({ status: 'confirmed', confirmed_at: trx.fn.now() });
    await trx('showtime_seats').where({ showtime_id: pending.showtime_id, seat_id: pendingSeat.seat_id })
      .update({ status: 'sold', hold_id: null });
    await trx('tickets').insert({
      booking_id: pending.id, showtime_id: pending.showtime_id, seat_id: pendingSeat.seat_id,
      status: 'active', qr_token: 'guest-cancel-test-qr',
    });
    await trx('payment_events').insert({
      event_id: 'guest-cancel-test-payment', booking_id: pending.id, payment_transaction_id: 2,
      amount: pending.total_amount, type: 'payment.succeeded', outcome: 'applied',
    });
    const refundCalls = [];
    const cancellationStore = createGuestBookingStore(trx, {
      paymentClient: { refundPayment: async (payload) => {
        refundCalls.push(payload);
        return { refunded_at: new Date('2026-12-27T00:00:00Z') };
      } },
      sendCancellationEmail: async () => {},
    });
    const cancelledGuest = await cancellationStore.cancel(pending.code, '0900000002');
    assert.equal(cancelledGuest.status, 'cancelled');
    assert.equal(refundCalls.length, 1);
    assert.equal(cancelledGuest.refundAmount, Math.floor(pending.total_amount * cancelledGuest.refundPercent / 100));
    assert.ok([70, 100].includes(cancelledGuest.refundPercent));
    assert.equal(cancelledGuest.cancellation.eligible, false);
    assert.equal(new Date(cancelledGuest.cancellation.deadline).getTime(), new Date(cancelledGuest.startsAt).getTime() - 3 * 3_600_000);
    assert.ok(cancelledGuest.cancelledAt);
    assert.equal((await trx('bookings').where({ id: pending.id }).first('status')).status, 'cancelled');
    assert.equal((await trx('tickets').where({ qr_token: 'guest-cancel-test-qr' }).first('status')).status, 'cancelled');
    assert.equal((await trx('showtime_seats').where({ showtime_id: pending.showtime_id, seat_id: pendingSeat.seat_id }).first('status')).status, 'available');
    assert.equal((await trx('payment_events').where({ booking_id: pending.id, type: 'payment.succeeded' }).first('amount')).amount, pending.total_amount);
    await assert.rejects(cancellationStore.cancel(pending.code, '0900000002'), { status: 409 });
    assert.equal(refundCalls.length, 1);

    // A SePay cancellation releases the seat but keeps the bank refund pending.
    const manualStart = new Date(Date.now() + 40 * 24 * 3_600_000);
    await trx('showtimes').where({ id: confirmed.showtime_id }).update({
      starts_at: manualStart, ends_at: new Date(manualStart.getTime() + 90 * 60_000),
    });
    await trx('tickets').where({ booking_id: confirmed.id }).update({ checked_in_at: null, checked_in_by: null });
    const sent = [];
    const manualStore = createGuestBookingStore(trx, {
      paymentClient: { refundPayment: async () => { throw new HttpError(409, 'Unavailable', { code: 'REFUND_UNAVAILABLE' }); } },
      sendCancellationEmail: async (payload) => { sent.push(payload); },
    });
    const manual = await manualStore.cancelForCustomer(confirmed.code, confirmed.user_id);
    assert.equal(manual.status, 'cancelled');
    assert.equal(manual.refundedAt, null);
    assert.equal(manual.refundAmount, confirmed.total_amount);
    assert.equal(sent[0].refundPending, true);
    assert.equal((await trx('bookings').where({ id: confirmed.id }).first('refunded_at')).refunded_at, null);
    assert.equal((await trx('tickets').where({ booking_id: confirmed.id, status: 'active' }).count('id as count').first()).count, '0');
    await assert.rejects(manualStore.cancelForCustomer(confirmed.code, confirmed.user_id), { status: 409 });

    // Rollback and re-apply cleanly
    await bookingsMigration.down(trx);
    for (const relation of ['payment_events', 'tickets', 'booking_combos', 'booking_seats', 'bookings']) {
      const {
        rows: [result],
      } = await trx.raw('SELECT to_regclass(?) AS relation', [`${schema}.${relation}`]);
      assert.equal(result.relation, null);
    }
    await bookingsMigration.up(trx);
  },
);
