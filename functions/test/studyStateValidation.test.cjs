const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ensureDocumentCapacity, parseCalendarEvents, parseDemographics,
} = require('../lib/studyState.js');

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

test('demographics accept only listed categories and a short country response', () => {
  const valid = {
    ageRange: '25-34', gender: 'prefer_not_to_say',
    country: 'United States', education: 'bachelors',
  };
  assert.deepEqual(parseDemographics(valid), valid);
  assert.throws(() => parseDemographics({ ...valid, ageRange: '17' }),
    /valid ageRange/);
  assert.throws(() => parseDemographics({ ...valid, education: 'unknown' }),
    /valid education/);
  assert.throws(() => parseDemographics({ ...valid, country: '' }),
    /Country is required/);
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
