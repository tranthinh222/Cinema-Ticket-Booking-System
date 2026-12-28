import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashApiKey } from '@cinema/shared/security';
import { createApp } from '../src/app.js';

const secret = 'sepay-test-hmac-secret-at-least-32-chars';
const config = {
  bankCode: 'BIDV', accountNumber: '1234567890', vaNumber: 'SBSEPAYABCDEFGHIJKL',
  prefix: 'SR', webhookSecret: secret,
};
const payload = {
  id: 987654, gateway: 'BIDV', transactionDate: '2026-12-28 10:00:00',
  accountNumber: '1234567890', subAccount: 'SBSEPAYABCDEFGHIJKL', code: 'SRABCDEFGH',
  transferType: 'in', transferAmount: 70000, referenceCode: 'TEST-REF',
};
const servers = [];

async function start(app) {
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

function signedHeaders(body, key = secret) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', key).update(timestamp).update('.').update(body).digest('hex');
  return { 'content-type': 'application/json', 'x-sepay-timestamp': timestamp, 'x-sepay-signature': `sha256=${signature}` };
}

describe('SePay incoming webhook', () => {
  it('does not record a simulated refund for a SePay transfer', async () => {
    const store = { refundTransaction: vi.fn() };
    const apiKey = 'sepay-refund-test-key';
    const base = await start(createApp({ store, paymentProvider: 'sepay', sepayConfig: config,
      internalApiKeyHash: hashApiKey(apiKey) }));
    const response = await fetch(`${base}/payments/refunds`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({ transactionId: 1, bookingId: 1, refundAmount: 70000 }) });
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ error: { code: 'REFUND_UNAVAILABLE' } });
    expect(store.refundTransaction).not.toHaveBeenCalled();
  });

  it('polls checkout status without reloading the page', async () => {
    const transaction = {
      id: 17, booking_id: 3, booking_code: 'ABCDEFGH', idempotency_key: 'booking-3',
      amount: 70000, status: 'pending', return_url: 'http://localhost:5173/booking/result',
    };
    const store = {
      getTransactionById: vi.fn().mockResolvedValue(transaction),
      getSepayConfirmation: vi.fn().mockResolvedValue({ status: 'processed', verdict: true }),
    };
    const checkoutSecret = 'checkout-token-test-secret';
    const token = crypto.createHmac('sha256', checkoutSecret)
      .update(`${transaction.id}:${transaction.idempotency_key}`).digest('base64url');
    const base = await start(createApp({ store, paymentProvider: 'sepay', sepayConfig: config,
      checkoutTokenSecret: checkoutSecret }));
    const checkoutPath = `/payments/${transaction.id}?token=${token}`;

    const page = await fetch(`${base}${checkoutPath}`, { headers: { Accept: 'text/html' } });
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).not.toContain('http-equiv="refresh"');
    expect(html).toContain('src="/payments/sepay-checkout.js"');
    expect((await fetch(`${base}/payments/sepay-checkout.js`)).status).toBe(200);

    expect((await fetch(`${base}/payments/${transaction.id}/status?token=wrong`)).status).toBe(403);
    const pending = await fetch(`${base}/payments/${transaction.id}/status?token=${token}`);
    expect(pending.headers.get('cache-control')).toBe('no-store');
    expect(await pending.json()).toMatchObject({ status: 'pending', keepPolling: true, confirmed: false });

    transaction.status = 'succeeded';
    const paid = await fetch(`${base}/payments/${transaction.id}/status?token=${token}`);
    expect(await paid.json()).toMatchObject({
      status: 'succeeded', confirmed: true, keepPolling: false,
      returnUrl: `http://localhost:5173/booking/result?transactionId=${transaction.id}&status=succeeded`,
    });
  });

  it('rejects missing configuration and invalid HMAC before calling the store', async () => {
    const store = { recordSepayTransfer: vi.fn() };
    const disabled = await start(createApp({ store, paymentProvider: 'sepay', sepayConfig: { ...config, webhookSecret: '' }, webhookSecret: 'internal-secret' }));
    const body = JSON.stringify(payload);
    expect((await fetch(`${disabled}/payments/webhooks/sepay`, { method: 'POST', headers: signedHeaders(body), body })).status).toBe(503);
    const active = await start(createApp({ store, paymentProvider: 'sepay', sepayConfig: config, webhookSecret: 'internal-secret' }));
    expect((await fetch(`${active}/payments/webhooks/sepay`, { method: 'POST', headers: signedHeaders(body, 'wrong-secret'), body })).status).toBe(401);
    expect(store.recordSepayTransfer).not.toHaveBeenCalled();
  });

  it('returns the stored false verdict for unmatched transfers and ignores replays', async () => {
    const store = { recordSepayTransfer: vi.fn().mockResolvedValue({ event: { status: 'unmatched', verdict: false } }) };
    const base = await start(createApp({ store, paymentProvider: 'sepay', sepayConfig: config, webhookSecret: 'internal-secret' }));
    const body = JSON.stringify(payload);
    for (let i = 0; i < 2; i += 1) {
      const response = await fetch(`${base}/payments/webhooks/sepay`, { method: 'POST', headers: signedHeaders(body), body });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: false });
    }
    expect(store.recordSepayTransfer).toHaveBeenCalledTimes(2);
  });

  it('confirms only after the Core API applies the internal outcome', async () => {
    const delivery = { id: 1, event_id: 'sepay-987654-payment.succeeded', payload: { event_id: 'sepay-987654-payment.succeeded' }, attempts: 0 };
    const store = {
      recordSepayTransfer: vi.fn().mockResolvedValue({ event: { status: 'pending_core' }, delivery }),
      updateDeliveryAttempt: vi.fn().mockResolvedValue({ ...delivery, delivered_at: new Date() }),
      finalizeSepayTransfer: vi.fn().mockResolvedValue({ status: 'processed', verdict: true }),
    };
    const internalFetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ outcome: 'applied' }) });
    const base = await start(createApp({ store, paymentProvider: 'sepay', sepayConfig: config,
      webhookSecret: 'internal-secret', webhookUrl: 'http://core.test/api/webhooks/payment', fetchFn: internalFetch }));
    const body = JSON.stringify(payload);
    const response = await fetch(`${base}/payments/webhooks/sepay`, { method: 'POST', headers: signedHeaders(body), body });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(store.finalizeSepayTransfer).toHaveBeenCalledWith(payload.id, true);
    expect(internalFetch).toHaveBeenCalledTimes(1);
  });
});
