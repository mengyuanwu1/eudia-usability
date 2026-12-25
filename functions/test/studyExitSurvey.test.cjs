const assert = require('node:assert/strict');
const test = require('node:test');
const admin = require('firebase-admin');
const { studyAdminSkipStep, studySaveComparativeFeedback, studySaveSession, studySaveSurvey, studySaveReflectionActiveDraft,
  studyUpdateBaselineReflection, studyUpdateReflectionCalendarDate } = require('../lib/studyState.js');
const { SESSION_ORDER } = require('../lib/studyAnalysis.js');
const { parseComparativeAnswers, COMPARATIVE_TEXT_LIMIT, DIMENSION_KEYS } = require('../lib/comparativeFeedback.js');

// Exercise the callable handlers against an in-memory snapshot. No Firestore reads or writes.
const app = admin.initializeApp({ projectId: 'demo-exit-survey' });
test.after(() => app.delete());
const preview = {
  uid: 'study-admin-eudia-test',
  token: { firebase: { sign_in_provider: 'custom' }, studyAdmin: true,
    studyAdminUsername: 'eudia-test', auth_time: Date.now() / 1000 },
};
const participant = {
  uid: 'study-participant-' + 'a'.repeat(64),
  token: { firebase: { sign_in_provider: 'custom' }, studyParticipant: true },
};
const answers = {
  instrument: 'exit-v1', actionAchievable: 7, challengeDifficulty: 4,
  willingDespiteDiscomfort: 6, stepTowardIdealSelf: 3,
  challengeFrequency: 'Weekly', challengeImprovement: 'A private answer.',
};
const challengeV2 = {
  ...answers, instrument: 'exit-v2',
  actionFit: 7, actionAuthenticity: 6, actionCalling: 5,
  actionPersonalRelevance: 4, actionAutonomy: 3, actionPleasantness: 1,
};
const { challengeFrequency, ...withoutFrequency } = challengeV2;
const challengeV3 = { ...withoutFrequency, instrument: 'exit-v3' };
const key = 'challenge_baseline';
const legacy = { helpful: 4, relevant: 3, clarity: 6, motivation: 7, comment: 'Private.' };

function mockRun(t, initial = {}) {
  const doc = { participant: { source: 'preview' }, sessions: {}, ...initial };
  const tx = {
    get: async () => ({ exists: true, data: () => doc }),
    update: (_ref, patch) => {
      for (const [path, value] of Object.entries(patch)) {
        const segments = path.split('.');
        const leaf = segments.pop();
        const target = segments.reduce((obj, field) => obj[field] ??= {}, doc);
        target[leaf] = value;
      }
    },
    set: (_ref, patch) => Object.assign(doc, patch),
  };
  t.mock.method(admin.firestore(), 'runTransaction', fn => fn(tx));
  return doc;
}

test('preview survey saves separately before the activity and follows its later edits', async t => {
  const doc = mockRun(t);
  const initial = await studySaveSurvey.run({ auth: preview, data: { key, answers: challengeV2 } });
  assert.deepEqual(initial.sessions, {});
  assert.deepEqual(doc.sessions, {});
  assert.equal(doc.sessionAnalysis, undefined);
  const { submittedAt } = doc.surveys.postIntervention[key];
  assert.ok(submittedAt);
  const edited = { ...challengeV2, challengeDifficulty: 6 };
  await studySaveSurvey.run({ auth: preview, data: { key, answers: edited } });
  for (const action of ['Write a note', 'Write a letter']) {
    const saved = await studySaveSession.run({ auth: preview, data: { key, data: { action } } });
    assert.deepEqual(saved.sessions[key].survey, edited);
    assert.equal(saved.sessions[key].surveySubmittedAt, submittedAt);
    const summary = doc.sessionAnalysis[key];
    assert.equal(summary.survey.instrument, 'exit-v2');
    assert.equal(summary.survey.actionFit, 7);
    assert.equal(summary.survey.challengeDifficulty, 6);
    assert.equal(summary.survey.challengeFrequency, 'Weekly');
    assert.equal('challengeImprovement' in summary.survey, false);
    assert.equal(Object.values(summary.survey).includes(undefined), false);
  }
  await assert.rejects(studySaveSurvey.run({ auth: preview, data: { key, answers: legacy } }),
    { code: 'failed-precondition' });
});

