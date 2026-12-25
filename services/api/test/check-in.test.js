import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import knex from 'knex';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/auth/tokens.js';
import { createCheckInModule } from '../src/check-in/router.js';
import { checkInBlocker, toCheckInTicket } from '../src/check-in/store.js';
import { HttpError } from '../src/errors/httpError.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { holdBody, MAX_SEATS_PER_HOLD } from '../src/seat-holds/schemas.js';

const now = new Date('2026-12-21T10:00:00Z');
const row = (overrides = {}) => ({
  ticket_id: 7,
  ticket_status: 'active',
  checked_in_at: null,
  checked_in_by: null,
  checked_in_by_name: null,
  booking_code: 'DEMOBK01',
  booking_status: 'confirmed',
  customer_name: 'Khách',
  seat_id: 3,
  row_label: 'A',
  column_number: 3,
  span: 1,
  seat_type: 'standard',
  showtime_id: 11,
  starts_at: new Date('2026-12-21T09:30:00Z'),
  ends_at: new Date('2026-12-21T11:30:00Z'),
  format: '2D',
  showtime_status: 'on_sale',
  movie_title: 'Phim',
  room_name: 'Phòng 1',
  cinema_id: 1,
  cinema_name: 'Rạp',
  ...overrides,
});

test('checkInBlocker explains why a ticket cannot enter', () => {
  assert.equal(checkInBlocker(row(), now), null);
  assert.equal(checkInBlocker(row({ ticket_status: 'cancelled' }), now), 'TICKET_CANCELLED');
  assert.equal(checkInBlocker(row({ booking_status: 'pending' }), now), 'BOOKING_NOT_CONFIRMED');
  assert.equal(checkInBlocker(row({ showtime_status: 'cancelled' }), now), 'SHOWTIME_CANCELLED');
  assert.equal(checkInBlocker(row({ ends_at: now }), now), 'SHOWTIME_ENDED');
  assert.equal(checkInBlocker(row({ checked_in_at: new Date(now.getTime() - 60_000) }), now), 'ALREADY_CHECKED_IN');
  // A cancelled ticket is reported as cancelled even if it was used before.
  assert.equal(checkInBlocker(row({ ticket_status: 'cancelled', checked_in_at: now }), now), 'TICKET_CANCELLED');
});

test('toCheckInTicket shapes the staff response', () => {
  const ticket = toCheckInTicket(row({ checked_in_at: now, checked_in_by: 5, checked_in_by_name: 'Nhân viên' }), now);
  assert.deepEqual(ticket.check_in, { allowed: false, reason: 'ALREADY_CHECKED_IN' });
  assert.deepEqual(ticket.checked_in_by, { id: 5, full_name: 'Nhân viên' });
  assert.equal(ticket.booking.code, 'DEMOBK01');
  assert.deepEqual(ticket.seat, { seat_id: 3, row_label: 'A', column_number: 3, span: 1, seat_type: 'standard' });
  assert.equal(ticket.showtime.cinema_name, 'Rạp');
  assert.equal(toCheckInTicket(row(), now).checked_in_by, null);
});

test('seat holds are capped per request', () => {
  const ids = (count) => Array.from({ length: count }, (_, index) => index + 1);
  assert.equal(holdBody.safeParse({ seat_ids: ids(MAX_SEATS_PER_HOLD) }).success, true);
  assert.equal(holdBody.safeParse({ seat_ids: ids(MAX_SEATS_PER_HOLD + 1) }).success, false);
  assert.equal(holdBody.safeParse({ seat_ids: [] }).success, false);
  assert.equal(holdBody.safeParse({ seat_ids: [1, 1] }).success, false);
});

