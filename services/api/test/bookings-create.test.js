import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { signAccessToken } from '../src/auth/tokens.js';
import { createApp } from '../src/app.js';
import { createBookingModule } from '../src/bookings/router.js';
import { createPaymentClient } from '../src/bookings/paymentClient.js';
import { createBookingStore, generateBookingCode } from '../src/bookings/store.js';
import { HttpError } from '../src/errors/httpError.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const TOKEN_CONFIG = Object.freeze({
  accessSecret: new TextEncoder().encode('test-secret-key-at-least-32-bytes-long-12345'),
  issuer: 'cinema-api',
  audience: 'cinema-client',
});

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  await once(server, 'listening');
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

function createFakeDb({
  showtimes = [{ id: 10, cinema_id: 1, format: '2D', starts_at: '2026-12-16T19:00:00+07:00', status: 'on_sale' }],
  ticketPrices = [
    { id: 1, cinema_id: null, format: '2D', seat_type: 'standard', day_type: 'weekday', price: 65000 },
    { id: 2, cinema_id: 1, format: '2D', seat_type: 'standard', day_type: 'weekday', price: 60000 },
    { id: 3, cinema_id: null, format: '2D', seat_type: 'couple', day_type: 'weekday', price: 120000 },
  ],
  combos = [
    { id: 1, name: 'Combo Sao Mai', price: 65000, is_active: true },
    { id: 2, name: 'Combo Ngưng Bán', price: 50000, is_active: false },
  ],
} = {}) {
  const state = {
    bookings: [],
    bookingSeats: [],
    bookingCombos: [],
    nextBookingId: 1,
  };

  function makeQuery(table) {
    const filters = {};
    let whereInFilter = null;
    let customWhere = null;

    const builder = {
      where(cond) {
        Object.assign(filters, cond);
        return builder;
      },
      andWhere(condOrFn) {
        if (typeof condOrFn === 'function') {
          customWhere = condOrFn;
        } else {
          Object.assign(filters, condOrFn);
        }
        return builder;
      },
      whereIn(col, values) {
        whereInFilter = { col, values };
        return builder;
      },
      orderBy() {
        return builder;
      },
      select() {
        return builder._resolveList();
      },
      first() {
        return Promise.resolve(builder._resolveListSync()[0] ?? null);
      },
      insert(rows) {
        const list = Array.isArray(rows) ? rows : [rows];
        return {
          returning() {
            const now = '2026-12-22T03:00:00.000Z';
            if (table === 'bookings') {
              const inserted = list.map((row) => ({
                id: state.nextBookingId++,
                created_at: now,
                updated_at: now,
                payment_transaction_id: null,
                payment_amount: null,
                ...row,
              }));
              state.bookings.push(...inserted);
              return Promise.resolve(inserted);
            }
            if (table === 'booking_seats') {
              state.bookingSeats.push(...list);
              return Promise.resolve(list);
            }
            if (table === 'booking_combos') {
              state.bookingCombos.push(...list);
              return Promise.resolve(list);
            }
            return Promise.resolve(list);
          },
        };
      },
      update(patch) {
        return {
          returning() {
            if (table === 'bookings') {
              const updated = [];
              for (const row of state.bookings) {
                if (Object.entries(filters).every(([k, v]) => row[k] === v)) {
                  Object.assign(row, patch, { updated_at: '2026-12-22T03:00:01.000Z' });
                  updated.push({ ...row });
                }
              }
              return Promise.resolve(updated);
            }
            return Promise.resolve([]);
          },
        };
      },
      _resolveListSync() {
        let source = [];
        if (table === 'bookings') source = state.bookings;
        else if (table === 'booking_seats') source = state.bookingSeats;
        else if (table === 'booking_combos') source = state.bookingCombos;
        else if (table === 'showtimes') source = showtimes;
        else if (table === 'ticket_prices') source = ticketPrices;
        else if (table === 'combos') source = combos;

        return source.filter((row) => {
          for (const [key, value] of Object.entries(filters)) {
            if (row[key] !== value) return false;
          }
          if (whereInFilter && !whereInFilter.values.includes(row[whereInFilter.col])) {
            return false;
          }
          if (customWhere && table === 'ticket_prices') {
            // Match (cinema_id = showtime.cinema_id OR cinema_id IS NULL)
            let matchedCinema = false;
            const qb = {
              where(col, val) {
                if (row[col] === val) matchedCinema = true;
                return qb;
              },
              orWhereNull(col) {
                if (row[col] === null || row[col] === undefined) matchedCinema = true;
                return qb;
              },
            };
            customWhere(qb);
            if (!matchedCinema) return false;
          }
          return true;
        });
      },
      _resolveList() {
        return Promise.resolve(builder._resolveListSync());
      },
      then(resolve, reject) {
        return builder._resolveList().then(resolve, reject);
      },
    };
    return builder;
  }

  function db(table) {
    return makeQuery(table);
  }
  db.fn = { now: () => '2026-12-22T03:00:01.000Z' };
  db.transaction = async (fn) => fn(db);
  db._state = state;
  return db;
}

