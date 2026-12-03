const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ensureDocumentCapacity, parseBestPossibleSelfDraft, parseCalendarEvents, parseDemographics,
} = require('../lib/studyState.js');

test('Best Possible Self checkpoint accepts a trimmed essay and optional bounded review fields', () => {
  assert.deepEqual(parseBestPossibleSelfDraft({ essay: '  My future self  ' }), {
    essay: 'My future self',
  });
  assert.deepEqual(parseBestPossibleSelfDraft({
    essay: '  My future self  ',
    domains: { 'Work & Learning': '  More purposeful work  ' },
    goal: '  Call a friend  ',
  }), {
    essay: 'My future self',
    domains: {
      'Work & Learning': 'More purposeful work',
      'Leisure & Enjoyment': '',
      Relationships: '',
      'Growth & Well-being': '',
    },
    goal: 'Call a friend',
  });
  assert.throws(() => parseBestPossibleSelfDraft({ essay: '  ' }),
    /Write your Best Possible Self first/);
  assert.throws(() => parseBestPossibleSelfDraft({ essay: 'x'.repeat(12001) }),
    /Best Possible Self is too long/);
  assert.throws(() => parseBestPossibleSelfDraft({ essay: 'valid', goal: 'x'.repeat(1001) }),
    /Goal is too long/);
  assert.throws(() => parseBestPossibleSelfDraft({
    essay: 'valid', domains: { Relationships: 'x'.repeat(3001) },
  }), /Relationships is too long/);
  assert.throws(() => parseBestPossibleSelfDraft({ essay: 'valid', domains: [] }),
    /domains must be an object/);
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