for (const key of ['challenge_baseline', 'challenge_active']) {
  test(`${key} accepts v3 once without a frequency and rejects mismatched versions`, async t => {
    const doc = mockRun(t, { sessions: { [key]: { completedAt: '2026-12-01T00:00:00Z', data: {} } } });
    const send = answers => studySaveSurvey.run({ auth: participant, data: { key, answers } });
    await assert.rejects(send({ ...answers, instrument: 'exit-v2' }), { code: 'invalid-argument' });
    await assert.rejects(send({ ...challengeV2, instrument: 'exit-v1' }), { code: 'invalid-argument' });
    await assert.rejects(send({ ...challengeV3, challengeFrequency }), { code: 'invalid-argument' });
    await assert.rejects(send({ ...legacy, ...challengeV3 }), { code: 'invalid-argument' });
    const saved = await send(challengeV3);
    assert.deepEqual(saved.sessions[key].survey, challengeV3);
    const { challengeImprovement, ...quantitative } = challengeV3;
    assert.deepEqual(doc.sessionAnalysis[key].survey, quantitative);
    await send(challengeV3);
    await assert.rejects(send(challengeV2), { code: 'failed-precondition' });
    await assert.rejects(send({ ...challengeV3, actionFit: 1 }), { code: 'failed-precondition' });
  });

  test(`${key} accepts earlier clients but prevents downgrading edited preview surveys`, async t => {
    const sessions = completedSessions();
    delete sessions[key];
    const doc = mockRun(t, { sessions, calendarSkippedAt: '2026-12-01T00:00:00Z' });
    const send = answers => studySaveSurvey.run({ auth: preview, data: { key, answers } });
    await send(legacy);
    await send(answers);
    assert.deepEqual(doc.surveys.postIntervention[key].answers, answers);
    await assert.rejects(send(legacy), { code: 'failed-precondition' });
    await send(challengeV2);
    await assert.rejects(send(answers), { code: 'failed-precondition' });
    await send(challengeV3);
    await studyAdminSkipStep.run({ auth: preview, data: { step: 'session', key } });
    assert.deepEqual(doc.sessions[key].survey, challengeV3);
    assert.equal(doc.sessionAnalysis[key].survey.actionPleasantness, 1);
    assert.equal('challengeFrequency' in doc.sessionAnalysis[key].survey, false);
    assert.equal('challengeImprovement' in doc.sessionAnalysis[key].survey, false);
    for (const previous of [challengeV2, answers, legacy]) {
      await assert.rejects(send(previous), { code: 'failed-precondition' });
    }
  });
}

test('skipping the activity keeps an admin’s preexisting survey and its timestamp', async t => {
  const key = 'reflection_baseline';
  const answers = { instrument: 'exit-v1', emotionConfusion: 1, emotionUncertainty: 2,
    feelingMeaningConnection: 3, activitiesAndAspirations: 4, futureApproach: 5,
    reflectionRelevance: 6, newRealization: 'Private.' };
  const doc = mockRun(t, { calendarSkippedAt: '2026-12-01T00:00:00Z' });
  await studySaveSurvey.run({ auth: preview, data: { key, answers } });
  const saved = await studyAdminSkipStep.run({ auth: preview, data: { step: 'session', key } });
  assert.ok(saved.sessions[key].skippedAt);
  assert.equal(saved.sessions[key].surveySubmittedAt, doc.surveys.postIntervention[key].submittedAt);
  assert.deepEqual(saved.sessions[key].survey, answers);
  assert.equal(doc.sessionAnalysis[key].survey.emotionUncertainty, 2);
  assert.equal('newRealization' in doc.sessionAnalysis[key].survey, false);
});

test('participants must finish the activity and can only submit its matching survey once', async t => {
  const doc = mockRun(t);
  const send = (key, answers) => studySaveSurvey.run({ auth: participant, data: { key, answers } });
  await assert.rejects(send(key, answers), { code: 'failed-precondition' });
  await assert.rejects(send('philosophy_active', answers), { code: 'invalid-argument' });
  await assert.rejects(send(key, { ...legacy, ...answers }), { code: 'invalid-argument' });
  doc.sessions[key] = { completedAt: '2026-12-01T00:00:00Z', data: {} };
  await send(key, answers);
  assert.deepEqual(doc.surveys.postIntervention[key].answers, answers);
  await send(key, answers);
  await assert.rejects(send(key, { ...answers, actionAchievable: 1 }), { code: 'failed-precondition' });
});

