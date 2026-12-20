import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancellationEligibility } from '../src/guest-bookings/policy.js';

const now = new Date('2026-12-20T00:00:00Z');
const booking = (hours, status = 'confirmed', extras = {}) => ({
  starts_at: new Date(now.getTime() + hours * 3_600_000), status,
  checked_in: false, ...extras,
});

test('guest cancellation requires three hours and an active, unchecked booking', () => {
  assert.deepEqual(cancellationEligibility(booking(2.99), now), { eligible: false });
  assert.deepEqual(cancellationEligibility(booking(3), now), { eligible: true });
  assert.deepEqual(cancellationEligibility(booking(12), now), { eligible: true });
  assert.deepEqual(cancellationEligibility(booking(24, 'pending'), now), { eligible: true });
  assert.equal(cancellationEligibility(booking(24, 'confirmed', { checked_in: true }), now).eligible, false);
  assert.equal(cancellationEligibility(booking(24, 'cancelled'), now).eligible, false);
});
