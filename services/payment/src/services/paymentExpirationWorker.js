/**
 * Background polling worker that periodically transitions expired pending
 * payment transactions to 'expired' with overlap protection and graceful shutdown.
 */
export function createPaymentExpirationWorker({
  store,
  intervalMs = 30_000,
  limit = 50,
  expiryMinutes = 10,
  logger = console,
}) {
  let timer = null;
  let activeRun = null;

  async function runOnce() {
    if (!store || typeof store.expirePendingTransactions !== 'function' || activeRun) {
      return null;
    }

    const runPromise = (async () => {
      try {
        const expired = await store.expirePendingTransactions({ limit, expiryMinutes });
        if (expired.length > 0) {
          logger.info?.({ expiredCount: expired.length }, 'Expired pending payment transactions');
        }
        return expired;
      } catch (error) {
        logger.error?.({ err: error }, 'Payment expiration worker run failed');
        return [];
      } finally {
        activeRun = null;
      }
    })();

    activeRun = runPromise;
    return runPromise;
  }

  function start() {
    if (intervalMs <= 0 || !store || typeof store.expirePendingTransactions !== 'function' || timer) {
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