test('an older client can still finish its original check-in without exporting its comment', async t => {
  const doc = mockRun(t, { sessions: { [key]: { completedAt: '2026-12-01T00:00:00Z', data: {} } } });
  await studySaveSurvey.run({ auth: participant, data: { key, answers: legacy } });
  assert.deepEqual(doc.surveys.postIntervention[key].answers, legacy);
  assert.equal(doc.sessionAnalysis[key].survey.clarity, 6);
  assert.equal('comment' in doc.sessionAnalysis[key].survey, false);
});

const day = '2026-12-01';
const event = { id: 'walk', title: 'Walk', dateKey: day,
  start: day + 'T12:00:00.000Z', end: day + 'T12:30:00.000Z' };
const reflection = { day, eventReflections: [{ eventId: event.id, skipped: false, reflection: 'Quiet.' }] };
const changed = { day, eventReflections: [{ eventId: event.id, skipped: true }] };
const calendarEdit = { dateKey: day, events: [{ ...event, title: 'Afternoon walk' }] };

function reflectionRun(t) {
  const savedAt = day + 'T13:00:00.000Z';
  return mockRun(t, { onboardingSavedAt: savedAt,
    onboarding: { calendarByDate: { [day]: { events: [event], savedAt } } } });
}

test('finishing an activity locks it immediately, even if another tab still has the form open', async t => {
  const doc = reflectionRun(t);
  const key = 'reflection_baseline';
  const save = data => studySaveSession.run({ auth: participant, data: { key, data } });
  await save(reflection);
  const initial = doc.sessions[key];
  assert.equal(initial.surveySubmittedAt, undefined);
  await save({ eventReflections: reflection.eventReflections, day });
  assert.equal(doc.sessions[key], initial, 'a retry did not write a second response');
  await assert.rejects(save(changed), { code: 'failed-precondition' });
  await assert.rejects(studyUpdateBaselineReflection.run({ auth: participant, data: { data: changed } }),
    { code: 'permission-denied' });
  await assert.rejects(studyUpdateReflectionCalendarDate.run({ auth: participant, data: calendarEdit }),
    { code: 'permission-denied' });
  assert.deepEqual(doc.sessions[key].data, reflection);
  assert.deepEqual(doc.onboarding.calendarByDate[day].events, [event]);
  await studySaveSurvey.run({ auth: participant, data: { key, answers: legacy } });
  await assert.rejects(save(changed), { code: 'failed-precondition' });
  assert.deepEqual(doc.surveys.postIntervention[key].answers, legacy);
});

test('an active reflection save can be retried after the working draft is gone', async t => {
  const key = 'reflection_active';
  const events = ['walk', 'work', 'lunch'].map(eventId => ({ eventId,
    affectDuring: 3, arousalDuring: 2, meaningRating: 4, affectNow: 5, arousalNow: 3 }));
  const data = { day, events, messages: [], chatStatus: 'unavailable' };
  const saved = { data, completedAt: day + 'T13:00:00.000Z' };
  const doc = mockRun(t, { sessions: { [key]: saved } });
  const send = data => studySaveSession.run({ auth: participant, data: { key, data } });
  const restored = await send(data);
  assert.deepEqual(restored.sessions[key], saved);
  await assert.rejects(send({ ...data, chatStatus: 'completed' }), { code: 'failed-precondition' });
  assert.equal(doc.sessions[key], saved);
});

