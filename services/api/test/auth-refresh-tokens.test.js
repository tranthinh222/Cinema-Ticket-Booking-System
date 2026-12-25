import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRefreshToken, isRefreshToken, newFamilyId, refreshCookieOptions } from '../src/auth/refreshTokens.js';
import { hashToken } from '../src/auth/verification.js';

test('refresh tokens are random, URL-safe and stored as hashes', () => {
  const first = createRefreshToken();
  assert.ok(isRefreshToken(first.token));
  assert.equal(first.tokenHash, hashToken(first.token));
  assert.notEqual(first.token, createRefreshToken().token);
  assert.notEqual(newFamilyId(), newFamilyId());
});

test('only well-formed values are treated as refresh tokens', () => {
  for (const value of [undefined, '', 'short', "' OR 1=1 --".padEnd(43, 'x'), 'a'.repeat(44)]) {
    assert.equal(isRefreshToken(value), false, String(value));
  }
});

test('the refresh cookie is HttpOnly, Secure, SameSite=Strict and limited to /api/auth', () => {
  assert.deepEqual(refreshCookieOptions, { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/auth' });
  assert.ok(Object.isFrozen(refreshCookieOptions));
});
