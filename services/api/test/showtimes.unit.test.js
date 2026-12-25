import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showtimeListQuery, showtimePatch } from '../src/showtimes/schemas.js';
import { effectiveLifecycleStatus } from '../src/showtimes/store.js';

test('showtimeListQuery validates optional format, status and time range', () => {
  assert.equal(showtimeListQuery.safeParse({ format: '2D' }).success, true);
  assert.equal(showtimeListQuery.safeParse({ format: '3D' }).success, true);
  assert.equal(showtimeListQuery.safeParse({ format: 'IMAX' }).success, true);
  assert.equal(showtimeListQuery.safeParse({ format: '4DX' }).success, false);
  assert.equal(showtimeListQuery.safeParse({ status: 'started', movie_id: '12' }).success, true);
  assert.equal(showtimeListQuery.safeParse({ status: 'completed', from: '2026-12-25T00:00:00+07:00' }).success, true);
  assert.equal(showtimeListQuery.safeParse({ status: 'archived' }).success, false);
});

test('showtimePatch allows lifecycle transitions alone and rejects mixed or empty updates', () => {
  for (const status of ['on_sale', 'started', 'completed', 'cancelled']) {
    assert.equal(showtimePatch.safeParse({ status }).success, true, `status=${status}`);
  }
  assert.equal(showtimePatch.safeParse({ status: 'scheduled' }).success, false);
  assert.equal(showtimePatch.safeParse({ status: 'on_sale', format: '3D' }).success, false);
  assert.equal(showtimePatch.safeParse({}).success, false);
  assert.equal(showtimePatch.safeParse({ format: 'IMAX' }).success, true);
});

test('effectiveLifecycleStatus advances on_sale and started showtimes by time', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const future = new Date('2026-12-25T12:00:00Z');
  const past = new Date('2026-12-25T08:00:00Z');

  assert.equal(effectiveLifecycleStatus({ status: 'on_sale', starts_at: future, ends_at: new Date('2026-12-25T14:00:00Z') }, now), 'on_sale');
  assert.equal(effectiveLifecycleStatus({ status: 'on_sale', starts_at: past, ends_at: future }, now), 'started');
  assert.equal(effectiveLifecycleStatus({ status: 'on_sale', starts_at: now, ends_at: future }, now), 'started');
  assert.equal(effectiveLifecycleStatus({ status: 'on_sale', starts_at: past, ends_at: now }, now), 'completed');
  assert.equal(effectiveLifecycleStatus({ status: 'started', starts_at: past, ends_at: now }, now), 'completed');
  assert.equal(effectiveLifecycleStatus({ status: 'started', starts_at: past, ends_at: future }, now), 'started');
  assert.equal(effectiveLifecycleStatus({ status: 'scheduled', starts_at: past, ends_at: now }, now), 'scheduled');
  assert.equal(effectiveLifecycleStatus({ status: 'cancelled', starts_at: past, ends_at: now }, now), 'cancelled');
});
