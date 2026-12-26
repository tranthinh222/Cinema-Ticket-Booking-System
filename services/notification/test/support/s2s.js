import { generateKeyPairSync, sign } from 'node:crypto';
import { createApp } from '../../src/app.js';
import { startServer } from '../helpers.js';

export const API_KEY = 'current-notification-key-0123456789';
export const OLD_API_KEY = 'retired-notification-key-0123456789';

export const emailBody = (overrides = {}) => ({
  type: 'verify_email',
  to: 'customer@example.com',
  referenceId: 42,
  idempotencyKey: 'verify_email:user:42:security',
  data: { fullName: 'Nguyễn Văn A', verifyUrl: 'http://localhost:5173/verify-email?token=abc' },
  ...overrides,
});

/**
 * Starts the notification app with a fake email service that records what got
 * through. The server-to-server checks are the real middlewares.
 */
export async function startNotification(t, { apiKeys = [API_KEY], serviceToken } = {}) {
  const sent = [];
  const emailService = {
    async send(input) {
      sent.push(input);
      return {
        duplicate: false,
        notification: { id: sent.length, type: input.type, status: 'sent', attempts: 1, sent_at: null, created_at: null },
      };
    },
  };
  const server = await startServer(createApp({ emailService, apiKeys, serviceToken }));
  t.after(() => server.close());

  const post = ({ headers = {}, body = emailBody(), path = '/api/notifications/emails' } = {}) =>
    server.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  return { sent, post, request: server.request };
}

export async function expectRefused(response, status, code) {
  const text = await response.text();
  if (response.status !== status) {
    throw new Error(`expected ${status} ${code}, got ${response.status}: ${text}`);
  }
  const body = JSON.parse(text);
  if (body?.error?.code !== code) {
    throw new Error(`expected error code ${code}, got ${text}`);
  }
  return { body, text };
}

const b64url = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

/** A fresh Ed25519 key pair, as the api service and this service would hold it. */
export function serviceKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { privateKey, publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) };
}

/**
 * Builds a service token by hand so tests can forge every part of it. By default it
 * is a valid token from cinema-api to cinema-notification, living 60 seconds.
 * `claims` entries set to undefined are left out of the payload.
 */
export function makeToken(privateKey, { header = {}, claims = {}, now = Math.floor(Date.now() / 1000) } = {}) {
  const payload = Object.fromEntries(Object.entries({
    iss: 'cinema-api',
    aud: 'cinema-notification',
    scope: 'notifications:send',
    iat: now,
    exp: now + 60,
    ...claims,
  }).filter(([, value]) => value !== undefined));
  const signingInput = `${b64url({ alg: 'EdDSA', ...header })}.${b64url(payload)}`;
  return `${signingInput}.${sign(null, Buffer.from(signingInput), privateKey).toString('base64url')}`;
}

export const withToken = (token, apiKey = API_KEY) => ({
  ...(apiKey ? { 'x-api-key': apiKey } : {}),
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});
