import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerBody } from '../src/auth/schemas.js';
import { createVerificationMailer, createVerificationToken } from '../src/auth/verification.js';
import { loadNotificationConfig } from '../src/config/env.js';

const valid = { email: 'New@Example.com', password: 'Cinema@123', full_name: ' Nguyễn Văn A ', phone: '0900000002' };
const token = 'a'.repeat(43);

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
