import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { generateServiceKeyPair, verifyServiceToken } from '@cinema/shared/security';
import { createVerificationMailer } from '../src/auth/verification.js';
import { loadNotificationConfig } from '../src/config/env.js';
import { notificationHeaders } from '../src/notifications/headers.js';
import { createTicketMailer } from '../src/webhooks/ticketMailer.js';

const { privateKeyPem, publicKeyPem } = await generateServiceKeyPair();
const baseEnv = { NOTIFICATION_API_KEY: 'test-notification-key' };

function bearer(headers) {
  const match = /^Bearer (.+)$/.exec(headers.Authorization ?? '');
  assert.ok(match, 'expected an Authorization: Bearer header');
  return match[1];
}

test('without a signing key only the API key is sent', async () => {
  const config = loadNotificationConfig(baseEnv);
  assert.equal(config.serviceToken, null);
  const headers = await notificationHeaders(config);
  assert.equal(headers['X-API-Key'], 'test-notification-key');
  assert.equal(headers.Authorization, undefined);
});

test('the signing key is read from an escaped PEM and must be Ed25519', () => {
  const escaped = privateKeyPem.trim().replaceAll('\n', '\\n');
  const config = loadNotificationConfig({ ...baseEnv, SERVICE_TOKEN_PRIVATE_KEY: escaped });
  assert.equal(config.serviceToken.privateKeyPem, privateKeyPem.trim());
  assert.equal(config.serviceToken.issuer, 'cinema-api');
  assert.equal(config.serviceToken.audience, 'cinema-notification');

  const { privateKey: rsa } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  for (const value of ['not-a-key', rsa.export({ type: 'pkcs8', format: 'pem' })]) {
    assert.throws(
      () => loadNotificationConfig({ ...baseEnv, SERVICE_TOKEN_PRIVATE_KEY: value }),
      (error) => /SERVICE_TOKEN_PRIVATE_KEY must be an Ed25519 private key/.test(error.message)
        && !error.message.includes('PRIVATE KEY-----'),
    );
  }
});

test('each request carries a fresh 60-second token for the notification audience', async () => {
  const config = loadNotificationConfig({ ...baseEnv, SERVICE_TOKEN_PRIVATE_KEY: privateKeyPem });
  const token = bearer(await notificationHeaders(config));
  const { payload, protectedHeader } = await verifyServiceToken({
    token, publicKeyPem, audience: 'cinema-notification', issuer: 'cinema-api', requiredScope: 'notifications:send',
  });
  assert.equal(protectedHeader.alg, 'EdDSA');
  assert.equal(payload.exp - payload.iat, 60);

  await assert.rejects(verifyServiceToken({ token, publicKeyPem, audience: 'cinema-payment' }), /aud/);
});

test('both notification clients send the API key and the service token', async () => {
  const config = loadNotificationConfig({ ...baseEnv, SERVICE_TOKEN_PRIVATE_KEY: privateKeyPem });
  const calls = [];
  const request = async (url, options) => {
    calls.push(options.headers);
    return new Response(null, { status: 201 });
  };

  await createVerificationMailer({ config, request })({ id: 7, email: 'a@example.com', full_name: 'A' }, 'raw-token');
  await createTicketMailer({ config, request })({
    booking: { id: 1, code: 'BK1', user_id: 7, customer_name: 'A', customer_email: 'a@example.com', total_amount: 1000 },
    showtime: { movie_title: 'M', cinema_name: 'C', room_name: 'R', starts_at: '2026-12-25T12:00:00Z' },
    seats: [{ row_label: 'A', column_number: 1 }],
    requestId: 'req-1',
  });

  assert.equal(calls.length, 2);
  for (const headers of calls) {
    assert.equal(headers['X-API-Key'], 'test-notification-key');
    await verifyServiceToken({ token: bearer(headers), publicKeyPem, audience: 'cinema-notification' });
  }
  assert.equal(calls[1]['x-request-id'], 'req-1');
});

test('a refused call reports the status without leaking the key or the token', async () => {
  const config = loadNotificationConfig({ ...baseEnv, SERVICE_TOKEN_PRIVATE_KEY: privateKeyPem });
  let sent;
  const send = createVerificationMailer({
    config,
    request: async (url, options) => {
      sent = options.headers;
      return new Response('{"error":{"code":"SERVICE_TOKEN_INVALID"}}', { status: 401 });
    },
  });
  await assert.rejects(send({ id: 7, email: 'a@example.com', full_name: 'A' }, 'raw-token'), (error) => {
    assert.match(error.message, /401/);
    assert.ok(!error.message.includes(bearer(sent)));
    assert.ok(!error.message.includes('test-notification-key'));
    return true;
  });
});
