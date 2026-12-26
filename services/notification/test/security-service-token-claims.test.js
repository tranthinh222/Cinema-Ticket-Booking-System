import assert from 'node:assert/strict';
import test from 'node:test';
import { signServiceToken } from '@cinema/shared/security';
import { expectRefused, makeToken, serviceKeyPair, startNotification, withToken } from './support/s2s.js';

// Spec 3.1: service tokens are signed with Ed25519 and carry aud, scope and a
// 60-second lifetime. "Token dịch vụ sai aud → 401."

const api = serviceKeyPair();
const serviceToken = { publicKeys: [api.publicKeyPem], audience: 'cinema-notification', issuers: ['cinema-api'] };

test('a token made by the shared helper of the api service is accepted', async (t) => {
  const app = await startNotification(t, { serviceToken });
  const token = await signServiceToken({
    privateKeyPem: api.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    issuer: 'cinema-api',
    audience: 'cinema-notification',
    scope: 'notifications:send',
  });
  assert.equal((await app.post({ headers: withToken(token) })).status, 201);
  assert.equal(app.sent.length, 1);
});

test('the API key and the service token are both required', async (t) => {
  const app = await startNotification(t, { serviceToken });
  const token = makeToken(api.privateKey);
  await expectRefused(await app.post({ headers: withToken(null) }), 401, 'SERVICE_TOKEN_MISSING');
  await expectRefused(await app.post({ headers: withToken(token, null) }), 401, 'API_KEY_MISSING');
  await expectRefused(await app.post({ headers: withToken(token, 'wrong-key') }), 401, 'API_KEY_INVALID');
  assert.equal(app.sent.length, 0);
});

test('a token for another audience is refused with 401', async (t) => {
  const app = await startNotification(t, { serviceToken });
  const audiences = [
    'cinema-payment',
    'cinema-client',
    'Cinema-Notification',
    ['cinema-payment', 'cinema-client'],
    undefined,
  ];

  for (const aud of audiences) {
    const response = await app.post({ headers: withToken(makeToken(api.privateKey, { claims: { aud } })) });
    const { body } = await expectRefused(response, 401, 'SERVICE_TOKEN_INVALID');
    assert.equal(body.error.message, 'Invalid service token', `aud ${JSON.stringify(aud)}`);
    assert.match(response.headers.get('www-authenticate'), /^Bearer /);
  }
  assert.equal(app.sent.length, 0);

  // A token naming several audiences works as long as this service is one of them.
  const shared = makeToken(api.privateKey, { claims: { aud: ['cinema-payment', 'cinema-notification'] } });
  assert.equal((await app.post({ headers: withToken(shared) })).status, 201);
});

test('a token from an issuer that is not allowed is refused', async (t) => {
  const app = await startNotification(t, { serviceToken });
  for (const iss of ['cinema-payment', 'cinema-client', '', undefined]) {
    const token = makeToken(api.privateKey, { claims: { iss } });
    await expectRefused(await app.post({ headers: withToken(token) }), 401, 'SERVICE_TOKEN_INVALID');
  }
  assert.equal(app.sent.length, 0);
});

test('a token without the notifications:send scope is refused with 403', async (t) => {
  const app = await startNotification(t, { serviceToken });
  for (const scope of [undefined, '', 'payments:create', 'notifications:read', 'notifications:send-all', ['notifications:send']]) {
    const token = makeToken(api.privateKey, { claims: { scope } });
    await expectRefused(await app.post({ headers: withToken(token) }), 403, 'SERVICE_TOKEN_SCOPE');
  }
  assert.equal(app.sent.length, 0);

  const wider = makeToken(api.privateKey, { claims: { scope: 'payments:create notifications:send' } });
  assert.equal((await app.post({ headers: withToken(wider) })).status, 201);
});

test('each environment has its own key: a token signed for another one is refused', async (t) => {
  const staging = serviceKeyPair();
  const app = await startNotification(t, { serviceToken });
  const token = makeToken(staging.privateKey);
  await expectRefused(await app.post({ headers: withToken(token) }), 401, 'SERVICE_TOKEN_INVALID');
  assert.equal(app.sent.length, 0);
});

test('the old and the new signing key both work while a key is being rotated', async (t) => {
  const next = serviceKeyPair();
  const rotating = await startNotification(t, {
    serviceToken: { ...serviceToken, publicKeys: [api.publicKeyPem, next.publicKeyPem] },
  });
  assert.equal((await rotating.post({ headers: withToken(makeToken(api.privateKey)) })).status, 201);
  assert.equal((await rotating.post({ headers: withToken(makeToken(next.privateKey)) })).status, 201);

  const rotated = await startNotification(t, { serviceToken: { ...serviceToken, publicKeys: [next.publicKeyPem] } });
  await expectRefused(await rotated.post({ headers: withToken(makeToken(api.privateKey)) }), 401, 'SERVICE_TOKEN_INVALID');
});
