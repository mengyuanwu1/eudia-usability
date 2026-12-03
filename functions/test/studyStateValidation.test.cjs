const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ensureDocumentCapacity, mergeOnboardingProgress, parseBestPossibleSelfDraft,
  parseCalendarEvents, parseDemographics, parseOnboardingProgress,
  parseAdminSkipOnboarding, normalizeStoredProfile, normalizeStoredOnboardingDraft,
  mergeSkippedOnboarding, materializeOnboardingProgress, completedOnboarding,
  validateOnboardingProgressStage, parseGapInsights, parseImportanceOrder,
  parseEditedGaps,
} = require('../lib/studyState.js');

const domains = {
  'Work & Learning': 'Meaningful work',
  'Leisure & Enjoyment': 'Time for art',
  Relationships: 'Close friends',
  'Growth & Well-being': 'Healthy routines',
};
const importanceOrder = [
  'Relationships', 'Work & Learning', 'Growth & Well-being', 'Leisure & Enjoyment',
];
const gapInsights = Object.fromEntries(Object.keys(domains).map((domain) =>
  [domain, { gap: `${domain} is still developing.`,
    actionDirection: `Try an action toward ${domain}.` }]));

test('onboarding saves four gap explanations and a distinct importance order', () => {
  const alignment = Object.fromEntries(Object.keys(domains).map((domain) => [domain, 3]));
  const suggestedAlignment = { ...alignment, Relationships: 2 };
  const editedGaps = { Relationships: 'The gap I see.', 'Work & Learning': '' };
  const input = parseOnboardingProgress({ stage: 'quadrant_gap', quadrantGap: {
    alignment, largestGap: 'Relationships', suggestedAlignment,
    insights: gapInsights, editedGaps, importanceOrder,
  } });
  const draft = mergeOnboardingProgress({ onboardingDraft: {
    stage: 'current_self_domains',
    bestPossibleSelf: { writeup: 'Future', domains, updatedAt: 'prior' },
    currentSelf: { writeup: 'Now', domains, updatedAt: 'prior' },
  } }, input, 'now');
  assert.deepEqual(draft.quadrantGap.insights, gapInsights);
  assert.deepEqual(draft.quadrantGap.editedGaps, editedGaps);
  assert.deepEqual(draft.quadrantGap.importanceOrder, importanceOrder);
  assert.deepEqual(draft.quadrantGap.suggestedAlignment, suggestedAlignment);
  const profile = materializeOnboardingProgress({ calendarByDate: {} }, input, draft);
  assert.deepEqual(profile.quadrantGap.insights, gapInsights);
  assert.deepEqual(profile.quadrantGap.editedGaps, editedGaps);
  assert.deepEqual(profile.quadrantGap.importanceOrder, importanceOrder);
  assert.deepEqual(profile.quadrantGap.suggestedAlignment, suggestedAlignment);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.insights, gapInsights);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.editedGaps, editedGaps);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.importanceOrder,
    importanceOrder);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.suggestedAlignment,
    suggestedAlignment);
  assert.deepEqual(normalizeStoredOnboardingDraft(draft).quadrantGap.insights, gapInsights);
  assert.deepEqual(normalizeStoredOnboardingDraft(draft).quadrantGap.editedGaps,
    editedGaps);
  assert.deepEqual(normalizeStoredOnboardingDraft(draft).quadrantGap.suggestedAlignment,
    suggestedAlignment);
});

