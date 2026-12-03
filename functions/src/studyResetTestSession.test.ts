import assert from 'node:assert/strict';
import test from 'node:test';
import { PROTOCOL, SESSION_ORDER } from './studyAnalysis';
import { resetEudiaTestSessionState } from './studyState';

type ResetState = Parameters<typeof resetEudiaTestSessionState>[0];

function completedTestState(): ResetState {
  const sessions = Object.fromEntries(SESSION_ORDER.map((key) => [key, {
    data: { response: `saved ${key}` },
    completedAt: '2026-12-02T10:00:00.000Z',
    survey: { helpful: 4, relevant: 5, clarity: 6, motivation: 7 },
    surveySubmittedAt: '2026-12-02T10:05:00.000Z',
  }]));
  const postIntervention = Object.fromEntries(SESSION_ORDER.map((key) => [key, {
    answers: { helpful: 4, relevant: 5, clarity: 6, motivation: 7 },
    submittedAt: '2026-12-02T10:05:00.000Z',
  }]));
  return {
    protocolVersion: 1,
    protocol: PROTOCOL,
    participant: { source: 'preview' },
    startedAt: '2026-12-02T09:00:00.000Z',
    completedAt: '2026-12-02T12:00:00.000Z',
    onboarding: { bestPossibleSelf: { writeup: 'A future life', domains: {} },
      calendarByDate: { '2026-12-01': { events: [], savedAt: '2026-12-02' } } },
    calendarEvents: [{ id: 'one', title: 'A walk', start: '09:00', end: '09:30' }],
    calendarByDate: { '2026-12-01': { events: [], savedAt: '2026-12-02' } },
    reflectionActiveDraft: { day: '2026-12-01', phase: 'chat',
      eventReflections: {}, updatedAt: '2026-12-02' },
    challengeActiveDraft: { phase: 'proposal', proposal: {
      title: 'A small beginning', action: 'Write one sentence.',
      why: 'Writing matters to you.', durationMinutes: 5,
    }, updatedAt: '2026-12-02T11:00:00.000Z' },
    sessions,
    surveys: {
      postIntervention,
      comparative: { answers: { comment: 'Both were helpful.' },
        submittedAt: '2026-12-02T12:00:00.000Z' },
    },
    comparativeFeedback: { comment: 'Both were helpful.',
      submittedAt: '2026-12-02T12:00:00.000Z' },
  } as unknown as ResetState;
}

test('resetting any test version preserves all other versions and onboarding', () => {
  for (const key of SESSION_ORDER) {
    const original = completedTestState();
    const next = resetEudiaTestSessionState(original, key);
    assert.equal(next.sessions[key], undefined, key);
    assert.equal(next.surveys.postIntervention[key], undefined, key);
    for (const other of SESSION_ORDER.filter((candidate) => candidate !== key)) {
      assert.deepEqual(next.sessions[other], original.sessions[other], `${key}: ${other}`);
      assert.deepEqual(next.surveys.postIntervention[other],
        original.surveys.postIntervention[other], `${key}: ${other} survey`);
    }
    assert.equal(next.onboarding, original.onboarding);
    assert.equal(next.calendarByDate, original.calendarByDate);
    assert.equal(next.calendarEvents, original.calendarEvents);
    assert.equal(next.participant, original.participant);
    assert.equal(next.startedAt, original.startedAt);
    assert.equal(next.completedAt, undefined);
    assert.equal(next.comparativeFeedback, undefined);
    assert.equal(next.surveys.comparative, undefined);
    assert.equal(next.reflectionActiveDraft,
      key === 'reflection_active' ? undefined : original.reflectionActiveDraft);
    assert.equal(next.challengeActiveDraft,
      key === 'challenge_active' ? undefined : original.challengeActiveDraft);
    assert.ok(original.sessions[key], 'reset did not mutate original sessions');
    assert.ok(original.surveys.postIntervention[key],
      'reset did not mutate original surveys');
  }
});

test('resetting an unfinished active reflection clears its saved draft', () => {
  const original = completedTestState();
  delete original.sessions.reflection_active;
  delete original.surveys.postIntervention.reflection_active;
  const next = resetEudiaTestSessionState(original, 'reflection_active');
  assert.equal(next.reflectionActiveDraft, undefined);
  assert.ok(next.sessions.reflection_baseline);
  assert.equal(next.onboarding, original.onboarding);
});

test('resetting an unfinished active challenge clears its saved draft', () => {
  const original = completedTestState();
  delete original.sessions.challenge_active;
  delete original.surveys.postIntervention.challenge_active;
  const next = resetEudiaTestSessionState(original, 'challenge_active');
  assert.equal(next.challengeActiveDraft, undefined);
  assert.ok(next.sessions.challenge_baseline);
  assert.equal(next.onboarding, original.onboarding);
});
