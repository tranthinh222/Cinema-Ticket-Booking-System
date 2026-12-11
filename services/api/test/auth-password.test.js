import assert from 'node:assert/strict';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { BCRYPT_ROUNDS, hashPassword, verifyPassword } from '../src/auth/password.js';

test('hashPassword produces a salted bcrypt hash', async () => {
  const first = await hashPassword('Cinema@123');
  const second = await hashPassword('Cinema@123');
  assert.match(first, /^\$2[aby]\$12\$/);
  assert.equal(bcrypt.getRounds(first), BCRYPT_ROUNDS);
  assert.notEqual(first, second);
  assert.doesNotMatch(first, /Cinema@123/);
});

test('hashPassword rejects empty or non-string passwords', () => {
  for (const password of ['', undefined, null, 123]) {
    assert.throws(() => hashPassword(password), TypeError);
  }
});

test('verifyPassword accepts the right password only', async () => {
  const hash = await bcrypt.hash('Cinema@123', 4);
  assert.equal(await verifyPassword('Cinema@123', hash), true);
  assert.equal(await verifyPassword('cinema@123', hash), false);
  assert.equal(await verifyPassword('', hash), false);
  assert.equal(await verifyPassword(undefined, hash), false);
});

test('verifyPassword accepts hashes made by the seed (10 rounds)', async () => {
  const seeded = await bcrypt.hash('Cinema@123', 10);
  assert.equal(await verifyPassword('Cinema@123', seeded), true);
});

test('verifyPassword still runs bcrypt when the account is missing', async () => {
  const started = performance.now();
  assert.equal(await verifyPassword('Cinema@123', null), false);
  assert.equal(await verifyPassword('Cinema@123', undefined), false);
  // A real comparison with cost 12 takes well over a millisecond.
  assert.ok(performance.now() - started > 5);
});
