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
import { seed as seedCinema } from '../src/db/seeds/20261203000100_cinema_setup.js';
import { seed as seedMovies } from '../src/db/seeds/20261203000300_movie_catalog.js';
import { seed as seedShowtimes } from '../src/db/seeds/20261205000200_demo_showtimes.js';
import { formatAssistantFacts, loadAssistantFacts } from '../src/assistant/context.js';

const connection = process.env.ASSISTANT_TEST_DATABASE_URL || process.env.DATABASE_URL;

test('assistant facts come from the seeded catalog and contain no personal data',
  { skip: !connection && 'Set ASSISTANT_TEST_DATABASE_URL to a local test database' }, async (t) => {
    const target = new URL(connection);
    assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
    const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
    const trx = await db.transaction();
    t.after(async () => { await trx.rollback(); await db.destroy(); });
    const schema = `assistant_${randomUUID().replaceAll('-', '')}`;
    await trx.raw('CREATE SCHEMA ??', [schema]);
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    for (const migration of [prerequisites, cinemas, rooms, movieCatalog, users, tokens, showtimes, seatHolds]) await migration.up(trx);
    await seedCinema(trx);
    await seedMovies(trx);
    await seedShowtimes(trx);
    await trx('showtimes').update({ status: 'on_sale' }).where('starts_at', '>', trx.fn.now());

    const facts = await loadAssistantFacts(trx);
    assert.ok(facts.movies.some((movie) => movie.status === 'now_showing'));
    assert.ok(facts.movies.every((movie) => ['now_showing', 'coming_soon'].includes(movie.status)));
    assert.ok(facts.movies.length <= 40);
    assert.ok(facts.cinemas.length > 0);
    assert.ok(facts.showtimes.length > 0 && facts.showtimes.length <= 250);
    const now = Date.now();
    assert.ok(facts.showtimes.every((s) => new Date(s.starts_at).getTime() > now));

    const text = formatAssistantFacts(facts);
    const firstShowing = facts.movies.find((movie) => movie.status === 'now_showing');
    assert.ok(text.includes(firstShowing.title));
    assert.match(text, /\/showtimes\/\d+\/seats/);
    assert.doesNotMatch(text, /@/, 'no email addresses');
    assert.doesNotMatch(text, /password|token/i);
  });
