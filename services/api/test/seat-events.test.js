import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { WebSocket } from 'ws';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { createSeatEventHub } from '../src/seat-holds/events.js';
import { createSeatHoldRouter } from '../src/seat-holds/router.js';
import { attachSeatWebSocket } from '../src/seat-holds/websocket.js';

function createFakeSocket() {
  const ws = new EventEmitter();
  ws.readyState = 1;
  ws.messages = [];
  ws.pings = 0;
  ws.closed = false;
  ws.terminated = false;
  ws.send = (payload) => {
    ws.messages.push(JSON.parse(String(payload)));
  };
  ws.ping = () => {
    ws.pings += 1;
  };
  ws.close = () => {
    ws.closed = true;
    ws.readyState = 3;
    ws.emit('close');
  };
  ws.terminate = () => {
    ws.terminated = true;
    ws.readyState = 3;
    ws.emit('close');
  };
  return ws;
}

function nextMessage(ws, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMessage);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    function onMessage(data) {
      clearTimeout(timer);
      resolve(JSON.parse(String(data)));
    }
    ws.once('message', onMessage);
  });
}

function connectWs(url, options) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    const messages = [];
    ws.on('message', (data) => messages.push(JSON.parse(String(data))));
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('unexpected-response', (_req, res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({ rejected: true, statusCode: res.statusCode, body: body ? JSON.parse(body) : null });
      });
    });
    ws.once('error', (err) => {
      if (ws.readyState === WebSocket.CONNECTING) reject(err);
    });
  });
}

test('createSeatEventHub isolates showtimes, runs ping/pong heartbeats, enforces limits, and cleans up', async () => {
  const hub = createSeatEventHub({ maxConnectionsPerIp: 2, maxConnectionsTotal: 3, heartbeatMs: 25 });
  const a = createFakeSocket();
  const b = createFakeSocket();
  const c = createFakeSocket();
  const d = createFakeSocket();

  try {
    assert.equal(hub.subscribe({ showtimeId: 1, ip: '10.0.0.1', ws: a }).ok, true);
    assert.deepEqual(a.messages[0], { event: 'connected', showtime_id: 1 });

    assert.equal(hub.subscribe({ showtimeId: 2, ip: '10.0.0.1', ws: b }).ok, true);
    const ipBlocked = hub.subscribe({ showtimeId: 1, ip: '10.0.0.1', ws: c });
    assert.deepEqual(ipBlocked, { ok: false, reason: 'IP_LIMIT_REACHED' });

    assert.equal(hub.subscribe({ showtimeId: 1, ip: '10.0.0.2', ws: c }).ok, true);
    const totalBlocked = hub.subscribe({ showtimeId: 1, ip: '10.0.0.3', ws: d });
    assert.deepEqual(totalBlocked, { ok: false, reason: 'CAPACITY_REACHED' });

    const delivered = hub.publish({ showtimeId: 1, reason: 'held', seatIds: [5], status: 'held' });
    assert.equal(delivered, 2);
    assert.equal(a.messages.some((msg) => msg.event === 'seats_updated' && msg.reason === 'held'), true);
    assert.equal(c.messages.some((msg) => msg.event === 'seats_updated' && msg.seat_ids?.[0] === 5), true);
    assert.equal(b.messages.some((msg) => msg.event === 'seats_updated'), false);

    // Keep sockets a and c alive via pong; let socket b time out after missing pong.
    const pongInterval = setInterval(() => {
      a.emit('pong');
      c.emit('pong');
    }, 10);
    await new Promise((resolve) => setTimeout(resolve, 75));
    clearInterval(pongInterval);

    assert.ok(a.pings >= 1);
    assert.equal(a.terminated, false);
    assert.equal(c.terminated, false);
    assert.equal(b.terminated, true);
    assert.deepEqual(hub.getStats(), { totalConnections: 2, showtimeCount: 1, ipCount: 2 });
  } finally {
    hub.closeAll();
    assert.deepEqual(hub.getStats(), { totalConnections: 0, showtimeCount: 0, ipCount: 0 });
    assert.equal(a.closed, true);
    assert.equal(c.closed, true);
  }
});

