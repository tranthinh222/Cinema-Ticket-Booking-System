import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createEmailService } from '../src/services/emailService.js';
import { startServer } from './helpers.js';

const API_KEY = 'test-notification-key-0123456789';

/** In-memory stand-in for the PostgreSQL repository. */
function createFakeRepository() {
  const rows = [];
  return {
    rows,
    async insertOrGet({ type, recipientEmail, referenceId, payload, idempotencyKey }) {
      const existing = rows.find((r) => r.idempotency_key === idempotencyKey);
      if (existing) return { notification: existing, created: false };
      const row = {
        id: rows.length + 1, type, recipient_email: recipientEmail, reference_id: referenceId ?? null,
        payload, status: 'queued', attempts: 0, error: null, idempotency_key: idempotencyKey,
        sent_at: null, created_at: new Date().toISOString(),
      };
      rows.push(row);
      return { notification: row, created: true };
    },
    async claim(id) {
      const row = rows.find((r) => r.id === id);
      if (row.status !== 'failed' && !row.stale) return undefined;
      return Object.assign(row, { status: 'queued', stale: false });
    },
    async markSent(id) {
      const row = rows.find((r) => r.id === id);
      Object.assign(row, { status: 'sent', sent_at: new Date().toISOString(), error: null, attempts: row.attempts + 1 });
      return row;
    },
    async markFailed(id, error) {
      const row = rows.find((r) => r.id === id);
      Object.assign(row, { status: 'failed', error, attempts: row.attempts + 1 });
      return row;
    },
  };
}

function createFakeMailer() {
  return {
    sent: [],
    failNext: false,
    async send(message) {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('SMTP unavailable');
      }
      this.sent.push(message);
      return { messageId: `<${this.sent.length}@test>` };
    },
  };
}

const ticketBody = (overrides = {}) => ({
  type: 'e_ticket',
  to: 'customer@example.com',
  referenceId: 7,
  idempotencyKey: 'e_ticket:booking:7',
  data: {
    customerName: 'Nguyễn Văn A', bookingCode: 'BK7Q2M', movieTitle: 'Phim mẫu', cinemaName: 'Rạp mẫu Sao Mai',
    roomName: 'Phòng 01', startsAt: '2026-12-20T19:30:00+07:00', totalAmount: 130000,
    tickets: [{ seat: 'A1', qrToken: 'qr-token-seat-a1-0001' }, { seat: 'A2', qrToken: 'qr-token-seat-a2-0001' }],
  },
  ...overrides,
});

const validBody = (overrides = {}) => ({
  type: 'verify_email',
  to: 'customer@example.com',
  referenceId: 42,
  idempotencyKey: 'verify_email:user:42:1',
  data: { fullName: 'Nguyễn Văn A', verifyUrl: 'http://localhost:5173/verify-email?token=abc' },
  ...overrides,
});

