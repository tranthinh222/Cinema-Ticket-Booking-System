// Integration tests for sign-up and email verification: the real app, over HTTP, on PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expectError, skip, startAuthApi } from './support/auth-api.js';

const account = { email: 'lan.anh@example.com', password: 'Cinema@123', full_name: 'Lan Anh' };

// Resend emails are sent in the background, after the 202.
async function emailCount(api, expected) {
  for (let attempt = 0; attempt < 50 && api.emails.length < expected; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  return api.emails.length;
}

test('a new customer registers, verifies the email and signs in', { skip }, async (t) => {
  const api = await startAuthApi(t);
  const created = await api.request('POST', '/api/auth/register', { body: { ...account, email: ' Lan.Anh@Example.com ' } });
  assert.equal(created.status, 201);
  assert.equal(created.body.user.email, account.email, 'the email is trimmed and lower-cased');
  assert.equal(created.body.user.role, 'customer');
  assert.equal(created.body.user.email_verified, false);
  assert.equal(created.body.verification_email_sent, true);
  assert.equal(created.cookie, undefined, 'no session before verification');

  expectError(await api.request('POST', '/api/auth/login', { body: { email: account.email, password: account.password } }), 403, 'EMAIL_NOT_VERIFIED');

  assert.equal(api.emails.length, 1);
  assert.equal(api.emails[0].to, account.email);
  const verified = await api.request('POST', '/api/auth/verify-email', { body: { token: api.emails[0].token } });
  assert.equal(verified.status, 200);
  const stored = await api.db('user_tokens').where({ user_id: created.body.user.id }).first();
  assert.notEqual(stored.token_hash, api.emails[0].token, 'only the hash of the link is stored');

  const { user } = await api.signIn(account.email);
  assert.equal(user.email_verified, true);
  // Opening the link a second time is harmless.
  assert.equal((await api.request('POST', '/api/auth/verify-email', { body: { token: api.emails[0].token } })).status, 200);
});

test('registration validates the body and refuses privileged fields', { skip }, async (t) => {
  const api = await startAuthApi(t);
  for (const [name, body] of [
    ['missing email', { password: account.password, full_name: account.full_name }],
    ['invalid email', { ...account, email: 'not-an-email' }],
    ['short password', { ...account, password: 'short' }],
    ['empty name', { ...account, full_name: '   ' }],
    ['bad phone', { ...account, phone: '12345' }],
    ['role', { ...account, role: 'admin' }],
    ['cinema', { ...account, cinema_id: 1 }],
    ['verified flag', { ...account, email_verified_at: '2026-01-01T00:00:00Z' }],
  ]) {
    const response = await api.request('POST', '/api/auth/register', { body });
    expectError(response, 400, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(response.body.details), name);
  }
  expectError(await api.request('POST', '/api/auth/register', { raw: '{"email":' }), 400, 'INVALID_JSON');
  assert.equal(await api.db('users').where({ email: account.email }).first(), undefined);
  assert.equal(api.emails.length, 0);
});

test('a registered email is refused with 409, whatever its case', { skip }, async (t) => {
  const api = await startAuthApi(t);
  for (const email of ['customer@cinema.local', 'CUSTOMER@cinema.local']) {
    expectError(await api.request('POST', '/api/auth/register', { body: { ...account, email } }), 409, 'EMAIL_TAKEN');
  }
  assert.equal(api.emails.length, 0);
});

test('verification refuses unknown, malformed and expired links', { skip }, async (t) => {
  const api = await startAuthApi(t);
  for (const body of [{ token: 'x'.repeat(43) }, { token: 'short' }, {}]) {
    const response = await api.request('POST', '/api/auth/verify-email', { body });
    assert.equal(response.status, 400, JSON.stringify(body));
  }

  await api.request('POST', '/api/auth/register', { body: account });
  await api.db('user_tokens').update({
    created_at: api.db.raw("now() - interval '25 hours'"), expires_at: api.db.raw("now() - interval '1 hour'"),
  });
  expectError(await api.request('POST', '/api/auth/verify-email', { body: { token: api.emails[0].token } }),
    400, 'INVALID_VERIFICATION_TOKEN');
});

test('resending a link answers 202 for any email and replaces the old link', { skip }, async (t) => {
  const api = await startAuthApi(t);
  await api.request('POST', '/api/auth/register', { body: account });
  const first = api.emails[0].token;

  // No new email within a minute of the last one.
  assert.equal((await api.request('POST', '/api/auth/resend-verification', { body: { email: account.email } })).status, 202);
  assert.equal(await emailCount(api, 1), 1);

  await api.db('user_tokens').update({ created_at: api.db.raw("created_at - interval '2 minutes'") });
  assert.equal((await api.request('POST', '/api/auth/resend-verification', { body: { email: account.email } })).status, 202);
  assert.equal(await emailCount(api, 2), 2);
  expectError(await api.request('POST', '/api/auth/verify-email', { body: { token: first } }), 400, 'INVALID_VERIFICATION_TOKEN');
  assert.equal((await api.request('POST', '/api/auth/verify-email', { body: { token: api.emails[1].token } })).status, 200);

  // Unknown and already verified emails get the same answer and no email.
  for (const email of ['nobody@example.com', 'customer@cinema.local']) {
    assert.equal((await api.request('POST', '/api/auth/resend-verification', { body: { email } })).status, 202);
  }
  assert.equal(await emailCount(api, 2), 2);
  expectError(await api.request('POST', '/api/auth/resend-verification', { body: { email: 'bad' } }), 400, 'VALIDATION_ERROR');
});
