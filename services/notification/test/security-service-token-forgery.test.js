import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { expectRefused, makeToken, serviceKeyPair, startNotification, withToken } from './support/s2s.js';

// Spec 3.1: service tokens live at most 60 seconds and must be signed with the
// api service's Ed25519 key. Expired, long-lived or forged tokens get 401.

const api = serviceKeyPair();
const attacker = serviceKeyPair();
const T = 1_798_000_000;
const settings = (nowSeconds = T) => ({
  publicKeys: [api.publicKeyPem],
  audience: 'cinema-notification',
  issuers: ['cinema-api'],
  now: () => nowSeconds,
});
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const parts = (token) => token.split('.');

async function refusedAt(t, nowSeconds, token) {
  const app = await startNotification(t, { serviceToken: settings(nowSeconds) });
  await expectRefused(await app.post({ headers: withToken(token) }), 401, 'SERVICE_TOKEN_INVALID');
  assert.equal(app.sent.length, 0);
}

test('a token is accepted during its 60 seconds and refused from then on', async (t) => {
  const token = makeToken(api.privateKey, { now: T });
  for (const age of [0, 30, 59]) {
    const app = await startNotification(t, { serviceToken: settings(T + age) });
    assert.equal((await app.post({ headers: withToken(token) })).status, 201, `age ${age}s`);
  }
  for (const age of [60, 61, 3600]) await refusedAt(t, T + age, token);
});

test('tokens that live longer than 60 seconds are refused even while unexpired', async (t) => {
  for (const ttl of [61, 300, 86_400]) {
    await refusedAt(t, T, makeToken(api.privateKey, { now: T, claims: { exp: T + ttl } }));
  }
});

test('tokens without exp or iat, or with non-numeric times, are refused', async (t) => {
  const cases = [
    { exp: undefined },
    { iat: undefined },
    { exp: String(T + 60) },
    { iat: T + 0.5, exp: T + 60 },
  ];
  for (const claims of cases) await refusedAt(t, T, makeToken(api.privateKey, { now: T, claims }));
});

test('a token issued in the future is refused, apart from a few seconds of clock skew', async (t) => {
  await refusedAt(t, T, makeToken(api.privateKey, { now: T + 3600 }));
  await refusedAt(t, T, makeToken(api.privateKey, { now: T + 30 }));

  const app = await startNotification(t, { serviceToken: settings(T) });
  const skewed = makeToken(api.privateKey, { now: T + 3 });
  assert.equal((await app.post({ headers: withToken(skewed) })).status, 201);
});

test('unsigned and HMAC tokens are refused (alg none, key confusion)', async (t) => {
  const payload = b64url({ iss: 'cinema-api', aud: 'cinema-notification', scope: 'notifications:send', iat: T, exp: T + 60 });
  const none = `${b64url({ alg: 'none' })}.${payload}.`;
  const noneWithSig = `${b64url({ alg: 'none' })}.${payload}.${parts(makeToken(api.privateKey, { now: T }))[2]}`;
  // Classic confusion: sign with HS256 using the public key the server trusts as the secret.
  const hsInput = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${payload}`;
  const hs256 = `${hsInput}.${createHmac('sha256', api.publicKeyPem).update(hsInput).digest('base64url')}`;

  for (const token of [none, noneWithSig, hs256]) await refusedAt(t, T, token);
});

test('tampered, re-signed and malformed tokens are refused', async (t) => {
  const valid = makeToken(api.privateKey, { now: T });
  const [header, , signature] = parts(valid);
  const tampered = `${header}.${b64url({ iss: 'cinema-api', aud: 'cinema-notification', scope: 'notifications:send admin', iat: T, exp: T + 60 })}.${signature}`;
  const otherSignature = parts(makeToken(api.privateKey, { now: T, claims: { referenceId: 1 } }))[2];
  const swapped = `${parts(valid).slice(0, 2).join('.')}.${otherSignature}`;
  // The attacker signs with its own key and embeds that key in the header.
  const embeddedJwk = makeToken(attacker.privateKey, {
    now: T,
    header: { jwk: attacker.privateKey.export({ format: 'jwk' }) },
  });
  const malformed = [`${header}.${parts(valid)[1]}`, `${valid}.extra`, 'not-a-token', `${valid}..`];

  for (const token of [tampered, swapped, embeddedJwk, makeToken(attacker.privateKey, { now: T })]) {
    await refusedAt(t, T, token);
  }
  const app = await startNotification(t, { serviceToken: settings(T) });
  for (const token of malformed) {
    await expectRefused(await app.post({ headers: withToken(token) }), 401, 'SERVICE_TOKEN_INVALID');
  }
  await expectRefused(
    await app.post({ headers: { 'x-api-key': withToken(null)['x-api-key'], authorization: `Basic ${valid}` } }),
    401,
    'SERVICE_TOKEN_INVALID',
  );
  assert.equal(app.sent.length, 0);
});
