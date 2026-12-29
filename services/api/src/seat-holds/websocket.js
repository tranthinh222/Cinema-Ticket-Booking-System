import { WebSocketServer } from 'ws';
import { createSeatHoldStore } from './store.js';

const STREAM_PATH = /^\/api\/showtimes\/(\d+)\/seats\/ws$/;

function rejectUpgrade(socket, statusCode, statusText, body) {
  const payload = JSON.stringify(body);
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      'Content-Type: application/json; charset=utf-8\r\n' +
      `Content-Length: ${Buffer.byteLength(payload)}\r\n` +
      'Connection: close\r\n\r\n' +
      payload,
  );
  socket.destroy();
}

function resolveClientIp(req, trustProxy) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

/**
 * Attaches a WebSocket upgrade handler at `/api/showtimes/:id/seats/ws` to an HTTP server.
 * Validates origin (when provided), showtime existence, and per-IP/global connection caps.
 */
export function attachSeatWebSocket(
  server,
  {
    database,
    seatEvents,
    store = createSeatHoldStore(database, { seatEvents }),
    allowedOrigins,
    trustProxy = false,
  } = {},
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const originSet = allowedOrigins ? new Set([...allowedOrigins]) : null;

  async function handleUpgrade(req, socket, head) {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request', { error: 'Invalid request URL', code: 'VALIDATION_ERROR' });
      return;
    }

    const match = STREAM_PATH.exec(pathname);
    if (!match) {
      rejectUpgrade(socket, 404, 'Not Found', { error: 'WebSocket endpoint not found', code: 'NOT_FOUND' });
      return;
    }

    const origin = req.headers.origin;
    if (origin && originSet && !originSet.has(origin)) {
      rejectUpgrade(socket, 403, 'Forbidden', { error: 'Origin not allowed', code: 'ORIGIN_NOT_ALLOWED' });
      return;
    }

    const showtimeId = Number(match[1]);
    if (!Number.isSafeInteger(showtimeId) || showtimeId <= 0) {
      rejectUpgrade(socket, 400, 'Bad Request', { error: 'Invalid showtime id', code: 'VALIDATION_ERROR' });
      return;
    }

    try {
      const exists = await store.showtimeExists(showtimeId);
      if (!exists) {
        rejectUpgrade(socket, 404, 'Not Found', { error: 'Showtime not found', code: 'SHOWTIME_NOT_FOUND' });
        return;
      }
    } catch {
      rejectUpgrade(socket, 500, 'Internal Server Error', { error: 'Failed to verify showtime', code: 'INTERNAL_ERROR' });
      return;
    }

    const clientIp = resolveClientIp(req, trustProxy);
    const admission = seatEvents.canSubscribe(clientIp);
    if (!admission.ok) {
      if (admission.reason === 'IP_LIMIT_REACHED') {
        rejectUpgrade(socket, 429, 'Too Many Requests', {
          error: 'Too many live seat WebSocket connections from this IP',
          code: 'WS_CONNECTION_LIMIT',
        });
        return;
      }
      rejectUpgrade(socket, 503, 'Service Unavailable', {
        error: 'Live seat WebSocket stream is currently at capacity',
        code: 'WS_CAPACITY_REACHED',
      });
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const subscription = seatEvents.subscribe({ showtimeId, ip: clientIp, ws });
      if (!subscription.ok) {
        ws.close(1013, 'Try again later');
      }
    });
  }

  server.on('upgrade', handleUpgrade);

  return {
    wss,
    close() {
      server.off('upgrade', handleUpgrade);
      seatEvents.closeAll();
      return new Promise((resolve) => wss.close(() => resolve()));
    },
  };
}
