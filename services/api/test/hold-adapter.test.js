import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createDefaultHoldAdapter } from '../src/bookings/holdAdapter.js';
import { createPaymentClient } from '../src/bookings/paymentClient.js';
import { HttpError } from '../src/errors/httpError.js';

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function makeTrx({ hold = null, seats = [] } = {}) {
  const trx = (table) => {
    if (table === 'seat_holds') {
      return {
        where() {
          return this;
        },
        forUpdate() {
          return this;
        },
        async first() {
          return hold;
        },
      };
    }
    if (table === 'showtime_seats') {
      return {
        where() {
          return this;
        },
        orderBy() {
          return this;
        },
        async select() {
          return seats;
        },
      };
    }
    throw new Error(`Unexpected table ${table}`);
  };
  trx.raw = (sql) => sql;
  return trx;
}

test('createDefaultHoldAdapter rejects blank hold token', async () => {
  const adapter = createDefaultHoldAdapter();
  await assert.rejects(
    () => adapter.verifyAndLockHold(makeTrx(), { holdId: 1, holdToken: '   ', userId: null }),
    (err) => err instanceof HttpError && err.status === 400 && err.code === 'HOLD_TOKEN_REQUIRED',
  );
});

test('createDefaultHoldAdapter rejects missing hold or mismatched token hash', async () => {
  const adapter = createDefaultHoldAdapter();
  await assert.rejects(
    () => adapter.verifyAndLockHold(makeTrx({ hold: null }), { holdId: 1, holdToken: 'tok', userId: null }),
    (err) => err instanceof HttpError && err.status === 404 && err.code === 'HOLD_NOT_FOUND',
  );

  await assert.rejects(
    () =>
      adapter.verifyAndLockHold(
        makeTrx({ hold: { id: 1, showtime_id: 2, user_id: null, token_hash: sha256('other'), is_active: true } }),
        { holdId: 1, holdToken: 'tok', userId: null },
      ),
    (err) => err instanceof HttpError && err.status === 404 && err.code === 'HOLD_NOT_FOUND',
  );
});

test('createDefaultHoldAdapter rejects hold owned by another user, expired hold, and empty seats', async () => {
  const adapter = createDefaultHoldAdapter();

  await assert.rejects(
    () =>
      adapter.verifyAndLockHold(
        makeTrx({ hold: { id: 1, showtime_id: 2, user_id: 99, token_hash: sha256('tok'), is_active: true } }),
        { holdId: 1, holdToken: 'tok', userId: 42 },
      ),
    (err) => err instanceof HttpError && err.status === 403 && err.code === 'HOLD_FORBIDDEN',
  );

  await assert.rejects(
    () =>
      adapter.verifyAndLockHold(
        makeTrx({ hold: { id: 1, showtime_id: 2, user_id: null, token_hash: sha256('tok'), is_active: false } }),
        { holdId: 1, holdToken: 'tok', userId: null },
      ),
    (err) => err instanceof HttpError && err.status === 409 && err.code === 'HOLD_EXPIRED',
  );

  await assert.rejects(
    () =>
      adapter.verifyAndLockHold(
        makeTrx({ hold: { id: 1, showtime_id: 2, user_id: null, token_hash: sha256('tok'), is_active: true }, seats: [] }),
        { holdId: 1, holdToken: 'tok', userId: null },
      ),
    (err) => err instanceof HttpError && err.status === 409 && err.code === 'HOLD_SEATS_UNAVAILABLE',
  );
});

