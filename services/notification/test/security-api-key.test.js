import assert from 'node:assert/strict';
import test from 'node:test';
import { API_KEY, OLD_API_KEY, emailBody, expectRefused, startNotification } from './support/s2s.js';

// Spec 3.1: server-to-server calls carry an API key compared in constant time.
// Every refused request must stop before the email service is touched.

test('a call without an API key is refused with 401', async (t) => {
  const app = await startNotification(t);
  await expectRefused(await app.post(), 401, 'API_KEY_MISSING');
  await expectRefused(await app.post({ headers: { 'x-api-key': '' } }), 401, 'API_KEY_MISSING');
  assert.equal(app.sent.length, 0);
});

test('wrong keys are refused, including near misses of the real key', async (t) => {
  const app = await startNotification(t);
  const lastCharChanged = `${API_KEY.slice(0, -1)}${API_KEY.at(-1) === '9' ? '8' : '9'}`;
  const wrongKeys = [
    'wrong-key',
    lastCharChanged,
    API_KEY.slice(0, -1),
    `${API_KEY}0`,
    API_KEY.toUpperCase(),
    Buffer.from(API_KEY).toString('base64'),
  ];

  const bodies = new Set();
  for (const key of wrongKeys) {
    const { text } = await expectRefused(await app.post({ headers: { 'x-api-key': key } }), 401, 'API_KEY_INVALID');
    assert.ok(!text.includes(key), 'the response must not echo the key');
    bodies.add(text);
  }
  // Same answer for every wrong key: nothing tells the caller how close it got.
  assert.equal(bodies.size, 1);
  assert.equal(app.sent.length, 0);
});

test('the key is only read from the X-API-Key header', async (t) => {
  const app = await startNotification(t);
  await expectRefused(await app.post({ headers: { authorization: `Bearer ${API_KEY}` } }), 401, 'API_KEY_MISSING');
  await expectRefused(await app.post({ path: `/api/notifications/emails?api_key=${API_KEY}` }), 401, 'API_KEY_MISSING');
  await expectRefused(await app.post({ body: { ...emailBody(), apiKey: API_KEY } }), 401, 'API_KEY_MISSING');
  assert.equal(app.sent.length, 0);
});

test('a rotated-out key stops working once it is removed from the list', async (t) => {
  const rotating = await startNotification(t, { apiKeys: [API_KEY, OLD_API_KEY] });
  assert.equal((await rotating.post({ headers: { 'x-api-key': OLD_API_KEY } })).status, 201);
  assert.equal((await rotating.post({ headers: { 'x-api-key': API_KEY } })).status, 201);

  const rotated = await startNotification(t, { apiKeys: [API_KEY] });
  await expectRefused(await rotated.post({ headers: { 'x-api-key': OLD_API_KEY } }), 401, 'API_KEY_INVALID');
  assert.equal((await rotated.post({ headers: { 'x-api-key': API_KEY } })).status, 201);
  assert.equal(rotated.sent.length, 1);
});

test('the body of an unauthenticated call is never parsed', async (t) => {
  const app = await startNotification(t);
  // Without the key the caller learns nothing about the body: no 400 or 413.
  await expectRefused(await app.post({ body: '{"type":' }), 401, 'API_KEY_MISSING');
  await expectRefused(await app.post({ body: JSON.stringify({ pad: 'x'.repeat(200_000) }) }), 401, 'API_KEY_MISSING');
  await expectRefused(
    await app.post({ headers: { 'x-api-key': 'wrong-key' }, body: '{"type":' }),
    401,
    'API_KEY_INVALID',
  );

  // With the key, the same bodies get their normal answers.
  const headers = { 'x-api-key': API_KEY };
  await expectRefused(await app.post({ headers, body: '{"type":' }), 400, 'INVALID_JSON');
  await expectRefused(await app.post({ headers, body: JSON.stringify({ pad: 'x'.repeat(200_000) }) }), 413, 'PAYLOAD_TOO_LARGE');
});

test('the right key reaches the email service', async (t) => {
  const app = await startNotification(t);
  const response = await app.post({ headers: { 'x-api-key': API_KEY } });
  assert.equal(response.status, 201);
  assert.equal(app.sent.length, 1);
  assert.equal(app.sent[0].to, 'customer@example.com');
});
