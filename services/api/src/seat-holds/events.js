const DEFAULT_MAX_CONNECTIONS_PER_IP = 10;
const DEFAULT_MAX_CONNECTIONS_TOTAL = 500;
const DEFAULT_HEARTBEAT_MS = 25_000;

function formatEvent(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * In-memory pub/sub hub for Server-Sent Events (SSE) on showtime seat maps.
 * Keeps connections bounded per IP and globally, sends periodic heartbeats so
 * reverse proxies keep streams open, and cleans up sockets on disconnect.
 */
export function createSeatEventHub({
  maxConnectionsPerIp = DEFAULT_MAX_CONNECTIONS_PER_IP,
  maxConnectionsTotal = DEFAULT_MAX_CONNECTIONS_TOTAL,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
} = {}) {
  /** @type {Map<number, Set<{ res: import('node:http').ServerResponse, cleanup: () => void }>>} */
  const showtimes = new Map();
  /** @type {Map<string, number>} */
  const connectionsByIp = new Map();
  let totalConnections = 0;

  function subscribe({ showtimeId, ip = 'unknown', req, res }) {
    const normalizedId = Number(showtimeId);
    const clientIp = String(ip || 'unknown');

    if (totalConnections >= maxConnectionsTotal) {
      return { ok: false, reason: 'CAPACITY_REACHED' };
    }
    const currentIpCount = connectionsByIp.get(clientIp) ?? 0;
    if (currentIpCount >= maxConnectionsPerIp) {
      return { ok: false, reason: 'IP_LIMIT_REACHED' };
    }

    res.status(200);
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    let closed = false;
    let heartbeat = null;

    const subscriber = {
      res,
      cleanup() {
        if (closed) return;
        closed = true;
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        const listeners = showtimes.get(normalizedId);
        if (listeners) {
          listeners.delete(subscriber);
          if (listeners.size === 0) showtimes.delete(normalizedId);
        }
        const nextIpCount = (connectionsByIp.get(clientIp) ?? 1) - 1;
        if (nextIpCount <= 0) connectionsByIp.delete(clientIp);
        else connectionsByIp.set(clientIp, nextIpCount);
        totalConnections = Math.max(0, totalConnections - 1);
      },
    };

    let listeners = showtimes.get(normalizedId);
    if (!listeners) {
      listeners = new Set();
      showtimes.set(normalizedId, listeners);
    }
    listeners.add(subscriber);
    connectionsByIp.set(clientIp, currentIpCount + 1);
    totalConnections += 1;

    try {
      res.write(`retry: 3000\n\n${formatEvent('connected', { showtime_id: normalizedId })}`);
    } catch {
      subscriber.cleanup();
      return { ok: true, unsubscribe: subscriber.cleanup };
    }

    if (heartbeatMs > 0) {
      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          res.write(': heartbeat\n\n');
        } catch {
          subscriber.cleanup();
        }
      }, heartbeatMs);
      heartbeat.unref?.();
    }

    req?.on?.('close', subscriber.cleanup);
    res.on?.('close', subscriber.cleanup);

    return { ok: true, unsubscribe: subscriber.cleanup };
  }

  function publish({ showtimeId, reason, seatIds, status, at = new Date().toISOString() }) {
    const normalizedId = Number(showtimeId);
    const listeners = showtimes.get(normalizedId);
    if (!listeners || listeners.size === 0) return 0;

    const payload = {
      showtime_id: normalizedId,
      reason,
      ...(Array.isArray(seatIds) && seatIds.length > 0 ? { seat_ids: seatIds } : {}),
      ...(status ? { status } : {}),
      at,
    };
    const chunk = formatEvent('seats_updated', payload);
    let delivered = 0;

    for (const subscriber of [...listeners]) {
      try {
        subscriber.res.write(chunk);
        delivered += 1;
      } catch {
        subscriber.cleanup();
      }
    }
    return delivered;
  }

  function closeAll() {
    for (const listeners of [...showtimes.values()]) {
      for (const subscriber of [...listeners]) {
        subscriber.cleanup();
        try {
          subscriber.res.end();
        } catch {
          // Ignore sockets already closed by the peer.
        }
      }
    }
  }

  function getStats() {
    return {
      totalConnections,
      showtimeCount: showtimes.size,
      ipCount: connectionsByIp.size,
    };
  }

  return {
    subscribe,
    publish,
    closeAll,
    getStats,
  };
}