describe('POST /api/notifications/emails', () => {
  let server;
  let repository;
  let mailer;

  before(async () => {
    const emailService = {
      send: (input) => createEmailService({ repository, mailer }).send(input),
    };
    server = await startServer(createApp({ emailService, apiKeys: [API_KEY, 'second-rotated-key-0123456789'] }));
  });
  after(() => server.close());
  beforeEach(() => {
    repository = createFakeRepository();
    mailer = createFakeMailer();
  });

  const post = (body, apiKey = API_KEY) =>
    server.request('/api/notifications/emails', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(apiKey ? { 'x-api-key': apiKey } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  test('rejects requests without an API key', async () => {
    const res = await post(validBody(), null);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, 'API_KEY_MISSING');
    assert.equal(mailer.sent.length, 0);
  });

  test('rejects a wrong API key', async () => {
    const res = await post(validBody(), 'wrong-key');
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, 'API_KEY_INVALID');
  });

  test('accepts any configured key (key rotation)', async () => {
    const res = await post(validBody(), 'second-rotated-key-0123456789');
    assert.equal(res.status, 201);
  });

  test('sends the email and records it as sent', async () => {
    const res = await post(validBody());
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.status, 'sent');
    assert.equal(body.attempts, 1);
    assert.equal(mailer.sent.length, 1);
    assert.equal(mailer.sent[0].to, 'customer@example.com');
    assert.equal(mailer.sent[0].subject, 'Xác thực địa chỉ email của bạn');
    assert.equal(repository.rows[0].reference_id, 42);
  });

  test('does not resend for the same idempotency key', async () => {
    await post(validBody());
    const res = await post(validBody());
    assert.equal(res.status, 200);
    assert.equal(mailer.sent.length, 1);
  });

  test('returns 409 when the key is reused for a different email', async () => {
    await post(validBody());
    const res = await post(validBody({ to: 'someone-else@example.com' }));
    assert.equal(res.status, 409);
  });

  test('records SMTP failures and retries them with the same key', async () => {
    mailer.failNext = true;
    const failed = await post(validBody());
    assert.equal(failed.status, 502);
    assert.equal(repository.rows[0].status, 'failed');
    assert.equal(repository.rows[0].error, 'SMTP unavailable');

    const retried = await post(validBody());
    assert.equal(retried.status, 201);
    const body = await retried.json();
    assert.equal(body.status, 'sent');
    assert.equal(body.attempts, 2);
  });

  test('sends an e-ticket with one QR image per seat and stores no token', async () => {
    const res = await post(ticketBody());
    assert.equal(res.status, 201);
    const [{ attachments, html }] = mailer.sent;
    assert.equal(attachments.length, 2);
    for (const { cid } of attachments) assert.ok(html.includes(`cid:${cid}`));
    assert.doesNotMatch(JSON.stringify(repository.rows), /qr-token/);
    assert.doesNotMatch(await res.text(), /qr-token/);
  });

  test('rejects an e-ticket without QR tokens', async () => {
    const body = ticketBody();
    const res = await post({ ...body, data: { ...body.data, tickets: [{ seat: 'A1' }] } });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].path, 'data.tickets.0.qrToken');
    assert.equal(mailer.sent.length, 0);
  });

  test('sends once for parallel requests, whether new or retried', async () => {
    const first = await Promise.all([post(ticketBody()), post(ticketBody()), post(ticketBody())]);
    assert.equal(first.filter(({ status }) => status === 201).length, 1);
    assert.equal(mailer.sent.length, 1);

    repository.rows[0].status = 'failed';
    const retries = await Promise.all([post(ticketBody()), post(ticketBody()), post(ticketBody())]);
    assert.equal(retries.filter(({ status }) => status === 201).length, 1);
    assert.equal(mailer.sent.length, 2);
    assert.equal(mailer.sent[0].dedupeId, mailer.sent[1].dedupeId);
  });

  test('answers 202 during a send and takes over after a crash', async () => {
    await post(ticketBody());
    Object.assign(repository.rows[0], { status: 'queued', sent_at: null });
    const busy = await post(ticketBody());
    assert.equal(busy.status, 202);
    assert.equal((await busy.json()).status, 'queued');
    assert.equal(mailer.sent.length, 1);

    repository.rows[0].stale = true;
    assert.equal((await post(ticketBody())).status, 201);
    assert.equal(mailer.sent.length, 2);
  });

  test('validates the envelope', async () => {
    const res = await post(validBody({ type: 'sms', to: 'not-an-email' }));
    assert.equal(res.status, 400);
    const { error } = await res.json();
    assert.deepEqual(error.details.map((d) => d.path).sort(), ['to', 'type']);
  });

  test('validates template data and stores nothing', async () => {
    const res = await post(validBody({ data: { fullName: 'A' } }));
    assert.equal(res.status, 400);
    const { error } = await res.json();
    assert.equal(error.details[0].path, 'data.verifyUrl');
    assert.equal(repository.rows.length, 0);
  });

  test('returns 400 for malformed JSON', async () => {
    const res = await post('{"type":');
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'INVALID_JSON');
  });
});
