import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import knex from 'knex';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as baseMigration from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as dependentMigration from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { seed } from '../src/db/seeds/20261203000100_cinema_setup.js';

const connection = process.env.CINEMA_SETUP_TEST_DATABASE_URL;
const tables = ['cinemas', 'rooms', 'seats', 'ticket_prices', 'combos'];

test('cinema setup on PostgreSQL', { skip: !connection && 'Set CINEMA_SETUP_TEST_DATABASE_URL for a local test database' }, async (t) => {
  const target = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(target.protocol));
  assert.match(target.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(target.pathname, /^\/cinema_setup_test(?:_[a-z0-9_]+)?$/);
  assert.equal(target.search, '', 'Pass the connection using URL authority and path only');

  const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
  const trx = await db.transaction().catch(async (error) => {
    await db.destroy();
    throw error;
  });
  t.after(async () => {
    try {
      await trx.rollback();
    } finally {
      await db.destroy();
    }
  });

  const schema = `cinema_setup_${randomUUID().replaceAll('-', '')}`;
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??', [schema]);
  await assert.rejects(trx.transaction(async (savepoint) => {
    await savepoint.raw("CREATE TYPE screen_type AS ENUM ('standard')");
    await prerequisites.up(savepoint);
  }), /Shared PostgreSQL type screen_type must be an enum/);

  await prerequisites.up(trx);
  await baseMigration.up(trx);
  const { rows: [extension] } = await trx.raw(`
    SELECT n.nspname AS namespace
    FROM pg_extension AS e
    JOIN pg_namespace AS n ON n.oid = e.extnamespace
    WHERE e.extname = 'btree_gist'
  `);
  assert.ok(extension, 'The migration installs btree_gist');
  await trx.raw('SET LOCAL search_path TO ??, ??', [schema, extension.namespace]);
  const { rows: [labels] } = await trx.raw(`
    SELECT enum_range(NULL::screen_type)::text[] AS screen_type,
           enum_range(NULL::seat_type)::text[] AS seat_type,
           enum_range(NULL::movie_format)::text[] AS movie_format,
           enum_range(NULL::day_type)::text[] AS day_type
  `);
  assert.deepEqual(labels, {
    screen_type: ['standard', 'imax'],
    seat_type: ['standard', 'vip', 'couple'],
    movie_format: ['2D', '3D', 'IMAX'],
    day_type: ['weekday', 'weekend', 'holiday'],
  });
  await dependentMigration.up(trx);
  await seed(trx);

  async function snapshot() {
    const records = {};
    for (const table of tables) {
      records[table] = await trx(table).orderBy('id');
    }
    return records;
  }
  const first = await snapshot();
  assert.deepEqual(tables.map((table) => first[table].length), [2, 2, 30, 28, 2]);
  assert.equal(first.ticket_prices.filter(({ cinema_id }) => cinema_id === null).length, 27);
  assert.deepEqual(new Set(first.ticket_prices.map(({ format }) => format)), new Set(['2D', '3D', 'IMAX']));
  assert.deepEqual(new Set(first.ticket_prices.map(({ day_type }) => day_type)), new Set(['weekday', 'weekend', 'holiday']));
  assert.deepEqual(new Set(first.seats.map(({ seat_type }) => seat_type)), new Set(['standard', 'vip', 'couple']));
  await seed(trx);
  assert.deepEqual(await snapshot(), first);

  // Each intentional failure uses a savepoint so PostgreSQL can continue the test transaction.
  const rejectsInsert = (table, row, code) =>
    assert.rejects(trx.transaction((savepoint) => savepoint(table).insert(row)), { code });

  const [cinema] = first.cinemas;
  const [room] = first.rooms;
  const newRoom = { cinema_id: cinema.id, name: 'Test room', total_rows: 3, total_columns: 6 };
  await rejectsInsert('cinemas', {
    name: cinema.name, slug: cinema.slug, city: cinema.city, address: cinema.address,
  }, '23505');
  await rejectsInsert('rooms', { ...newRoom, total_rows: 0 }, '23514');
  await rejectsInsert('rooms', { ...newRoom, total_columns: 0 }, '23514');
  await rejectsInsert('rooms', { ...newRoom, cinema_id: -1 }, '23503');
  await rejectsInsert('rooms', { ...newRoom, cinema_id: room.cinema_id, name: room.name }, '23505');
  await rejectsInsert('rooms', { ...newRoom, screen_type: 'invalid' }, '22P02');
  await rejectsInsert('seats', { room_id: -1, row_label: 'A', column_number: 1 }, '23503');
  await rejectsInsert('seats', { room_id: room.id, row_label: 'D', column_number: 0 }, '23514');
  await rejectsInsert('seats', {
    room_id: room.id, row_label: 'D', column_number: 1, seat_type: 'couple', span: 1,
  }, '23514');
  await rejectsInsert('seats', {
    room_id: room.id, row_label: 'D', column_number: 1, span: 2,
  }, '23514');
  await rejectsInsert('seats', { room_id: room.id, row_label: 'C', column_number: 2 }, '23P01');

  const price = { cinema_id: null, format: '2D', seat_type: 'standard', day_type: 'weekday', price: 65000 };
  await rejectsInsert('ticket_prices', price, '23505');
  const override = first.ticket_prices.find(({ cinema_id }) => cinema_id !== null);
  await rejectsInsert('ticket_prices', { ...price, cinema_id: override.cinema_id }, '23505');
  await rejectsInsert('ticket_prices', { ...price, cinema_id: -1 }, '23503');
  await rejectsInsert('ticket_prices', { ...price, price: -1 }, '23514');
  await rejectsInsert('combos', { name: 'Test combo', price: -1 }, '23514');
  for (const table of tables) {
    const [firstRow, secondRow] = first[table];
    await assert.rejects(trx.transaction((savepoint) =>
      savepoint(table).where({ id: secondRow.id }).update({ id: firstRow.id }),
    ), { code: '23505' });
  }

  // The downstream composite foreign keys need both unique indexes.
  await trx.raw(`
    CREATE TABLE cinema_setup_fk_probe (
      cinema_id integer,
      room_id integer,
      seat_id integer,
      FOREIGN KEY (room_id, cinema_id) REFERENCES rooms (id, cinema_id),
      FOREIGN KEY (seat_id, room_id) REFERENCES seats (id, room_id)
    );
    DROP TABLE cinema_setup_fk_probe;
  `);

  // Simulate another module that uses shared database objects during rollback.
  await trx.raw(`
    CREATE TABLE cinema_setup_shared_probe (
      screen screen_type NOT NULL,
      position integer,
      EXCLUDE USING gist (position WITH =)
    );
  `);
  await dependentMigration.down(trx);
  await baseMigration.down(trx);
  await prerequisites.down(trx);
  for (const table of tables) {
    const { rows: [result] } = await trx.raw('SELECT to_regclass(?) AS relation', [`${schema}.${table}`]);
    assert.equal(result.relation, null);
  }
  await trx('cinema_setup_shared_probe').insert({ screen: 'imax', position: 1 });
  await prerequisites.up(trx);
  await baseMigration.up(trx);
  await dependentMigration.up(trx);
  await seed(trx);
  assert.equal((await snapshot()).seats.length, 30);
});
