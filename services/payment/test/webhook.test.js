import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyWebhookSignature } from '@cinema/shared/security';
import {
  computeNextRetryDelayMs,
  deliverWebhookWithRetry,
  retryPendingWebhooks,
} from '../src/services/webhookService.js';
import { createWebhookRetryWorker } from '../src/services/webhookRetryWorker.js';

const WEBHOOK_SECRET = 'webhook-hmac-secret-unit-123456';
const WEBHOOK_URL = 'http://api.local/api/webhooks/payment';

function createWebhookStore(initialDeliveries = []) {
  const deliveries = new Map(initialDeliveries.map((d) => [d.id, { ...d }]));
  return {
    deliveries,
    async updateDeliveryAttempt({ deliveryId, statusCode, delivered, nextRetryAt }) {
      const row = deliveries.get(deliveryId);
      if (!row) return null;
      if (row.delivered_at) return row;
      row.attempts += 1;
      row.last_status_code = statusCode;
      if (delivered) {
        row.delivered_at = new Date().toISOString();
      }
      row.next_retry_at = delivered ? null : nextRetryAt?.toISOString() ?? null;
      return row;
    },
    async listRetryableDeliveries({ limit = 20, maxTotalAttempts = 8 } = {}) {
      const now = Date.now();
      return [...deliveries.values()]
        .filter(
          (row) =>
            row.delivered_at === null &&
            row.attempts < maxTotalAttempts &&
            (!row.next_retry_at || Date.parse(row.next_retry_at) <= now),
        )
        .slice(0, limit);
    },
  };
}

