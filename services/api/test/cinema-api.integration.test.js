import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import knex from 'knex';
import app, { createApp } from '../src/app.js';
import { cinemaReads, cinemaWrites, mountCinemaOperations, registerCinemaOperations } from '../src/cinema/router.js';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as base from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { createDocumentationRouter } from '../src/openapi/router.js';

const connection = process.env.CINEMA_API_TEST_DATABASE_URL;

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  return async (method, path, status, payload) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      ...(payload === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    });
    const body = await response.text();
    assert.ok([status].flat().includes(response.status), `${method} ${path}: expected ${status}, got ${response.status}: ${body}`);
    return response.headers.get('content-type')?.includes('application/json') ? JSON.parse(body) : body;
  };
}

test('app without write access leaves all cinema mutations unmounted', async (t) => {
  assert.throws(() => createApp({ cinemaWriteAccess: {} }), /require authenticate and authorize/);
  const request = await serve(createApp(), t);
  for (const { method, path } of cinemaWrites) {
    await request(method.toUpperCase(), `/api${path.replace(/:\w+/g, '1')}`, 404);
  }
});

test('default app requires sign-in for cinema mutations', async (t) => {
  const request = await serve(app, t);
  for (const { method, path } of cinemaWrites) {
    await request(method.toUpperCase(), `/api${path.replace(/:\w+/g, '1')}`, 401);
  }
});

