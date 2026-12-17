import { signWebhook } from '@cinema/shared/security';

const DEFAULT_RETRY_DELAYS_MS = [250, 1000, 3000];
const DEFAULT_BASE_NEXT_RETRY_DELAY_MS = 15_000;
const DEFAULT_MAX_NEXT_RETRY_DELAY_MS = 900_000;
const DEFAULT_TIMEOUT_MS = 5000;

function sleep(ms) {
  if (!ms || ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizePayload(payload) {
  if (typeof payload === 'string') {
    return payload;
  }
  return JSON.stringify(payload);
}

/**
 * Computes exponential backoff delay for scheduling next_retry_at after failed attempts.
 */
export function computeNextRetryDelayMs(
  attempts,
  baseDelayMs = DEFAULT_BASE_NEXT_RETRY_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_NEXT_RETRY_DELAY_MS,
) {
  const safeAttempt = Math.max(1, Number(attempts) || 1);
  return Math.min(maxDelayMs, baseDelayMs * 2 ** (safeAttempt - 1));
}

/**
 * Sends an HMAC-SHA256 signed webhook HTTP POST request to the core API and
 * updates webhook_deliveries with exponential backoff and a lifetime attempt cap.
 */
export async function deliverWebhookWithRetry({
  store,
  delivery,
  targetUrl,
  webhookSecret,
  requestId = undefined,
  maxAttempts = 3,
  maxTotalAttempts = 8,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  baseNextRetryDelayMs = DEFAULT_BASE_NEXT_RETRY_DELAY_MS,
  maxNextRetryDelayMs = DEFAULT_MAX_NEXT_RETRY_DELAY_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchFn = globalThis.fetch,
}) {
  const startingAttempts = Number(delivery.attempts) || 0;

  if (!webhookSecret) {
    return {
      delivered: false,
      skipped: true,
      reason: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      deliveryId: delivery.id,
      eventId: delivery.event_id,
      attempts: startingAttempts,
    };
  }

  const remainingBudget = Math.max(0, maxTotalAttempts - startingAttempts);
  if (remainingBudget === 0) {
    return {
      delivered: false,
      exhausted: true,
      deliveryId: delivery.id,
      eventId: delivery.event_id,
      attempts: startingAttempts,
      statusCode: delivery.last_status_code ?? null,
    };
  }

  const rawBody = normalizePayload(delivery.payload);
  const attemptsInRun = Math.min(maxAttempts, remainingBudget);
  let finalAttempts = startingAttempts;
  let lastStatusCode = null;
  let lastError = null;

  for (let attemptIndex = 1; attemptIndex <= attemptsInRun; attemptIndex += 1) {
    const attemptNumber = startingAttempts + attemptIndex;
    finalAttempts = attemptNumber;
    const timestamp = Math.floor(Date.now() / 1000);
    const { signature } = signWebhook({
      secret: webhookSecret,
      timestamp,
      eventId: delivery.event_id,
      body: rawBody,
    });

    const headers = {
      'content-type': 'application/json',
      'x-webhook-signature': signature,
      'x-webhook-timestamp': String(timestamp),
      'x-webhook-id': delivery.event_id,
    };
    if (requestId) {
      headers['x-request-id'] = requestId;
    }

    let statusCode = null;
    let errorMessage = null;
    let delivered = false;

    try {
      const response = await fetchFn(targetUrl, {
        method: 'POST',
        headers,
        body: rawBody,
        signal: AbortSignal.timeout(timeoutMs),
      });

      statusCode = response.status;
      lastStatusCode = statusCode;

      if (response.ok) {
        delivered = true;
      } else {
        errorMessage = `Webhook target responded with HTTP ${statusCode}`;
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }

    lastError = errorMessage;

    if (delivered) {
      await store.updateDeliveryAttempt({
        deliveryId: delivery.id,
        attempts: attemptNumber,
        statusCode,
        delivered: true,
        nextRetryAt: null,
      });

      return {
        delivered: true,
        deliveryId: delivery.id,
        eventId: delivery.event_id,
        attempts: attemptNumber,
        statusCode,
      };
    }

    const exhausted = attemptNumber >= maxTotalAttempts;
    const nextRetryAt = exhausted
      ? null
      : new Date(Date.now() + computeNextRetryDelayMs(attemptNumber, baseNextRetryDelayMs, maxNextRetryDelayMs));

    await store.updateDeliveryAttempt({
      deliveryId: delivery.id,
      attempts: attemptNumber,
      statusCode,
      delivered: false,
      nextRetryAt,
    });

    if (attemptIndex < attemptsInRun) {
      const delayMs = retryDelaysMs[attemptIndex - 1] ?? retryDelaysMs[retryDelaysMs.length - 1] ?? 0;
      await sleep(delayMs);
    }
  }

  return {
    delivered: false,
    exhausted: finalAttempts >= maxTotalAttempts,
    deliveryId: delivery.id,
    eventId: delivery.event_id,
    attempts: finalAttempts,
    statusCode: lastStatusCode,
    error: lastError,
  };
}

/**
 * Retries all undelivered webhook_deliveries rows that are due and below maxTotalAttempts.
 */
export async function retryPendingWebhooks({
  store,
  targetUrl,
  webhookSecret,
  requestId = undefined,
  limit = 20,
  maxAttempts = 3,
  maxTotalAttempts = 8,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  baseNextRetryDelayMs = DEFAULT_BASE_NEXT_RETRY_DELAY_MS,
  maxNextRetryDelayMs = DEFAULT_MAX_NEXT_RETRY_DELAY_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchFn = globalThis.fetch,
}) {
  const pending = await store.listRetryableDeliveries({ limit, maxTotalAttempts });
  const results = [];

  for (const delivery of pending) {
    const outcome = await deliverWebhookWithRetry({
      store,
      delivery,
      targetUrl,
      webhookSecret,
      requestId,
      maxAttempts,
      maxTotalAttempts,
      retryDelaysMs,
      baseNextRetryDelayMs,
      maxNextRetryDelayMs,
      timeoutMs,
      fetchFn,
    });
    results.push(outcome);
  }

  return results;
}
