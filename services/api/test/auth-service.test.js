import assert from 'node:assert/strict';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { loadAuthConfig } from '../src/config/env.js';
import { loginResponseSchema } from '../src/auth/schemas.js';
import { createAuthService } from '../src/auth/service.js';
import { verifyAccessToken } from '../src/auth/tokens.js';

const config = loadAuthConfig({ JWT_ACCESS_SECRET: 'test-secret-'.padEnd(40, 'x') });
const passwordHash = await bcrypt.hash('Cinema@123', 4);
const verified = new Date('2026-12-04T00:00:00Z');

function userRow(overrides = {}) {
  return {
    id: 2, email: 'manager.saomai@cinema.local', password_hash: passwordHash, full_name: 'Quản lý rạp mẫu',
    phone: null, role: 'manager', cinema_id: 1, email_verified_at: verified,
    failed_login_count: 0, locked_until: null, disabled_at: null, ...overrides,
  };
}

function serviceWith(user) {
  const store = { findUserByEmail: async (email) => (user && email === user.email ? user : undefined) };
  return createAuthService({ store, tokenOptions: { config } });
}

const rejectsWith = (promise, status, code) => assert.rejects(promise, (error) => {
  assert.equal(error.status, status);
  assert.equal(error.code, code);
  return true;
});

test('valid credentials return a bearer token and the public user', async () => {
  const result = await serviceWith(userRow()).login({ email: 'manager.saomai@cinema.local', password: 'Cinema@123' });
  assert.ok(loginResponseSchema.safeParse(result).success);
  assert.equal(result.token_type, 'Bearer');
  assert.equal(result.expires_in, 900);
  assert.deepEqual(result.user, {
    id: 2, email: 'manager.saomai@cinema.local', full_name: 'Quản lý rạp mẫu', phone: null,
    role: 'manager', cinema_id: 1, email_verified: true,
  });
  assert.deepEqual(await verifyAccessToken(result.access_token, { config }), { id: 2, role: 'manager', cinema_id: 1 });
  assert.doesNotMatch(JSON.stringify(result), /password_hash|\$2[aby]\$/);
});

test('wrong password and unknown email get the same 401', async () => {
  const service = serviceWith(userRow());
  const wrong = service.login({ email: 'manager.saomai@cinema.local', password: 'wrong' });
  const unknown = service.login({ email: 'nobody@cinema.local', password: 'Cinema@123' });
  for (const attempt of [wrong, unknown]) {
    await assert.rejects(attempt, (error) => {
      assert.equal(error.status, 401);
      assert.equal(error.code, 'INVALID_CREDENTIALS');
      assert.equal(error.message, 'Invalid email or password');
      return true;
    });
  }
});

test('disabled accounts cannot sign in', async () => {
  const service = serviceWith(userRow({ disabled_at: new Date() }));
  await rejectsWith(service.login({ email: 'manager.saomai@cinema.local', password: 'Cinema@123' }), 403, 'ACCOUNT_DISABLED');
});

test('unverified emails cannot sign in', async () => {
  const service = serviceWith(userRow({ role: 'customer', cinema_id: null, email_verified_at: null }));
  await rejectsWith(service.login({ email: 'manager.saomai@cinema.local', password: 'Cinema@123' }), 403, 'EMAIL_NOT_VERIFIED');
});

test('account state is hidden behind a wrong password', async () => {
  const service = serviceWith(userRow({ disabled_at: new Date(), email_verified_at: null }));
  await rejectsWith(service.login({ email: 'manager.saomai@cinema.local', password: 'nope' }), 401, 'INVALID_CREDENTIALS');
});
