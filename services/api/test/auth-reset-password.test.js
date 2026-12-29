import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import express from 'express';
import { createAuthModule } from '../src/auth/router.js';
import { resetPasswordBody } from '../src/auth/schemas.js';
import { createPasswordResetMailer, hashToken, PASSWORD_RESET_TTL_MINUTES } from '../src/auth/verification.js';
import { loadNotificationConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

const token = 'b'.repeat(43);

async function serve(t, { store, sendPasswordResetEmail = async () => {} }) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthModule(null, { store, sendPasswordResetEmail }).router);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

test('forgot-password gives the same answer for known and unknown emails', async (t) => {
  const sent = [];
  const tokens = [];
  const request = await serve(t, {
    store: {
      renewPasswordResetToken: async (email, tokenHash) => {
        tokens.push(tokenHash);
        return email === 'known@example.com' ? { id: 7, email, full_name: 'A' } : undefined;
      },
    },
    sendPasswordResetEmail: async (user, raw) => { sent.push([user.email, hashToken(raw)]); },
  });
  const known = await request('/forgot-password', { email: ' Known@Example.com ' });
  const unknown = await request('/forgot-password', { email: 'unknown@example.com' });
  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);
  assert.equal(known.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await known.json(), await unknown.json());
  // The email carries the raw token; only its hash reached the store.
  assert.deepEqual(sent, [['known@example.com', tokens[0]]]);

  assert.equal((await request('/forgot-password', { email: 'not-an-email' })).status, 400);
  assert.equal((await request('/forgot-password', { email: 'known@example.com', role: 'admin' })).status, 400);
});

test('a mail failure during forgot-password is not reported to the caller', async (t) => {
  const request = await serve(t, {
    store: { renewPasswordResetToken: async (email) => ({ id: 7, email, full_name: 'A' }) },
    sendPasswordResetEmail: async () => { throw new Error('notification down'); },
  });
  const response = await request('/forgot-password', { email: 'known@example.com' });
  assert.equal(response.status, 202);
});

test('reset-password hashes the new password and refuses bad tokens', async (t) => {
  const calls = [];
  const request = await serve(t, {
    store: {
      resetPassword: async (tokenHash, passwordHash) => {
        calls.push({ tokenHash, passwordHash });
        return tokenHash === hashToken(token);
      },
    },
  });
  const ok = await request('/reset-password', { token, password: 'NewPass@123' });
  assert.equal(ok.status, 200);
  assert.match((await ok.json()).message, /Password updated/);
  assert.equal(calls[0].tokenHash, hashToken(token));
  assert.notEqual(calls[0].passwordHash, 'NewPass@123');
  assert.ok(await bcrypt.compare('NewPass@123', calls[0].passwordHash));

  const unknown = await request('/reset-password', { token: 'c'.repeat(43), password: 'NewPass@123' });
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).code, 'INVALID_RESET_TOKEN');

  for (const body of [
    { token, password: 'short' },
    { token, password: 'Mật khẩu mới 123' },
    { token: 'too-short', password: 'NewPass@123' },
    { token, password: 'NewPass@123', email: 'x@example.com' },
    { password: 'NewPass@123' },
  ]) {
    const response = await request('/reset-password', body);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal((await response.json()).code, 'VALIDATION_ERROR');
  }
  assert.equal(calls.length, 2, 'invalid bodies never reach the store');
  assert.equal(resetPasswordBody.safeParse({ token, password: 'NewPass@123' }).success, true);
});

test('the reset mailer calls the notification service and reports failures without secrets', async () => {
  const config = loadNotificationConfig({ NOTIFICATION_API_KEY: 'test-notification-key', CLIENT_ORIGIN: 'https://cinema.example/' });
  const calls = [];
  const user = { id: 7, email: 'a@example.com', full_name: 'A' };
  const send = createPasswordResetMailer({ config, request: async (...args) => { calls.push(args); return new Response(null, { status: 201 }); } });
  await send(user, token);
  const [url, options] = calls[0];
  assert.equal(url, 'http://localhost:3002/api/notifications/emails');
  assert.ok(options.signal instanceof AbortSignal);
  const body = JSON.parse(options.body);
  assert.equal(body.type, 'reset_password');
  assert.equal(body.to, 'a@example.com');
  assert.deepEqual(body.data, {
    fullName: 'A', resetUrl: `https://cinema.example/reset-password?token=${token}`, expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
  });
  assert.doesNotMatch(body.idempotencyKey, new RegExp(token));

  const failing = createPasswordResetMailer({ config, request: async () => new Response('x', { status: 502 }) });
  await assert.rejects(failing(user, token), (error) => /502/.test(error.message) && !error.message.includes(token));
});