for (const auth of [participant, preview]) {
  test(`chosen events survive checkpoints and submission retries for ${auth === participant ? 'participants' : 'admins'}`, async t => {
    const doc = reflectionRun(t);
    const selectedEventIds = ['walk', 'writing', 'lunch'];
    const all = [...selectedEventIds, 'other'];
    doc.onboarding.calendarByDate[day].events = all.map(id => ({ ...event, id }));
    const baseline = { day, selectedEventIds, eventReflections: all.map(eventId =>
      eventId === 'other' ? { eventId, skipped: true } : { eventId, skipped: false, reflection: 'Quiet.' }) };
    const save = (key, data) => studySaveSession.run({ auth, data: { key, data } });
    await save('reflection_baseline', baseline);
    const first = doc.sessions.reflection_baseline;
    assert.equal(first.data.selectedEventIds, undefined);
    await save('reflection_baseline', baseline);
    assert.equal(doc.sessions.reflection_baseline, first);
    await studySaveSurvey.run({ auth, data: { key: 'reflection_baseline', answers: legacy } });

    const checkpoint = data => studySaveReflectionActiveDraft.run({ auth, data: { data } });
    const start = { day, phase: 'during', selectedEventIds, eventReflections: { other: { skipped: true } } };
    await checkpoint(start);
    const restored = await checkpoint(start);
    assert.deepEqual(restored.reflectionActiveDraft.selectedEventIds, selectedEventIds);
    const rating = { affectDuring: 3, arousalDuring: 2, meaningRating: 4, affectNow: 5, arousalNow: 3 };
    const rated = Object.fromEntries(selectedEventIds.map(id => [id, rating]));
    await checkpoint({ ...start, phase: 'chat', messages: [], eventReflections: { ...start.eventReflections, ...rated } });
    const data = { day, selectedEventIds, skippedEventIds: ['other'], chatStatus: 'unavailable',
      messages: [], events: selectedEventIds.map(eventId => ({ eventId, ...rating })) };
    const submit = input => save('reflection_active', input);
    const swapped = { ...data, selectedEventIds: ['walk', 'writing', 'other'] };
    await assert.rejects(submit(swapped), { code: 'invalid-argument' });
    await submit(data);
    const completed = doc.sessions.reflection_active;
    assert.equal(completed.data.selectedEventIds, undefined);
    assert.deepEqual(completed.data.events, data.events);
    assert.deepEqual(completed.data.skippedEventIds, ['other']);
    await submit(data);
    assert.equal(doc.sessions.reflection_active, completed);
    await assert.rejects(submit(swapped), { code: 'invalid-argument' });
  });
}

test('admins retain reflection and calendar editing after the survey, including legacy answers', async t => {
  const doc = reflectionRun(t);
  const key = 'reflection_baseline';
  await studySaveSession.run({ auth: preview, data: { key, data: reflection } });
  await studySaveSurvey.run({ auth: preview, data: { key, answers: legacy } });
  const { completedAt, surveySubmittedAt } = doc.sessions[key];
  await studyUpdateBaselineReflection.run({ auth: preview, data: { data: changed } });
  await studyUpdateReflectionCalendarDate.run({ auth: preview, data: calendarEdit });
  assert.deepEqual(doc.sessions[key].data, changed);
  assert.deepEqual(doc.onboarding.calendarByDate[day].events, calendarEdit.events);
  assert.equal(doc.sessions[key].completedAt, completedAt);
  assert.equal(doc.sessions[key].surveySubmittedAt, surveySubmittedAt);
  assert.deepEqual(doc.sessions[key].survey, legacy);
});

test('editing an overall admin reflection with chosen events preserves the prior note and exit survey', async t => {
  const doc = reflectionRun(t);
  const key = 'reflection_baseline';
  const selectedEventIds = ['walk', 'writing', 'lunch'];
  doc.onboarding.calendarByDate[day].events = selectedEventIds.map(id => ({ ...event, id }));
  const completedAt = '2026-11-30T12:00:00.000Z';
  const original = { day: '2026-11-30', reflection: 'PRIVATE OVERALL NOTE' };
  doc.sessions[key] = { completedAt, data: original };
  await studySaveSurvey.run({ auth: preview, data: { key, answers: legacy } });
  const { surveySubmittedAt } = doc.sessions[key];
  const eventReflections = selectedEventIds.map(eventId => ({ eventId, skipped: false, reflection: 'My walk.' }));
  const next = { day, selectedEventIds, eventReflections };
  const edit = data => studyUpdateBaselineReflection.run({ auth: preview, data: { data } });
  await edit({ ...next, reflection: original.reflection });
  const upgraded = doc.sessions[key];
  assert.deepEqual(upgraded.data, { day, eventReflections, reflection: original.reflection, reflectionDay: original.day });
  assert.equal(upgraded.completedAt, completedAt);
  assert.equal(upgraded.surveySubmittedAt, surveySubmittedAt);
  assert.deepEqual(upgraded.survey, legacy);
  assert.equal(doc.sessionAnalysis[key].reflectedEventCount, 3);
  assert.equal(JSON.stringify(doc.sessionAnalysis[key]).includes(original.reflection), false);
  await edit(next);
  assert.equal(doc.sessions[key], upgraded);
  await assert.rejects(edit({ day, reflection: 'An outdated open tab.' }), { code: 'invalid-argument' });
  await studySaveSession.run({ auth: preview, data: { key, data: next } });
  assert.equal(doc.sessions[key], upgraded);
});

