/**
 * Background polling worker that periodically expires pending bookings whose
 * seat holds have elapsed and releases their held seats.
 */
export function createBookingExpirationWorker({
  store,
  intervalMs = 30_000,
  limit = 50,
  logger = console,
}) {
  let timer = null;
  let activeRun = null;

  async function runOnce() {
    if (!store || typeof store.expirePendingBookings !== 'function' || activeRun) {
      return null;
    }

    const runPromise = (async () => {
      try {
        const result = await store.expirePendingBookings({ limit });
        if ((result?.expiredCount ?? 0) > 0) {
          logger.info?.(
            {
              expiredCount: result.expiredCount,
              releasedSeatsCount: result.releasedSeatsCount ?? 0,
            },
            'Expired pending bookings and released seats',
          );
        }
        return result;
      } catch (error) {
        logger.error?.(
          { err: error instanceof Error ? error.message : String(error) },
          'Booking expiration worker run failed',
        );
        return { expiredCount: 0, releasedSeatsCount: 0, bookings: [] };
      } finally {
        activeRun = null;
      }
    })();

    activeRun = runPromise;
    return runPromise;
  }

  function start() {
    if (intervalMs <= 0 || !store || typeof store.expirePendingBookings !== 'function' || timer) {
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