describe('webhookService and webhookRetryWorker', () => {
  const workers = [];

  afterEach(async () => {
    while (workers.length > 0) {
      await workers.pop().stop();
    }
  });

  it('computes capped exponential backoff delays', () => {
    expect(computeNextRetryDelayMs(1, 15_000, 900_000)).toBe(15_000);
    expect(computeNextRetryDelayMs(2, 15_000, 900_000)).toBe(30_000);
    expect(computeNextRetryDelayMs(3, 15_000, 900_000)).toBe(60_000);
    expect(computeNextRetryDelayMs(10, 15_000, 900_000)).toBe(900_000);
  });

  it('skips cleanly when WEBHOOK_HMAC_SECRET is missing', async () => {
    const store = createWebhookStore([
      {
        id: 1,
        event_id: 'evt-txn-1-payment.succeeded',
        event_type: 'payment.succeeded',
        payload: { event_id: 'evt-txn-1-payment.succeeded', type: 'payment.succeeded' },
        attempts: 0,
        last_status_code: null,
        next_retry_at: null,
        delivered_at: null,
      },
    ]);

    const outcome = await deliverWebhookWithRetry({
      store,
      delivery: store.deliveries.get(1),
      targetUrl: WEBHOOK_URL,
      webhookSecret: undefined,
    });

    expect(outcome).toEqual({
      delivered: false,
      skipped: true,
      reason: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      deliveryId: 1,
      eventId: 'evt-txn-1-payment.succeeded',
      attempts: 0,
    });
    expect(store.deliveries.get(1).attempts).toBe(0);
  });

  it('stops retrying and clears next_retry_at once maxTotalAttempts is reached', async () => {
    const store = createWebhookStore([
      {
        id: 1,
        event_id: 'evt-txn-2-payment.failed',
        event_type: 'payment.failed',
        payload: { event_id: 'evt-txn-2-payment.failed', type: 'payment.failed' },
        attempts: 1,
        last_status_code: 500,
        next_retry_at: new Date(Date.now() - 1000).toISOString(),
        delivered_at: null,
      },
    ]);

    let calls = 0;
    const fetchFn = async () => {
      calls += 1;
      return new Response('still down', { status: 503 });
    };

    const outcome = await deliverWebhookWithRetry({
      store,
      delivery: store.deliveries.get(1),
      targetUrl: WEBHOOK_URL,
      webhookSecret: WEBHOOK_SECRET,
      maxAttempts: 5,
      maxTotalAttempts: 3,
      retryDelaysMs: [0, 0],
      fetchFn,
    });

    expect(calls).toBe(2);
    expect(outcome).toMatchObject({
      delivered: false,
      exhausted: true,
      attempts: 3,
      statusCode: 503,
    });
    expect(store.deliveries.get(1).attempts).toBe(3);
    expect(store.deliveries.get(1).next_retry_at).toBeNull();

    const retryResults = await retryPendingWebhooks({
      store,
      targetUrl: WEBHOOK_URL,
      webhookSecret: WEBHOOK_SECRET,
      maxTotalAttempts: 3,
      fetchFn,
    });
    expect(retryResults).toEqual([]);
  });

  it('polls due webhook deliveries on interval, guards overlaps, and stops cleanly', async () => {
    const sent = [];
    const store = createWebhookStore([
      {
        id: 10,
        event_id: 'evt-txn-10-payment.succeeded',
        event_type: 'payment.succeeded',
        payload: { event_id: 'evt-txn-10-payment.succeeded', type: 'payment.succeeded', amount: 90000 },
        attempts: 1,
        last_status_code: 502,
        next_retry_at: new Date(Date.now() - 500).toISOString(),
        delivered_at: null,
      },
    ]);

    let releaseFetch;
    const fetchStarted = new Promise((resolve) => {
      const fetchFn = async (url, init) => {
        sent.push({ url, headers: init.headers, body: init.body });
        resolve();
        await new Promise((r) => {
          releaseFetch = r;
        });
        return new Response('ok', { status: 200 });
      };

      const worker = createWebhookRetryWorker({
        store,
        targetUrl: WEBHOOK_URL,
        webhookSecret: WEBHOOK_SECRET,
        intervalMs: 15,
        maxAttempts: 1,
        maxTotalAttempts: 5,
        retryDelaysMs: [0],
        fetchFn,
      });
      workers.push(worker);

      expect(worker.start()).toBe(true);
      expect(worker.isRunning()).toBe(true);
    });

    await fetchStarted;
    // Overlapping runOnce while first tick is still in flight returns null.
    const activeWorker = workers[0];
    expect(await activeWorker.runOnce()).toBeNull();

    releaseFetch();
    await activeWorker.stop();
    expect(activeWorker.isRunning()).toBe(false);

    expect(sent).toHaveLength(1);
    const verified = verifyWebhookSignature({
      secret: WEBHOOK_SECRET,
      signature: sent[0].headers['x-webhook-signature'],
      timestamp: sent[0].headers['x-webhook-timestamp'],
      eventId: sent[0].headers['x-webhook-id'],
      body: sent[0].body,
    });
    expect(verified).toEqual({ valid: true });
    expect(store.deliveries.get(10).delivered_at).toBeTruthy();
    expect(store.deliveries.get(10).attempts).toBe(2);
  });

  it('catches worker errors without crashing', async () => {
    const logged = [];
    const failingStore = {
      async listRetryableDeliveries() {
        throw new Error('db connection lost');
      },
    };

    const worker = createWebhookRetryWorker({
      store: failingStore,
      targetUrl: WEBHOOK_URL,
      webhookSecret: WEBHOOK_SECRET,
      intervalMs: 0,
      logger: {
        error(meta, msg) {
          logged.push({ meta, msg });
        },
      },
    });
    workers.push(worker);

    expect(worker.start()).toBe(false);
    const results = await worker.runOnce();
    expect(results).toEqual([]);
    expect(logged).toHaveLength(1);
  });

  it('re-signs retries with a fresh timestamp, clears statusCode after network error, and handles timeouts + body cancel', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-17T08:00:00Z'));

      const store = createWebhookStore([
        {
          id: 30,
          event_id: 'evt-txn-30-payment.succeeded',
          event_type: 'payment.succeeded',
          payload: { event_id: 'evt-txn-30-payment.succeeded', type: 'payment.succeeded' },
          attempts: 0,
          last_status_code: null,
          next_retry_at: null,
          delivered_at: null,
        },
      ]);

      const observedAttempts = [];
      let bodyCancelled = false;
      let attemptIdx = 0;

      const fetchFn = async (_url, init) => {
        attemptIdx += 1;
        observedAttempts.push({
          timestamp: init.headers['x-webhook-timestamp'],
          signature: init.headers['x-webhook-signature'],
          eventId: init.headers['x-webhook-id'],
          hasAbortSignal: Boolean(init.signal),
        });

        if (attemptIdx === 1) {
          vi.advanceTimersByTime(5000);
          return {
            ok: false,
            status: 500,
            body: {
              cancel: async () => {
                bodyCancelled = true;
              },
            },
          };
        }

        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      };

      const outcome = await deliverWebhookWithRetry({
        store,
        delivery: store.deliveries.get(30),
        targetUrl: WEBHOOK_URL,
        webhookSecret: WEBHOOK_SECRET,
        maxAttempts: 2,
        maxTotalAttempts: 5,
        retryDelaysMs: [0],
        timeoutMs: 1000,
        fetchFn,
      });

      expect(bodyCancelled).toBe(true);
      expect(observedAttempts).toHaveLength(2);
      expect(observedAttempts[0].hasAbortSignal).toBe(true);
      expect(Number(observedAttempts[1].timestamp)).toBeGreaterThan(Number(observedAttempts[0].timestamp));
      expect(observedAttempts[1].signature).not.toBe(observedAttempts[0].signature);
      expect(observedAttempts[1].eventId).toBe(observedAttempts[0].eventId);

      // statusCode is cleared to null consistently when final attempt fails via network/timeout error
      expect(outcome.statusCode).toBeNull();
      expect(store.deliveries.get(30).last_status_code).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
