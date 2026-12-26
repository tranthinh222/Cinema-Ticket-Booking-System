import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashApiKey } from '@cinema/shared/security';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import * as expiresAtMigration from '../src/db/migrations/20261226000000_add_payment_expires_at.js';
import { createPaymentExpirationWorker } from '../src/services/paymentExpirationWorker.js';

const INTERNAL_API_KEY = 'internal-test-api-key-123456';
const INTERNAL_API_KEY_HASH = hashApiKey(INTERNAL_API_KEY);
const WEBHOOK_SECRET = 'webhook-hmac-secret-test-123456';

function createMemoryExpiryStore() {
  let nextId = 1;
  const transactions = new Map();

  return {
    transactions,

    async createTransaction({ bookingId, amount, idempotencyKey, returnUrl, expiresAt = null }) {
      const now = new Date();
      const transaction = {
        id: nextId++,
        booking_id: bookingId,
        amount,
        status: 'pending',
        idempotency_key: idempotencyKey,
        return_url: returnUrl,
        paid_at: null,
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : new Date(now.getTime() + 600_000).toISOString(),
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      };
      transactions.set(transaction.id, transaction);
      return { transaction, created: true };
    },

    async getTransactionById(id) {
      return transactions.get(id);
    },

    async expireTransactionIfDue(transactionId) {
      const transaction = transactions.get(transactionId);
      if (!transaction) return undefined;
      if (transaction.status === 'pending' && Date.parse(transaction.expires_at) <= Date.now()) {
        transaction.status = 'expired';
        transaction.updated_at = new Date().toISOString();
      }
      return transaction;
    },

    async recordPaymentOutcome({ transactionId, outcome }) {
      const transaction = transactions.get(transactionId);
      if (!transaction) return null;
      if (transaction.status === 'pending' && Date.parse(transaction.expires_at) <= Date.now()) {
        transaction.status = 'expired';
        transaction.updated_at = new Date().toISOString();
        return { transaction, conflict: true, expired: true };
      }
      if (transaction.status === 'expired') {
        return { transaction, conflict: true, expired: true };
      }
      if (transaction.status !== 'pending') {
        return { transaction, conflict: true };
      }
      transaction.status = outcome;
      transaction.paid_at = outcome === 'succeeded' ? new Date().toISOString() : null;
      return { transaction, delivery: null, alreadyProcessed: false };
    },
  };
}

