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
import * as bookings from '../src/db/migrations/20261206000000_create_booking_and_ticket_tables.js';
import { seed as seedCinema } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedMovies } from '../src/db/seeds/20261203000300_movie_catalog.js';
import { seed as seedUsers } from '../src/db/seeds/20261204000000_users.js';
import { seed as seedBookings } from '../src/db/seeds/20261206000000_bookings.js';
import { createSalesReportStore } from '../src/reports/store.js';

const connection = process.env.REPORTS_TEST_DATABASE_URL;

test('sales report counts successful payments and active tickets by local showtime date',
  { skip: !connection && 'Set REPORTS_TEST_DATABASE_URL to a local test database' }, async (t) => {
    const target = new URL(connection);
    assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
    const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    const trx = await db.transaction();
    t.after(async () => { await trx.rollback(); await db.destroy(); });
    const schema = `reports_${randomUUID().replaceAll('-', '')}`;
    await trx.raw('CREATE SCHEMA ??', [schema]);
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    for (const migration of [prerequisites, cinemas, rooms, movieCatalog, users, tokens, showtimes, seatHolds, bookings]) {
      await migration.up(trx);
    }
    await seedCinema(trx);
    await seedMovies(trx);
    await seedUsers(trx);
    await seedBookings(trx);

    const showtime = await trx('showtimes').first('starts_at', 'movie_id', 'cinema_id');
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(showtime.starts_at);
    const report = await createSalesReportStore(trx)({ from: day, to: day });
    assert.equal(report.summary.revenue, 260000);
    assert.equal(report.summary.tickets, 2);
    assert.equal(report.summary.soldTickets, 3);
    assert.equal(report.byDay.length, 1);
    assert.equal(report.byDay[0].soldTickets, 3);
    assert.equal(report.byMovie.length, 1);
    assert.equal(report.byCinema.length, 1);
    const filtered = await createSalesReportStore(trx)({ from: day, to: day, cinemaId: 2_147_483_647 });
    assert.equal(filtered.summary.revenue, 0);
    assert.equal(filtered.byDay.length, 0);
  });
