const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ensureDocumentCapacity, mergeOnboardingProgress, parseBestPossibleSelfDraft,
  parseCalendarEvents, parseCalendarSetup, parseCalendarTiming,
  normalizeStoredCalendarSetupDraft, parseDemographics, parseOnboardingProgress,
  parseAdminSkipOnboarding, normalizeStoredProfile, normalizeStoredOnboardingDraft,
  mergeSkippedOnboarding, materializeOnboardingProgress, completedOnboarding,
  validateOnboardingProgressStage, parseGapInsights, parseImportanceOrder,
  parseEditedGaps, parseValuesAlignment, parseQuadrantActions,
  validateBaselineReflection, parseReflectionActiveDraft,
  validateActiveReflection, normalizeStoredReflectionActiveDraft,
} = require('../lib/studyState.js');

test('new baseline responses must account for every saved event', () => {
  const ids = new Set(['calendar-event-1']);
  assert.throws(() => validateBaselineReflection({
    day: '2026-11-27', reflection: 'I spent the day with friends and felt rested.',
  }, ids), /unsupported field/);
  assert.throws(() => validateBaselineReflection({
    day: '2026-11-27', eventId: 'calendar-event-1', reflection: 'An older response.',
  }, ids), /unsupported field/);
  assert.doesNotThrow(() => validateBaselineReflection({
    day: '2026-11-27', eventReflections: [
      { eventId: 'calendar-event-1', skipped: false, reflection: 'An answer.' },
    ],
  }, ids));
  assert.throws(() => validateBaselineReflection({
    day: '2026-11-27', eventReflections: [
      { eventId: 'other-day', skipped: true },
    ],
  }, ids), /distinct events/);
});

test('active reflection checkpoints require three completed ratings per confirmed stage', () => {
  const ids = new Set(['one', 'two', 'three', 'four']);
  const during = Object.fromEntries(['one', 'two', 'three'].map((eventId) =>
    [eventId, { affectDuring: 3, arousalDuring: 4 }]));
  const input = { day: '2026-11-27', phase: 'alignment', eventReflections: {
    ...during, four: { affectDuring: 1 },
  } };
  assert.deepEqual(parseReflectionActiveDraft(input, ids).eventReflections.four,
    { affectDuring: 1 });
  assert.throws(() => parseReflectionActiveDraft({ ...input,
    eventReflections: { one: during.one, two: during.two },
  }, ids), /at least three events/);
  assert.throws(() => parseReflectionActiveDraft({ ...input,
    eventReflections: { ...during, unknown: { affectDuring: 2 } },
  }, ids), /saved calendar date/);
  const aligned = Object.fromEntries(Object.entries(during).map(([id, item]) =>
    [id, { ...item, alignment: 5 }]));
  assert.doesNotThrow(() => parseReflectionActiveDraft({ ...input,
    phase: 'now', eventReflections: aligned,
  }, ids));
  assert.throws(() => parseReflectionActiveDraft({ ...input,
    phase: 'now', eventReflections: during,
  }, ids), /meaning/);
  assert.deepEqual(parseReflectionActiveDraft({ day: input.day,
    phase: 'during', eventReflections: {},
  }, ids).eventReflections, {});
  assert.equal(normalizeStoredReflectionActiveDraft({ ...input,
    updatedAt: '2026-11-28T12:00:00Z',
  }, [...ids].map((id) => ({ id }))).phase, 'alignment');
});

