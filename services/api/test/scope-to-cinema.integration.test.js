import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import knex from 'knex';
import { signAccessToken } from '../src/auth/tokens.js';
import { cinemaParams, roomParams, seatParams } from '../src/cinema/schemas.js';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as cinemasAndCombos from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as roomsAndSeats from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { createAuthenticate } from '../src/middlewares/authenticate.js';
import { authorize } from '../src/middlewares/authorize.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { paginate } from '../src/middlewares/paginate.js';
import { cinemaScopeTargets, scopeToCinema } from '../src/middlewares/scopeToCinema.js';
import { validate } from '../src/middlewares/validate.js';

const connection = process.env.CINEMA_SCOPE_TEST_DATABASE_URL;

test('cinema scope over HTTP and PostgreSQL', {
  skip: !connection && 'Set CINEMA_SCOPE_TEST_DATABASE_URL to a dedicated local database',
}, async (t) => {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.match(url.hostname, /^(localhost|127\.0\.0\.1|\[::1\])$/);
  assert.match(url.pathname, /^\/cinema_scope_test(?:_[a-z0-9_]+)?$/);
  assert.equal(url.search, '');

  const schema = 'scope_' + randomUUID().replaceAll('-', '');
  const db = knex({ client: 'pg', connection, searchPath: [schema, 'public'] });
  try {
    await db.transaction(async (trx) => {
      await trx.raw('CREATE SCHEMA ??', [schema]);
      await prerequisites.up(trx);
      await cinemasAndCombos.up(trx);
      await roomsAndSeats.up(trx);
      for (const [id, slug] of [[1, 'cinema-a'], [2, 'cinema-b']]) {
        await trx('cinemas').insert({ id, name: slug, slug, city: 'Test', address: 'Test' });
        await trx('rooms').insert({ id, cinema_id: id, name: 'Room', total_rows: 1, total_columns: 4 });
        await trx('seats').insert({ id, room_id: id, row_label: 'A', column_number: 1 });
      }
    });

    const config = { accessSecret: randomBytes(32), issuer: 'scope-test', audience: 'scope-test-client' };
    const auth = createAuthenticate({ config });
    const readRoles = authorize('admin', 'manager', 'staff');
    const targets = cinemaScopeTargets(db);
    // These routes exercise the middleware independently of production role policy.
    const fixture = express();
    fixture.get('/rooms', auth, readRoles, scopeToCinema(), paginate, async (req, res) => {
      const { limit, offset } = res.locals.pagination;
      const query = res.locals.cinemaScope.apply(db('rooms'));
      const [{ count }] = await query.clone().count();
      const rows = await query.select('id').orderBy('id').limit(limit).offset(offset);
      res.json({ rows, total: Number(count) });
    });
    fixture.get('/rooms/:roomId', auth, readRoles,
      validate({ params: roomParams.pick({ roomId: true }) }),
      scopeToCinema({ resolveTarget: ({ params }) => targets.room(params.roomId) }),
      (req, res) => res.sendStatus(204));
    fixture.get('/cinemas/:cinemaId', auth, readRoles, validate({ params: cinemaParams }),
      scopeToCinema({ resolveTarget: ({ params }) => targets.cinema(params.cinemaId) }),
      (req, res) => res.sendStatus(204));
    fixture.get('/cinemas/:cinemaId/rooms/:roomId/seats/:seatId', auth, readRoles,
      validate({ params: seatParams }),
      scopeToCinema({ resolveTarget: ({ params }) => targets.seat(params.seatId, params) }),
      (req, res) => res.sendStatus(204));
    fixture.patch('/rooms/:roomId', auth, authorize('admin', 'manager'),
      validate({ params: roomParams.pick({ roomId: true }) }),
      scopeToCinema({ resolveTarget: ({ params }) => targets.room(params.roomId) }),
      async (req, res) => {
        const query = res.locals.cinemaScope.apply(db('rooms').where('id', res.locals.validated.params.roomId));
        await query.update({ supports_3d: true });
        res.sendStatus(204);
      });
    fixture.use(errorHandler);

    const server = fixture.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      async function token(role, cinema_id) {
        return (await signAccessToken({ id: 31, role, cinema_id }, { config })).accessToken;
      }
      const manager = await token('manager', 1);
      const staff = await token('staff', 2);
      const admin = await token('admin', null);
      const customer = await token('customer', null);
      const noCinema = await token('manager', null);
      const request = (path, access, method = 'GET') =>
        fetch('http://127.0.0.1:' + server.address().port + path, {
          method, headers: access ? { Authorization: 'Bearer ' + access } : {},
        });
      async function rejected(path, access, status, code, method) {
        const response = await request(path, access, method);
        assert.equal(response.status, status);
        const body = await response.json();
        assert.equal(body.code, code);
        return body;
      }
      await t.test('enforces JWT, role and assignment before access', async () => {
        await rejected('/rooms', null, 401, 'AUTH_REQUIRED');
        await rejected('/rooms', 'invalid', 401, 'INVALID_TOKEN');
        await rejected('/rooms', customer, 403, 'FORBIDDEN');
        await rejected('/rooms', noCinema, 403, 'FORBIDDEN');
      });
      await t.test('filters list and total before pagination and ignores client cinema_id', async () => {
        for (const [access, rows, total] of [[manager, [{ id: 1 }], 1], [staff, [{ id: 2 }], 1], [admin, [{ id: 1 }, { id: 2 }], 2]]) {
          const response = await request('/rooms?limit=2&cinema_id=2', access);
          assert.equal(response.status, 200);
          assert.deepEqual(await response.json(), { rows, total });
        }
        assert.deepEqual(await (await request('/rooms?page=2&limit=1', manager)).json(), { rows: [], total: 1 });
      });
      await t.test('resolves room ownership and conceals foreign or missing resources', async () => {
        assert.equal((await request('/rooms/1', manager)).status, 204);
        assert.equal((await request('/rooms/2', staff)).status, 204);
        assert.equal((await request('/rooms/2', admin)).status, 204);
        const foreign = await rejected('/rooms/2?cinema_id=1', manager, 404, 'NOT_FOUND');
        assert.deepEqual(foreign, await rejected('/rooms/99', manager, 404, 'NOT_FOUND'));
      });
      await t.test('checks cinema targets and follows seat ownership through the real room', async () => {
        assert.equal((await request('/cinemas/1', manager)).status, 204);
        await rejected('/cinemas/2', manager, 404, 'NOT_FOUND');
        assert.equal((await request('/cinemas/2/rooms/2/seats/2', admin)).status, 204);
        assert.equal((await request('/cinemas/1/rooms/1/seats/1', manager)).status, 204);
        await rejected('/cinemas/2/rooms/2/seats/2', manager, 404, 'NOT_FOUND');
        await rejected('/cinemas/1/rooms/1/seats/2', manager, 404, 'NOT_FOUND');
        await rejected('/cinemas/1/rooms/2/seats/2', admin, 404, 'NOT_FOUND');
      });
      await t.test('retains role-specific writes and never updates another cinema', async () => {
        await rejected('/rooms/2', staff, 403, 'FORBIDDEN', 'PATCH');
        await rejected('/rooms/2?cinema_id=1', manager, 404, 'NOT_FOUND', 'PATCH');
        assert.equal((await request('/rooms/1', manager, 'PATCH')).status, 204);
        assert.deepEqual(await db('rooms').select('supports_3d').orderBy('id'), [{ supports_3d: true }, { supports_3d: false }]);
      });
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    try {
      await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    } finally {
      await db.destroy();
    }
  }
});
