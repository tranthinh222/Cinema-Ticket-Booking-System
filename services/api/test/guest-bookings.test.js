import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancellationEligibility } from '../src/guest-bookings/policy.js';

const now = new Date('2026-12-20T00:00:00Z');
const booking = (hours, status = 'confirmed', extras = {}) => ({
  starts_at: new Date(now.getTime() + hours * 3_600_000), status,
  checked_in: false, ...extras,
});

test('guest cancellation requires three hours and an active, unchecked booking', () => {
  assert.deepEqual(cancellationEligibility(booking(2.99), now), { eligible: false, refundPercent: 0, refundAmount: 0 });
  assert.deepEqual(cancellationEligibility(booking(3), now), { eligible: true, refundPercent: 70, refundAmount: 0 });
  assert.deepEqual(cancellationEligibility(booking(12), now), { eligible: true, refundPercent: 70, refundAmount: 0 });
  assert.deepEqual(cancellationEligibility(booking(24, 'pending'), now), { eligible: true, refundPercent: 0, refundAmount: 0 });
  assert.equal(cancellationEligibility(booking(24, 'confirmed', { checked_in: true }), now).eligible, false);
  assert.equal(cancellationEligibility(booking(24, 'cancelled'), now).eligible, false);
});

test('refund quote uses server time, includes the whole order and floors VND', () => {
  const amount = { total_amount: 185001 };
  assert.deepEqual(cancellationEligibility(booking(24, 'confirmed', amount), now), { eligible: true, refundPercent: 100, refundAmount: 185001 });
  assert.deepEqual(cancellationEligibility(booking(23.999, 'confirmed', amount), now), { eligible: true, refundPercent: 70, refundAmount: 129500 });
  assert.deepEqual(cancellationEligibility(booking(3, 'confirmed', amount), now), { eligible: true, refundPercent: 70, refundAmount: 129500 });
  assert.deepEqual(cancellationEligibility(booking(2 + 59 / 60, 'confirmed', amount), now), { eligible: false, refundPercent: 0, refundAmount: 0 });
  assert.deepEqual(cancellationEligibility(booking(48, 'pending', amount), now), { eligible: true, refundPercent: 0, refundAmount: 0 });
  assert.deepEqual(cancellationEligibility(booking(48, 'confirmed', { ...amount, checked_in: true }), now), { eligible: false, refundPercent: 0, refundAmount: 0 });
  assert.deepEqual(cancellationEligibility(booking(48, 'expired', amount), now), { eligible: false, refundPercent: 0, refundAmount: 0 });
});