test('a preview admin can replace a skipped survey without changing the activity or another version', async t => {
  const completedAt = '2026-12-01T00:00:00Z';
  const other = { answers: legacy, submittedAt: completedAt };
  const doc = mockRun(t, {
    sessions: { [key]: { completedAt, data: {} } },
    surveys: { postIntervention: { challenge_active: other } },
  });
  const auth = { uid: 'study-admin-eudia-grace',
    token: { ...preview.token, studyAdminUsername: 'eudia-grace' } };
  await studyAdminSkipStep.run({ auth, data: { step: 'survey', key } });
  assert.ok(doc.surveys.postIntervention[key].skippedAt);
  await studySaveSurvey.run({ auth, data: { key, answers } });
  const edited = { ...answers, challengeImprovement: '' };
  await studySaveSurvey.run({ auth, data: { key, answers: edited } });
  assert.equal(doc.sessions[key].completedAt, completedAt);
  assert.equal(doc.surveys.postIntervention[key].skippedAt, undefined);
  assert.equal('challengeImprovement' in doc.surveys.postIntervention[key].answers, false);
  assert.deepEqual(doc.surveys.postIntervention.challenge_active, other);
});

const comparison = {
  instrument: 'comparative-v2',
  gaps: {
    aspirationAction: { choice: 'challenge' },
    actionExperience: { choice: 'multiple', exercises: ['reflection', 'philosophy'] },
    aspirationExperience: { choice: 'none' },
  },
  mechanisms: {
    discovery: ['challenge', 'philosophy'], valueClarification: ['reflection'],
    behavioralAdjustment: ['challenge'], aspirationRefinement: ['philosophy'],
    expectationAdjustment: ['challenge', 'reflection', 'philosophy'], acceptance: 'none',
  },
  initiative: { challenge: ['self', 'scheduled'], reflection: 'none',
    philosophy: ['context', 'pattern', 'exercise'] },
  followUpChoices: { mostHelpful: 'multiple', overlap: 'both', unmetNeeds: 'unsure' },
  followUp: { mostHelpful: 'Private reason.', overlap: 'Private example.', unmetNeeds: 'Private gap.',
    sequencingExample: 'Private sequence.' },
  complementarity: { distinctAspects: 7, crossExerciseInsights: 1, personalization: 6, combinedSupport: 4 },
};
const { mechanisms, ...sharedComparison } = comparison;
const dimensionComparison = {
  ...sharedComparison, instrument: 'comparative-v3',
  dimensions: {
    autonomy: ['challenge'], competence: ['reflection'], environmentalMastery: ['challenge', 'reflection'],
    personalGrowth: ['reflection', 'philosophy'], purpose: ['philosophy'],
    closeRelationships: 'none', selfAcceptance: ['challenge', 'reflection', 'philosophy'],
    contribution: ['challenge', 'philosophy'],
  },
};
const oldComparison = { preferredExercise: 'reflection',
  preferredConditionByExercise: { reflection: 'active', philosophy: 'baseline', challenge: 'same' },
  comment: 'Private comment.' };
const submitComparison = (auth, data) => studySaveComparativeFeedback.run({ auth, data: { data } });
function completedSessions() {
  const completedAt = '2026-12-01T00:00:00Z';
  return Object.fromEntries(SESSION_ORDER.map(key => [key, { completedAt, surveySubmittedAt: completedAt }]));
}

