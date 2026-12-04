import assert from 'node:assert/strict';
import test from 'node:test';
import { reflectionReferencedEventIds, sameEventIdSet } from './studyCalendar';

test('calendar edits retain event IDs referenced by saved responses and an active draft', () => {
  const sessions = {
    reflection_baseline: {
      completedAt: '2026-12-01T10:00:00Z',
      data: { day: '2026-12-01', eventId: 'old-baseline-event', reflection: 'A day.' },
    },
    reflection_active: {
      completedAt: '2026-12-01T11:00:00Z',
      data: { day: '2026-12-01', events: [
        { eventId: 'rated-one' }, { eventId: 'rated-two' },
      ], skippedEventIds: ['skipped-one'] },
    },
  };
  const draft = { day: '2026-12-01', eventReflections: {
    'draft-only': { affectDuring: 4 },
  } };
  assert.deepEqual([...reflectionReferencedEventIds(sessions, draft, '2026-12-01')].sort(),
    ['draft-only', 'old-baseline-event', 'rated-one', 'rated-two', 'skipped-one']);
  assert.deepEqual([...reflectionReferencedEventIds(sessions, draft, '2026-12-02')], []);
});

test('unfinished sessions do not lock calendar events', () => {
  assert.deepEqual([...reflectionReferencedEventIds({
    reflection_active: { data: { day: '2026-12-01', events: [{ eventId: 'unused' }] } },
  }, undefined, '2026-12-01')], []);
});

test('completed per-event baseline references reflected and skipped event IDs', () => {
  const sessions = { reflection_baseline: {
    completedAt: '2026-12-01T10:00:00Z',
    data: { day: '2026-12-01', eventReflections: [
      { eventId: 'system-wake:2026-12-01', reflection: 'I woke up rested.', skipped: false },
      { eventId: 'meeting', skipped: true },
      { eventId: 'system-sleep:2026-12-01', skipped: true },
    ] },
  } };
  assert.deepEqual([...reflectionReferencedEventIds(sessions, undefined, '2026-12-01')],
    ['system-wake:2026-12-01', 'meeting', 'system-sleep:2026-12-01']);
});

test('calendar detail edits keep every baseline event ID, regardless of order', () => {
  const existing = [{ id: 'wake' }, { id: 'meeting' }, { id: 'sleep' }];
  assert.equal(sameEventIdSet(existing,
    [{ id: 'sleep' }, { id: 'meeting' }, { id: 'wake' }]), true);
  assert.equal(sameEventIdSet(existing,
    [{ id: 'wake' }, { id: 'meeting' }, { id: 'sleep' }, { id: 'new' }]), false);
  assert.equal(sameEventIdSet(existing, [{ id: 'wake' }, { id: 'sleep' }]), false);
  assert.equal(sameEventIdSet(existing,
    [{ id: 'wake' }, { id: 'wake' }, { id: 'sleep' }]), false);
});
