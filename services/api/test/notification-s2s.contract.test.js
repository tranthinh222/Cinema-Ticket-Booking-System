import assert from 'node:assert/strict';
import test from 'node:test';
import { generateServiceKeyPair } from '@cinema/shared/security';
import { createVerificationMailer } from '../src/auth/verification.js';
import { loadNotificationConfig } from '../src/config/env.js';
import { createTicketMailer } from '../src/webhooks/ticketMailer.js';
// Contract test: the real notification app checks what the real api clients send.
import { createApp as createNotificationApp } from '../../notification/src/app.js';

const API_KEY = 'contract-notification-key-0123456789';
const production = await generateServiceKeyPair();
const staging = await generateServiceKeyPair();
const user = { id: 7, email: 'customer@example.com', full_name: 'Nguyễn Văn A' };

async function startNotification(t) {
  const sent = [];
  const emailService = {
    async send(input) {
      sent.push(input);
      return { duplicate: false, notification: { id: sent.length, type: input.type, status: 'sent', attempts: 1 } };
    },
  };
  const app = createNotificationApp({
    emailService,
    apiKeys: [API_KEY],
    serviceToken: { publicKeys: [production.publicKeyPem], audience: 'cinema-notification', issuers: ['cinema-api'] },
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { sent, url: `http://127.0.0.1:${server.address().port}` };
}

const apiConfig = (url, env = {}) => loadNotificationConfig({
  NOTIFICATION_SERVICE_URL: url,
  NOTIFICATION_API_KEY: API_KEY,
  SERVICE_TOKEN_PRIVATE_KEY: production.privateKeyPem,
  ...env,
});

test('a correctly configured api gets verification emails and e-tickets through', async (t) => {
  const notification = await startNotification(t);
  const config = apiConfig(notification.url);

  await createVerificationMailer({ config })(user, 'raw-verification-token');
  await createTicketMailer({ config })({
    booking: { id: 12, code: 'BK123456', user_id: 7, customer_name: 'A', customer_email: user.email, total_amount: 90000 },
    showtime: { movie_title: 'Phim mẫu', cinema_name: 'Rạp mẫu Sao Mai', room_name: 'Phòng 01', starts_at: '2026-12-27T12:00:00Z' },
    seats: [{ row_label: 'A', column_number: 1 }],
    tickets: [{ row_label: 'A', column_number: 1, qr_token: 'qr-token-a1-contract' }],
  });

  assert.deepEqual(notification.sent.map(({ type }) => type), ['verify_email', 'e_ticket']);
});

test('misconfigured callers are refused with 401 and nothing is sent', async (t) => {
  const notification = await startNotification(t);
  const misconfigured = {
    'token for another audience': { NOTIFICATION_SERVICE_TOKEN_AUDIENCE: 'cinema-payment' },
    'another issuer': { SERVICE_TOKEN_ISSUER: 'cinema-payment' },
    'the staging signing key': { SERVICE_TOKEN_PRIVATE_KEY: staging.privateKeyPem },
    'no signing key at all': { SERVICE_TOKEN_PRIVATE_KEY: undefined },
    'a wrong API key': { NOTIFICATION_API_KEY: 'wrong-notification-key-0123456789' },
  };

  for (const [label, env] of Object.entries(misconfigured)) {
    const send = createVerificationMailer({ config: apiConfig(notification.url, env) });
    await assert.rejects(send(user, 'raw-verification-token'), /Notification service answered 401/, label);
  }
  assert.equal(notification.sent.length, 0);
});
