import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateUserDocument } from './migrate-onboarding-schema.mjs';

const realDomains = {
  'Work & Learning': 'Real edited work note',
  'Leisure & Enjoyment': 'Real leisure note',
  Relationships: 'Real relationship note',
  'Growth & Well-being': 'Real growth note',
};
const syntheticSurvey = {
  helpful: 4, relevant: 4, clarity: 4, motivation: 4,
  comment: 'Preview admin skip',
};
const at = '2026-12-01T20:00:00.000Z';

function applyPlan(data, plan) {
  const next = { ...data, ...plan.updates };
  if ('adminSkipped' in plan.updates) delete next.adminSkipped;
  if ('analysisSchemaVersion' in plan.updates) delete next.analysisSchemaVersion;
  return next;
}

test('migration preserves real BPS and calendar edits while clearing proven preview placeholders', () => {
  const data = {
    participant: { source: 'preview' },
    schemaVersion: 3, analysisSchemaVersion: 3,
    startedAt: at, updatedAt: at,
    onboarding: {
      adminSkipped: true,
      essay: 'Real Best Possible Self essay',
      domains: realDomains,
      goal: 'Obsolete goal',
      currentSelf: {
        essay: 'Synthetic current self response for preview testing.',
        domains: Object.fromEntries(Object.keys(realDomains).map((domain) =>
          [domain, `Synthetic current situation for ${domain}.`])),
      },
      quadrantGap: {
        alignment: Object.fromEntries(Object.keys(realDomains).map((domain) => [domain, 3])),
        largestGap: 'Synthetic preview values gap.',
      },
      calendarByDate: {
        '2026-12-01': { savedAt: at, events: [
          { id: 'preview-admin-event', title: 'Preview calendar event', adminSkipped: true },
          { id: 'real-event', title: 'A real edited event' },
        ] },
      },
    },
    onboardingDraft: {
      bestPossibleSelf: { essay: 'Real draft essay', goal: 'Old goal' },
      currentSelf: { essay: 'A real partial current self' },
    },
    sessions: {
      reflection_baseline: {
        data: { adminSkipped: true, preview: true, synthetic: 'placeholder' },
        completedAt: at,
        survey: syntheticSurvey,
        surveySubmittedAt: at,
      },
    },
    surveys: { postIntervention: {
      reflection_baseline: { answers: syntheticSurvey, submittedAt: at },
    } },
    sessionAnalysis: { reflection_baseline: {
      adminSkipped: true, completedAt: at,
      survey: { helpful: 4, relevant: 4, clarity: 4, motivation: 4 },
    } },
  };
  const plan = migrateUserDocument(data);
  const migrated = applyPlan(data, plan);
  assert.equal(migrated.schemaVersion, 4);
  assert.equal('analysisSchemaVersion' in migrated, false);
  assert.equal(migrated.onboardingSavedAt, at);
  assert.equal(migrated.onboarding.bestPossibleSelf.writeup,
    'Real Best Possible Self essay');
  assert.deepEqual(migrated.onboarding.bestPossibleSelf.domains, realDomains);
  assert.equal(migrated.onboarding.currentSelf.writeup, '');
  assert.ok(Object.values(migrated.onboarding.currentSelf.domains).every((value) => value === ''));
  assert.equal(migrated.onboarding.quadrantGap.largestGap, '');
  assert.deepEqual(migrated.onboarding.quadrantGap.alignment, {});
  assert.equal('goal' in migrated.onboarding, false);
  assert.equal('essay' in migrated.onboarding, false);
  assert.equal('domains' in migrated.onboarding, false);
  assert.equal('adminSkipped' in migrated.onboarding, false);
  assert.equal(migrated.onboardingDraft.bestPossibleSelf.writeup, 'Real draft essay');
  assert.equal(migrated.onboardingDraft.currentSelf.writeup, 'A real partial current self');
  assert.equal('goal' in migrated.onboardingDraft.bestPossibleSelf, false);
  assert.deepEqual(migrated.onboarding.calendarByDate['2026-12-01'].events,
    [{ id: 'real-event', title: 'A real edited event' }]);
  assert.deepEqual(migrated.sessions.reflection_baseline.data, {});
  assert.equal(migrated.sessions.reflection_baseline.skippedAt, at);
  assert.deepEqual(migrated.sessions.reflection_baseline.survey, {});
  assert.deepEqual(migrated.surveys.postIntervention.reflection_baseline.answers, {});
  assert.equal(migrated.surveys.postIntervention.reflection_baseline.skippedAt, at);
  assert.equal(migrated.sessionAnalysis.reflection_baseline.survey, undefined);
  assert.equal(migrated.sessionAnalysis.reflection_baseline.skippedAt, at);
  assert.equal(JSON.stringify(migrated).includes('adminSkipped'), false);
  assert.deepEqual(migrateUserDocument(migrated).updates, {});
});

