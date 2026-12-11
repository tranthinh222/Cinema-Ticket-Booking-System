import assert from 'node:assert/strict';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { loadAuthConfig } from '../src/config/env.js';
import { loginResponseSchema } from '../src/auth/schemas.js';
import { createAuthService } from '../src/auth/service.js';
import { LOCK_MINUTES, MAX_FAILED_LOGINS } from '../src/auth/store.js';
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

// In-memory stand-in for the users table, with the same lock rules as the SQL.
function fakeStore(user, calls = []) {
  return {
    findUserByEmail: async (email) => (user && email === user.email ? { ...user } : undefined),
    async recordFailedLogin(id) {
      calls.push(['fail', id]);
      user.failed_login_count += 1;
      if (user.failed_login_count >= MAX_FAILED_LOGINS) {
        user.failed_login_count = 0;
        user.locked_until = new Date(Date.now() + LOCK_MINUTES * 60_000);
      }
      return user.locked_until;
    },
    async resetFailedLogins(id) {
      calls.push(['reset', id]);
      user.failed_login_count = 0;
      user.locked_until = null;
    },
  };
}

function serviceWith(user, options = {}) {
  return createAuthService({ store: fakeStore(user, options.calls), tokenOptions: { config }, ...options });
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

test('five wrong passwords lock the account for 15 minutes', async () => {
  const user = userRow();
  const service = serviceWith(user);
  const attempt = (password = 'wrong') => service.login({ email: user.email, password });
  for (let i = 1; i < MAX_FAILED_LOGINS; i += 1) {
    await rejectsWith(attempt(), 401, 'INVALID_CREDENTIALS');
  }
  await assert.rejects(attempt(), (error) => {
    assert.equal(error.status, 423);
    assert.equal(error.code, 'ACCOUNT_LOCKED');
    const retryAfter = Number(error.headers['Retry-After']);
    assert.ok(retryAfter > 14 * 60 && retryAfter <= 15 * 60, String(retryAfter));
    return true;
  });
  // Even the right password is refused while locked.
  await rejectsWith(attempt('Cinema@123'), 423, 'ACCOUNT_LOCKED');
});

test('the lock expires and a successful sign-in resets the counter', async () => {
  const calls = [];
  const user = userRow({ failed_login_count: 3, locked_until: new Date('2026-12-11T08:00:00Z') });
  const service = serviceWith(user, { calls, clock: () => Date.parse('2026-12-11T08:00:01Z') });
  await service.login({ email: user.email, password: 'Cinema@123' });
  assert.deepEqual(calls, [['reset', 2]]);
  assert.equal(user.failed_login_count, 0);
  assert.equal(user.locked_until, null);
});

test('unknown emails do not touch any counter', async () => {
  const calls = [];
  const service = serviceWith(userRow(), { calls });
  await rejectsWith(service.login({ email: 'nobody@cinema.local', password: 'x' }), 401, 'INVALID_CREDENTIALS');
  assert.deepEqual(calls, []);
});

test('a wrong password after an expired lock is a plain 401', async () => {
  const user = userRow({ locked_until: new Date(Date.now() - 60_000) });
  await rejectsWith(serviceWith(user).login({ email: user.email, password: 'wrong' }), 401, 'INVALID_CREDENTIALS');
  assert.equal(user.failed_login_count, 1);
});
