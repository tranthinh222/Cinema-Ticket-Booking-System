import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginBody, publicUserSchema, registerBody } from '../src/auth/schemas.js';
import { passwordChangeBody } from '../src/users/schemas.js';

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

test('a new password uses keyboard characters only, while sign-in accepts any password', () => {
  const account = { email: 'a@b.vn', full_name: 'A' };
  for (const password of ['mậtkhẩu123', 'Cinema🎬123', 'tab\there12']) {
    assert.equal(registerBody.safeParse({ ...account, password }).success, false, password);
    assert.equal(passwordChangeBody.safeParse({ current_password: 'Cinema@123', new_password: password }).success, false, password);
    assert.equal(loginBody.safeParse({ email: 'a@b.vn', password }).success, true, password);
  }
  assert.equal(registerBody.safeParse({ ...account, password: 'Cinema@123 !' }).success, true);
});
