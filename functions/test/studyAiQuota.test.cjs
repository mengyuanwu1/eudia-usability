const assert = require('node:assert/strict');
const test = require('node:test');
const {
  aiLimit, nextQuotaCounts, parseSuggestedAlignment, parseSuggestedInsights,
} = require('../lib/studyAi.js');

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

test('gap suggestions use a bounded daily quota', () => {
  assert.equal(aiLimit('suggestGap', false), 4);
  assert.equal(aiLimit('suggestGap', true), 20);
  let counts = {};
  for (let i = 0; i < 4; i += 1) {
    counts = nextQuotaCounts({ day: DAY, counts }, DAY, 'suggestGap', false);
  }
  assert.throws(() => nextQuotaCounts({ day: DAY, counts }, DAY,
    'suggestGap', false), { code: 'resource-exhausted' });
  assert.deepEqual(nextQuotaCounts({ day: '2026-12-02', counts }, DAY,
    'suggestGap', false), { suggestGap: 1 });
});

test('gap suggestions require four bounded numeric ratings', () => {
  const alignment = {
    'Work & Learning': 4,
    'Leisure & Enjoyment': 2,
    Relationships: 3,
    'Growth & Well-being': 5,
  };
  assert.deepEqual(parseSuggestedAlignment(alignment), alignment);
  assert.throws(() => parseSuggestedAlignment({
    ...alignment, Relationships: 0,
  }), /Invalid suggested alignment/);
  assert.throws(() => parseSuggestedAlignment({
    ...alignment, Relationships: '3',
  }), /Invalid suggested alignment/);
  assert.throws(() => parseSuggestedAlignment({
    'Work & Learning': 4,
  }), /Invalid suggested alignment/);
});

test('gap suggestions include bounded semantic guidance for every area', () => {
  const insights = Object.fromEntries([
    'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
  ].map((domain) => [domain, {
    gap: `Current action toward ${domain} is unclear.`,
    actionDirection: `Choose a small ${domain} action to explore.`,
  }]));
  assert.deepEqual(parseSuggestedInsights(insights), insights);
  assert.throws(() => parseSuggestedInsights({ ...insights,
    Relationships: { gap: '', actionDirection: 'Talk to a friend.' },
  }), /Invalid suggested insights/);
  assert.throws(() => parseSuggestedInsights({ ...insights,
    Relationships: { gap: 'x'.repeat(501), actionDirection: 'Talk to a friend.' },
  }), /Invalid suggested insights/);
  const incomplete = { ...insights };
  delete incomplete.Relationships;
  assert.throws(() => parseSuggestedInsights(incomplete), /Invalid suggested insights/);
});
