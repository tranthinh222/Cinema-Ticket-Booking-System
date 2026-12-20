import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { createAuthModule } from '../src/auth/router.js';
import { registerBody } from '../src/auth/schemas.js';
import { createVerificationMailer, createVerificationToken, hashToken } from '../src/auth/verification.js';
import { loadNotificationConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const valid = { email: 'New@Example.com', password: 'Cinema@123', full_name: ' Nguyễn Văn A ', phone: '0900000002' };
const token = 'a'.repeat(43);

async function serve(t, { store, sendVerificationEmail = async () => {} }) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthModule(null, { store, sendVerificationEmail }).router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

const createCustomer = async ({ email, fullName, phone, passwordHash }) => ({
  id: 7, email, full_name: fullName, phone, password_hash: passwordHash, role: 'customer', cinema_id: null, email_verified_at: null,
});

test('register schema normalizes input and rejects bad or privileged fields', () => {
  const parsed = registerBody.parse(valid);
  assert.equal(parsed.email, 'new@example.com');
  assert.equal(parsed.full_name, 'Nguyễn Văn A');
  assert.ok(registerBody.safeParse({ ...valid, phone: undefined }).success);
  for (const change of [{ email: 'bad' }, { password: '1234567' }, { password: 'x'.repeat(73) }, { full_name: '  ' },
    { phone: '123' }, { role: 'admin' }, { cinema_id: 1 }]) {
    assert.equal(registerBody.safeParse({ ...valid, ...change }).success, false, JSON.stringify(change));
  }
});

test('register creates the account, emails the raw token and stores only its hash', async (t) => {
  let storedHash;
  let sent;
  const request = await serve(t, {
    store: { createCustomer: (input, tokenHash) => { storedHash = tokenHash; return createCustomer(input); } },
    sendVerificationEmail: async (user, raw) => { sent = { user, raw }; },
  });
  const response = await request('/register', valid);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.deepEqual(body, {
    user: { id: 7, email: 'new@example.com', full_name: 'Nguyễn Văn A', phone: '0900000002', role: 'customer', cinema_id: null, email_verified: false },
    verification_email_sent: true,
  });
  assert.equal(storedHash, hashToken(sent.raw));
  assert.notEqual(storedHash, sent.raw);
});

test('register answers 409 for a taken email and sends nothing', async (t) => {
  let sends = 0;
  const request = await serve(t, { store: { createCustomer: async () => undefined }, sendVerificationEmail: async () => { sends += 1; } });
  const response = await request('/register', valid);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'EMAIL_TAKEN');
  assert.equal(sends, 0);
});

test('register keeps the account when the email cannot be sent', async (t) => {
  t.mock.method(console, 'error', () => {});
  const request = await serve(t, { store: { createCustomer }, sendVerificationEmail: async () => { throw new Error('down'); } });
  const response = await request('/register', valid);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).verification_email_sent, false);
});

test('verify-email looks the token up by hash and refuses bad tokens', async (t) => {
  const request = await serve(t, { store: { verifyEmail: async (hash) => hash === hashToken(token) } });
  assert.equal((await request('/verify-email', { token })).status, 200);
  const unknown = await request('/verify-email', { token: 'b'.repeat(43) });
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).code, 'INVALID_VERIFICATION_TOKEN');
  const malformed = await request('/verify-email', { token: "' OR 1=1 --" });
  assert.equal((await malformed.json()).code, 'VALIDATION_ERROR');
});

test('resend-verification gives the same answer for known and unknown emails', async (t) => {
  const sent = [];
  const request = await serve(t, {
    store: { renewVerificationToken: async (email) => (email === 'known@example.com' ? { id: 7, email } : undefined) },
    sendVerificationEmail: async (user) => { sent.push(user.email); },
  });
  const known = await request('/resend-verification', { email: 'known@example.com' });
  const unknown = await request('/resend-verification', { email: 'unknown@example.com' });
  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);
  assert.deepEqual(await known.json(), await unknown.json());
  assert.deepEqual(sent, ['known@example.com']);
});

test('verification tokens are random and URL-safe', () => {
  const first = createVerificationToken();
  assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.token, createVerificationToken().token);
});

test('the mailer calls the notification service and reports failures without secrets', async () => {
  const config = loadNotificationConfig({ NOTIFICATION_API_KEY: 'test-notification-key', CLIENT_ORIGIN: 'https://cinema.example/' });
  const calls = [];
  const user = { id: 7, email: 'a@example.com', full_name: 'A' };
  const send = createVerificationMailer({ config, request: async (...args) => { calls.push(args); return new Response(null, { status: 201 }); } });
  await send(user, token);
  const [url, options] = calls[0];
  assert.equal(url, 'http://localhost:3002/api/notifications/emails');
  assert.equal(options.headers['X-API-Key'], 'test-notification-key');
  assert.ok(options.signal instanceof AbortSignal);
  const body = JSON.parse(options.body);
  assert.equal(body.type, 'verify_email');
  assert.equal(body.data.verifyUrl, `https://cinema.example/verify-email?token=${token}`);
  assert.doesNotMatch(body.idempotencyKey, new RegExp(token));

  const failing = createVerificationMailer({ config, request: async () => new Response('x', { status: 502 }) });
  await assert.rejects(failing(user, token), (error) => /502/.test(error.message) && !error.message.includes(token));
});

test('notification settings are validated', () => {
  assert.throws(() => loadNotificationConfig({}), /NOTIFICATION_API_KEY is required/);
  assert.throws(() => loadNotificationConfig({ NOTIFICATION_API_KEY: 'short' }), /at least 16/);
  assert.throws(() => loadNotificationConfig({ NOTIFICATION_API_KEY: 'test-notification-key', CLIENT_ORIGIN: 'javascript:1' }), /CLIENT_ORIGIN/);
});