test('cinema, room and seat API on local PostgreSQL', {
  skip: !connection && 'Set CINEMA_API_TEST_DATABASE_URL for a local test database',
}, async (t) => {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_api_test(?:_[a-z0-9_]+)?$/);
  assert.equal(url.search, '');

  const schema = `cinema_api_${randomUUID().replaceAll('-', '')}`;
  const db = knex({ client: 'pg', connection, searchPath: [schema, 'public'], pool: { min: 0, max: 4 } });
  t.after(async () => {
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    } finally {
      await db.destroy();
    }
  });
  await db.transaction(async (trx) => {
    await trx.raw('CREATE SCHEMA ??', [schema]);
    await prerequisites.up(trx);
    await base.up(trx);
    await rooms.up(trx);
  });

  // Only the loopback test app mounts writes directly to exercise the actual HTTP handlers.
  const fixture = express();
  const operations = [...cinemaReads, ...cinemaWrites];
  const router = express.Router();
  mountCinemaOperations(router, db, operations);
  fixture.use(express.json());
  fixture.use('/api', router);
  fixture.use(createDocumentationRouter([registerCinemaOperations(operations)]));
  fixture.use(errorHandler);
  const request = await serve(fixture, t);

  const cinemaData = { name: 'Sao Mai', slug: 'sao-mai', city: 'Đà Nẵng', address: '123 Test' };
  const roomData = { name: 'Room 1', total_rows: 2, total_columns: 5 };
  const cinema = await request('POST', '/api/cinemas', 201, cinemaData);
  const cinemaPath = `/api/cinemas/${cinema.id}`;
  const other = await request('POST', '/api/cinemas', 201, { ...cinemaData, slug: 'hai-au' });
  const otherPath = `/api/cinemas/${other.id}`;
  const room = await request('POST', `${cinemaPath}/rooms`, 201, roomData);
  const roomPath = `${cinemaPath}/rooms/${room.id}`;
  const otherRoom = await request('POST', `${otherPath}/rooms`, 201, roomData);
  const otherRoomPath = `${otherPath}/rooms/${otherRoom.id}`;
  const seats = `${roomPath}/seats`;

  await t.test('list, create, get and update cinemas and rooms', async () => {
    const { data, pagination } = await request('GET', '/api/cinemas?page=2&limit=1', 200);
    assert.deepEqual(data, [other]);
    assert.deepEqual(pagination, { page: 2, limit: 1, offset: 1, total: 2, totalPages: 2 });
    assert.equal((await request('GET', cinemaPath, 200)).id, cinema.id);
    assert.equal((await request('PATCH', cinemaPath, 200, { phone: '0900000000' })).phone, '0900000000');
    assert.equal((await request('GET', `${cinemaPath}/rooms`, 200)).data[0].id, room.id);
    assert.equal((await request('GET', roomPath, 200)).cinema_id, cinema.id);
    assert.equal((await request('PATCH', roomPath, 200, { supports_3d: true })).supports_3d, true);
    await request('POST', '/api/cinemas', 409, cinemaData);
    await request('POST', `${cinemaPath}/rooms`, 409, roomData);
    await request('POST', '/api/cinemas/2147483647/rooms', 404, roomData);
    await request('GET', '/api/cinemas?limit=101', 400);
    await request('GET', '/api/cinemas/+1', 400);
    await request('PATCH', cinemaPath, 400, {});
    await request('PATCH', roomPath, 400, { total_columns: 0 });
  });

  const standard = await request('POST', seats, 201, { row_label: 'A', column_number: 1 });
  const vip = await request('POST', seats, 201, { row_label: 'A', column_number: 2, seat_type: 'vip' });
  const couple = await request('POST', seats, 201, { row_label: 'B', column_number: 4, seat_type: 'couple' });
  assert.deepEqual([standard.span, vip.span, couple.span], [1, 1, 2]);
  const seatPath = `${seats}/${standard.id}`;

  await t.test('reject nested reads and writes on the wrong parent', async () => {
    const wrongRoom = `${otherPath}/rooms/${room.id}`;
    const wrongSeat = `${otherRoomPath}/seats/${standard.id}`;
    await request('GET', wrongRoom, 404);
    await request('PATCH', wrongRoom, 404, { is_active: false });
    await request('DELETE', wrongRoom, 404);
    await request('GET', `${wrongRoom}/seats`, 404);
    await request('GET', `${wrongRoom}/seats/${standard.id}`, 404);
    await request('POST', `${wrongRoom}/seats`, 404, { row_label: 'A', column_number: 1 });
    await request('GET', wrongSeat, 404);
    await request('PATCH', wrongSeat, 404, { is_active: false });
    await request('DELETE', wrongSeat, 404);
    await request('PATCH', `${otherRoomPath}/seats`, 404, {
      seats: [{ id: standard.id, is_active: false }],
    });
    assert.deepEqual(await request('GET', seatPath, 200), standard);
  });

  await t.test('reject invalid coordinates, spans, overlaps and a room shrink', async () => {
    await request('POST', seats, 422, { row_label: 'C', column_number: 1 });
    await request('POST', seats, 422, { row_label: 'A', column_number: 5, seat_type: 'couple' });
    await request('POST', seats, 422, { row_label: 'A', column_number: 4, seat_type: 'couple', span: 1 });
    await request('POST', seats, 422, { row_label: 'A', column_number: 4, seat_type: 'vip', span: 2 });
    await request('POST', seats, 409, { row_label: 'B', column_number: 5 });
    await request('PATCH', seats, 409, { seats: [
      { row_label: 'B', column_number: 1, seat_type: 'couple' },
      { row_label: 'B', column_number: 2, seat_type: 'vip' },
    ] });
    await request('PATCH', roomPath, 422, { total_columns: 4 });
    await request('PATCH', roomPath, 422, { total_rows: 1 });
    await request('PATCH', seats, 400, {
      seats: [{ id: standard.id, is_active: false }, { id: standard.id, span: 1 }],
    });
    assert.equal((await request('GET', roomPath, 200)).total_columns, 5);
    const list = await request('GET', `${seats}?page=2&limit=2`, 200);
    assert.deepEqual(list.data, [couple]);
    assert.equal(list.pagination.total, 3);
  });

  await t.test('swap positions atomically and preserve seat IDs', async () => {
    const { data } = await request('PATCH', seats, 200, { seats: [
      { id: standard.id, column_number: 2 },
      { id: vip.id, column_number: 1 },
      { row_label: 'B', column_number: 1, seat_type: 'vip' },
    ] });
    assert.deepEqual(data.slice(0, 2).map(({ id, column_number }) => [id, column_number]), [
      [standard.id, 2], [vip.id, 1],
    ]);
    assert.equal(data[2].seat_type, 'vip');
    const changed = await request('PATCH', seatPath, 200, { seat_type: 'couple' });
    assert.equal(changed.span, 2);
    await request('PATCH', seatPath, 200, { seat_type: 'standard' });
  });

  await t.test('roll back an earlier write when a later seat insert fails in PostgreSQL', async () => {
    const before = await request('GET', seats, 200);
    await db.raw(`
      CREATE FUNCTION reject_late_edit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.row_label = 'A' AND NEW.column_number = 5 THEN
          IF NOT EXISTS (SELECT 1 FROM seats WHERE room_id = NEW.room_id AND row_label = 'A'
                         AND column_number = 3 AND NOT is_active) THEN
            RAISE EXCEPTION 'First edit did not reach the database';
          END IF;
          RAISE EXCEPTION 'Injected late failure' USING ERRCODE = '23503';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER fail_late_seat_insert BEFORE INSERT ON seats
        FOR EACH ROW EXECUTE FUNCTION reject_late_edit();
    `);
    const failure = await request('PATCH', seats, 409, { seats: [
      { id: standard.id, column_number: 3, is_active: false },
      { row_label: 'A', column_number: 5 },
    ] });
    assert.deepEqual(failure, { error: 'The record is referenced by another resource' });
    assert.deepEqual(await request('GET', seats, 200), before);
  });

  await t.test('serialize competing edits and keep inactive seats in the layout', async () => {
    const position = { row_label: 'B', column_number: 2, is_active: false };
    const results = await Promise.all([
      request('POST', seats, [201, 409], position),
      request('POST', seats, [201, 409], position),
    ]);
    assert.equal(results.filter(({ id }) => id !== undefined).length, 1);
    assert.deepEqual(results.find(({ error }) => error), { error: 'Seats overlap' });
    const layout = await request('GET', seats, 200);
    const inactive = layout.data.filter(({ row_label, column_number }) => row_label === 'B' && column_number === 2);
    assert.equal(inactive.length, 1);
    assert.equal(inactive[0].is_active, false);
  });

  await t.test('protect referenced resources and delete unreferenced records', async () => {
    await request('DELETE', roomPath, 409);
    await request('DELETE', cinemaPath, 409);
    await request('DELETE', seatPath, 204);
    await request('GET', seatPath, 404);
    await request('DELETE', seatPath, 404);
    await request('DELETE', otherRoomPath, 204);
    await request('GET', otherRoomPath, 404);
    await request('DELETE', otherPath, 204);
    await request('GET', otherPath, 404);
  });

  await t.test('register the same operations in OpenAPI when mounted', async () => {
    const { paths } = await request('GET', '/openapi.json', 200);
    for (const { method, path } of operations) {
      const openApiPath = `/api${path.replace(/:(\w+)/g, '{$1}')}`;
      assert.ok(paths[openApiPath]?.[method], `${method} ${openApiPath}`);
    }
    const layout = paths['/api/cinemas/{cinemaId}/rooms/{roomId}/seats'];
    assert.equal(layout.get.parameters.find(({ name }) => name === 'limit').schema.maximum, 100);
    assert.equal(layout.get.parameters.find(({ name }) => name === 'roomId').schema.type, 'integer');
    assert.ok(layout.patch.requestBody.required);
    assert.ok(layout.patch.responses[422]);
  });
});
