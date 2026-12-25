const assert = require('node:assert/strict');
const test = require('node:test');
const { MAX_CHALLENGE_EXPLORATION_TURNS, MAX_CHALLENGE_USER_TURNS } = require('../lib/challengeDiscovery.js');
const {
  aiLimit, nextQuotaCounts, parseSuggestedAlignment, parseSuggestedInsights,
  parseActionContext, parseProposedActions, parseSavedProfileDocument,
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

test('long exploration leaves room for retries, the challenge and the full post-action conversation', () => {
  let counts = { challenge: 1 };
  const limit = aiLimit('discovery', false);
  assert.ok(limit > MAX_CHALLENGE_EXPLORATION_TURNS + 3);
  assert.ok(aiLimit('discovery', true) >= limit);
  assert.ok(aiLimit('challengeTurn', false) > MAX_CHALLENGE_USER_TURNS + 1);
  for (let i = 0; i < limit; i += 1) {
    counts = nextQuotaCounts({ day: DAY, counts }, DAY, 'discovery', false);
  }
  assert.throws(() => nextQuotaCounts({ day: DAY, counts }, DAY, 'discovery', false),
    { code: 'resource-exhausted' });
  assert.deepEqual(nextQuotaCounts({ day: DAY, counts }, DAY, 'challenge', false),
    { discovery: limit, challenge: 2 });
});

test('aligned action suggestions have a separate bounded daily quota', () => {
  assert.equal(aiLimit('suggestActions', false), 4);
  assert.equal(aiLimit('suggestActions', true), 20);
  let counts = {};
  for (let index = 0; index < 4; index += 1) {
    counts = nextQuotaCounts({ day: DAY, counts }, DAY, 'suggestActions', false);
  }
  assert.throws(() => nextQuotaCounts({ day: DAY, counts }, DAY,
    'suggestActions', false), { code: 'resource-exhausted' });
});

test('aligned action parser assigns stable IDs and rejects incomplete or duplicate lists', () => {
  const proposed = ['Write one note', 'Plan one study hour', 'Practice a song',
    'Ask one question', 'List one obstacle'];
  assert.deepEqual(parseProposedActions(proposed), proposed.map((text, index) =>
    ({ id: `action-${index + 1}`, text })));
  assert.throws(() => parseProposedActions(proposed.slice(0, 4)), /Five aligned actions/);
  assert.throws(() => parseProposedActions([...proposed.slice(0, 4), ' write one note ']),
    /Duplicate aligned action/);
  assert.throws(() => parseProposedActions([...proposed.slice(0, 4), 'x'.repeat(301)]),
    /Invalid aligned action/);
});

test('aligned action context uses participant edits and saved importance order', () => {
  const domains = ['Work & Learning', 'Leisure & Enjoyment',
    'Relationships', 'Growth & Well-being'];
  const notes = Object.fromEntries(domains.map((domain) => [domain, `${domain} note`]));
  const alignment = Object.fromEntries(domains.map((domain) => [domain, {
    gapRating: { userInput: 2, modelPredict: 4 },
    gapExisting: { userInput: `Participant gap in ${domain}`,
      modelPredict: `Model gap in ${domain}` },
  }]));
  const order = [...domains].reverse();
  const context = parseActionContext({ onboardingDraft: {
    bestPossibleSelf: { writeup: 'Desired life', domains: notes },
    currentSelf: { writeup: 'Present life', domains: notes },
    quadrantGap: { alignment, importanceOrder: order },
  } });
  assert.equal(context.valuesMap.areas['Work & Learning'].participantRating, 2);
  assert.equal(context.valuesMap.areas['Work & Learning'].modelRating, 4);
  assert.equal(context.valuesMap.areas['Work & Learning'].participantGap,
    'Participant gap in Work & Learning');
  assert.deepEqual(context.valuesMap.importanceOrder, order);
});

test('first-time gap AI reads reflections saved in onboarding draft', () => {
  const profile = parseSavedProfileDocument({ onboardingDraft: {
    bestPossibleSelf: { writeup: 'Future direction', domains: {} },
    currentSelf: { writeup: 'Current actions', domains: {} },
  } });
  assert.equal(profile.bestPossibleSelf.writeup, 'Future direction');
  assert.equal(profile.currentSelf.writeup, 'Current actions');
});

test('aligned action context can read older saved values maps', () => {
  const domains = ['Work & Learning', 'Leisure & Enjoyment',
    'Relationships', 'Growth & Well-being'];
  const notes = Object.fromEntries(domains.map((domain) => [domain, `${domain} note`]));
  const alignment = Object.fromEntries(domains.map((domain) => [domain, 3]));
  const suggestedAlignment = Object.fromEntries(domains.map((domain) => [domain, 4]));
  const insights = Object.fromEntries(domains.map((domain) => [domain, {
    gap: `Model gap in ${domain}`,
  }]));
  const context = parseActionContext({ onboarding: {
    bestPossibleSelf: { writeup: 'Desired life', domains: notes },
    currentSelf: { writeup: 'Present life', domains: notes },
    quadrantGap: {
      alignment, suggestedAlignment, insights,
      editedGaps: { Relationships: 'My relationship gap' },
    },
  } });
  assert.equal(context.valuesMap.areas.Relationships.participantGap,
    'My relationship gap');
  assert.equal(context.valuesMap.areas.Relationships.modelGap,
    'Model gap in Relationships');
  assert.equal(context.valuesMap.areas.Relationships.modelRating, 4);
  assert.deepEqual(context.valuesMap.importanceOrder, domains);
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
  }]));
  assert.deepEqual(parseSuggestedInsights(insights), insights);
  assert.deepEqual(parseSuggestedInsights(Object.fromEntries(Object.keys(insights).map((domain) =>
    [domain, insights[domain].gap]))), insights);
  assert.throws(() => parseSuggestedInsights({ ...insights,
    Relationships: { gap: '' },
  }), /Invalid suggested insights/);
  assert.throws(() => parseSuggestedInsights({ ...insights,
    Relationships: { gap: 'x'.repeat(501) },
  }), /Invalid suggested insights/);
  const incomplete = { ...insights };
  delete incomplete.Relationships;
  assert.throws(() => parseSuggestedInsights(incomplete), /Invalid suggested insights/);
});
