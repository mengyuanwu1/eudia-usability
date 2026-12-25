import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeSession } from './studyAnalysis';
import { parseBaselineReflection, parseBaselineReflectionEdit } from './studyState';

const day = '2026-12-02';
const ids = new Set([`system-wake:${day}`, 'meeting', `system-sleep:${day}`]);

function response(eventReflections: unknown) {
  return { day, eventReflections };
}

test('baseline saves one explicit answer or skip for every calendar event', () => {
  const parsed = parseBaselineReflection(response([
    { eventId: 'meeting', skipped: false, reflection: '  I felt heard.  ' },
    { eventId: `system-sleep:${day}`, skipped: true },
    { eventId: `system-wake:${day}`, skipped: false,
      reflection: 'I had a quiet start.' },
  ]), ids);
  assert.deepEqual(parsed, { day, eventReflections: [
    { eventId: `system-wake:${day}`, skipped: false,
      reflection: 'I had a quiet start.' },
    { eventId: 'meeting', skipped: false, reflection: 'I felt heard.' },
    { eventId: `system-sleep:${day}`, skipped: true },
  ] });
  assert.deepEqual(summarizeSession('reflection_baseline', '2026-12-03T00:00:00Z', parsed),
    {
      sessionKey: 'reflection_baseline', intervention: 'reflection',
      condition: 'baseline',
      completedAt: '2026-12-03T00:00:00Z',
      reflectedEventCount: 2, skippedEventCount: 1,
    });
});

test('legacy tabs can still submit explicit skips for the entire day', () => {
  const parsed = parseBaselineReflection(response([...ids].map((eventId) =>
    ({ eventId, skipped: true }))), ids);
  assert.equal(parsed.eventReflections.length, 3);
  assert.equal(summarizeSession('reflection_baseline', '2026-12-03T00:00:00Z', parsed)
    .skippedEventCount, 3);
});

test('the new baseline requires reflections on precisely the three or more chosen events', () => {
  const calendar = new Set(['walk', 'lunch', 'class', 'visit', 'sleep']);
  const selectedEventIds = ['visit', 'class', 'walk', 'lunch'];
  const eventReflections = [...calendar].map(eventId => eventId === 'sleep'
    ? { eventId, skipped: true }
    : { eventId, skipped: false, reflection: 'I noticed my surroundings.' });
  const input = { day, eventReflections, selectedEventIds };
  assert.deepEqual(parseBaselineReflection(input, calendar), { day, eventReflections });
  assert.deepEqual(parseBaselineReflectionEdit(input, response([]), calendar), { day, eventReflections });
  for (const selection of [null, [], ['walk', 'lunch'], ['walk', 'lunch', 'class'],
    ['walk', 'lunch', 'class', 'sleep'], [...selectedEventIds, 'walk'], [...selectedEventIds, 'unknown']]) {
    assert.throws(() => parseBaselineReflection({ ...input, selectedEventIds: selection }, calendar));
  }
  assert.throws(() => parseBaselineReflection({ ...input,
    eventReflections: eventReflections.map(({ eventId }) => ({ eventId, skipped: true })) }, calendar));
});

test('baseline rejects missing, duplicate, foreign, or ambiguous event answers', () => {
  const valid = [...ids].map((eventId) => ({ eventId, skipped: true }));
  const rejected = [
    valid.slice(1),
    [valid[0], valid[0], valid[2]],
    [valid[0], { eventId: 'foreign', skipped: true }, valid[2]],
    [valid[0], { eventId: 'meeting', skipped: false, reflection: '   ' }, valid[2]],
    [valid[0], { eventId: 'meeting', skipped: true, reflection: 'A note' }, valid[2]],
    [valid[0], { eventId: 'meeting', reflection: 'A note' }, valid[2]],
    [valid[0], { eventId: 'meeting', skipped: false, reflection: 'x'.repeat(2001) },
      valid[2]],
    [valid[0], { eventId: 'meeting', skipped: true, extra: 'hidden' }, valid[2]],
  ];
  for (const items of rejected) {
    assert.throws(() => parseBaselineReflection(response(items), ids));
  }
  assert.throws(() => parseBaselineReflection({ ...response(valid), reflection: 'bypass' }, ids));
});

test('legacy overall reflections keep their text-free summary without event counts', () => {
  const summary = summarizeSession('reflection_baseline', '2026-12-03T00:00:00Z',
    { day, reflection: 'An earlier saved reflection.' });
  assert.equal(summary.reflectedEventCount, undefined);
  assert.equal(summary.skippedEventCount, undefined);
});

test('only a previously saved legacy baseline can edit the old overall textbox', () => {
  const legacy = { day, reflection: 'A saved day.' };
  assert.deepEqual(parseBaselineReflectionEdit(
    { day, reflection: '  A revised day.  ' }, legacy, ids),
  { day, reflection: 'A revised day.' });
  assert.throws(() => parseBaselineReflectionEdit(
    { day, reflection: 'A revised day.' }, { day, eventReflections: [] }, ids));
  assert.throws(() => parseBaselineReflectionEdit(
    { day, reflection: '   ' }, legacy, ids));
});

test('adding event responses keeps a legacy note attached to its original date across later edits', () => {
  const saved = { day: '2026-11-29', reflection: 'My whole day.' };
  const eventReflections = [...ids].map(eventId => ({ eventId, skipped: false, reflection: 'One event.' }));
  const selected = { day, eventReflections, selectedEventIds: [...ids] };
  const converted = parseBaselineReflectionEdit(selected, saved, ids);
  assert.deepEqual(converted, { day, eventReflections, reflection: saved.reflection, reflectionDay: saved.day });
  const revised = parseBaselineReflectionEdit(
    { ...selected, reflection: '  New wording.  ' }, converted, ids);
  assert.deepEqual(revised, { ...converted, reflection: 'New wording.' });
  assert.deepEqual(parseBaselineReflectionEdit(selected, revised, ids), revised);
  const moved = { ...selected, day: '2026-12-03' };
  assert.deepEqual(parseBaselineReflectionEdit(moved, revised, ids), { ...revised, day: moved.day });
  assert.deepEqual(parseBaselineReflectionEdit({ ...selected, day: saved.day }, revised, ids),
    { day: saved.day, eventReflections, reflection: 'New wording.' });
  assert.throws(() => parseBaselineReflectionEdit({ ...selected, reflectionDay: day }, saved, ids));
  assert.throws(() => parseBaselineReflectionEdit({ ...selected, reflection: 'Unexpected note' }, response([]), ids));
  assert.throws(() => parseBaselineReflectionEdit({ day, reflection: 'Stale overall tab.' }, revised, ids));
  assert.throws(() => parseBaselineReflectionEdit({ ...selected, selectedEventIds: ['meeting'] }, saved, ids));
  for (const invalid of [null, 2, '   ', 'x'.repeat(12001)]) {
    assert.throws(() => parseBaselineReflectionEdit({ ...selected, reflection: invalid }, saved, ids));
  }
});