test('gap details reject oversized text and invalid importance orders', () => {
  assert.deepEqual(parseGapInsights(gapInsights), gapInsights);
  assert.deepEqual(parseGapInsights(Object.fromEntries(Object.keys(domains).map((domain) =>
    [domain, { gap: `Current gap in ${domain}.` }]))),
  Object.fromEntries(Object.keys(domains).map((domain) =>
    [domain, { gap: `Current gap in ${domain}.` }])));
  assert.deepEqual(parseEditedGaps({ Relationships: '' }), { Relationships: '' });
  assert.deepEqual(parseImportanceOrder(importanceOrder), importanceOrder);
  assert.throws(() => parseGapInsights({ ...gapInsights,
    Relationships: { gap: 'x'.repeat(501), actionDirection: 'Next action' },
  }), /too long/);
  assert.throws(() => parseImportanceOrder([
    'Relationships', 'Relationships', 'Work & Learning', 'Growth & Well-being',
  ]), /Importance order/);
  assert.throws(() => parseEditedGaps({ Relationships: 'x'.repeat(501) }), /too long/);
  assert.throws(() => parseEditedGaps({ Unknown: 'A gap' }), /unknown area/);
  assert.throws(() => parseOnboardingProgress({ stage: 'quadrant_gap',
    quadrantGap: { importanceOrder: ['Relationships'] },
  }), /Importance order/);
  assert.throws(() => parseOnboardingProgress({ stage: 'quadrant_gap',
    quadrantGap: { suggestedAlignment: { Relationships: 4 } },
  }), /suggested alignment must be 1–5/);
  assert.throws(() => parseOnboardingProgress({ stage: 'quadrant_gap',
    quadrantGap: { suggestedAlignment: {
      'Work & Learning': 3, 'Leisure & Enjoyment': 2,
      Relationships: 6, 'Growth & Well-being': 4,
    } },
  }), /suggested alignment must be 1–5/);
});

test('each onboarding Continue stores its next stage and explicit empty notes', () => {
  const timestamp = '2026-12-02T00:00:00.000Z';
  const emptyDomains = Object.fromEntries(Object.keys(domains).map((name) => [name, '']));
  const first = mergeOnboardingProgress({}, parseOnboardingProgress({
    stage: 'essay',
  }), timestamp);
  assert.equal(first.stage, 'essay');
  assert.equal(first.bestPossibleSelf, undefined);
  const written = mergeOnboardingProgress({ onboardingDraft: first },
    parseOnboardingProgress({ stage: 'domains', essay: '  Future life  ', domains: emptyDomains }),
    timestamp);
  assert.equal(written.bestPossibleSelf.writeup, 'Future life');
  assert.deepEqual(written.bestPossibleSelf.domains, emptyDomains);
  assert.doesNotThrow(() => validateOnboardingProgressStage({}, written));
  assert.throws(() => validateOnboardingProgressStage({}, {
    ...written, stage: 'current_self',
  }), /Complete the four Best Possible Self areas/);
  const areas = mergeOnboardingProgress({ onboardingDraft: written },
    parseOnboardingProgress({ stage: 'current_self', domains }), timestamp);
  assert.deepEqual(areas.bestPossibleSelf.domains, domains);
  assert.doesNotThrow(() => validateOnboardingProgressStage({}, areas));
  const current = mergeOnboardingProgress({ onboardingDraft: areas },
    parseOnboardingProgress({
      stage: 'current_self_domains', currentSelf: { essay: '  Current life  ', domains: emptyDomains },
    }), timestamp);
  assert.equal(current.currentSelf.writeup, 'Current life');
  assert.deepEqual(current.currentSelf.domains, emptyDomains);
  assert.doesNotThrow(() => validateOnboardingProgressStage({}, current));
  assert.throws(() => validateOnboardingProgressStage({}, {
    ...current, stage: 'quadrant_gap',
  }), /Complete the four Current Realistic Self areas/);
});

test('Current Realistic Self Continue appears in onboarding before area notes or final submission', () => {
  const emptyDomains = Object.fromEntries(Object.keys(domains).map((name) => [name, '']));
  const input = parseOnboardingProgress({
    stage: 'current_self_domains',
    currentSelf: { writeup: '  My current life  ', domains: emptyDomains },
  });
  const draft = mergeOnboardingProgress({ onboardingDraft: {
    stage: 'current_self',
    bestPossibleSelf: { writeup: 'My future life', domains, updatedAt: 'prior' },
  } }, input, 'now');
  validateOnboardingProgressStage({}, draft);
  const profile = materializeOnboardingProgress({ calendarByDate: {} }, input, draft);
  assert.equal(profile.bestPossibleSelf.writeup, 'My future life');
  assert.deepEqual(profile.bestPossibleSelf.domains, domains);
  assert.equal(profile.currentSelf.writeup, 'My current life');
  assert.deepEqual(profile.currentSelf.domains, emptyDomains);
  assert.equal(completedOnboarding({ onboarding: profile }, { schemaVersion: 4 }), false);
  assert.equal(completedOnboarding({ onboarding: profile,
    onboardingSavedAt: '2026-12-02T00:00:00.000Z' }, { schemaVersion: 4 }), true);
});

