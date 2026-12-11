import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginBody, publicUserSchema } from '../src/auth/schemas.js';

test('login body normalizes the email', () => {
  const parsed = loginBody.parse({ email: '  Admin@Cinema.LOCAL ', password: 'Cinema@123' });
  assert.deepEqual(parsed, { email: 'admin@cinema.local', password: 'Cinema@123' });
});

test('login body keeps the password exactly as typed', () => {
  assert.equal(loginBody.parse({ email: 'a@b.vn', password: '  spaced  ' }).password, '  spaced  ');
});

test('login body rejects invalid emails', () => {
  for (const email of [undefined, '', 'admin', 'admin@', `${'a'.repeat(250)}@b.vn`, 42, "' OR 1=1 --"]) {
    assert.equal(loginBody.safeParse({ email, password: 'x' }).success, false, String(email));
  }
});

test('login body rejects empty, non-string and over-long passwords', () => {
  for (const password of [undefined, '', 123, null, 'a'.repeat(73), 'ă'.repeat(37)]) {
    assert.equal(loginBody.safeParse({ email: 'a@b.vn', password }).success, false);
  }
  assert.equal(loginBody.safeParse({ email: 'a@b.vn', password: 'a'.repeat(72) }).success, true);
});

test('login body rejects unknown fields', () => {
  assert.equal(loginBody.safeParse({ email: 'a@b.vn', password: 'x', role: 'admin' }).success, false);
});

test('public user schema has no secret fields', () => {
  const keys = Object.keys(publicUserSchema.shape);
  for (const secret of ['password_hash', 'failed_login_count', 'locked_until', 'disabled_at']) {
    assert.ok(!keys.includes(secret), secret);
  }
});