test('selection is resumable before rating, and every chosen event is required at each step', () => {
  const selectedEventIds = ['one', 'two', 'three', 'four'];
  const ids = new Set([...selectedEventIds, 'five']);
  const input = { day: '2026-11-27', phase: 'during', selectedEventIds: [...selectedEventIds].reverse(),
    eventReflections: { five: { skipped: true } } };
  const initial = parseReflectionActiveDraft(input, ids);
  assert.deepEqual(initial.selectedEventIds, selectedEventIds);
  assert.deepEqual(initial.eventReflections.four, {});
  const resumed = normalizeStoredReflectionActiveDraft({ ...initial, updatedAt: '2026-11-28T12:00:00Z' },
    [...ids].map(id => ({ id })));
  assert.deepEqual(resumed.selectedEventIds, selectedEventIds);
  for (const selection of [null, 'one', ['one', 'two'], ['one', 'two', 'two'], ['one', 'two', 'unknown'],
    [...selectedEventIds, 'five']]) {
    assert.throws(() => parseReflectionActiveDraft({ ...input, selectedEventIds: selection }, ids));
  }
  assert.throws(() => parseReflectionActiveDraft({ ...input, eventReflections: {} }, ids));
  const during = { affectDuring: 3, arousalDuring: 4 };
  const meaning = { ...during, meaningRating: 5 };
  const full = { ...meaning, affectNow: 1, arousalNow: 2 };
  const ratings = { one: full, two: full, three: full, five: { skipped: true } };
  for (const [phase, incomplete, complete] of [
    ['alignment', {}, during], ['now', during, meaning], ['chat', meaning, full],
  ]) {
    assert.throws(() => parseReflectionActiveDraft({ ...input, phase,
      eventReflections: { ...ratings, four: incomplete } }, ids), /each selected event/);
    assert.doesNotThrow(() => parseReflectionActiveDraft({ ...input, phase,
      eventReflections: { ...ratings, four: complete } }, ids));
  }
  const final = { selectedEventIds, events: selectedEventIds.map(eventId => ({ eventId, ...full })),
    skippedEventIds: ['five'], chatStatus: 'unavailable', messages: [] };
  assert.doesNotThrow(() => validateActiveReflection(final, ids));
  assert.throws(() => validateActiveReflection({ ...final, skippedEventIds: [] }, ids));
  assert.throws(() => validateActiveReflection({ ...final, events: final.events.slice(0, 3),
    skippedEventIds: ['four', 'five'] }, ids));
});

test('active reflection final response requires three distinct fully rated events', () => {
  const ids = new Set(['one', 'two', 'three']);
  const event = (eventId) => ({ eventId, affectDuring: 2, arousalDuring: 3,
    alignment: 4, affectNow: 5, arousalNow: 1 });
  assert.doesNotThrow(() => validateActiveReflection({ chatStatus: 'unavailable', messages: [], events: [
    event('one'), event('two'), event('three'),
  ] }, ids));
  assert.throws(() => validateActiveReflection({ chatStatus: 'unavailable', messages: [], events: [
    event('one'), event('two'),
  ] }, ids), /at least three/);
  assert.throws(() => validateActiveReflection({ chatStatus: 'unavailable', messages: [], events: [
    event('one'), event('one'), event('three'),
  ] }, ids), /distinct/);
  assert.throws(() => validateActiveReflection({ chatStatus: 'unavailable', messages: [], events: [
    event('one'), event('two'), { ...event('three'), affectNow: undefined },
  ] }, ids), /all five ratings/);
});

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
const alignmentSections = Object.fromEntries(Object.keys(domains).map((domain) => [domain, {
  gapRating: { userInput: 3, modelPredict: domain === 'Relationships' ? 2 : 3 },
  gapExisting: { userInput: `My current ${domain} gap.`,
    modelPredict: `${domain} is still developing.` },
}]));
const modelActions = Array.from({ length: 5 }, (_, index) => ({
  id: `action-${index + 1}`, text: `Potential action ${index + 1}`,
}));
const userActions = modelActions.map((action, index) => ({
  ...action, text: `My action ${index + 1}`, rank: 5 - index,
}));

test('onboarding stores user and model ratings and gaps without duplicate insight fields', () => {
  const input = parseOnboardingProgress({ stage: 'quadrant_actions', quadrantGap: {
    alignment: alignmentSections, importanceOrder,
  } });
  const draft = mergeOnboardingProgress({ onboardingDraft: {
    stage: 'current_self_domains',
    bestPossibleSelf: { writeup: 'Future', domains, updatedAt: 'prior' },
    currentSelf: { writeup: 'Now', domains, updatedAt: 'prior' },
  } }, input, 'now');
  assert.deepEqual(draft.quadrantGap.alignment, alignmentSections);
  assert.deepEqual(draft.quadrantGap.importanceOrder, importanceOrder);
  assert.doesNotThrow(() => validateOnboardingProgressStage({}, draft));
  const profile = materializeOnboardingProgress({ calendarByDate: {} }, input, draft);
  assert.deepEqual(profile.quadrantGap.alignment, alignmentSections);
  assert.deepEqual(profile.quadrantGap.importanceOrder, importanceOrder);
  assert.equal('insights' in profile.quadrantGap, false);
  assert.equal('suggestedAlignment' in profile.quadrantGap, false);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.alignment, alignmentSections);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.importanceOrder,
    importanceOrder);
  assert.deepEqual(normalizeStoredOnboardingDraft(draft).quadrantGap.alignment,
    alignmentSections);
});

