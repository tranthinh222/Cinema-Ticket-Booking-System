import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuestBookingRateLimit } from '../src/guest-bookings/rate-limit.js';

test('guest booking rate limit applies per IP and code and resets after one minute', () => {
  let time = 0;
  const limit = createGuestBookingRateLimit({ now: () => time, limit: 2 });
  const request = (ip, code) => {
    let result;
    limit({ ip, params: { code } }, {}, (error) => { result = error; });
    return result;
  };

  assert.equal(request('1.1.1.1', 'ABCDEF'), undefined);
  assert.equal(request('1.1.1.1', 'ABCDEF'), undefined);
  assert.equal(request('1.1.1.1', 'OTHER1').status, 429);
  const codeLimit = request('2.2.2.2', 'ABCDEF');
  assert.equal(codeLimit.status, 429);
  assert.equal(codeLimit.headers['Retry-After'], '60');
  time = 60_000;
  assert.equal(request('1.1.1.1', 'ABCDEF'), undefined);
});
