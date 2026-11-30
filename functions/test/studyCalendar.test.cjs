const assert = require('node:assert/strict');
const test = require('node:test');
const {
  isCalendarDateKey, reflectionUsesDate, MAX_CALENDAR_DAYS, MAX_EVENTS_PER_DAY,
} = require('../lib/studyCalendar.js');

test('local calendar keys reject impossible days and noncanonical dates', () => {
  assert.equal(isCalendarDateKey('2024-02-29'), true);
  assert.equal(isCalendarDateKey('2025-02-29'), false);
  assert.equal(isCalendarDateKey('2026-11-30'), true);
  assert.equal(isCalendarDateKey('2026-2-03'), false);
  assert.equal(isCalendarDateKey('2026-11-31'), false);
  assert.equal(isCalendarDateKey('2026-11-30T00:00:00Z'), false);
});

test('a calendar day locks only after a completed reflection uses it', () => {
  const sessions = {
    reflection_baseline: {
      data: { day: '2026-11-29', eventId: 'one' },
      completedAt: '2026-11-30T12:00:00Z',
    },
    reflection_active: { data: { day: '2026-11-28' } },
    challenge_active: {
      data: { day: '2026-11-27' },
      completedAt: '2026-11-30T12:00:00Z',
    },
  };
  assert.equal(reflectionUsesDate(sessions, '2026-11-29'), true);
  assert.equal(reflectionUsesDate(sessions, '2026-11-28'), false);
  assert.equal(reflectionUsesDate(sessions, '2026-11-27'), false);
});

test('calendar limits bound data retained in one participant document', () => {
  assert.equal(MAX_CALENDAR_DAYS, 7);
  assert.equal(MAX_EVENTS_PER_DAY, 15);
});
