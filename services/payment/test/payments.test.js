import { afterEach, describe, expect, it } from 'vitest';
import { hashApiKey } from '@cinema/shared/security';
import { createApp } from '../src/app.js';

const INTERNAL_API_KEY = 'internal-test-api-key-123456';
const INTERNAL_API_KEY_HASH = hashApiKey(INTERNAL_API_KEY);

function createMemoryPaymentStore() {
  let nextTransactionId = 1;
  const transactions = new Map();

  return {
    transactions,

    async createTransaction({ bookingId, amount, idempotencyKey, returnUrl }) {
      for (const existing of transactions.values()) {
        if (existing.idempotency_key === idempotencyKey) {
          const matches =
            existing.booking_id === bookingId && existing.amount === amount && existing.return_url === returnUrl;
          if (!matches) {
            return { conflict: true, transaction: existing };
          }
          return { transaction: existing, created: false };
        }
      }

      const now = new Date().toISOString();
      const transaction = {
        id: nextTransactionId++,
        booking_id: bookingId,
        amount,
        status: 'pending',
        idempotency_key: idempotencyKey,
        return_url: returnUrl,
        paid_at: null,
        refunded_at: null,
        created_at: now,
        updated_at: now,
      };
      transactions.set(transaction.id, transaction);
      return { transaction, created: true };
    },

    async getTransactionById(id) {
      return transactions.get(id);
    },

    async recordPaymentOutcome({ transactionId, outcome }) {
      const transaction = transactions.get(transactionId);
      if (!transaction) return null;

      if (transaction.status === outcome) {
        return { transaction, alreadyProcessed: true };
      }

      if (transaction.status !== 'pending') {
        return { transaction, conflict: true };
      }

      const now = new Date().toISOString();
      transaction.status = outcome;
      transaction.paid_at = outcome === 'succeeded' ? now : null;
      transaction.updated_at = now;

      return { transaction, alreadyProcessed: false };
    },

    async recordRefund({ transactionId }) {
      const transaction = transactions.get(transactionId);
      if (!transaction) return null;

      if (transaction.status === 'refunded') {
        return { transaction, alreadyProcessed: true };
      }

      if (transaction.status !== 'succeeded') {
        return { transaction, conflict: true };
      }

      const now = new Date().toISOString();
      transaction.status = 'refunded';
      transaction.refunded_at = now;
      transaction.updated_at = now;

      return { transaction, alreadyProcessed: false };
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
    baseUrl,
    request: (path, init) => fetch(`${baseUrl}${path}`, init),
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('payment transaction API and mock checkout', () => {
  const openServers = [];

  afterEach(async () => {
    while (openServers.length > 0) {
      const server = openServers.pop();
      await server.close();
    }
  });

  async function bootPaymentServer({
    store = createMemoryPaymentStore(),
    internalApiKeyHash = INTERNAL_API_KEY_HASH,
  } = {}) {
    const app = createApp({
      store,
      internalApiKeyHash,
      publicBaseUrl: 'http://localhost:3001',
      logLevel: 'silent',
    });
    const server = await startServer(app);
    openServers.push(server);
    return { server, store };
  }

  it('protects POST /payments with internal x-api-key auth', async () => {
    const { server: unconfigured } = await bootPaymentServer({ internalApiKeyHash: null });
    const res503 = await unconfigured.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        bookingId: 1,
        amount: 130000,
        idempotencyKey: 'idem-001',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(res503.status).toBe(503);
    expect((await res503.json()).error.code).toBe('INTERNAL_AUTH_NOT_CONFIGURED');

    const { server } = await bootPaymentServer();
    const resMissing = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        bookingId: 1,
        amount: 130000,
        idempotencyKey: 'idem-001',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(resMissing.status).toBe(401);

    const resWrong = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': 'wrong-key' },
      body: JSON.stringify({
        bookingId: 1,
        amount: 130000,
        idempotencyKey: 'idem-001',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(resWrong.status).toBe(401);
  });

  it('creates transactions idempotently, rejects conflicts, and validates inputs', async () => {
    const { server } = await bootPaymentServer();

    const badAmount = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 1,
        amount: 0,
        idempotencyKey: 'idem-bad-amount',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(badAmount.status).toBe(400);

    const badUrl = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 1,
        amount: 130000,
        idempotencyKey: 'idem-bad-url',
        returnUrl: 'javascript:alert(1)',
      }),
    });
    expect(badUrl.status).toBe(400);

    for (const badReturnUrl of ['not-a-url', '', 'http://evil.example/phish']) {
      const res = await server.request('/payments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
        body: JSON.stringify({
          bookingId: 1,
          amount: 130000,
          idempotencyKey: `idem-bad-${badReturnUrl}`,
          returnUrl: badReturnUrl,
        }),
      });
      expect(res.status).toBe(400);
    }

    const int4Overflow = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 3_000_000_000,
        amount: 3_000_000_000,
        idempotencyKey: 'idem-overflow',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(int4Overflow.status).toBe(400);

    const boolAmount = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 1,
        amount: true,
        idempotencyKey: 'idem-bool-amount',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(boolAmount.status).toBe(400);

    const payload = {
      bookingId: 42,
      amount: 195000,
      idempotencyKey: 'idem-bk-42',
      returnUrl: 'http://localhost:5173/booking/result?code=BK42',
    };

    const created = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify(payload),
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.transaction).toMatchObject({
      id: 1,
      booking_id: 42,
      amount: 195000,
      status: 'pending',
      idempotency_key: 'idem-bk-42',
      return_url: 'http://localhost:5173/booking/result?code=BK42',
    });
    const checkoutUrl = new URL(createdBody.checkoutUrl);
    expect(checkoutUrl.origin).toBe('http://localhost:3001');
    expect(checkoutUrl.pathname).toBe('/payments/1');
    expect(checkoutUrl.searchParams.get('token')).toBeTruthy();

    const replay = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    expect((await replay.json()).transaction.id).toBe(1);

    const conflict = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({ ...payload, amount: 999999 }),
    });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('renders mock checkout HTML with checkout token + CSP form-action and protects JSON GET /payments/:id', async () => {
    const { server } = await bootPaymentServer({
      internalApiKeyHash: INTERNAL_API_KEY_HASH.toUpperCase(),
    });
    const createdRes = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 7,
        amount: 65000,
        idempotencyKey: 'idem-bk-7',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    expect(createdRes.status).toBe(201);
    const { checkoutUrl } = await createdRes.json();
    const token = new URL(checkoutUrl).searchParams.get('token');

    const invalidId = await server.request('/payments/abc', {
      headers: { accept: 'application/json', 'x-api-key': INTERNAL_API_KEY },
    });
    expect(invalidId.status).toBe(400);

    const overflowId = await server.request('/payments/9999999999', {
      headers: { accept: 'application/json', 'x-api-key': INTERNAL_API_KEY },
    });
    expect(overflowId.status).toBe(400);

    const missing = await server.request('/payments/999', {
      headers: { accept: 'application/json', 'x-api-key': INTERNAL_API_KEY },
    });
    expect(missing.status).toBe(404);

    // Unauthenticated JSON read is rejected
    const unauthJson = await server.request('/payments/1', { headers: { accept: 'application/json' } });
    expect(unauthJson.status).toBe(401);

    const jsonRes = await server.request('/payments/1', {
      headers: { accept: 'application/json', 'x-api-key': INTERNAL_API_KEY },
    });
    expect(jsonRes.status).toBe(200);
    expect((await jsonRes.json()).transaction.booking_id).toBe(7);

    // Missing or wrong checkout token for HTML page is rejected
    const noTokenHtml = await server.request('/payments/1', { headers: { accept: 'text/html' } });
    expect(noTokenHtml.status).toBe(403);

    const htmlRes = await server.request(`/payments/1?token=${encodeURIComponent(token)}`, {
      headers: { accept: 'text/html' },
    });
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toMatch(/text\/html/);
    expect(htmlRes.headers.get('content-security-policy')).toContain("form-action 'self' http://localhost:5173");
    const html = await htmlRes.text();
    expect(html).toContain('Cổng thanh toán giả lập');
    expect(html).toContain('action="/payments/1/complete"');
    expect(html).toContain('name="token"');
    expect(html).toContain('value="succeeded"');
    expect(html).toContain('value="failed"');
  });

  it('completes payments idempotently, validates checkout token, rejects conflicts, and redirects forms', async () => {
    const { server, store } = await bootPaymentServer();
    const firstCreate = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 10,
        amount: 130000,
        idempotencyKey: 'idem-bk-10',
        returnUrl: 'http://localhost:5173/booking/result?code=BK10',
      }),
    });
    const firstToken = new URL((await firstCreate.json()).checkoutUrl).searchParams.get('token');

    const badTokenRes = await server.request('/payments/1/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'succeeded', token: 'invalid-token' }),
    });
    expect(badTokenRes.status).toBe(403);
    expect((await badTokenRes.json()).error.code).toBe('INVALID_CHECKOUT_TOKEN');

    const completeRes = await server.request('/payments/1/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'succeeded', token: firstToken }),
    });
    expect(completeRes.status).toBe(200);
    const completeBody = await completeRes.json();
    expect(completeBody.transaction.status).toBe('succeeded');
    expect(completeBody.transaction.paid_at).toBeTruthy();

    // Completed HTML page renders return link back to return_url
    const doneHtml = await server.request(`/payments/1?token=${encodeURIComponent(firstToken)}`, {
      headers: { accept: 'text/html' },
    });
    expect(await doneHtml.text()).toContain('Quay lại trang đặt vé');

    // Idempotent replay succeeds without modifying state.
    const replayRes = await server.request('/payments/1/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'succeeded', token: firstToken }),
    });
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).transaction.status).toBe('succeeded');

    // Conflicting JSON outcome returns 409; conflicting form redirects 303 back to checkout page.
    const conflictRes = await server.request('/payments/1/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'failed', token: firstToken }),
    });
    expect(conflictRes.status).toBe(409);
    expect((await conflictRes.json()).error.code).toBe('TRANSACTION_ALREADY_FINALIZED');

    const conflictFormRes = await server.request('/payments/1/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `outcome=failed&token=${encodeURIComponent(firstToken)}`,
      redirect: 'manual',
    });
    expect(conflictFormRes.status).toBe(303);
    expect(conflictFormRes.headers.get('location')).toBe(`/payments/1?token=${encodeURIComponent(firstToken)}`);

    // HTML form submission redirects 303 to return_url with transactionId and status.
    const secondCreate = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 11,
        amount: 65000,
        idempotencyKey: 'idem-bk-11',
        returnUrl: 'http://localhost:5173/booking/result?code=BK11',
      }),
    });
    const secondToken = new URL((await secondCreate.json()).checkoutUrl).searchParams.get('token');
    const formRes = await server.request('/payments/2/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `outcome=failed&token=${encodeURIComponent(secondToken)}`,
      redirect: 'manual',
    });
    expect(formRes.status).toBe(303);
    expect(formRes.headers.get('location')).toBe(
      'http://localhost:5173/booking/result?code=BK11&transactionId=2&status=failed',
    );
    expect(store.transactions.get(2).status).toBe('failed');
    expect(store.transactions.get(2).paid_at).toBeNull();
  });

  it('supports internal refund endpoint and rejects non-refundable transactions', async () => {
    const { server } = await bootPaymentServer();
    const createdRes = await server.request('/payments', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': INTERNAL_API_KEY },
      body: JSON.stringify({
        bookingId: 30,
        amount: 120000,
        idempotencyKey: 'idem-bk-30',
        returnUrl: 'http://localhost:5173/booking/result',
      }),
    });
    const token = new URL((await createdRes.json()).checkoutUrl).searchParams.get('token');

    const unauthRefund = await server.request('/payments/1/refund', { method: 'POST' });
    expect(unauthRefund.status).toBe(401);

    const pendingRefund = await server.request('/payments/1/refund', {
      method: 'POST',
      headers: { 'x-api-key': INTERNAL_API_KEY },
    });
    expect(pendingRefund.status).toBe(409);
    expect((await pendingRefund.json()).error.code).toBe('TRANSACTION_NOT_REFUNDABLE');

    await server.request('/payments/1/complete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'succeeded', token }),
    });

    const refundRes = await server.request('/payments/1/refund', {
      method: 'POST',
      headers: { 'x-api-key': INTERNAL_API_KEY },
    });
    expect(refundRes.status).toBe(200);
    const refundBody = await refundRes.json();
    expect(refundBody.transaction.status).toBe('refunded');
    expect(refundBody.transaction.refunded_at).toBeTruthy();

    // Idempotent refund replay succeeds.
    const replayRefund = await server.request('/payments/1/refund', {
      method: 'POST',
      headers: { 'x-api-key': INTERNAL_API_KEY },
    });
    expect(replayRefund.status).toBe(200);
    expect((await replayRefund.json()).transaction.status).toBe('refunded');
  });
});
