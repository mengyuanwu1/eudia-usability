import assert from 'node:assert/strict';
import test from 'node:test';
import { nextRateCounter } from './studyAdminRateLimit';

test('login attempts stop at cap and reset after window', () => {
  const windowMs = 15 * 60 * 1000;
  const first = nextRateCounter(undefined, 1000, 2, windowMs);
  assert.deepEqual(first, { windowStart: 1000, count: 1 });
  const second = nextRateCounter(first, 1001, 2, windowMs);
  assert.deepEqual(second, { windowStart: 1000, count: 2 });
  assert.equal(nextRateCounter(second, 1002, 2, windowMs), null);
  assert.deepEqual(nextRateCounter(second, 1000 + windowMs, 2, windowMs),
    { windowStart: 1000 + windowMs, count: 1 });
});

test('invalid counter data resets without bypassing limit', () => {
  assert.deepEqual(nextRateCounter({ windowStart: 'bad', count: 99 }, 2000, 2, 1000),
    { windowStart: 2000, count: 1 });
  assert.equal(nextRateCounter({ windowStart: 2000, count: 2 }, 2001, 2, 1000), null);
});
