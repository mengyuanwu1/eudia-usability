import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSyntheticFixture } from './seed-eudia-test-firestore.mjs';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const {
  normalizeStoredProfile, parseValuesAlignment, parseQuadrantActions,
  parseCalendarEvents, parseCalendarTiming,
} = require('../functions/lib/studyState.js');

test('synthetic record uses the current onboarding schema and opens as an admin preview', () => {
  let counter = 0;
  const fixture = buildSyntheticFixture({
    now: new Date('2026-12-03T18:00:00Z'),
    eventId: () => `synthetic-test-${++counter}`,
  });
  assert.equal(fixture.schemaVersion, 5);
  assert.equal('analysisSchemaVersion' in fixture, false);
  assert.match(fixture.analysisRunId, /^[a-f0-9]{32}$/);
  assert.deepEqual(fixture.participant, { source: 'preview' });
  assert.equal(fixture.protocol.assignmentStrategy, 'fixed_admin');
  assert.deepEqual(fixture.protocol.exerciseOrder,
    ['reflection', 'philosophy', 'challenge']);
  assert.equal('sessionOrder' in fixture.protocol, false);
  assert.equal('conditionOrder' in fixture.protocol, false);
  assert.deepEqual(fixture.sessions, {});
  assert.deepEqual(fixture.sessionAnalysis, {});
  assert.deepEqual(fixture.surveys, { postIntervention: {} });
  assert.equal(fixture.onboardingSavedAt instanceof Date, true);
  assert.equal(fixture.onboarding.bestPossibleSelf.writeup.startsWith('Synthetic Eudia test profile:'), true);
  assert.match(fixture.onboarding.currentSelf.writeup, /inventory operations/);

  const normalized = normalizeStoredProfile(fixture.onboarding);
  assert.equal(normalized.bestPossibleSelf.writeup, fixture.onboarding.bestPossibleSelf.writeup);
  assert.equal(normalized.currentSelf.writeup, fixture.onboarding.currentSelf.writeup);
  assert.deepEqual(Object.keys(normalized.bestPossibleSelf.domains), [
    'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
  ]);
  parseValuesAlignment(fixture.onboarding.quadrantGap, true);
  parseQuadrantActions(fixture.onboarding.quadrantGap.actions, true);
  assert.equal(normalized.quadrantGap.actions.userInput.length, 5);
});

test('synthetic calendar has valid, distinct events and next-day sleep', () => {
  let counter = 0;
  const fixture = buildSyntheticFixture({
    eventId: () => `synthetic-test-${++counter}`,
  });
  const [dateKey, day] = Object.entries(fixture.onboarding.calendarByDate)[0];
  assert.equal(dateKey, '2026-12-02');
  assert.deepEqual(parseCalendarTiming(day), { wakeTime: '07:15', bedTime: '23:15' });
  const events = parseCalendarEvents(day.events, dateKey);
  assert.equal(events.length, 9);
  assert.equal(new Set(events.map(({ id }) => id)).size, events.length);
  assert.equal(events[0].id, `system-wake:${dateKey}`);
  assert.equal(events.at(-1).id, `system-sleep:${dateKey}`);
  assert.equal(events.every((event) => event.dateKey === dateKey &&
    Date.parse(event.end) > Date.parse(event.start)), true);
  assert.equal(events.every((event, index) => index === 0 ||
    Date.parse(event.start) >= Date.parse(events[index - 1].end)), true);
  assert.equal(new Date(events.at(-1).end).toISOString(), '2026-12-03T05:15:00.000Z');
});
