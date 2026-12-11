import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SignJWT, UnsecuredJWT } from 'jose';
import { loadAuthConfig } from '../src/config/env.js';
import { signAccessToken, verifyAccessToken } from '../src/auth/tokens.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const staff = { id: 12, role: 'staff', cinema_id: 2 };

const rejectsWith = (promise, code) => assert.rejects(promise, (error) => {
  assert.equal(error.status, 401);
  assert.equal(error.code, code);
  assert.equal(error.headers['WWW-Authenticate'], 'Bearer');
  return true;
});

// Signs arbitrary claims with the real key, to test claim validation.
function forge(claims, { alg = 'HS256', secret = config.accessSecret, iss = config.issuer, aud = config.audience } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(claims).setProtectedHeader({ alg })
    .setIssuer(iss).setAudience(aud).setIssuedAt(now).setExpirationTime(now + 60).sign(secret);
}

test('a freshly signed token verifies to the principal', async () => {
  const { accessToken } = await signAccessToken(staff, { config });
  assert.deepEqual(await verifyAccessToken(accessToken, { config }), { id: 12, role: 'staff', cinema_id: 2 });
});

test('tampered payload or signature is rejected', async () => {
  const { accessToken } = await signAccessToken(staff, { config });
  const [header, payload, signature] = accessToken.split('.');
  const promoted = Buffer.from(JSON.stringify({
    ...JSON.parse(Buffer.from(payload, 'base64url')), role: 'admin',
  })).toString('base64url');
  await rejectsWith(verifyAccessToken(`${header}.${promoted}.${signature}`, { config }), 'INVALID_TOKEN');
  const flipped = signature.slice(0, -2) + (signature.at(-2) === 'A' ? 'B' : 'A') + signature.at(-1);
  await rejectsWith(verifyAccessToken(`${header}.${payload}.${flipped}`, { config }), 'INVALID_TOKEN');
});

test('expired token is rejected with TOKEN_EXPIRED', async () => {
  const issued = Date.now() - 16 * 60 * 1000;
  const { accessToken } = await signAccessToken(staff, { config, now: issued });
  await rejectsWith(verifyAccessToken(accessToken, { config }), 'TOKEN_EXPIRED');
  // Still valid within the 15-minute window.
  assert.ok(await verifyAccessToken(accessToken, { config, now: issued + 14 * 60 * 1000 }));
});

test('alg none and other algorithms are rejected', async () => {
  const unsigned = new UnsecuredJWT({ role: 'admin', cinema_id: null }).setSubject('1')
    .setIssuer(config.issuer).setAudience(config.audience).setIssuedAt().setExpirationTime('5m').encode();
  await rejectsWith(verifyAccessToken(unsigned, { config }), 'INVALID_TOKEN');
  const hs512 = await forge({ sub: '1', role: 'admin', cinema_id: null }, { alg: 'HS512' });
  await rejectsWith(verifyAccessToken(hs512, { config }), 'INVALID_TOKEN');
});

test('wrong key, issuer or audience is rejected', async () => {
  const claims = { sub: '1', role: 'admin', cinema_id: null };
  const other = new TextEncoder().encode('another-secret-'.padEnd(40, 'y'));
  await rejectsWith(verifyAccessToken(await forge(claims, { secret: other }), { config }), 'INVALID_TOKEN');
  await rejectsWith(verifyAccessToken(await forge(claims, { iss: 'evil' }), { config }), 'INVALID_TOKEN');
  await rejectsWith(verifyAccessToken(await forge(claims, { aud: 'payment' }), { config }), 'INVALID_TOKEN');
});

test('malformed claims are rejected even when correctly signed', async () => {
  for (const claims of [
    { role: 'admin', cinema_id: null },
    { sub: 'abc', role: 'admin', cinema_id: null },
    { sub: '0', role: 'admin', cinema_id: null },
    { sub: '1', role: 'root', cinema_id: null },
    { sub: '1', role: 'staff', cinema_id: '2' },
    { sub: '1', role: 'staff' },
  ]) {
    await rejectsWith(verifyAccessToken(await forge(claims), { config }), 'INVALID_TOKEN');
  }
});

test('non-token input is rejected', async () => {
  for (const token of [undefined, '', 'not-a-jwt', 'a.b.c']) {
    await rejectsWith(verifyAccessToken(token, { config }), 'INVALID_TOKEN');
  }
});
