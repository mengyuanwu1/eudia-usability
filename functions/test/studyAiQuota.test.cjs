const assert = require('node:assert/strict');
const test = require('node:test');
const { aiLimit, nextQuotaCounts } = require('../lib/studyAi.js');

const DAY = '2026-12-03';

test('legacy lifetime AI counters expire when daily quotas begin', () => {
  assert.deepEqual(nextQuotaCounts({
    counts: { categorizeCurrent: 4, categorize: 2 },
  }, DAY, 'categorizeCurrent', false), { categorizeCurrent: 1 });
});

test('same-day AI reservations keep counts for other endpoints', () => {
  assert.deepEqual(nextQuotaCounts({
    day: DAY, counts: { categorizeCurrent: 2, recommend: 1 },
  }, DAY, 'categorizeCurrent', false), {
    categorizeCurrent: 3, recommend: 1,
  });
  assert.deepEqual(nextQuotaCounts({
    day: '2026-12-02', counts: { categorizeCurrent: 4, recommend: 1 },
  }, DAY, 'categorizeCurrent', false), { categorizeCurrent: 1 });
});

test('participant categorization has four requests per UTC day', () => {
  assert.equal(aiLimit('categorizeCurrent', false), 4);
  let counts = {};
  for (let i = 0; i < 4; i += 1) {
    counts = nextQuotaCounts({ day: DAY, counts }, DAY, 'categorizeCurrent', false);
  }
  assert.equal(counts.categorizeCurrent, 4);
  assert.throws(() => nextQuotaCounts({ day: DAY, counts }, DAY,
    'categorizeCurrent', false), { code: 'resource-exhausted' });
});

test('verified admin onboarding previews have twenty requests per UTC day', () => {
  assert.equal(aiLimit('categorizeCurrent', true), 20);
  assert.equal(aiLimit('categorize', true), 20);
  assert.equal(aiLimit('transcribe', true), 4);
  let counts = {};
  for (let i = 0; i < 20; i += 1) {
    counts = nextQuotaCounts({ day: DAY, counts }, DAY, 'categorizeCurrent', true);
  }
  assert.equal(counts.categorizeCurrent, 20);
  assert.throws(() => nextQuotaCounts({ day: DAY, counts }, DAY,
    'categorizeCurrent', true), { code: 'resource-exhausted' });
});
