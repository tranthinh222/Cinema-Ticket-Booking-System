import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { createSeatEventHub } from '../src/seat-holds/events.js';
import { createSeatHoldRouter } from '../src/seat-holds/router.js';

function createFakeStream() {
  const req = new EventEmitter();
  const res = new EventEmitter();
  res.chunks = [];
  res.headers = {};
  res.statusCode = null;
  res.ended = false;
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.set = (headers) => {
    Object.assign(res.headers, headers);
    return res;
  };
  res.flushHeaders = () => {};
  res.write = (chunk) => {
    res.chunks.push(String(chunk));
    return true;
  };
  res.end = () => {
    res.ended = true;
    res.emit('close');
  };
  return { req, res };
}

async function readNextSseEvent(reader, state) {
  const decoder = new TextDecoder();
  while (true) {
    const boundary = state.buffer.indexOf('\n\n');
    if (boundary !== -1) {
      const rawBlock = state.buffer.slice(0, boundary);
      state.buffer = state.buffer.slice(boundary + 2);
      const lines = rawBlock.split('\n').filter((line) => line && !line.startsWith(':') && !line.startsWith('retry:'));
      if (lines.length === 0) continue;
      let event = 'message';
      let data = '';
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      return { event, data: data ? JSON.parse(data) : null };
    }
    const { value, done } = await reader.read();
    if (done) throw new Error('SSE stream ended before expected event');
    state.buffer += decoder.decode(value, { stream: true });
  }
}

test('createSeatEventHub isolates showtimes, sends heartbeats, enforces limits, and cleans up', async () => {
  const hub = createSeatEventHub({ maxConnectionsPerIp: 2, maxConnectionsTotal: 3, heartbeatMs: 25 });
  const a = createFakeStream();
  const b = createFakeStream();
  const c = createFakeStream();
  const d = createFakeStream();

  try {
    assert.equal(hub.subscribe({ showtimeId: 1, ip: '10.0.0.1', req: a.req, res: a.res }).ok, true);
    assert.equal(a.res.statusCode, 200);
    assert.equal(a.res.headers['Content-Type'], 'text/event-stream; charset=utf-8');
    assert.equal(a.res.headers['X-Accel-Buffering'], 'no');
    assert.match(a.res.chunks[0], /event: connected/);

    assert.equal(hub.subscribe({ showtimeId: 2, ip: '10.0.0.1', req: b.req, res: b.res }).ok, true);
    const ipBlocked = hub.subscribe({ showtimeId: 1, ip: '10.0.0.1', req: c.req, res: c.res });
    assert.deepEqual(ipBlocked, { ok: false, reason: 'IP_LIMIT_REACHED' });

    assert.equal(hub.subscribe({ showtimeId: 1, ip: '10.0.0.2', req: c.req, res: c.res }).ok, true);
    const totalBlocked = hub.subscribe({ showtimeId: 1, ip: '10.0.0.3', req: d.req, res: d.res });
    assert.deepEqual(totalBlocked, { ok: false, reason: 'CAPACITY_REACHED' });

    const delivered = hub.publish({ showtimeId: 1, reason: 'held', seatIds: [5], status: 'held' });
    assert.equal(delivered, 2);
    assert.ok(a.res.chunks.some((chunk) => chunk.includes('event: seats_updated') && chunk.includes('"reason":"held"')));
    assert.ok(c.res.chunks.some((chunk) => chunk.includes('event: seats_updated') && chunk.includes('"seat_ids":[5]')));
    assert.equal(b.res.chunks.some((chunk) => chunk.includes('event: seats_updated')), false);

    await new Promise((resolve) => setTimeout(resolve, 45));
    assert.ok(a.res.chunks.some((chunk) => chunk === ': heartbeat\n\n'));

    a.req.emit('close');
    assert.deepEqual(hub.getStats(), { totalConnections: 2, showtimeCount: 2, ipCount: 2 });
  } finally {
    hub.closeAll();
    assert.deepEqual(hub.getStats(), { totalConnections: 0, showtimeCount: 0, ipCount: 0 });
    assert.equal(b.res.ended, true);
    assert.equal(c.res.ended, true);
  }
});

test('GET /api/showtimes/:id/seats/stream streams hold and release events over HTTP and enforces IP limit', async () => {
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
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const controller = new AbortController();

  try {
    const missing = await fetch(`${base}/showtimes/999/seats/stream`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).code, 'SHOWTIME_NOT_FOUND');

    const streamRes = await fetch(`${base}/showtimes/1/seats/stream`, { signal: controller.signal });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get('content-type') || '', /text\/event-stream/i);

    const reader = streamRes.body.getReader();
    const state = { buffer: '' };

    const connected = await readNextSseEvent(reader, state);
    assert.equal(connected.event, 'connected');
    assert.equal(connected.data.showtime_id, 1);

    // Second connection from same IP is rejected because maxConnectionsPerIp is 1.
    const second = await fetch(`${base}/showtimes/1/seats/stream`);
    assert.equal(second.status, 429);
    assert.equal((await second.json()).code, 'SSE_CONNECTION_LIMIT');

    const holdRes = await fetch(`${base}/showtimes/1/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seat_ids: [10, 11] }),
    });
    assert.equal(holdRes.status, 201);
    const hold = await holdRes.json();

    const heldEvent = await readNextSseEvent(reader, state);
    assert.equal(heldEvent.event, 'seats_updated');
    assert.equal(heldEvent.data.showtime_id, 1);
    assert.equal(heldEvent.data.reason, 'held');
    assert.deepEqual(heldEvent.data.seat_ids, [10, 11]);
    assert.equal(heldEvent.data.status, 'held');

    const releaseRes = await fetch(`${base}/holds/${hold.id}`, {
      method: 'DELETE',
      headers: { 'X-Hold-Token': hold.token },
    });
    assert.equal(releaseRes.status, 204);

    const releasedEvent = await readNextSseEvent(reader, state);
    assert.equal(releasedEvent.event, 'seats_updated');
    assert.equal(releasedEvent.data.reason, 'released');
    assert.deepEqual(releasedEvent.data.seat_ids, [10, 11]);
    assert.equal(releasedEvent.data.status, 'available');
  } finally {
    controller.abort();
    seatEvents.closeAll();
    await new Promise((resolve) => server.close(resolve));
  }
});
