const DEFAULT_MAX_CONNECTIONS_PER_IP = 10;
const DEFAULT_MAX_CONNECTIONS_TOTAL = 500;
const DEFAULT_HEARTBEAT_MS = 25_000;
const WS_OPEN = 1;

/**
 * In-memory pub/sub hub for WebSocket connections on showtime seat maps.
 * Keeps connections bounded per IP and globally, uses ping/pong heartbeats to
 * drop dead sockets, and cleans up resources on disconnect or shutdown.
 */
export function createSeatEventHub({
  maxConnectionsPerIp = DEFAULT_MAX_CONNECTIONS_PER_IP,
  maxConnectionsTotal = DEFAULT_MAX_CONNECTIONS_TOTAL,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
} = {}) {
  /** @type {Map<number, Set<{ ws: import('ws').WebSocket, cleanup: () => void }>>} */
  const showtimes = new Map();
  /** @type {Map<string, number>} */
  const connectionsByIp = new Map();
  let totalConnections = 0;

  function canSubscribe(ip = 'unknown') {
    const clientIp = String(ip || 'unknown');
    if (totalConnections >= maxConnectionsTotal) {
      return { ok: false, reason: 'CAPACITY_REACHED' };
    }
    const currentIpCount = connectionsByIp.get(clientIp) ?? 0;
    if (currentIpCount >= maxConnectionsPerIp) {
      return { ok: false, reason: 'IP_LIMIT_REACHED' };
    }
    return { ok: true };
  }

  function subscribe({ showtimeId, ip = 'unknown', ws }) {
    const normalizedId = Number(showtimeId);
    const clientIp = String(ip || 'unknown');
    const admission = canSubscribe(clientIp);
    if (!admission.ok) {
      return admission;
    }

    let closed = false;
    let isAlive = true;
    let heartbeat = null;

    const subscriber = {
      ws,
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
    connectionsByIp.set(clientIp, (connectionsByIp.get(clientIp) ?? 0) + 1);
    totalConnections += 1;

    try {
      ws.send(JSON.stringify({ event: 'connected', showtime_id: normalizedId }));
    } catch {
      subscriber.cleanup();
      return { ok: true, unsubscribe: subscriber.cleanup };
    }

    ws.on?.('pong', () => {
      isAlive = true;
    });

    if (heartbeatMs > 0) {
      heartbeat = setInterval(() => {
        if (closed) return;
        if (!isAlive) {
          subscriber.cleanup();
          try {
            ws.terminate?.();
          } catch {
            // Ignore already-closed sockets.
          }
          return;
        }
        isAlive = false;
        try {
          ws.ping?.();
        } catch {
          subscriber.cleanup();
        }
      }, heartbeatMs);
      heartbeat.unref?.();
    }

    ws.on?.('close', subscriber.cleanup);
    ws.on?.('error', subscriber.cleanup);

    return { ok: true, unsubscribe: subscriber.cleanup };
  }

  function publish({ showtimeId, reason, seatIds, status, at = new Date().toISOString() }) {
    const normalizedId = Number(showtimeId);
    const listeners = showtimes.get(normalizedId);
    if (!listeners || listeners.size === 0) return 0;

    const payload = JSON.stringify({
      event: 'seats_updated',
      showtime_id: normalizedId,
      reason,
      ...(Array.isArray(seatIds) && seatIds.length > 0 ? { seat_ids: seatIds } : {}),
      ...(status ? { status } : {}),
      at,
    });
    let delivered = 0;

    for (const subscriber of [...listeners]) {
      if (subscriber.ws.readyState !== undefined && subscriber.ws.readyState !== WS_OPEN) {
        continue;
      }
      try {
        subscriber.ws.send(payload);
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
          if (typeof subscriber.ws.close === 'function') {
            subscriber.ws.close(1001, 'Server shutting down');
          } else {
            subscriber.ws.terminate?.();
          }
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
    canSubscribe,
    subscribe,
    publish,
    closeAll,
    getStats,
  };
}
