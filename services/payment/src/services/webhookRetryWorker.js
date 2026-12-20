import { retryPendingWebhooks } from './webhookService.js';

/**
 * Background polling worker that periodically retries due webhook_deliveries
 * with an in-flight overlap guard and graceful shutdown support.
 */
export function createWebhookRetryWorker({
  store,
  targetUrl,
  webhookSecret,
  intervalMs = 30_000,
  limit = 20,
  maxAttempts = 3,
  maxTotalAttempts = 8,
  retryDelaysMs,
  baseNextRetryDelayMs,
  maxNextRetryDelayMs,
  timeoutMs,
  fetchFn,
  logger = console,
}) {
  let timer = null;
  let activeRun = null;

  async function runOnce() {
    if (!store || !webhookSecret || activeRun) {
      return null;
    }

    const runPromise = (async () => {
      try {
        return await retryPendingWebhooks({
          store,
          targetUrl,
          webhookSecret,
          limit,
          maxAttempts,
          maxTotalAttempts,
          retryDelaysMs,
          baseNextRetryDelayMs,
          maxNextRetryDelayMs,
          timeoutMs,
          fetchFn,
          logger,
        });
      } catch (error) {
        logger.error?.({ err: error }, 'Webhook retry worker run failed');
        return [];
      } finally {
        activeRun = null;
      }
    })();

    activeRun = runPromise;
    return runPromise;
  }

  function start() {
    if (intervalMs <= 0 || !store || !webhookSecret || timer) {
      return false;
    }

    timer = setInterval(() => {
      void runOnce();
    }, intervalMs);
    timer.unref?.();
    return true;
  }

  async function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (activeRun) {
      await activeRun;
    }
  }

  function isRunning() {
    return Boolean(timer);
  }

  return {
    start,
    stop,
    runOnce,
    isRunning,
  };
}