test('comparative feedback requires every structured response and allows optional written replies', () => {
  assert.deepEqual(parseComparativeAnswers(comparison), comparison);
  for (const group of ['gaps', 'mechanisms', 'initiative', 'followUpChoices', 'complementarity']) {
    for (const key of Object.keys(comparison[group])) {
      const incomplete = structuredClone(comparison);
      delete incomplete[group][key];
      assert.throws(() => parseComparativeAnswers(incomplete));
    }
  }
  const parse = followUp => parseComparativeAnswers({ ...comparison, followUp }).followUp;
  assert.deepEqual(parse(undefined), {});
  assert.deepEqual(parse({ mostHelpful: '  Yes. ', overlap: '  ' }), { mostHelpful: 'Yes.' });
  assert.throws(() => parse({ unrecognized: 'unknown' }));
  assert.throws(() => parse({ unmetNeeds: 'x'.repeat(COMPARATIVE_TEXT_LIMIT + 1) }));
  assert.throws(() => parse({ sequencingExample: 123 }));
});

test('v3 requires a selection or None for every dimension and rejects mixed survey versions', () => {
  const { dimensions } = dimensionComparison;
  assert.deepEqual(DIMENSION_KEYS, Object.keys(dimensions));
  assert.deepEqual(parseComparativeAnswers(dimensionComparison), dimensionComparison);
  for (const key of DIMENSION_KEYS) {
    const incomplete = structuredClone(dimensionComparison);
    delete incomplete.dimensions[key];
    assert.throws(() => parseComparativeAnswers(incomplete));
  }
  for (const autonomy of [[], ['unknown'], ['none', 'challenge'], ['reflection', 'reflection']]) {
    assert.throws(() => parseComparativeAnswers({ ...dimensionComparison, dimensions: { ...dimensions, autonomy } }));
  }
  for (const invalid of [
    { ...dimensionComparison, mechanisms }, { ...comparison, dimensions },
    { ...comparison, instrument: 'comparative-v3' }, { ...dimensionComparison, instrument: 'comparative-v2' },
    { ...dimensionComparison, dimensions: { ...dimensions, discovery: ['challenge'] } },
  ]) assert.throws(() => parseComparativeAnswers(invalid));
});

test('follow-up choices use the options for each question even without written replies', () => {
  const parse = followUpChoices =>
    parseComparativeAnswers({ ...comparison, followUpChoices, followUp: {} }).followUpChoices;
  assert.throws(() => parse(undefined));
  assert.throws(() => parse({ ...comparison.followUpChoices, sequencingExample: 'yes' }));
  for (const [key, options] of Object.entries({
    mostHelpful: ['challenge', 'reflection', 'philosophy', 'multiple', 'none'],
    overlap: ['different', 'overlapping', 'both', 'neither', 'unsure'],
    unmetNeeds: ['yes', 'no', 'unsure'],
  })) {
    for (const option of options) {
      assert.equal(parse({ ...comparison.followUpChoices, [key]: option })[key], option);
    }
    for (const invalid of [null, '', 'Private text', [options[0]], key === 'overlap' ? 'yes' : 'both']) {
      assert.throws(() => parse({ ...comparison.followUpChoices, [key]: invalid }));
    }
  }
});

test('comparative feedback rejects incomplete ties, conflicting choices and invalid ratings', () => {
  function invalid(group, key, invalidAnswers) {
    for (const answer of invalidAnswers) {
      assert.throws(() => parseComparativeAnswers({
        ...comparison, [group]: { ...comparison[group], [key]: answer },
      }));
    }
  }
  invalid('gaps', 'aspirationAction', [
    { choice: 'multiple' }, { choice: 'multiple', exercises: ['challenge'] },
    { choice: 'multiple', exercises: ['challenge', 'challenge'] },
    { choice: 'multiple', exercises: ['none', 'challenge'] },
    { choice: 'none', exercises: ['reflection', 'challenge'] }, { choice: 'unknown' },
  ]);
  invalid('mechanisms', 'discovery', [[], ['reflection', 'none'], ['unknown'], ['challenge', 'challenge']]);
  invalid('initiative', 'reflection', [[], ['none', 'self'], ['challenge'], ['self', 'self']]);
  invalid('complementarity', 'personalization', [0, 8, 2.5, '1', null]);
  invalid('complementarity', 'extraField', [1]);
});

