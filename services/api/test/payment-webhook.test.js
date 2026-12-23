import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { signWebhook } from '@cinema/shared/security';
import { createApp } from '../src/app.js';
import { createPaymentWebhookStore, generateQrToken } from '../src/webhooks/store.js';
import { createTicketMailer } from '../src/webhooks/ticketMailer.js';

const WEBHOOK_SECRET = 'test-webhook-hmac-secret-at-least-32-bytes';
const NOW_SECONDS = 1_798_000_000;

async function serve(application, t) {
  const server = application.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  await once(server, 'listening');
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

function createFakeWebhookDb({
  bookings = [],
  bookingSeats = [],
  showtimeSeats = [],
  seatHolds = [],
  showtimes = [],
  movies = [],
  cinemas = [],
  rooms = [],
} = {}) {
  const state = {
    bookings: bookings.map((b) => ({ ...b })),
    bookingSeats: bookingSeats.map((s) => ({ ...s })),
    showtimeSeats: showtimeSeats.map((s) => ({ ...s })),
    seatHolds: seatHolds.map((h) => ({ ...h })),
    tickets: [],
    paymentEvents: [],
    nextTicketId: 1,
    nextEventId: 1,
  };

  function stripAlias(col) {
    const clean = col.includes(' as ') ? col.split(' as ')[0].trim() : col;
    return clean.includes('.') ? clean.split('.').pop() : clean;
  }

  function makeQuery(tableArg) {
    const table = tableArg.split(' as ')[0].trim();
    const filters = [];
    let whereInFilter = null;
    let whereNullCol = null;
    let joinedShowtimeSeats = false;
    let joinedShowtimeMeta = false;

    const builder = {
      join(joinTarget) {
        if (joinTarget.startsWith('showtime_seats')) joinedShowtimeSeats = true;
        if (joinTarget.startsWith('movies') || joinTarget.startsWith('cinemas') || joinTarget.startsWith('rooms')) {
          joinedShowtimeMeta = true;
        }
        return builder;
      },
      where(colOrObj, val) {
        if (typeof colOrObj === 'object' && colOrObj !== null) {
          for (const [k, v] of Object.entries(colOrObj)) {
            filters.push([stripAlias(k), v]);
          }
        } else {
          filters.push([stripAlias(colOrObj), val]);
        }
        return builder;
      },
      whereIn(col, values) {
        whereInFilter = { col: stripAlias(col), values };
        return builder;
      },
      whereNull(col) {
        whereNullCol = stripAlias(col);
        return builder;
      },
      forUpdate() {
        return builder;
      },
      orderBy() {
        return builder;
      },
      select() {
        return Promise.resolve(builder._resolveListSync());
      },
      first() {
        return Promise.resolve(builder._resolveListSync()[0] ?? null);
      },
      insert(rows) {
        const list = Array.isArray(rows) ? rows : [rows];
        const inserted = list.map((row) => {
          if (table === 'payment_events') {
            const rec = { id: state.nextEventId++, received_at: '2026-12-23T13:00:00Z', ...row };
            state.paymentEvents.push(rec);
            return rec;
          }
          if (table === 'tickets') {
            const rec = { id: state.nextTicketId++, created_at: '2026-12-23T13:00:00Z', ...row };
            state.tickets.push(rec);
            return rec;
          }
          return row;
        });
        return {
          returning: () => Promise.resolve(inserted),
          then: (resolve, reject) => Promise.resolve(inserted).then(resolve, reject),
        };
      },
      update(patch) {
        let target = [];
        if (table === 'bookings') target = state.bookings;
        else if (table === 'showtime_seats') target = state.showtimeSeats;
        else if (table === 'seat_holds') target = state.seatHolds;

        const updated = [];
        for (const row of target) {
          if (!matches(row)) continue;
          Object.assign(row, patch);
          updated.push({ ...row });
        }
        return {
          returning: () => Promise.resolve(updated),
          then: (resolve, reject) => Promise.resolve(updated.length).then(resolve, reject),
        };
      },
      _resolveListSync() {
        if (table === 'booking_seats' && joinedShowtimeSeats) {
          return state.bookingSeats
            .filter((bs) => matches(bs))
            .map((bs) => {
              const ss = state.showtimeSeats.find(
                (s) => s.showtime_id === bs.showtime_id && s.seat_id === bs.seat_id,
              );
              return {
                seat_id: bs.seat_id,
                row_label: ss?.row_label ?? 'A',
                column_number: ss?.column_number ?? 1,
              };
            })
            .sort((a, b) => a.row_label.localeCompare(b.row_label) || a.column_number - b.column_number);
        }

        if (table === 'showtimes' && joinedShowtimeMeta) {
          return showtimes
            .filter((s) => matches(s))
            .map((s) => {
              const movie = movies.find((m) => m.id === s.movie_id);
              const cinema = cinemas.find((c) => c.id === s.cinema_id);
              const room = rooms.find((r) => r.id === s.room_id);
              return {
                id: s.id,
                starts_at: s.starts_at,
                movie_title: movie?.title ?? 'Phim Demo',
                cinema_name: cinema?.name ?? 'Rạp Demo',
                room_name: room?.name ?? 'Phòng 01',
              };
            });
        }

        let source = [];
        if (table === 'payment_events') source = state.paymentEvents;
        else if (table === 'bookings') source = state.bookings;
        else if (table === 'booking_seats') source = state.bookingSeats;
        else if (table === 'showtime_seats') source = state.showtimeSeats;
        else if (table === 'seat_holds') source = state.seatHolds;
        else if (table === 'tickets') source = state.tickets;
        else if (table === 'showtimes') source = showtimes;

        return source.filter((row) => matches(row));
      },
      then(resolve, reject) {
        return Promise.resolve(builder._resolveListSync()).then(resolve, reject);
      },
    };

    function matches(row) {
      for (const [k, v] of filters) {
        if (row[k] !== v) return false;
      }
      if (whereInFilter && !whereInFilter.values.includes(row[whereInFilter.col])) {
        return false;
      }
      if (whereNullCol && row[whereNullCol] !== null && row[whereNullCol] !== undefined) {
        return false;
      }
      return true;
    }

    return builder;
  }

  function db(table) {
    return makeQuery(table);
  }
  db.fn = { now: () => '2026-12-23T13:00:00.000Z' };
  db.transaction = async (fn) => fn(db);
  db._state = state;
  return db;
}

function buildSignedHeaders(payloadObject, { secret = WEBHOOK_SECRET, timestamp = NOW_SECONDS, eventId } = {}) {
  const rawBody = JSON.stringify(payloadObject);
  const { signature } = signWebhook({
    secret,
    timestamp,
    eventId: eventId ?? payloadObject.event_id,
    body: rawBody,
  });
  return {
    rawBody,
    headers: {
      'content-type': 'application/json',
      'x-webhook-signature': signature,
      'x-webhook-timestamp': String(timestamp),
      'x-webhook-id': eventId ?? payloadObject.event_id,
    },
  };
}

test('createTicketMailer sends e_ticket payload with X-API-Key and masks key on failure', async () => {
  const calls = [];
  const sendETicket = createTicketMailer({
    config: { url: 'http://notif.local/', apiKey: 'super-secret-notif-key', clientOrigin: 'http://localhost:5173/' },
    request: async (url, options) => {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return new Response(JSON.stringify({ id: 1, status: 'sent' }), { status: 201 });
    },
  });

  await sendETicket({
    booking: {
      id: 12,
      code: 'BK123456',
      user_id: null,
      customer_name: 'Đặng Thái Hòa',
      customer_email: 'hoa@example.com',
      total_amount: 180000,
    },
    showtime: {
      movie_title: 'Phi Vụ Bông Tuyết Vàng',
      cinema_name: 'Rạp Sao Mai',
      room_name: 'Phòng 01',
      starts_at: new Date('2026-12-25T12:00:00.000Z'),
    },
    seats: [{ row_label: 'A', column_number: 1 }, { row_label: 'A', column_number: 2 }],
    tickets: [
      { row_label: 'A', column_number: 1, qr_token: 'qr-tok-1' },
      { row_label: 'A', column_number: 2, qr_token: 'qr-tok-2' },
    ],
    requestId: 'req-abc',
  });

  assert.equal(calls[0].url, 'http://notif.local/api/notifications/emails');
  assert.equal(calls[0].options.headers['X-API-Key'], 'super-secret-notif-key');
  assert.equal(calls[0].options.headers['x-request-id'], 'req-abc');
  assert.equal(calls[0].body.type, 'e_ticket');
  assert.equal(calls[0].body.idempotencyKey, 'e_ticket:booking:12');
  assert.deepEqual(calls[0].body.data.seats, ['A1', 'A2']);
  assert.equal(calls[0].body.data.manageUrl, 'http://localhost:5173/guest-bookings');
  assert.equal(calls[0].body.data.tickets.length, 2);

  const failingMailer = createTicketMailer({
    config: { url: 'http://notif.local', apiKey: 'super-secret-notif-key', clientOrigin: 'http://localhost:5173' },
    request: async () => new Response('SMTP down', { status: 502 }),
  });
  await assert.rejects(
    failingMailer({
      booking: { id: 1, code: 'C1', user_id: 7, customer_name: 'A', customer_email: 'a@b.com', total_amount: 1000 },
      showtime: { movie_title: 'M', cinema_name: 'C', room_name: 'R', starts_at: '2026-12-25T12:00:00Z' },
      seats: [{ row_label: 'A', column_number: 1 }],
    }),
    (err) => err.message === 'Notification service answered 502' && !err.message.includes('super-secret-notif-key'),
  );
});

test('POST /api/webhooks/payment rejects missing/invalid HMAC signatures and expired timestamps with 401', async (t) => {
  const db = createFakeWebhookDb();
  const app = createApp({
    database: db,
    paymentWebhookStore: createPaymentWebhookStore(db, { sendETicketEmail: async () => {} }),
    webhookConfig: { secret: WEBHOOK_SECRET, toleranceSeconds: 300 },
  });
  // Verify default route with custom nowSeconds via direct module mount for deterministic 5-minute test
  const { createPaymentWebhookModule } = await import('../src/webhooks/router.js');
  const { default: express } = await import('express');
  const { errorHandler } = await import('../src/middlewares/errorHandler.js');

  const testApp = express();
  testApp.use(express.json({ verify(req, _res, buf) { req.rawBody = buf.toString('utf8'); } }));
  testApp.use('/api', createPaymentWebhookModule(db, {
    store: createPaymentWebhookStore(db, { sendETicketEmail: async () => {} }),
    webhookConfig: { secret: WEBHOOK_SECRET, toleranceSeconds: 300 },
    nowSeconds: () => NOW_SECONDS,
  }).router);
  testApp.use(errorHandler);

  const request = await serve(testApp, t);
  const payload = {
    event_id: 'evt-txn-1-payment.succeeded',
    type: 'payment.succeeded',
    transaction_id: 1,
    booking_id: 1,
    amount: 180000,
    status: 'succeeded',
  };

  // 1. Missing signature headers -> 401
  const missingSig = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  assert.equal(missingSig.status, 401);
  assert.equal((await missingSig.json()).code, 'INVALID_WEBHOOK_SIGNATURE');

  // 2. Wrong secret -> 401
  const badSecret = buildSignedHeaders(payload, { secret: 'wrong-secret-key-1234567890' });
  const badSigRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: badSecret.headers,
    body: badSecret.rawBody,
  });
  assert.equal(badSigRes.status, 401);

  // 3. Tampered body after signing -> 401
  const valid = buildSignedHeaders(payload);
  const tamperedRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: valid.headers,
    body: JSON.stringify({ ...payload, amount: 1000 }),
  });
  assert.equal(tamperedRes.status, 401);

  // 4. Timestamp > 5 minutes old (301s ago) -> 401 WEBHOOK_TIMESTAMP_OUT_OF_RANGE
  const expired = buildSignedHeaders(payload, { timestamp: NOW_SECONDS - 301 });
  const expiredRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: expired.headers,
    body: expired.rawBody,
  });
  assert.equal(expiredRes.status, 401);
  assert.equal((await expiredRes.json()).code, 'WEBHOOK_TIMESTAMP_OUT_OF_RANGE');

  // 5. Header x-webhook-id mismatch with body.event_id -> 401
  const mismatchedId = buildSignedHeaders(payload, { eventId: 'evt-other' });
  const mismatchRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: mismatchedId.headers,
    body: mismatchedId.rawBody,
  });
  assert.equal(mismatchRes.status, 401);

  // 6. Unconfigured webhook secret -> 503 via createApp with empty secret
  const unconfiguredApp = createApp({
    database: db,
    webhookConfig: { secret: '' },
  });
  const unconfReq = await serve(unconfiguredApp, t);
  const unconfRes = await unconfReq('/api/webhooks/payment', {
    method: 'POST',
    headers: valid.headers,
    body: valid.rawBody,
  });
  assert.equal(unconfRes.status, 503);
  assert.ok(app);
});