test('Current Realistic Self rewrite saves explicit empty area notes and keeps calendar', () => {
  const calendarByDate = { '2026-12-01': { events: [], savedAt: 'old' } };
  const saved = {
    bestPossibleSelf: { writeup: 'Future', domains },
    currentSelf: { writeup: 'Earlier current writeup', domains },
    calendarByDate,
  };
  const emptyDomains = Object.fromEntries(Object.keys(domains).map((name) => [name, '']));
  const input = parseOnboardingProgress({ stage: 'current_self_domains',
    currentSelf: { writeup: 'New current writeup', domains: emptyDomains } });
  const draft = mergeOnboardingProgress({ onboarding: saved }, input, 'now');
  const profile = materializeOnboardingProgress({ onboarding: saved, calendarByDate }, input, draft);
  assert.equal(profile.currentSelf.writeup, 'New current writeup');
  assert.deepEqual(profile.currentSelf.domains, emptyDomains);
  assert.deepEqual(profile.calendarByDate, calendarByDate);
  assert.equal(completedOnboarding({ onboarding: saved }, { schemaVersion: 3 }), true);
});

test('Current Realistic Self checkpoint keeps partially filled area notes', () => {
  const partial = {
    'Work & Learning': 'Current work is demanding',
    'Leisure & Enjoyment': '', Relationships: '', 'Growth & Well-being': '',
  };
  const input = parseOnboardingProgress({ stage: 'current_self_domains',
    currentSelf: { writeup: 'Current writing', domains: partial } });
  const draft = mergeOnboardingProgress({ onboardingDraft: {
    stage: 'current_self', bestPossibleSelf: {
      writeup: 'Future', domains, updatedAt: 'prior',
    },
  } }, input, 'now');
  const profile = materializeOnboardingProgress({ calendarByDate: {} }, input, draft);
  assert.deepEqual(profile.currentSelf.domains, partial);
  assert.equal(profile.currentSelf.writeup, 'Current writing');
});

test('Current Realistic Self rewrite clears old preview placeholder domains', () => {
  const syntheticDomains = Object.fromEntries(Object.keys(domains).map((name) =>
    [name, `Synthetic current situation for ${name}.`]));
  const saved = {
    bestPossibleSelf: { writeup: 'Future', domains },
    currentSelf: { writeup: 'Synthetic current self response for preview testing.',
      domains: syntheticDomains },
  };
  const blank = Object.fromEntries(Object.keys(domains).map((name) => [name, '']));
  const input = parseOnboardingProgress({ stage: 'current_self_domains',
    currentSelf: { writeup: 'Real current writing', domains: blank } });
  const draft = mergeOnboardingProgress({ onboarding: saved }, input, 'now');
  const profile = materializeOnboardingProgress({ onboarding: saved,
    calendarByDate: {} }, input, draft);
  assert.equal(profile.currentSelf.writeup, 'Real current writing');
  assert.deepEqual(profile.currentSelf.domains, blank);
});

test('onboarding progress rejects invalid stages and unbounded or invalid fields', () => {
  assert.throws(() => parseOnboardingProgress({ stage: 'calendar' }),
    /valid onboarding stage/);
  assert.throws(() => parseOnboardingProgress({ stage: 'domains', essay: 'x'.repeat(12001) }),
    /Best Possible Self is too long/);
  assert.throws(() => parseOnboardingProgress({
    stage: 'current_self_domains', currentSelf: { essay: 'x'.repeat(12001) },
  }), /Current Realistic Self is too long/);
  assert.throws(() => parseOnboardingProgress({
    stage: 'quadrant_gap', quadrantGap: { alignment: { ...domains } },
  }), /alignment must be 1–5/);
  assert.throws(() => parseOnboardingProgress({ stage: 'domains', domains: [] }),
    /domains must be an object/);
});

