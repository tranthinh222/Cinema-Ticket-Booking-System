import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import { loadAuthConfig } from '../src/config/env.js';
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from '../src/auth/tokens.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const manager = { id: 7, role: 'manager', cinema_id: 3, email: 'm@cinema.local', password_hash: 'hash' };

test('access token expires after 15 minutes and is signed with HS256', async () => {
  const now = Date.UTC(2026, 11, 11, 8, 0, 0);
  const { accessToken, expiresIn } = await signAccessToken(manager, { config, now });
  assert.equal(expiresIn, 900);
  assert.equal(ACCESS_TOKEN_TTL_SECONDS, 900);
  assert.deepEqual(decodeProtectedHeader(accessToken), { alg: 'HS256', typ: 'JWT' });
  const claims = decodeJwt(accessToken);
  assert.equal(claims.iat, now / 1000);
  assert.equal(claims.exp - claims.iat, 900);
});

test('access token carries subject, role, cinema, issuer and audience only', async () => {
  const { accessToken } = await signAccessToken(manager, { config });
  const claims = decodeJwt(accessToken);
  assert.equal(claims.sub, '7');
  assert.equal(claims.role, 'manager');
  assert.equal(claims.cinema_id, 3);
  assert.equal(claims.iss, 'cinema-api');
  assert.equal(claims.aud, 'cinema-client');
  assert.deepEqual(Object.keys(claims).sort(), ['aud', 'cinema_id', 'exp', 'iat', 'iss', 'role', 'sub']);
  assert.doesNotMatch(accessToken, /hash|cinema\.local/);
});

test('customers and admins get a null cinema claim', async () => {
  const { accessToken } = await signAccessToken({ id: 1, role: 'customer' }, { config });
  assert.equal(decodeJwt(accessToken).cinema_id, null);
});

test('signing rejects users without an integer id or a role', async () => {
  for (const user of [undefined, {}, { id: '1', role: 'admin' }, { id: 1 }]) {
    await assert.rejects(signAccessToken(user, { config }), TypeError);
  }
});
