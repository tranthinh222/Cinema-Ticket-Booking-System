import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireTrustedOrigin } from '../src/middlewares/requireTrustedOrigin.js';

const check = requireTrustedOrigin(['http://localhost:5173']);
const run = (origin) => {
  let passed = false;
  check({ get: (name) => (name === 'origin' ? origin : undefined) }, {}, () => { passed = true; });
  return passed;
};

test('accepts a listed origin', () => {
  assert.equal(run('http://localhost:5173'), true);
});

test('refuses other, look-alike and missing origins with 403', () => {
  for (const origin of ['https://evil.example', 'http://localhost:5173.evil.example', 'null', undefined]) {
    assert.throws(() => run(origin), { status: 403, code: 'ORIGIN_NOT_ALLOWED' }, String(origin));
  }
});