test('migration clears a skipped survey without deleting a real session response', () => {
  const data = {
    participant: { source: 'preview' },
    schemaVersion: 4, analysisSchemaVersion: 4,
    sessions: { challenge_active: {
      data: { action: 'Real action chosen' }, completedAt: at,
      survey: syntheticSurvey, surveySubmittedAt: at,
    } },
    surveys: { postIntervention: {
      challenge_active: { answers: syntheticSurvey, submittedAt: at },
    } },
    sessionAnalysis: { challenge_active: {
      survey: { helpful: 4, relevant: 4, clarity: 4, motivation: 4 },
    } },
  };
  const migrated = applyPlan(data, migrateUserDocument(data));
  assert.deepEqual(migrated.sessions.challenge_active.data,
    { action: 'Real action chosen' });
  assert.deepEqual(migrated.sessions.challenge_active.survey, {});
  assert.deepEqual(migrated.surveys.postIntervention.challenge_active.answers, {});
  assert.equal(migrated.sessionAnalysis.challenge_active.survey, undefined);
  assert.deepEqual(migrateUserDocument(migrated).updates, {});
});

test('migration never removes paid participant responses with coincidentally equal ratings', () => {
  const data = {
    participant: { source: 'prolific' },
    schemaVersion: 4, analysisSchemaVersion: 4,
    sessions: { challenge_active: { data: { action: 'Real action' },
      completedAt: at, survey: syntheticSurvey, surveySubmittedAt: at } },
    surveys: { postIntervention: { challenge_active: {
      answers: syntheticSurvey, submittedAt: at,
    } } },
  };
  const migrated = applyPlan(data, migrateUserDocument(data));
  assert.deepEqual(migrated.sessions.challenge_active.survey, syntheticSurvey);
  assert.deepEqual(migrated.surveys.postIntervention.challenge_active.answers,
    syntheticSurvey);
});

test('migration moves legacy skipped comparative feedback to an empty submitted survey', () => {
  const data = {
    participant: { source: 'preview' }, schemaVersion: 3,
    comparativeFeedback: {
      adminSkipped: true, submittedAt: at,
      preferredExercise: 'reflection',
      preferredConditionByExercise: { reflection: 'same' },
    },
    comparativeFeedbackAnalysis: {
      adminSkipped: true, submittedAt: at, preferredExercise: 'reflection',
      protocolVersion: 1,
    },
  };
  const migrated = applyPlan(data, migrateUserDocument(data));
  assert.deepEqual(migrated.surveys.comparative.answers, {});
  assert.equal(migrated.surveys.comparative.submittedAt, at);
  assert.equal(migrated.surveys.comparative.skippedAt, at);
  assert.deepEqual(migrated.comparativeFeedback, { submittedAt: at, skippedAt: at });
  assert.equal(migrated.comparativeFeedbackAnalysis.preferredExercise, undefined);
  assert.equal(migrated.comparativeFeedbackAnalysis.protocolVersion, undefined);
  assert.equal(JSON.stringify(migrated).includes('adminSkipped'), false);
  assert.deepEqual(migrateUserDocument(migrated).updates, {});
});

test('migration recovers real legacy text obscured by an empty canonical field', () => {
  const data = {
    schemaVersion: 3, analysisSchemaVersion: 3,
    onboarding: {
      essay: 'A real earlier writeup',
      domains: realDomains,
      bestPossibleSelf: { writeup: '', domains: { 'Work & Learning': '' } },
    },
  };
  const migrated = applyPlan(data, migrateUserDocument(data));
  assert.equal(migrated.onboarding.bestPossibleSelf.writeup,
    'A real earlier writeup');
  assert.deepEqual(migrated.onboarding.bestPossibleSelf.domains, realDomains);
  assert.deepEqual(migrateUserDocument(migrated).updates, {});
});
