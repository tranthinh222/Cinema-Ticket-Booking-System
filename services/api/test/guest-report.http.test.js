import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { signAccessToken } from '../src/auth/tokens.js';
import { HttpError } from '../src/errors/httpError.js';
import { createGuestBookingRouter } from '../src/guest-bookings/router.js';
import { createReportsRouter } from '../src/reports/router.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';

test('guest inputs and sales reports enforce validation, privacy and cinema scope', async (t) => {
  const previousSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = 'test-secret-for-guest-and-report-routes-123456';
  t.after(() => { if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = previousSecret; });

  const called = [];
  const app = express();
  app.use(express.json());
  app.use('/api', createGuestBookingRouter(null, { store: {
    lookup: async (code, userId) => { called.push(['lookup', code, userId]); return { code, status: 'pending' }; },
    cancel: async (code, phone) => { called.push(['cancel', code, phone]); throw new HttpError(404, 'Không tìm thấy đặt chỗ.'); },
  } }));
  app.use('/api', createReportsRouter(null, { salesReport: async (filters) => { called.push(['report', filters]); return { summary: { gross: 0 } }; } }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const get = (path, token) => fetch(`${base}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const login = async (role, cinemaId = null) => (await signAccessToken({ id: 1, role, cinema_id: cinemaId })).accessToken;

  const invalid = await get('/guest-bookings/ABC%27OR1');
  assert.equal(invalid.status, 400);
  assert.equal(called.length, 0);
  const found = await get('/guest-bookings/GUEST123');
  assert.equal(found.status, 200);
  assert.equal(found.headers.get('cache-control'), 'no-store');
  assert.equal(found.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(await found.json(), { code: 'GUEST123', status: 'pending' });
  assert.deepEqual(called.at(-1), ['lookup', 'GUEST123', null]);
  const wrongPhone = await fetch(`${base}/guest-bookings/GUEST123/cancel`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '0900000001' }),
  });
  assert.equal(wrongPhone.status, 404);
  assert.equal(wrongPhone.headers.get('cache-control'), 'no-store');
  const invalidPhone = await fetch(`${base}/guest-bookings/GUEST123/cancel`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: "09' OR 1=1" }),
  });
  assert.equal(invalidPhone.status, 400);
  const owned = await get('/guest-bookings/OWNED123', await login('customer'));
  assert.equal(owned.status, 200);
  assert.deepEqual(called.at(-1), ['lookup', 'OWNED123', 1]);

  const period = '/reports/sales?from=2026-12-01&to=2026-12-31';
  const anonymousReport = await get(period);
  assert.equal(anonymousReport.status, 401);
  assert.equal(anonymousReport.headers.get('cache-control'), 'no-store');
  assert.equal((await get(period, await login('customer'))).status, 403);
  const manager = await login('manager', 3);
  assert.equal((await get(`${period}&cinema_id=4`, manager)).status, 404);
  const scoped = await get(period, manager);
  assert.equal(scoped.status, 200);
  assert.equal(scoped.headers.get('cache-control'), 'no-store');
  assert.equal(scoped.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(called.at(-1)[1].cinemaId, 3);
  assert.equal((await get('/reports/sales?from=2026-12-31&to=2026-12-01', manager)).status, 400);
  assert.equal((await get(`${period}&cinema_id=4`, await login('admin'))).status, 200);
  assert.equal(called.at(-1)[1].cinemaId, 4);
});