async function startServer(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    request: (path, init) => fetch(`${baseUrl}${path}`, init),
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('payment expiration migration, config, worker, and checkout guard', () => {
  const openServers = [];

  afterEach(async () => {
    while (openServers.length > 0) {
      const server = openServers.pop();
      await server.close();
    }
  });

  it('adds expires_at column and partial pending index on up() and drops them on down()', async () => {
    const raw = vi.fn().mockResolvedValue(undefined);
    await expiresAtMigration.up({ raw });
    expect(raw).toHaveBeenCalledTimes(1);
    expect(raw.mock.calls[0][0]).toContain('ADD COLUMN IF NOT EXISTS expires_at timestamptz');
    expect(raw.mock.calls[0][0]).toContain('payment_transactions_pending_expires_at_idx');
    expect(raw.mock.calls[0][0]).toContain("WHERE status = 'pending'");

    await expiresAtMigration.down({ raw });
    expect(raw).toHaveBeenCalledTimes(2);
    expect(raw.mock.calls[1][0]).toContain('DROP INDEX IF EXISTS payment_transactions_pending_expires_at_idx');
    expect(raw.mock.calls[1][0]).toContain('DROP COLUMN IF EXISTS expires_at');
  });

  it('loads default payment expiry env settings and validates bounds', () => {
    const defaults = loadEnv({});
    expect(defaults.PAYMENT_EXPIRY_MINUTES).toBe(10);
    expect(defaults.PAYMENT_EXPIRY_INTERVAL_MS).toBe(30_000);
    expect(defaults.PAYMENT_EXPIRY_BATCH_SIZE).toBe(50);

    const disabled = loadEnv({
      PAYMENT_EXPIRY_MINUTES: '15',
      PAYMENT_EXPIRY_INTERVAL_MS: '0',
      PAYMENT_EXPIRY_BATCH_SIZE: '100',
    });
    expect(disabled.PAYMENT_EXPIRY_MINUTES).toBe(15);
    expect(disabled.PAYMENT_EXPIRY_INTERVAL_MS).toBe(0);
    expect(disabled.PAYMENT_EXPIRY_BATCH_SIZE).toBe(100);

    expect(() => loadEnv({ PAYMENT_EXPIRY_MINUTES: '0' })).toThrow(/PAYMENT_EXPIRY_MINUTES/);
    expect(() => loadEnv({ PAYMENT_EXPIRY_INTERVAL_MS: '-1' })).toThrow(/PAYMENT_EXPIRY_INTERVAL_MS/);
    expect(() => loadEnv({ PAYMENT_EXPIRY_BATCH_SIZE: '201' })).toThrow(/PAYMENT_EXPIRY_BATCH_SIZE/);
  });

  it('worker enforces overlap protection, logs errors safely, and respects start/stop', async () => {
    let resolveRun;
    const expirePendingTransactions = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRun = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('db unavailable'));

    const logger = { info: vi.fn(), error: vi.fn() };
    const store = { expirePendingTransactions };

    const disabledWorker = createPaymentExpirationWorker({ store, intervalMs: 0, logger });
    expect(disabledWorker.start()).toBe(false);
    expect(disabledWorker.isRunning()).toBe(false);

    const worker = createPaymentExpirationWorker({
      store,
      intervalMs: 60_000,
      limit: 25,
      expiryMinutes: 10,
      logger,
    });
    expect(worker.start()).toBe(true);
    expect(worker.start()).toBe(false);
    expect(worker.isRunning()).toBe(true);

    const firstRun = worker.runOnce();
    const overlappingRun = await worker.runOnce();
    expect(overlappingRun).toBeNull();
    expect(expirePendingTransactions).toHaveBeenCalledTimes(1);
    expect(expirePendingTransactions).toHaveBeenCalledWith({ limit: 25, expiryMinutes: 10 });

    resolveRun([{ id: 7 }]);
    expect(await firstRun).toEqual([{ id: 7 }]);
    expect(logger.info).toHaveBeenCalledWith({ expiredCount: 1 }, 'Expired pending payment transactions');

    expect(await worker.runOnce()).toEqual([]);
    expect(logger.error).toHaveBeenCalledTimes(1);

    await worker.stop();
    expect(worker.isRunning()).toBe(false);
  });

  it('accepts valid expiresAt on POST /payments, rejects invalid dates, and blocks expired checkout', async () => {
    const store = createMemoryExpiryStore();
    const fetchSpy = vi.fn();
    const server = await startServer(
      createApp({
        store,
        internalApiKeyHash: INTERNAL_API_KEY_HASH,
        webhookSecret: WEBHOOK_SECRET,
        fetchFn: fetchSpy,
        logLevel: 'silent',
      }),
    );
    openServers.push(server);

    const invalidDateRes = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 10,
        amount: 95000,
        idempotencyKey: 'booking-10-invalid-date',
        returnUrl: 'http://localhost:5173/booking/result?code=ABC12345',
        expiresAt: 'not-a-timestamp',
      }),
    });
    expect(invalidDateRes.status).toBe(400);

    const pastIso = new Date(Date.now() - 5000).toISOString();
    const createRes = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 11,
        amount: 95000,
        idempotencyKey: 'booking-11-past',
        returnUrl: 'http://localhost:5173/booking/result?code=EXP11111',
        expiresAt: pastIso,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.transaction.expires_at).toBe(pastIso);

    const completeRes = await server.request(`/payments/${createdBody.transaction.id}/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        outcome: 'succeeded',
        token: new URL(createdBody.checkoutUrl).searchParams.get('token'),
      }),
    });
    expect(completeRes.status).toBe(409);
    const completeError = await completeRes.json();
    expect(completeError.error.code).toBe('TRANSACTION_EXPIRED');
    expect(fetchSpy).not.toHaveBeenCalled();

    const htmlRes = await server.request(new URL(createdBody.checkoutUrl).pathname + new URL(createdBody.checkoutUrl).search, {
      headers: { accept: 'text/html' },
    });
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('Giao dịch đã hết hạn thanh toán');
    expect(html).toContain('status=expired');

    const secondExpiredRes = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 12,
        amount: 110000,
        idempotencyKey: 'booking-12-past',
        returnUrl: 'http://localhost:5173/booking/result?code=EXP12222',
        expiresAt: pastIso,
      }),
    });
    expect(secondExpiredRes.status).toBe(201);
    const secondBody = await secondExpiredRes.json();
    const secondToken = new URL(secondBody.checkoutUrl).searchParams.get('token');

    const jsonGetRes = await server.request(`/payments/${secondBody.transaction.id}`, {
      headers: { accept: 'application/json', 'x-api-key': INTERNAL_API_KEY },
    });
    expect(jsonGetRes.status).toBe(200);
    expect((await jsonGetRes.json()).transaction.status).toBe('expired');

    const formRes = await server.request(`/payments/${secondBody.transaction.id}/complete`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `outcome=succeeded&token=${encodeURIComponent(secondToken)}`,
      redirect: 'manual',
    });
    expect(formRes.status).toBe(303);
    expect(formRes.headers.get('location')).toBe(
      `http://localhost:5173/booking/result?code=EXP12222&transactionId=${secondBody.transaction.id}&status=expired`,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
