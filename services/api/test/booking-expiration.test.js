import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBookingExpirationStore } from '../src/bookings/expiration.js';
import { createBookingExpirationWorker } from '../src/bookings/expirationWorker.js';
import { loadBookingExpiryConfig } from '../src/config/env.js';

test('loadBookingExpiryConfig returns defaults and validates bounds', () => {
  assert.deepEqual(loadBookingExpiryConfig({}), {
    intervalMs: 30_000,
    batchSize: 50,
  });

  assert.deepEqual(
    loadBookingExpiryConfig({
      BOOKING_EXPIRY_INTERVAL_MS: '0',
      BOOKING_EXPIRY_BATCH_SIZE: '100',
    }),
    {
      intervalMs: 0,
      batchSize: 100,
    },
  );

  assert.throws(() => loadBookingExpiryConfig({ BOOKING_EXPIRY_INTERVAL_MS: '-1' }));
  assert.throws(() => loadBookingExpiryConfig({ BOOKING_EXPIRY_BATCH_SIZE: '0' }));
  assert.throws(() => loadBookingExpiryConfig({ BOOKING_EXPIRY_BATCH_SIZE: '201' }));
});

test('createBookingExpirationWorker handles lifecycle, overlap guard, and errors', async () => {
  let resolveRun;
  let calls = 0;
  const infoLogs = [];
  const errorLogs = [];

  const store = {
    async expirePendingBookings({ limit }) {
      calls += 1;
      assert.equal(limit, 25);
      if (calls === 1) {
        return new Promise((resolve) => {
          resolveRun = resolve;
        });
      }
      throw new Error('temporary database error');
    },
  };

  const logger = {
    info(meta, message) {
      infoLogs.push({ meta, message });
    },
    error(meta, message) {
      errorLogs.push({ meta, message });
    },
  };

  const disabledWorker = createBookingExpirationWorker({ store, intervalMs: 0, logger });
  assert.equal(disabledWorker.start(), false);
  assert.equal(disabledWorker.isRunning(), false);

  const worker = createBookingExpirationWorker({ store, intervalMs: 60_000, limit: 25, logger });
  assert.equal(worker.start(), true);
  assert.equal(worker.start(), false);
  assert.equal(worker.isRunning(), true);

  const firstRun = worker.runOnce();
  const overlapped = await worker.runOnce();
  assert.equal(overlapped, null);
  assert.equal(calls, 1);

  resolveRun({
    expiredCount: 2,
    releasedSeatsCount: 3,
    bookings: [{ id: 1 }, { id: 2 }],
  });
  const firstResult = await firstRun;
  assert.equal(firstResult.expiredCount, 2);
  assert.equal(infoLogs.length, 1);
  assert.deepEqual(infoLogs[0].meta, { expiredCount: 2, releasedSeatsCount: 3 });

  const errorResult = await worker.runOnce();
  assert.deepEqual(errorResult, { expiredCount: 0, releasedSeatsCount: 0, bookings: [] });
  assert.equal(errorLogs.length, 1);

  await worker.stop();
  assert.equal(worker.isRunning(), false);
});

test('createBookingExpirationStore returns empty summary when no due bookings exist', async () => {
  const db = {
    async transaction(callback) {
      return callback({
        async raw() {
          return { rows: [] };
        },
      });
    },
  };

  const store = createBookingExpirationStore(db);
  const result = await store.expirePendingBookings({ limit: 10 });
  assert.deepEqual(result, {
    expiredCount: 0,
    releasedSeatsCount: 0,
    bookings: [],
  });
});

test('createBookingExpirationStore transitions bookings, releases held seats, and marks holds released', async () => {
  const queries = [];
  let rawCall = 0;

  const trx = (table) => {
    if (table === 'bookings') {
      return {
        whereIn(col, ids) {
          queries.push({ table, op: 'whereIn', col, ids });
          return this;
        },
        andWhere(cond) {
          queries.push({ table, op: 'andWhere', cond });
          return this;
        },
        update(patch) {
          queries.push({ table, op: 'update', patch });
          return this;
        },
        async returning(cols) {
          queries.push({ table, op: 'returning', cols });
          return [{ id: 11, code: 'EXP11', showtime_id: 4, hold_id: 71, payment_transaction_id: 501, status: 'expired' }];
        },
      };
    }

    if (table === 'seat_holds') {
      return {
        whereIn(col, ids) {
          queries.push({ table, op: 'whereIn', col, ids });
          return this;
        },
        whereNull(col) {
          queries.push({ table, op: 'whereNull', col });
          return this;
        },
        async update(patch) {
          queries.push({ table, op: 'update', patch });
          return 1;
        },
      };
    }

    throw new Error(`Unexpected table ${table}`);
  };
  trx.fn = { now: () => 'NOW()' };
  trx.raw = async (sql, params) => {
    rawCall += 1;
    queries.push({ op: 'raw', rawCall, sql, params });
    if (rawCall === 1) {
      return { rows: [{ id: 11, code: 'EXP11', showtime_id: 4, hold_id: 71, payment_transaction_id: 501 }] };
    }
    return { rowCount: 2 };
  };

  const store = createBookingExpirationStore({
    async transaction(callback) {
      return callback(trx);
    },
  });

  const result = await store.expirePendingBookings({ limit: 20 });
  assert.equal(result.expiredCount, 1);
  assert.equal(result.releasedSeatsCount, 2);
  assert.equal(result.bookings[0].status, 'expired');
  assert.ok(queries.some((q) => q.table === 'seat_holds' && q.op === 'whereNull' && q.col === 'released_at'));
  assert.ok(queries.some((q) => q.op === 'raw' && q.rawCall === 2 && q.params[0][0] === 11));
});