test('POST /api/webhooks/payment confirms booking, creates QR tickets, deduplicates replays, handles failures, and survives email errors', async (t) => {
  const db = createFakeWebhookDb({
    bookings: [
      {
        id: 10,
        code: 'BK100001',
        user_id: null,
        showtime_id: 5,
        hold_id: 20,
        customer_name: 'Khách Thành Công',
        customer_email: 'ok@example.com',
        status: 'pending',
        total_amount: 180000,
        payment_transaction_id: 50,
        confirmed_at: null,
        cancelled_at: null,
      },
      {
        id: 11,
        code: 'BK100002',
        user_id: 7,
        showtime_id: 5,
        hold_id: 21,
        customer_name: 'Khách Thất Bại',
        customer_email: 'fail@example.com',
        status: 'pending',
        total_amount: 60000,
        payment_transaction_id: 51,
        confirmed_at: null,
        cancelled_at: null,
      },
      {
        id: 12,
        code: 'BK100003',
        user_id: null,
        showtime_id: 5,
        hold_id: 22,
        customer_name: 'Khách Lỗi Mail',
        customer_email: 'mailerr@example.com',
        status: 'pending',
        total_amount: 60000,
        payment_transaction_id: 52,
        confirmed_at: null,
        cancelled_at: null,
      },
    ],
    bookingSeats: [
      { booking_id: 10, showtime_id: 5, seat_id: 1 },
      { booking_id: 10, showtime_id: 5, seat_id: 2 },
      { booking_id: 11, showtime_id: 5, seat_id: 3 },
      { booking_id: 12, showtime_id: 5, seat_id: 4 },
    ],
    showtimeSeats: [
      { showtime_id: 5, seat_id: 1, row_label: 'A', column_number: 1, status: 'held', hold_id: 20 },
      { showtime_id: 5, seat_id: 2, row_label: 'A', column_number: 2, status: 'held', hold_id: 20 },
      { showtime_id: 5, seat_id: 3, row_label: 'B', column_number: 1, status: 'held', hold_id: 21 },
      { showtime_id: 5, seat_id: 4, row_label: 'B', column_number: 2, status: 'held', hold_id: 22 },
    ],
    seatHolds: [
      { id: 20, released_at: null },
      { id: 21, released_at: null },
      { id: 22, released_at: null },
    ],
    showtimes: [{ id: 5, movie_id: 1, cinema_id: 1, room_id: 1, starts_at: '2026-12-25T19:00:00+07:00' }],
    movies: [{ id: 1, title: 'Phim Test Webhook' }],
    cinemas: [{ id: 1, name: 'Rạp Test' }],
    rooms: [{ id: 1, name: 'Phòng 01' }],
  });

  const emailsSent = [];
  const store = createPaymentWebhookStore(db, {
    sendETicketEmail: async (payload) => {
      if (payload.booking.id === 12) {
        throw new Error('Notification SMTP down');
      }
      emailsSent.push(payload);
    },
    logger: { error() {} },
  });

  const { createPaymentWebhookModule } = await import('../src/webhooks/router.js');
  const { default: express } = await import('express');
  const { errorHandler } = await import('../src/middlewares/errorHandler.js');

  const testApp = express();
  testApp.use(express.json({ verify(req, _res, buf) { req.rawBody = buf.toString('utf8'); } }));
  testApp.use('/api', createPaymentWebhookModule(db, {
    store,
    webhookConfig: { secret: WEBHOOK_SECRET, toleranceSeconds: 300 },
    nowSeconds: () => NOW_SECONDS,
  }).router);
  testApp.use(errorHandler);
  const request = await serve(testApp, t);

  // 1. payment.succeeded confirms booking 10, marks seats sold, creates 2 QR tickets, sends email
  const okPayload = {
    event_id: 'evt-txn-50-payment.succeeded',
    type: 'payment.succeeded',
    transaction_id: 50,
    booking_id: 10,
    amount: 180000,
    status: 'succeeded',
  };
  const okSigned = buildSignedHeaders(okPayload);
  const okRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: okSigned.headers,
    body: okSigned.rawBody,
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await okRes.json(), {
    received: true,
    duplicate: false,
    outcome: 'applied',
    booking_id: 10,
    booking_status: 'confirmed',
    tickets_created: 2,
    email_sent: true,
  });
  assert.equal(db._state.bookings[0].status, 'confirmed');
  assert.equal(db._state.showtimeSeats[0].status, 'sold');
  assert.equal(db._state.showtimeSeats[0].hold_id, null);
  assert.equal(db._state.tickets.length, 2);
  assert.match(db._state.tickets[0].qr_token, /^[A-Za-z0-9_-]{8,200}$/);
  assert.equal(emailsSent.length, 1);
  assert.equal(emailsSent[0].tickets.length, 2);

  // 2. Replay same event_id -> duplicate: true, no new tickets or emails
  const replayRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: okSigned.headers,
    body: okSigned.rawBody,
  });
  assert.equal(replayRes.status, 200);
  assert.equal((await replayRes.json()).duplicate, true);
  assert.equal(db._state.tickets.length, 2);
  assert.equal(emailsSent.length, 1);

  // 3a. Different event_id for already-applied (transaction_id, type) -> duplicate: true, outcome: 'applied'
  const dupTxnPayload = {
    event_id: 'evt-txn-50-dup-event-id',
    type: 'payment.succeeded',
    transaction_id: 50,
    booking_id: 10,
    amount: 180000,
    status: 'succeeded',
  };
  const dupTxnSigned = buildSignedHeaders(dupTxnPayload);
  const dupTxnRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: dupTxnSigned.headers,
    body: dupTxnSigned.rawBody,
  });
  assert.equal(dupTxnRes.status, 200);
  const dupTxnBody = await dupTxnRes.json();
  assert.equal(dupTxnBody.duplicate, true);
  assert.equal(dupTxnBody.outcome, 'applied');

  // 3b. Late payment.failed event on already-confirmed booking -> outcome: 'ignored'
  const latePayload = {
    event_id: 'evt-txn-50-late-fail',
    type: 'payment.failed',
    transaction_id: 50,
    booking_id: 10,
    amount: 180000,
    status: 'failed',
  };
  const lateSigned = buildSignedHeaders(latePayload);
  const lateRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: lateSigned.headers,
    body: lateSigned.rawBody,
  });
  assert.equal(lateRes.status, 200);
  const lateBody = await lateRes.json();
  assert.equal(lateBody.outcome, 'ignored');
  assert.equal(lateBody.reason, 'BOOKING_NOT_PENDING');

  // 4. Amount mismatch on pending booking -> outcome: 'ignored', booking stays pending
  const mismatchPayload = {
    event_id: 'evt-txn-51-bad-amount',
    type: 'payment.succeeded',
    transaction_id: 51,
    booking_id: 11,
    amount: 1000,
    status: 'succeeded',
  };
  const mismatchSigned = buildSignedHeaders(mismatchPayload);
  const mismatchRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: mismatchSigned.headers,
    body: mismatchSigned.rawBody,
  });
  assert.equal(mismatchRes.status, 200);
  assert.equal((await mismatchRes.json()).reason, 'AMOUNT_MISMATCH');
  assert.equal(db._state.bookings[1].status, 'pending');

  // 5. payment.failed cancels booking 11 and releases seat + hold
  const failPayload = {
    event_id: 'evt-txn-51-payment.failed',
    type: 'payment.failed',
    transaction_id: 51,
    booking_id: 11,
    amount: 60000,
    status: 'failed',
  };
  const failSigned = buildSignedHeaders(failPayload);
  const failRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: failSigned.headers,
    body: failSigned.rawBody,
  });
  assert.equal(failRes.status, 200);
  assert.equal((await failRes.json()).booking_status, 'cancelled');
  assert.equal(db._state.bookings[1].status, 'cancelled');
  assert.equal(db._state.bookings[1].cancel_reason, 'payment_failed');
  assert.equal(db._state.showtimeSeats[2].status, 'available');
  assert.equal(db._state.showtimeSeats[2].hold_id, null);
  assert.ok(db._state.seatHolds[1].released_at);
  assert.equal(db._state.tickets.length, 2);

  // 6. Email delivery failure does not roll back confirmed booking/tickets
  const mailErrPayload = {
    event_id: 'evt-txn-52-payment.succeeded',
    type: 'payment.succeeded',
    transaction_id: 52,
    booking_id: 12,
    amount: 60000,
    status: 'succeeded',
  };
  const mailErrSigned = buildSignedHeaders(mailErrPayload);
  const mailErrRes = await request('/api/webhooks/payment', {
    method: 'POST',
    headers: mailErrSigned.headers,
    body: mailErrSigned.rawBody,
  });
  assert.equal(mailErrRes.status, 200);
  const mailErrBody = await mailErrRes.json();
  assert.equal(mailErrBody.booking_status, 'confirmed');
  assert.equal(mailErrBody.tickets_created, 1);
  assert.equal(mailErrBody.email_sent, false);
  assert.equal(db._state.bookings[2].status, 'confirmed');
  assert.match(generateQrToken(), /^[A-Za-z0-9_-]{8,200}$/);
});