test('WS /api/showtimes/:id/seats/ws streams hold/release events and enforces origin, 404, and IP limit', async () => {
  const seatEvents = createSeatEventHub({ maxConnectionsPerIp: 1, heartbeatMs: 60_000 });
  const holds = new Map();
  let nextHoldId = 1;
  const stubStore = {
    async showtimeExists(showtimeId) {
      return showtimeId === 1;
    },
    async listShowtimeSeats() {
      return { data: [] };
    },
    async holdSeats({ showtimeId, seatIds }) {
      const id = nextHoldId++;
      const token = `tok-${id}`;
      holds.set(id, { showtimeId, seatIds, token });
      seatEvents.publish({ showtimeId, reason: 'held', seatIds, status: 'held' });
      return { id, token, showtime_id: showtimeId, seat_ids: seatIds, expires_at: new Date(Date.now() + 600_000).toISOString() };
    },
    async releaseHold(holdId, token) {
      const hold = holds.get(holdId);
      if (!hold || hold.token !== token) throw new Error('unexpected');
      holds.delete(holdId);
      seatEvents.publish({ showtimeId: hold.showtimeId, reason: 'released', seatIds: hold.seatIds, status: 'available' });
    },
  };

  const app = express();
  app.use(express.json());
  app.use('/api', createSeatHoldRouter(null, { seatEvents, store: stubStore }));
  app.use(errorHandler);

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const seatWs = attachSeatWebSocket(server, {
    seatEvents,
    store: stubStore,
    allowedOrigins: ['http://localhost:5173'],
  });
  const port = server.address().port;
  const httpBase = `http://127.0.0.1:${port}/api`;
  const wsBase = `ws://127.0.0.1:${port}/api`;

  let activeWs;
  try {
    const missing = await connectWs(`${wsBase}/showtimes/999/seats/ws`);
    assert.equal(missing.rejected, true);
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.body.code, 'SHOWTIME_NOT_FOUND');

    const badOrigin = await connectWs(`${wsBase}/showtimes/1/seats/ws`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badOrigin.rejected, true);
    assert.equal(badOrigin.statusCode, 403);
    assert.equal(badOrigin.body.code, 'ORIGIN_NOT_ALLOWED');

    const conn = await connectWs(`${wsBase}/showtimes/1/seats/ws`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(conn.rejected, undefined);
    activeWs = conn.ws;

    const connected = conn.messages[0] ?? (await nextMessage(activeWs));
    assert.deepEqual(connected, { event: 'connected', showtime_id: 1 });

    // Second connection from same IP is rejected because maxConnectionsPerIp is 1.
    const second = await connectWs(`${wsBase}/showtimes/1/seats/ws`);
    assert.equal(second.rejected, true);
    assert.equal(second.statusCode, 429);
    assert.equal(second.body.code, 'WS_CONNECTION_LIMIT');

    const heldPromise = nextMessage(activeWs);
    const holdRes = await fetch(`${httpBase}/showtimes/1/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seat_ids: [10, 11] }),
    });
    assert.equal(holdRes.status, 201);
    const hold = await holdRes.json();

    const heldEvent = await heldPromise;
    assert.equal(heldEvent.event, 'seats_updated');
    assert.equal(heldEvent.showtime_id, 1);
    assert.equal(heldEvent.reason, 'held');
    assert.deepEqual(heldEvent.seat_ids, [10, 11]);
    assert.equal(heldEvent.status, 'held');

    const releasedPromise = nextMessage(activeWs);
    const releaseRes = await fetch(`${httpBase}/holds/${hold.id}`, {
      method: 'DELETE',
      headers: { 'X-Hold-Token': hold.token },
    });
    assert.equal(releaseRes.status, 204);

    const releasedEvent = await releasedPromise;
    assert.equal(releasedEvent.event, 'seats_updated');
    assert.equal(releasedEvent.reason, 'released');
    assert.deepEqual(releasedEvent.seat_ids, [10, 11]);
    assert.equal(releasedEvent.status, 'available');
  } finally {
    activeWs?.close();
    await seatWs.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