test('Best Possible Self checkpoint maps legacy essay to nested writeup and drops goal', () => {
  assert.deepEqual(parseBestPossibleSelfDraft({ essay: '  My future self  ' }), {
    writeup: 'My future self',
  });
  assert.deepEqual(parseBestPossibleSelfDraft({
    essay: '  My future self  ',
    domains: { 'Work & Learning': '  More purposeful work  ' },
    goal: '  Call a friend  ',
  }), {
    writeup: 'My future self',
    domains: {
      'Work & Learning': 'More purposeful work',
      'Leisure & Enjoyment': '',
      Relationships: '',
      'Growth & Well-being': '',
    },
  });
  assert.throws(() => parseBestPossibleSelfDraft({ essay: '  ' }),
    /Write your Best Possible Self first/);
  assert.throws(() => parseBestPossibleSelfDraft({ essay: 'x'.repeat(12001) }),
    /Best Possible Self is too long/);
  assert.deepEqual(parseBestPossibleSelfDraft({ bestPossibleSelf: { writeup: 'New writeup' } }),
    { writeup: 'New writeup' });
  assert.throws(() => parseBestPossibleSelfDraft({
    essay: 'valid', domains: { Relationships: 'x'.repeat(3001) },
  }), /Relationships is too long/);
  assert.throws(() => parseBestPossibleSelfDraft({ essay: 'valid', domains: [] }),
    /domains must be an object/);
});

test('stored onboarding and draft normalize legacy fields without losing explicit edits', () => {
  const old = {
    essay: 'Real BPS', domains, goal: 'Old goal', adminSkipped: true,
    currentSelf: { essay: 'Current writeup', domains },
  };
  const normalized = normalizeStoredProfile(old);
  assert.equal(normalized.bestPossibleSelf.writeup, 'Real BPS');
  assert.deepEqual(normalized.bestPossibleSelf.domains, domains);
  assert.equal(normalized.currentSelf.writeup, 'Current writeup');
  assert.equal('goal' in normalized, false);
  assert.equal('adminSkipped' in normalized, false);
  const draft = normalizeStoredOnboardingDraft({
    bestPossibleSelf: { essay: 'Draft text', goal: 'Old goal' },
    currentSelf: { essay: 'Current draft' },
  });
  assert.equal(draft.bestPossibleSelf.writeup, 'Draft text');
  assert.equal(draft.currentSelf.writeup, 'Current draft');
  assert.equal('goal' in draft.bestPossibleSelf, false);
});

test('admin onboarding skip accepts only bounded partial answers and ratings', () => {
  const suggestedAlignment = Object.fromEntries(Object.keys(domains).map((domain) =>
    [domain, 3]));
  const input = parseAdminSkipOnboarding({
    bestPossibleSelf: { writeup: '  Real reflection  ', domains: { Relationships: 'Family' } },
    quadrantGap: { alignment: { Relationships: 4 }, suggestedAlignment },
  });
  assert.equal(input.bestPossibleSelf.writeup, 'Real reflection');
  assert.equal(input.bestPossibleSelf.domains.Relationships, 'Family');
  assert.deepEqual(input.quadrantGap.alignment, { Relationships: 4 });
  assert.deepEqual(input.quadrantGap.suggestedAlignment, suggestedAlignment);
  assert.throws(() => parseAdminSkipOnboarding({
    quadrantGap: { alignment: { Relationships: 0 } },
  }), /1–5/);
});

