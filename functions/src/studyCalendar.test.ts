import assert from 'node:assert/strict';
import test from 'node:test';
import { reflectionReferencedEventIds } from './studyCalendar';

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
      ] },
    },
  };
  const draft = { day: '2026-12-01', eventReflections: {
    'draft-only': { affectDuring: 4 },
  } };
  assert.deepEqual([...reflectionReferencedEventIds(sessions, draft, '2026-12-01')].sort(),
    ['draft-only', 'old-baseline-event', 'rated-one', 'rated-two']);
  assert.deepEqual([...reflectionReferencedEventIds(sessions, draft, '2026-12-02')], []);
});

test('unfinished sessions do not lock calendar events', () => {
  assert.deepEqual([...reflectionReferencedEventIds({
    reflection_active: { data: { day: '2026-12-01', events: [{ eventId: 'unused' }] } },
  }, undefined, '2026-12-01')], []);
});