test('createPaymentClient sends x-api-key, x-request-id and maps errors cleanly', async () => {
  const seen = [];
  const client = createPaymentClient({
    config: { url: 'http://payment.local/', apiKey: 'secret-key-1234' },
    request: async (url, options) => {
      seen.push({ url, options });
      return new Response(
        JSON.stringify({
          transaction: { id: 77, status: 'pending', amount: 180000 },
          checkoutUrl: 'http://localhost:3001/payments/77?token=abc',
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    },
  });

  const ok = await client.createPayment({
    bookingId: 1,
    amount: 180000,
    idempotencyKey: 'booking-1',
    returnUrl: 'http://localhost:5173/booking/result?code=ABC12345',
    requestId: 'req-99',
  });
  assert.equal(seen[0].url, 'http://payment.local/payments');
  assert.equal(seen[0].options.headers['x-api-key'], 'secret-key-1234');
  assert.equal(seen[0].options.headers['x-request-id'], 'req-99');
  assert.equal(ok.transaction.id, 77);
  assert.equal(ok.checkoutUrl, 'http://localhost:3001/payments/77?token=abc');

  const failingClient = createPaymentClient({
    config: { url: 'http://payment.local', apiKey: 'secret-key-1234' },
    request: async () => new Response('Bad Gateway', { status: 500 }),
  });
  await assert.rejects(
    failingClient.createPayment({ bookingId: 1, amount: 1000, idempotencyKey: 'k', returnUrl: 'http://localhost:5173' }),
    (err) => err instanceof HttpError && err.status === 502 && err.code === 'PAYMENT_SERVICE_ERROR',
  );

  const offlineClient = createPaymentClient({
    config: { url: 'http://payment.local', apiKey: 'secret-key-1234' },
    request: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  await assert.rejects(
    offlineClient.createPayment({ bookingId: 1, amount: 1000, idempotencyKey: 'k', returnUrl: 'http://localhost:5173' }),
    (err) => err instanceof HttpError && err.status === 503 && err.code === 'PAYMENT_SERVICE_UNAVAILABLE',
  );

  const unconfiguredClient = createPaymentClient({ config: { url: 'http://payment.local', apiKey: '' } });
  await assert.rejects(
    unconfiguredClient.createPayment({ bookingId: 1, amount: 1000, idempotencyKey: 'k', returnUrl: 'http://localhost:5173' }),
    (err) => err instanceof HttpError && err.status === 503 && err.code === 'PAYMENT_SERVICE_UNAVAILABLE',
  );
});

test('createPaymentClient records an idempotent refund without exposing the internal key', async () => {
  let request;
  const client = createPaymentClient({ config: { url: 'http://payment.local/', apiKey: 'secret-key-1234' },
    request: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ transaction: { id: 77, refund_amount: 129500, refunded_at: '2026-12-27T00:00:00Z' } }), { status: 201 });
    } });
  const result = await client.refundPayment({ transactionId: 77, bookingId: 12, refundAmount: 129500 });
  assert.equal(request.url, 'http://payment.local/payments/refunds');
  assert.equal(request.options.headers['x-api-key'], 'secret-key-1234');
  assert.deepEqual(JSON.parse(request.options.body), { transactionId: 77, bookingId: 12, refundAmount: 129500 });
  assert.equal(result.refund_amount, 129500);
  const failed = createPaymentClient({ config: { url: 'http://payment.local', apiKey: 'secret-key-1234' }, request: async () => new Response('private error', { status: 409 }) });
  await assert.rejects(failed.refundPayment({ transactionId: 77, bookingId: 12, refundAmount: 129500 }), (error) => error.code === 'PAYMENT_REFUND_ERROR' && !error.message.includes('private error'));
  const unavailable = createPaymentClient({ config: { url: 'http://payment.local', apiKey: 'secret-key-1234' },
    request: async () => new Response(JSON.stringify({ error: { code: 'REFUND_UNAVAILABLE', message: 'private detail' } }), { status: 501 }) });
  await assert.rejects(unavailable.refundPayment({ transactionId: 77, bookingId: 12, refundAmount: 129500 }),
    (error) => error instanceof HttpError && error.status === 409 && error.code === 'REFUND_UNAVAILABLE' && !error.message.includes('private detail'));
});

test('POST /api/bookings creates guest & user bookings with server pricing and idempotency', async (t) => {
  const db = createFakeDb();
  const paymentCalls = [];
  const holdAdapter = {
    async verifyAndLockHold(_trx, { holdId, holdToken, userId }) {
      if (holdId === 404) throw new HttpError(404, 'Hold not found', { code: 'HOLD_NOT_FOUND' });
      if (holdId === 403) throw new HttpError(403, 'Hold belongs to another user', { code: 'HOLD_FORBIDDEN' });
      if (holdId === 409) throw new HttpError(409, 'Seat hold has expired', { code: 'HOLD_EXPIRED' });
      assert.ok(holdToken);
      return {
        holdId,
        showtimeId: 10,
        userId: holdId === 2 ? 42 : null,
        seats: [
          { seatId: 1, seatType: 'standard', rowLabel: 'A', columnNumber: 1, span: 1 },
          { seatId: 2, seatType: 'couple', rowLabel: 'C', columnNumber: 1, span: 2 },
        ],
      };
    },
  };

  const paymentClient = {
    async createPayment(payload) {
      paymentCalls.push(payload);
      return {
        transaction: { id: 500 + payload.bookingId, status: 'pending', amount: payload.amount },
        checkoutUrl: `http://localhost:3001/payments/${500 + payload.bookingId}?token=signed`,
      };
    },
  };

  const store = createBookingStore(db, {
    holdAdapter,
    paymentClient,
    getClientOrigin: () => 'http://localhost:5173',
  });

  const fixture = express();
  fixture.use(express.json());
  fixture.use('/api', createBookingModule(db, { store, tokenOptions: { config: TOKEN_CONFIG } }).router);
  fixture.use(errorHandler);
  const request = await serve(fixture, t);

  // 1. Guest booking creation (201) -> standard(60k) + couple(120k) + combo(65k*2 = 130k) = 310k
  const guestRes = await request('/api/bookings', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-Hold-Token': 'guest-hold-token',
      'x-request-id': 'req-guest-1',
    },
    body: JSON.stringify({
      hold_id: 1,
      combos: [{ combo_id: 1, quantity: 2 }],
      customer: { full_name: 'Nguyễn Văn A', email: 'Guest@Example.COM', phone: '0901 234 567' },
    }),
  });
  assert.equal(guestRes.status, 201);
  assert.equal(guestRes.headers.get('cache-control'), 'no-store');
  const guestBody = await guestRes.json();
  assert.equal(guestBody.booking.user_id, null);
  assert.equal(guestBody.booking.status, 'pending');
  assert.equal(guestBody.booking.seats_amount, 180000);
  assert.equal(guestBody.booking.combos_amount, 130000);
  assert.equal(guestBody.booking.total_amount, 310000);
  assert.equal(guestBody.booking.customer_email, 'guest@example.com');
  assert.equal(guestBody.booking.customer_phone, '0901234567');
  assert.equal(guestBody.booking.payment_transaction_id, 501);
  assert.equal(guestBody.payment.checkout_url, 'http://localhost:3001/payments/501?token=signed');
  assert.match(guestBody.booking.code, /^[A-Z2-9]{8}$/);
  assert.equal(paymentCalls[0].idempotencyKey, 'booking-1');
  assert.equal(
    paymentCalls[0].returnUrl,
    `http://localhost:5173/booking/result?code=${guestBody.booking.code}`,
  );

  // 2. Idempotent replay on same hold_id -> 200 and no duplicate DB row
  const replayRes = await request('/api/bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Hold-Token': 'guest-hold-token' },
    body: JSON.stringify({
      hold_id: 1,
      combos: [{ combo_id: 1, quantity: 2 }],
      customer: { full_name: 'Nguyễn Văn A', email: 'guest@example.com', phone: '0901234567' },
    }),
  });
  assert.equal(replayRes.status, 200);
  const replayBody = await replayRes.json();
  assert.equal(replayBody.booking.id, guestBody.booking.id);
  assert.equal(db._state.bookings.length, 1);
  assert.equal(paymentCalls.length, 2);
  assert.equal(paymentCalls[1].idempotencyKey, 'booking-1');

  // 3. Authenticated customer booking creation -> user_id = 42
  const { accessToken } = await signAccessToken({ id: 42, role: 'customer', cinema_id: null }, { config: TOKEN_CONFIG });
  const authRes = await request('/api/bookings', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
      'X-Hold-Token': 'user-hold-token',
    },
    body: JSON.stringify({
      hold_id: 2,
      combos: [],
      customer: { full_name: 'Trần Thị B', email: 'b@example.com', phone: '+84909888777' },
      return_url: 'http://localhost:5173/booking/result',
    }),
  });
  assert.equal(authRes.status, 201);
  const authBody = await authRes.json();
  assert.equal(authBody.booking.user_id, 42);
  assert.equal(authBody.booking.total_amount, 180000);
  assert.equal(
    paymentCalls[2].returnUrl,
    `http://localhost:5173/booking/result?code=${authBody.booking.code}`,
  );

  // 4. Adapter errors propagate with proper HTTP status
  for (const [holdId, expectedStatus, expectedCode] of [
    [404, 404, 'HOLD_NOT_FOUND'],
    [403, 403, 'HOLD_FORBIDDEN'],
    [409, 409, 'HOLD_EXPIRED'],
  ]) {
    const errRes = await request('/api/bookings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Hold-Token': 'tok' },
      body: JSON.stringify({
        hold_id: holdId,
        customer: { full_name: 'User', email: 'u@example.com', phone: '0901234567' },
      }),
    });
    assert.equal(errRes.status, expectedStatus);
    assert.equal((await errRes.json()).code, expectedCode);
  }

  // 5. Validation & inactive combo checks
  const missingToken = await request('/api/bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      hold_id: 3,
      customer: { full_name: 'User', email: 'u@example.com', phone: '0901234567' },
    }),
  });
  assert.equal(missingToken.status, 400);
  assert.equal((await missingToken.json()).code, 'HOLD_TOKEN_REQUIRED');

  const inactiveCombo = await request('/api/bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Hold-Token': 'tok' },
    body: JSON.stringify({
      hold_id: 3,
      combos: [{ combo_id: 2, quantity: 1 }],
      customer: { full_name: 'User', email: 'u@example.com', phone: '0901234567' },
    }),
  });
  assert.equal(inactiveCombo.status, 400);
  assert.equal((await inactiveCombo.json()).code, 'COMBO_UNAVAILABLE');
});

test('createApp mounts POST /api/bookings with injectable bookingStore', async (t) => {
  const fakeStore = {
    async createBooking() {
      return {
        created: true,
        booking: { id: 9, code: 'APP99999', status: 'pending', total_amount: 60000 },
        seats: [],
        combos: [],
        payment: {
          transaction_id: 90,
          status: 'pending',
          amount: 60000,
          checkout_url: 'http://localhost:3001/payments/90?token=t',
        },
      };
    },
  };
  const app = createApp({ bookingStore: fakeStore });
  const request = await serve(app, t);
  const res = await request('/api/bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Hold-Token': 'tok-1' },
    body: JSON.stringify({
      hold_id: 1,
      customer: { full_name: 'App Test', email: 'app@example.com', phone: '0901234567' },
    }),
  });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).booking.code, 'APP99999');
  assert.match(generateBookingCode(), /^[A-Z2-9]{8}$/);
});