test('check-in routes enforce JWT, role, cinema assignment and input', async () => {
  const config = { accessSecret: randomBytes(32), issuer: 'check-in-test', audience: 'check-in-test-client' };
  const calls = [];
  const store = {
    async lookup(qrToken, cinemaScope) {
      calls.push(['lookup', qrToken, cinemaScope.cinemaId]);
      if (qrToken === 'unknown-token') throw new HttpError(404, 'Ticket not found', { code: 'TICKET_NOT_FOUND' });
      return { ticket_id: 1 };
    },
    async checkIn(qrToken, { userId, cinemaScope }) {
      calls.push(['checkIn', qrToken, userId, cinemaScope.cinemaId]);
      if (qrToken === 'used-token-0001') throw new HttpError(409, 'Ticket has already been checked in', { code: 'ALREADY_CHECKED_IN' });
      return { ticket_id: 1, check_in: { allowed: false, reason: 'ALREADY_CHECKED_IN' } };
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/api', createCheckInModule(null, { store, tokenOptions: { config } }).router);
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const token = async (id, role, cinemaId) => (await signAccessToken({ id, role, cinema_id: cinemaId }, { config })).accessToken;
    const staff = await token(21, 'staff', 1);
    const admin = await token(1, 'admin', null);
    const customer = await token(30, 'customer', null);
    const unassigned = await token(22, 'staff', null);
    const post = (path, access, body = { qr_token: 'demo-qr-token-001' }) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(access && { Authorization: `Bearer ${access}` }) },
      body: JSON.stringify(body),
    });
    const expectError = async (response, status, code) => {
      assert.equal(response.status, status);
      assert.equal((await response.json()).code, code);
    };

    await expectError(await post('/check-in', null), 401, 'AUTH_REQUIRED');
    await expectError(await post('/check-in', customer), 403, 'FORBIDDEN');
    await expectError(await post('/check-in', unassigned), 403, 'FORBIDDEN');
    await expectError(await post('/check-in', staff, { qr_token: 'bad token!' }), 400, 'VALIDATION_ERROR');
    await expectError(await post('/check-in', staff, { qr_token: 'short' }), 400, 'VALIDATION_ERROR');
    await expectError(await post('/check-in', staff, { qr_token: 'demo-qr-token-001', extra: 1 }), 400, 'VALIDATION_ERROR');
    assert.equal(calls.length, 0, 'rejected requests never reach the store');

    const lookup = await post('/check-in/lookup', staff, { qr_token: '  demo-qr-token-001  ' });
    assert.equal(lookup.status, 200);
    assert.equal(lookup.headers.get('cache-control'), 'no-store');
    await expectError(await post('/check-in/lookup', admin, { qr_token: 'unknown-token' }), 404, 'TICKET_NOT_FOUND');

    assert.equal((await post('/check-in', staff)).status, 200);
    await expectError(await post('/check-in', staff, { qr_token: 'used-token-0001' }), 409, 'ALREADY_CHECKED_IN');

    assert.deepEqual(calls, [
      ['lookup', 'demo-qr-token-001', 1],
      ['lookup', 'unknown-token', null],
      ['checkIn', 'demo-qr-token-001', 21, 1],
      ['checkIn', 'used-token-0001', 21, 1],
    ]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('OpenAPI documents showtimes, attendees, seat holds and check-in', async () => {
  const database = knex({ client: 'pg' });
  const server = createApp({ database, logLevel: 'silent' }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/openapi.json`);
    assert.equal(response.status, 200);
    const { paths } = await response.json();
    for (const [path, method] of [
      ['/api/showtimes', 'get'],
      ['/api/showtimes', 'post'],
      ['/api/showtimes/{id}', 'get'],
      ['/api/showtimes/{id}', 'patch'],
      ['/api/showtimes/{id}/attendees', 'get'],
      ['/api/showtimes/{id}/seats', 'get'],
      ['/api/showtimes/{id}/holds', 'post'],
      ['/api/holds/{id}', 'delete'],
      ['/api/check-in/lookup', 'post'],
      ['/api/check-in', 'post'],
    ]) {
      assert.ok(paths[path]?.[method], `${method.toUpperCase()} ${path} is documented`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await database.destroy();
  }
});
