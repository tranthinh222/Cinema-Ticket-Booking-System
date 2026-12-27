import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { scopeToCinema } from '../src/middlewares/scopeToCinema.js';

const run = (user, resolveTarget, input) => {
  const res = { locals: { validated: input } };
  const next = mock.fn();
  const result = scopeToCinema({ resolveTarget })({ user }, res, next);
  return { result, res, next };
};

test('requires an authenticated principal even when mounted alone', async () => {
  const target = mock.fn();
  const { result, next } = run(undefined, target);
  await assert.rejects(result, { status: 401, code: 'AUTH_REQUIRED', headers: { 'WWW-Authenticate': 'Bearer' } });
  assert.equal(target.mock.callCount(), 0);
  assert.equal(next.mock.callCount(), 0);
});

test('rejects customers and unknown roles', async () => {
  for (const role of ['customer', 'unknown']) {
    await assert.rejects(run({ role, cinema_id: 4 }).result, { status: 403, code: 'FORBIDDEN' });
  }
});

test('fails closed when a manager or staff assignment is absent or invalid', async () => {
  for (const role of ['manager', 'staff']) {
    for (const cinema_id of [undefined, null, 0, -1, '4', 2.5, 2_147_483_648]) {
      await assert.rejects(run({ role, cinema_id }).result, { status: 403, code: 'FORBIDDEN' });
    }
  }
});

test('uses the authenticated assignment as a query predicate for manager and staff', async () => {
  for (const role of ['manager', 'staff']) {
    const { result, res, next } = run({ role, cinema_id: 4 }, undefined, { query: { cinema_id: 9 } });
    await result;
    const query = { where: mock.fn(() => query) };
    assert.equal(res.locals.cinemaScope.cinemaId, 4);
    assert.equal(res.locals.cinemaScope.apply(query), query);
    assert.equal(res.locals.cinemaScope.apply(query, 'rooms.cinema_id'), query);
    assert.deepEqual(query.where.mock.calls.map(call => call.arguments), [['cinema_id', 4], ['rooms.cinema_id', 4]]);
    assert.equal(next.mock.callCount(), 1);
  }
});

test('admin scope leaves the query unrestricted', async () => {
  const { result, res } = run({ role: 'admin', cinema_id: null });
  await result;
  const query = { where: mock.fn() };
  assert.equal(res.locals.cinemaScope.cinemaId, null);
  assert.equal(res.locals.cinemaScope.apply(query), query);
  assert.equal(query.where.mock.callCount(), 0);
});

test('passes validated input to the resolver and permits an in-scope target', async () => {
  const input = { params: { roomId: 2 } };
  const target = mock.fn(async () => ({ cinema_id: 4 }));
  const { result, next } = run({ role: 'manager', cinema_id: 4 }, target, input);
  await result;
  assert.deepEqual(target.mock.calls[0].arguments, [input]);
  assert.equal(next.mock.callCount(), 1);
});

test('hides out-of-scope and missing targets behind the same error', async () => {
  for (const row of [undefined, { cinema_id: 9 }, { cinema_id: null }]) {
    const { result, res, next } = run({ role: 'staff', cinema_id: 4 }, async () => row);
    await assert.rejects(result, { status: 404, code: 'NOT_FOUND' });
    assert.equal(res.locals.cinemaScope, undefined);
    assert.equal(next.mock.callCount(), 0);
  }
  await assert.rejects(run({ role: 'admin' }, async () => undefined).result, { status: 404, code: 'NOT_FOUND' });
});

test('rejects invalid resolver configuration and propagates database errors', async () => {
  assert.throws(() => scopeToCinema({ resolveTarget: null }), TypeError);
  const failure = new Error('database unavailable');
  const { result, next } = run({ role: 'manager', cinema_id: 4 }, () => { throw failure; });
  await assert.rejects(result, error => error === failure);
  assert.equal(next.mock.callCount(), 0);
});