test('legacy gap fields convert to nested user and model pairs', () => {
  const oldAlignment = Object.fromEntries(Object.keys(domains).map((domain) => [domain, 3]));
  const converted = parseValuesAlignment({ alignment: oldAlignment,
    suggestedAlignment: { ...oldAlignment, Relationships: 2 },
    insights: gapInsights, editedGaps: { Relationships: 'My gap.' },
  }, true);
  assert.equal(converted.Relationships.gapRating.userInput, 3);
  assert.equal(converted.Relationships.gapRating.modelPredict, 2);
  assert.equal(converted.Relationships.gapExisting.userInput, 'My gap.');
  assert.equal(converted.Relationships.gapExisting.modelPredict,
    gapInsights.Relationships.gap);
  assert.equal('insights' in converted, false);
});

test('action ranking checkpoint preserves original model items and participant edits', () => {
  const saved = {
    bestPossibleSelf: { writeup: 'Future', domains },
    currentSelf: { writeup: 'Now', domains },
    quadrantGap: { alignment: alignmentSections, importanceOrder },
  };
  const first = mergeOnboardingProgress({ onboarding: saved },
    parseOnboardingProgress({ stage: 'quadrant_actions', quadrantGap: {
      actions: { modelPredict: modelActions },
    } }), 'first');
  assert.doesNotThrow(() => validateOnboardingProgressStage({ onboarding: saved }, first));
  const userInput = parseOnboardingProgress({ stage: 'quadrant_actions', quadrantGap: {
    actions: { userInput: userActions },
  } });
  const second = mergeOnboardingProgress({ onboarding: saved, onboardingDraft: first },
    userInput, 'second');
  assert.deepEqual(second.quadrantGap.actions.modelPredict, modelActions);
  assert.equal(second.quadrantGap.actions.userInput[0].rank, 1);
  assert.equal(second.quadrantGap.actions.userInput[0].id, 'action-5');
  const profile = materializeOnboardingProgress({ onboarding: saved,
    calendarByDate: {} }, userInput, second);
  assert.deepEqual(profile.quadrantGap.actions.modelPredict, modelActions);
  assert.deepEqual(normalizeStoredProfile(profile).quadrantGap.actions.userInput,
    second.quadrantGap.actions.userInput);
  const reset = parseOnboardingProgress({ stage: 'quadrant_actions', quadrantGap: {
    alignment: alignmentSections, actions: { modelPredict: [], userInput: [] },
  } });
  const cleared = mergeOnboardingProgress({ onboarding: profile, onboardingDraft: second },
    reset, 'changed-gap');
  assert.deepEqual(cleared.quadrantGap.actions, { modelPredict: [], userInput: [] });
  assert.doesNotThrow(() => validateOnboardingProgressStage({ onboarding: profile }, cleared));
  assert.throws(() => parseQuadrantActions(cleared.quadrantGap.actions, true),
    /exactly five/);
});