test('createDefaultHoldAdapter returns normalized hold and seat contract', async () => {
  const adapter = createDefaultHoldAdapter();
  const result = await adapter.verifyAndLockHold(
    makeTrx({
      hold: { id: 7, showtime_id: 12, user_id: 5, token_hash: sha256('secret-tok'), is_active: true },
      seats: [
        { seat_id: 10, seat_type: 'standard', row_label: 'A', column_number: 1, span: 1 },
        { seat_id: 11, seat_type: 'couple', row_label: 'H', column_number: 3, span: 2 },
      ],
    }),
    { holdId: 7, holdToken: ' secret-tok ', userId: 5 },
  );

  assert.deepEqual(result, {
    holdId: 7,
    showtimeId: 12,
    userId: 5,
    seats: [
      { seatId: 10, seatType: 'standard', rowLabel: 'A', columnNumber: 1, span: 1 },
      { seatId: 11, seatType: 'couple', rowLabel: 'H', columnNumber: 3, span: 2 },
    ],
  });
});

test('createDefaultHoldAdapter forwards expiresAt when present on seat_holds row', async () => {
  const adapter = createDefaultHoldAdapter();
  const expiresAt = new Date('2026-12-26T10:10:00.000Z');
  const result = await adapter.verifyAndLockHold(
    makeTrx({
      hold: {
        id: 8,
        showtime_id: 12,
        user_id: null,
        token_hash: sha256('guest-tok'),
        expires_at: expiresAt,
        is_active: true,
      },
      seats: [{ seat_id: 10, seat_type: 'standard', row_label: 'A', column_number: 1, span: 1 }],
    }),
    { holdId: 8, holdToken: 'guest-tok', userId: null },
  );

  assert.equal(result.expiresAt, expiresAt);
});

test('createPaymentClient forwards expiresAt when provided and omits it when absent', async () => {
  const bodies = [];
  const client = createPaymentClient({
    config: { url: 'http://payment.local', apiKey: 'key' },
    request: async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return {
        ok: true,
        async json() {
          return {
            transaction: { id: bodies.length, status: 'pending', amount: 95000 },
            checkoutUrl: `http://payment.local/payments/${bodies.length}`,
          };
        },
      };
    },
  });

  await client.createPayment({
    bookingId: 1,
    amount: 95000,
    idempotencyKey: 'booking-1',
    returnUrl: 'http://localhost:5173/booking/result?code=AAA',
    expiresAt: '2026-12-26T10:10:00.000Z',
  });
  await client.createPayment({
    bookingId: 2,
    amount: 95000,
    idempotencyKey: 'booking-2',
    returnUrl: 'http://localhost:5173/booking/result?code=BBB',
  });

  assert.equal(bodies[0].expiresAt, '2026-12-26T10:10:00.000Z');
  assert.equal(Object.hasOwn(bodies[1], 'expiresAt'), false);
});

test('createPaymentClient handles invalid config, invalid JSON, and malformed payload', async () => {
  const unconfigured = createPaymentClient();
  await assert.rejects(
    () => unconfigured.createPayment({ bookingId: 1, amount: 100000, idempotencyKey: 'k', returnUrl: 'http://x' }),
    (err) => err instanceof HttpError && err.status === 503 && err.code === 'PAYMENT_SERVICE_UNAVAILABLE',
  );

  const badJsonClient = createPaymentClient({
    config: { url: 'http://payment.local', apiKey: 'key' },
    request: async () => ({
      ok: true,
      async json() {
        throw new SyntaxError('Unexpected token');
      },
    }),
  });
  await assert.rejects(
    () => badJsonClient.createPayment({ bookingId: 1, amount: 100000, idempotencyKey: 'k', returnUrl: 'http://x' }),
    (err) => err instanceof HttpError && err.status === 502 && err.code === 'PAYMENT_SERVICE_ERROR',
  );

  const malformedClient = createPaymentClient({
    config: { url: 'http://payment.local', apiKey: 'key' },
    request: async () => ({
      ok: true,
      async json() {
        return { transaction: { id: 1 } };
      },
    }),
  });
  await assert.rejects(
    () => malformedClient.createPayment({ bookingId: 1, amount: 100000, idempotencyKey: 'k', returnUrl: 'http://x' }),
    (err) => err instanceof HttpError && err.status === 502 && err.code === 'PAYMENT_SERVICE_ERROR',
  );
});