test('participants submit one comparison after all six check-ins, keeping written replies out of analysis', async t => {
  const doc = mockRun(t);
  const send = data => submitComparison(participant, data);
  await assert.rejects(send(comparison), { code: 'failed-precondition' });
  doc.sessions = completedSessions();
  await assert.rejects(send({ ...comparison, gaps: {} }), { code: 'invalid-argument' });
  await assert.rejects(send({ ...oldComparison, ...comparison }), { code: 'invalid-argument' });
  const saved = await send(comparison);
  const { submittedAt, answers } = doc.surveys.comparative;
  assert.deepEqual(answers, comparison);
  assert.equal(saved.completedAt, submittedAt);
  const { followUp, ...structured } = comparison;
  assert.deepEqual(doc.comparativeFeedbackAnalysis, { ...structured, submittedAt });
  assert.deepEqual(doc.comparativeFeedbackAnalysis.followUpChoices, comparison.followUpChoices);
  assert.equal('followUp' in doc.comparativeFeedbackAnalysis, false);
  const retry = await send({ ...comparison, initiative: { ...comparison.initiative,
    challenge: ['scheduled', 'self'] } });
  assert.deepEqual(retry.comparativeFeedback, { ...comparison, submittedAt });
  await assert.rejects(send({ ...comparison, followUp: {} }), { code: 'failed-precondition' });
  await assert.rejects(send(oldComparison), { code: 'failed-precondition' });
});

test('preview admins can replace skips and edit v2 answers without retaining stale fields', async t => {
  const doc = mockRun(t, { sessions: completedSessions() });
  await studyAdminSkipStep.run({ auth: preview, data: { step: 'comparative' } });
  const submittedAt = doc.surveys.comparative.skippedAt;
  assert.ok(submittedAt);
  await submitComparison(preview, comparison);
  const edited = { ...comparison, followUp: {}, gaps: { ...comparison.gaps,
    actionExperience: { choice: 'none' } } };
  await submitComparison(preview, edited);
  assert.deepEqual(doc.surveys.comparative, { answers: edited, submittedAt });
  assert.deepEqual(doc.comparativeFeedback, { ...edited, submittedAt });
  assert.deepEqual(doc.comparativeFeedbackAnalysis.gaps, edited.gaps);
  assert.equal(doc.comparativeFeedbackAnalysis.skippedAt, undefined);
  await assert.rejects(submitComparison(preview, oldComparison), { code: 'failed-precondition' });
});

test('v3 saves dimensions without text in analysis and protects completed participant responses', async t => {
  const doc = mockRun(t, { sessions: completedSessions() });
  const send = data => submitComparison(participant, data);
  await assert.rejects(send({ ...dimensionComparison, mechanisms }), { code: 'invalid-argument' });
  const saved = await send(dimensionComparison);
  const { submittedAt, answers } = doc.surveys.comparative;
  assert.deepEqual(answers, dimensionComparison);
  assert.equal(saved.completedAt, submittedAt);
  const { followUp, ...structured } = dimensionComparison;
  assert.deepEqual(doc.comparativeFeedbackAnalysis, { ...structured, submittedAt });
  const retry = await send({ ...dimensionComparison, dimensions: {
    ...dimensionComparison.dimensions, environmentalMastery: ['reflection', 'challenge'],
  } });
  assert.deepEqual(retry.comparativeFeedback, { ...dimensionComparison, submittedAt });
  await assert.rejects(send(comparison), { code: 'failed-precondition' });
});

test('preview admins can upgrade v2 to v3, but stale clients cannot downgrade or mix the two', async t => {
  const doc = mockRun(t);
  await submitComparison(preview, comparison);
  const { submittedAt } = doc.surveys.comparative;
  await submitComparison(preview, dimensionComparison);
  assert.deepEqual(doc.surveys.comparative, { answers: dimensionComparison, submittedAt });
  assert.equal('mechanisms' in doc.comparativeFeedbackAnalysis, false);
  assert.deepEqual(doc.comparativeFeedbackAnalysis.dimensions, dimensionComparison.dimensions);
  await assert.rejects(submitComparison(preview, comparison), { code: 'failed-precondition' });
  await assert.rejects(submitComparison(preview, oldComparison), { code: 'failed-precondition' });
});

test('older tabs can finish their original preference form without leaking comments', async t => {
  const doc = mockRun(t, { sessions: completedSessions() });
  await submitComparison(participant, oldComparison);
  assert.deepEqual(doc.surveys.comparative.answers, oldComparison);
  assert.equal(doc.comparativeFeedbackAnalysis.comment, undefined);
  await assert.rejects(submitComparison(participant, comparison), { code: 'failed-precondition' });
});
