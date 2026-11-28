import assert from 'node:assert/strict';
import test from 'node:test';
import { projectRun, SESSION_ORDER } from './export-study-data.mjs';

const runPath = 'users/disposableAnonymousUid/studyRuns/web-pilot-v1';
const paid = {
  analysisRunId: '0123456789abcdef0123456789abcdef',
  analysisSchemaVersion: 1,
  protocolVersion: 1,
  launchContext: {
    source: 'prolific', prolificPid: 'A1B2C3D4E5F6G7H8I9J0K1L2',
    verified: false,
  },
  onboarding: { essay: 'PRIVATE ESSAY', domains: {}, goal: 'PRIVATE GOAL' },
  calendarEvents: [{ id: 'one', title: 'PRIVATE CALENDAR', notes: 'PRIVATE NOTES' }],
  sessions: {
    reflection_baseline: {
      data: { reflection: 'PRIVATE REFLECTION', answer: 'PRIVATE RESPONSE' },
      completedAt: '2026-11-28T12:00:00Z',
      survey: { helpful: 6, relevant: 5, clarity: 4, motivation: 3,
        comment: 'PRIVATE COMMENT' },
      surveySubmittedAt: '2026-11-28T12:02:00Z',
    },
  },
};
const events = [{ id: 'event123', data: {
  name: 'activity_completed', recordedAt: '2026-11-28T12:00:00Z',
  metadata: { sessionKey: 'reflection_baseline', outcome: 'done',
    maliciousFreeText: 'PRIVATE EVENT', screen: 'PRIVATE SCREEN' },
} }];

test('default paid export is joinable and contains only metadata and ratings', () => {
  const projected = projectRun(runPath, paid, events);
  assert.equal(projected.run.analysis_run_id, paid.analysisRunId);
  assert.equal(projected.run.condition_order, 'baseline|active');
  assert.equal(projected.run.session_order, SESSION_ORDER.join('|'));
  assert.equal(projected.sessions[0].condition, 'baseline');
  assert.equal(projected.sessions[0].order_index, 0);
  assert.equal(projected.sessions[0].helpful, 6);
  assert.equal(projected.events[0].session_key, 'reflection_baseline');
  assert.equal(projected.events[0].screen, '');
  const serialized = JSON.stringify(projected);
  for (const secret of ['PRIVATE', paid.launchContext.prolificPid,
    'disposableAnonymousUid']) {
    assert.equal(serialized.includes(secret), false, `${secret} leaked`);
  }
});

test('reflective responses appear only under explicit response option', () => {
  const projected = projectRun(runPath, paid, events, { includeResponses: true });
  assert.match(JSON.stringify(projected.responses), /PRIVATE ESSAY/);
  assert.equal(JSON.stringify(projected.responses).includes(paid.launchContext.prolificPid), false);
});

test('preview and admin skip runs are excluded unless explicitly included', () => {
  assert.equal(projectRun(runPath, { ...paid, launchContext: undefined }, events).excluded, 'preview');
  assert.equal(projectRun(runPath, { ...paid, onboarding: {
    ...paid.onboarding, adminSkipped: true,
  } }, events).excluded, 'admin_skip');
  assert.ok(projectRun(runPath, { ...paid, onboarding: {
    ...paid.onboarding, adminSkipped: true,
  } }, events, { includeAdminSkips: true }).run);
});

test('legacy runs have a stable path-derived pseudonym and survey fallback', () => {
  const legacy = { ...paid, analysisRunId: undefined, analysisSchemaVersion: undefined };
  const first = projectRun(runPath, legacy, events);
  const second = projectRun(runPath, legacy, events);
  assert.equal(first.run.analysis_id_source, 'derived_legacy');
  assert.equal(first.run.analysis_run_id, second.run.analysis_run_id);
  assert.equal(first.sessions[0].relevant, 5);
});

test('saved participant assignment drives exported order and comparative ratings', () => {
  const exerciseOrder = ['challenge', 'reflection', 'philosophy'];
  const sessionOrder = exerciseOrder.flatMap((exercise) =>
    [`${exercise}_baseline`, `${exercise}_active`]);
  const assigned = {
    ...paid,
    protocol: {
      id: 'web-pilot-v1', version: 1, assignmentStrategy: 'randomized',
      exerciseOrder, conditionOrder: ['baseline', 'active'], sessionOrder,
    },
    onboarding: {
      ...paid.onboarding,
      quadrantGap: { alignment: {
        'Work & Learning': 2, 'Leisure & Enjoyment': 3,
        Relationships: 4, 'Growth & Well-being': 5,
      }, largestGap: 'PRIVATE GAP' },
    },
    sessions: {
      ...paid.sessions,
      challenge_baseline: { completedAt: '2026-11-28T11:00:00Z', data: {} },
    },
    comparativeFeedback: {
      submittedAt: '2026-11-28T13:00:00Z', preferredExercise: 'challenge',
      preferredConditionByExercise: {
        reflection: 'same', philosophy: 'baseline', challenge: 'active',
      }, comment: 'PRIVATE COMPARATIVE COMMENT',
    },
  };
  const result = projectRun(runPath, assigned, events);
  assert.equal(result.run.assignment_strategy, 'randomized');
  assert.equal(result.run.exercise_order, exerciseOrder.join('|'));
  assert.equal(result.run.session_order, sessionOrder.join('|'));
  assert.equal(result.sessions[0].session_key, 'challenge_baseline');
  assert.equal(result.sessions[0].order_index, 0);
  assert.equal(result.run.alignment_work_learning, 2);
  assert.equal(result.comparative.preferred_exercise, 'challenge');
  assert.equal(result.comparative.challenge_preferred_condition, 'active');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});