test('gap details and ranked actions reject malformed values', () => {
  assert.deepEqual(parseGapInsights(gapInsights), gapInsights);
  assert.deepEqual(parseGapInsights(Object.fromEntries(Object.keys(domains).map((domain) =>
    [domain, { gap: `Current gap in ${domain}.` }]))),
  Object.fromEntries(Object.keys(domains).map((domain) =>
    [domain, { gap: `Current gap in ${domain}.` }])));
  assert.deepEqual(parseEditedGaps({ Relationships: '' }), { Relationships: '' });
  assert.deepEqual(parseImportanceOrder(importanceOrder), importanceOrder);
  assert.deepEqual(parseQuadrantActions({ modelPredict: modelActions,
    userInput: userActions }, true).userInput.map((action) => action.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseQuadrantActions({ modelPredict: [], userInput: userActions }, true)
    .modelPredict, []);
  assert.throws(() => parseQuadrantActions({ userInput: userActions.slice(0, 4) }, true),
    /exactly five/);
  assert.throws(() => parseQuadrantActions({ userInput: userActions.map((item) => ({
    ...item, rank: 1,
  })) }, true), /Rank each action/);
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
  assert.throws(() => parseValuesAlignment({ alignment: { ...alignmentSections,
    Relationships: { ...alignmentSections.Relationships,
      gapExisting: { userInput: 'x'.repeat(501) } },
  } }), /too long/);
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
  }), /section must be an object/);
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
  assert.equal(input.quadrantGap.alignment.Relationships.gapRating.userInput, 4);
  assert.equal(input.quadrantGap.alignment.Relationships.gapRating.modelPredict, 3);
  assert.equal('suggestedAlignment' in input.quadrantGap, false);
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
  const result = mergeSkippedOnboarding({ onboarding: normalizeStoredProfile(saved), onboardingDraft: undefined,
    calendarByDate: {} }, {
    bestPossibleSelf: { writeup: '', domains: Object.fromEntries(Object.keys(domains)
      .map((name) => [name, ''])) },
    quadrantGap: { alignment: { Relationships: {
      gapRating: { userInput: 5 }, gapExisting: {},
    } } },
  }, true);
  assert.equal(result.bestPossibleSelf.writeup, 'Real BPS essay');
  assert.deepEqual(result.bestPossibleSelf.domains, domains);
  assert.equal(result.currentSelf.writeup, '');
  assert.deepEqual(result.quadrantGap.alignment, { Relationships: {
    gapRating: { userInput: 5 }, gapExisting: {},
  } });
  assert.equal('largestGap' in result.quadrantGap, false);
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

test('calendar sleep times are paired local clock values, including after midnight', () => {
  assert.deepEqual(parseCalendarTiming({ wakeTime: '07:15', bedTime: '00:45' }),
    { wakeTime: '07:15', bedTime: '00:45' });
  assert.equal(parseCalendarTiming({}), undefined);
  assert.throws(() => parseCalendarTiming({ wakeTime: '07:15' }), /both wake and bed/);
  assert.throws(() => parseCalendarTiming({ wakeTime: '24:00', bedTime: '22:00' }), /valid local/);
  assert.throws(() => parseCalendarTiming({ wakeTime: '07:15', bedTime: '10:99' }), /valid local/);
});

test('calendar setup checkpoint requires a real date and both local times', () => {
  const valid = { dateKey: '2026-11-30', wakeTime: '07:15', bedTime: '00:45' };
  assert.deepEqual(parseCalendarSetup(valid), valid);
  assert.throws(() => parseCalendarSetup({ ...valid, dateKey: '2026-11-31' }));
  assert.throws(() => parseCalendarSetup({ ...valid, wakeTime: undefined }));
  assert.throws(() => parseCalendarSetup({ ...valid, bedTime: '24:00' }));
});

test('malformed saved calendar checkpoint is ignored on resume', () => {
  const valid = { dateKey: '2026-11-30', wakeTime: '07:15',
    bedTime: '00:45', savedAt: '2026-12-01T02:00:00Z' };
  const normalized = normalizeStoredCalendarSetupDraft(valid);
  assert.equal(normalized?.dateKey, valid.dateKey);
  assert.equal(normalized?.wakeTime, valid.wakeTime);
  assert.equal(normalized?.bedTime, valid.bedTime);
  assert.equal(normalizeStoredCalendarSetupDraft({ ...valid, dateKey: '2026-11-31' }), undefined);
  assert.equal(normalizeStoredCalendarSetupDraft({ ...valid, bedTime: '24:00' }), undefined);
  assert.equal(normalizeStoredCalendarSetupDraft({ ...valid, savedAt: 'not-a-date' }), undefined);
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