test('admin skip preserves real saved answers despite empty local inputs', () => {
  const saved = {
    bestPossibleSelf: { writeup: 'Real BPS essay', domains },
    currentSelf: { writeup: 'Synthetic current self response for preview testing.',
      domains: Object.fromEntries(Object.keys(domains).map((name) =>
        [name, `Synthetic current situation for ${name}.`])) },
    quadrantGap: { alignment: Object.fromEntries(Object.keys(domains).map((name) =>
      [name, 3])), largestGap: 'Synthetic preview values gap.' },
  };
  const result = mergeSkippedOnboarding({ onboarding: saved, onboardingDraft: undefined,
    calendarByDate: {} }, {
    bestPossibleSelf: { writeup: '', domains: Object.fromEntries(Object.keys(domains)
      .map((name) => [name, ''])) },
    quadrantGap: { alignment: { Relationships: 5 } },
  }, true);
  assert.equal(result.bestPossibleSelf.writeup, 'Real BPS essay');
  assert.deepEqual(result.bestPossibleSelf.domains, domains);
  assert.equal(result.currentSelf.writeup, '');
  assert.deepEqual(result.quadrantGap.alignment, { Relationships: 5 });
  assert.equal(result.quadrantGap.largestGap, '');
});

test('dated calendar events carry the selected local date despite UTC rollover', () => {
  const events = parseCalendarEvents([{
    id: 'evening', title: 'Dinner',
    start: '2026-12-01T01:00:00Z', end: '2026-12-01T02:00:00Z',
    dateKey: '2026-11-30',
  }], '2026-11-30');
  assert.equal(events[0].dateKey, '2026-11-30');
  assert.throws(() => parseCalendarEvents([{
    ...events[0], dateKey: '2026-12-01',
  }], '2026-11-30'), /must belong to 2026-11-30/);
  assert.throws(() => parseCalendarEvents([{
    ...events[0], dateKey: undefined,
  }], '2026-11-30'), /must belong to 2026-11-30/);
});

test('demographics require an adult birth date and a selected ISO country', () => {
  const valid = {
    birthDate: '1990-02-28', gender: 'prefer_not_to_say',
    country: 'US', education: 'bachelors',
  };
  assert.deepEqual(parseDemographics(valid), valid);
  assert.equal(parseDemographics({ ...valid, birthDate: '2000-02-29' }).birthDate,
    '2000-02-29');
  assert.deepEqual(parseDemographics({ ...valid, country: 'prefer_not_to_say' }).country,
    'prefer_not_to_say');
  const today = new Date();
  const minor = new Date(Date.UTC(today.getUTCFullYear() - 17,
    today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10);
  const tooOld = new Date(Date.UTC(today.getUTCFullYear() - 121,
    today.getUTCMonth(), today.getUTCDate())).toISOString().slice(0, 10);
  for (const birthDate of [minor, tooOld]) {
    assert.throws(() => parseDemographics({ ...valid, birthDate }),
      /adult participant/);
  }
  for (const birthDate of ['2026-02-30', '2001-02-29', '1990-13-01', 'not-a-date']) {
    assert.throws(() => parseDemographics({ ...valid, birthDate }),
      /valid birth date|birthDate is too long/);
  }
  assert.throws(() => parseDemographics({ ...valid, education: 'unknown' }),
    /valid education/);
  assert.throws(() => parseDemographics({ ...valid, country: '' }),
    /valid country/);
  assert.throws(() => parseDemographics({ ...valid, country: 'ZZ' }),
    /valid country/);
  assert.throws(() => parseDemographics({ ...valid, country: 'us' }),
    /valid country/);
});

test('document capacity counts existing and new nested responses in UTF-8', () => {
  const existing = { sessions: { first: { data: { response: 'a'.repeat(500000) } } } };
  const patch = { sessions: { second: { data: { response: 'b'.repeat(350000) } } } };
  assert.throws(() => ensureDocumentCapacity(existing, patch), /Study record is full/);
  assert.doesNotThrow(() => ensureDocumentCapacity(existing, {
    sessions: { second: { data: { response: 'b'.repeat(100000) } } },
  }));
  assert.throws(() => ensureDocumentCapacity({}, {
    onboarding: { essay: '🙂'.repeat(210000) },
  }), /Study record is full/);
});
