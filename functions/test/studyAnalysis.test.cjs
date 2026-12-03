const assert = require('node:assert/strict');
const test = require('node:test');
const { SESSION_ORDER, PROTOCOL, sessionCompleteForProgress,
  summarizeSession } = require('../lib/studyAnalysis.js');

test('all six activity versions require their check-in for progression', () => {
  const completedAt = '2026-11-28T12:00:00Z';
  assert.equal(sessionCompleteForProgress('reflection_baseline', { completedAt }), false);
  assert.equal(sessionCompleteForProgress('reflection_active', { completedAt }), false);
  assert.equal(sessionCompleteForProgress('reflection_active', {
    completedAt, surveySubmittedAt: '2026-11-28T12:03:00Z',
  }), true);
  assert.equal(sessionCompleteForProgress('reflection_baseline', {
    completedAt, surveySubmittedAt: '2026-11-28T12:03:00Z',
  }), true);
  assert.equal(sessionCompleteForProgress('reflection_baseline', undefined), false);
});

test('protocol fixes all six baseline then active sessions', () => {
  assert.deepEqual(SESSION_ORDER, [
    'reflection_baseline', 'reflection_active',
    'philosophy_baseline', 'philosophy_active',
    'challenge_baseline', 'challenge_active',
  ]);
  assert.deepEqual(PROTOCOL.conditionOrder, ['baseline', 'active']);
});

test('session summary preserves ratings but omits reflective text and comments', () => {
  const summary = summarizeSession(
    'philosophy_active', '2026-11-28T12:00:00Z',
    { userMessage: 'SECRET REFLECTION' },
    { helpful: 7, relevant: 6, clarity: 5, motivation: 4,
      comment: 'SECRET COMMENT' },
    '2026-11-28T12:02:00Z',
  );
  assert.equal(summary.intervention, 'philosophy');
  assert.equal(summary.condition, 'active');
  assert.equal(summary.orderIndex, 3);
  assert.equal('adminSkipped' in summary, false);
  assert.equal(summary.survey.helpful, 7);
  assert.equal(JSON.stringify(summary).includes('SECRET'), false);
});

test('skipped session summary records timestamp without ratings or marker', () => {
  const skippedAt = '2026-11-28T12:00:00Z';
  const summary = summarizeSession('reflection_baseline', skippedAt,
    {}, undefined, undefined, PROTOCOL, skippedAt);
  assert.equal(summary.skippedAt, skippedAt);
  assert.equal(summary.survey, undefined);
  assert.equal('adminSkipped' in summary, false);
});
