import assert from 'node:assert/strict';
import test from 'node:test';
import { projectRun, SESSION_ORDER } from './export-study-data.mjs';

const runPath = 'users/disposableAnonymousUid';
const paid = {
  schemaVersion: 2,
  analysisRunId: '0123456789abcdef0123456789abcdef',
  protocolVersion: 1,
  startedAt: '2026-11-28T08:00:00Z',
  completedAt: '2026-11-28T13:30:00Z',
  participant: {
    source: 'prolific', prolificPid: 'A1B2C3D4E5F6G7H8I9J0K1L2',
    demographics: {
      ageRange: '25-34', gender: 'woman', country: 'United States',
      education: 'bachelors', age: 'PRIVATE DEMOGRAPHIC',
    },
  },
  onboarding: { essay: 'PRIVATE ESSAY', domains: {}, goal: 'PRIVATE GOAL',
    calendarByDate: {
      '2026-11-26': { events: [{ id: 'first', title: 'PRIVATE FIRST DAY' },
        { id: 'second', title: 'PRIVATE SECOND EVENT' }],
      savedAt: '2026-11-27T02:00:00Z' },
      '2026-11-27': { events: [{ id: 'third', title: 'PRIVATE THIRD EVENT' }],
        savedAt: '2026-11-28T02:00:00Z' },
    },
  },
  calendarByDate: { '2026-11-25': { events: [
    { id: 'outdated', title: 'PRIVATE TOP LEVEL DAY' },
  ] } },
  calendarEvents: [{ id: 'old', title: 'PRIVATE LEGACY CALENDAR',
    start: '2026-11-27T12:00:00Z', notes: 'PRIVATE NOTES' }],
  sessions: {
    reflection_baseline: {
      data: { day: '2026-11-27', reflection: 'PRIVATE REFLECTION',
        answer: 'PRIVATE RESPONSE' },
      completedAt: '2026-11-28T12:00:00Z',
      survey: { helpful: 6, relevant: 5, clarity: 4, motivation: 3,
        comment: 'PRIVATE COMMENT' },
      surveySubmittedAt: '2026-11-28T12:02:00Z',
    },
  },
  surveys: { postIntervention: { reflection_baseline: {
    answers: { helpful: 7, relevant: 6, clarity: 5, motivation: 4,
      comment: 'PRIVATE CANONICAL COMMENT' },
    submittedAt: '2026-11-28T12:03:00Z',
  } } },
};
const events = [{ id: 'event123', data: {
  name: 'activity_completed', recordedAt: '2026-11-28T12:00:00Z',
  metadata: { sessionKey: 'reflection_baseline', outcome: 'done',
    maliciousFreeText: 'PRIVATE EVENT', screen: 'PRIVATE SCREEN' },
} }];

test('default paid export is joinable and contains only metadata and ratings', () => {
  const projected = projectRun(runPath, paid, events);
  assert.equal(projected.run.analysis_run_id, paid.analysisRunId);
  assert.equal(projected.run.schema_version, 2);
  assert.equal(projected.run.started_at, '2026-11-28T08:00:00.000Z');
  assert.equal(projected.run.completed_at, '2026-11-28T13:30:00.000Z');
  assert.equal(projected.run.condition_order, 'baseline|active');
  assert.equal(projected.run.session_order, SESSION_ORDER.join('|'));
  assert.equal(projected.run.participant_age_years, '');
  assert.equal(projected.run.participant_age_range, '25-34');
  assert.equal(projected.run.participant_gender, 'woman');
  assert.equal(projected.run.participant_country, 'United States');
  assert.equal(projected.run.participant_education, 'bachelors');
  assert.equal(projected.run.suggested_alignment_work_learning, '');
  assert.equal(projected.run.importance_rank_work_learning, '');
  assert.equal(projected.run.calendar_day_count, 2);
  assert.equal(projected.run.calendar_dates, '2026-11-26|2026-11-27');
  assert.equal(projected.run.calendar_event_count, 3);
  assert.equal(projected.run.calendar_saved_at, '2026-11-28T02:00:00.000Z');
  assert.deepEqual(projected.calendarDays.map((day) => [day.calendar_date,
    day.event_count, day.date_source]), [
    ['2026-11-26', 2, 'saved_date'],
    ['2026-11-27', 1, 'saved_date'],
  ]);
  assert.equal(projected.sessions[0].condition, 'baseline');
  assert.equal(projected.sessions[0].order_index, 0);
  assert.equal(projected.sessions[0].survey_expected, true);
  assert.equal(projected.run.surveys_expected, 6);
  assert.equal(projected.sessions[0].reflection_day, '2026-11-27');
  assert.equal(projected.sessions[0].helpful, 7);
  assert.equal(projected.sessions[0].survey_instrument, 'legacy');
  assert.equal(projected.sessions[0].exit_reflection_emotion_confusion, '');
  assert.equal(projected.sessions[0].survey_submitted_at, '2026-11-28T12:03:00.000Z');
  assert.equal(projected.events[0].session_key, 'reflection_baseline');
  assert.equal(projected.events[0].screen, '');
  const serialized = JSON.stringify(projected);
  for (const secret of ['PRIVATE', paid.participant.prolificPid,
    'disposableAnonymousUid']) {
    assert.equal(serialized.includes(secret), false, `${secret} leaked`);
  }
});

test('V2 process fields use explicit choices only and keep participant and model text private', () => {
  const make = data => ({ data, completedAt: paid.completedAt });
  const run = { ...paid, sessions: {
    reflection_active: make({ comparison: { view: 'day', eventId: 'PRIVATE ID', selected: false },
      takeaway: { status: 'confirmed', text: 'PRIVATE TAKEAWAY' } }),
    philosophy_active: make({ experience: { actualFeeling: 'PRIVATE FEELING' }, stance: 'unsure', guided: true }),
    challenge_baseline: make({ outcome: 'done' }),
    challenge_active: make({ outcome: 'partly', ifThenPlan: 'PRIVATE PLAN',
      discovery: { gapSource: 'own', gap: 'PRIVATE GAP', barrier: 'PRIVATE BARRIER', feeling: '' } }),
  } };
  const exported = projectRun(runPath, run, []);
  const [reflection, philosophy, baseline, challenge] = exported.sessions;
  assert.equal(reflection.reflection_comparison_view, 'day');
  assert.equal(reflection.reflection_focus_selected, false);
  assert.equal(reflection.reflection_takeaway_status, 'confirmed');
  assert.equal(philosophy.philosophy_stance, 'unsure');
  assert.equal(philosophy.philosophy_guided_fallback, true);
  assert.equal(baseline.challenge_outcome, 'done');
  assert.equal(baseline.challenge_feeling_answered, '');
  assert.equal(challenge.challenge_outcome, 'partly');
  assert.equal(challenge.challenge_focus_source, 'own');
  assert.equal(challenge.challenge_barrier_answered, true);
  assert.equal(challenge.challenge_feeling_answered, false);
  assert.equal(challenge.challenge_plan_saved, true);
  assert.doesNotMatch(JSON.stringify(exported), /PRIVATE/);
  run.sessions.philosophy_active.data.stance = 'PRIVATE CONTENT';
  run.sessions.challenge_active.data.discovery.gapSource = 'PRIVATE CONTENT';
  run.sessions.reflection_active.data.takeaway.status = 'PRIVATE CONTENT';
  assert.doesNotMatch(JSON.stringify(projectRun(runPath, run, [])), /PRIVATE/);
});

test('challenge counts only completed follow-ups and keeps questions and answers in restricted responses', () => {
  const discovery = {
    gapSource: 'edited', gap: 'PRIVATE GAP', barrier: 'PRIVATE BARRIER',
    feelingQuestion: 'PRIVATE FIRST QUESTION', feeling: 'PRIVATE FEELING',
    exploration: [
      { question: 'PRIVATE QUESTION 1', answer: 'PRIVATE ANSWER 1' },
      { question: 'PRIVATE QUESTION 2', answer: 'PRIVATE ANSWER 2' },
    ],
  };
  const session = { completedAt: paid.completedAt, data: { discovery, messages: dialogueMessages(3) } };
  const run = { ...paid, sessions: { challenge_baseline: session, challenge_active: session } };
  const projection = projectRun(runPath, run);
  const [baseline, active] = projection.sessions;
  assert.equal(baseline.challenge_exploration_turns, '');
  assert.equal(active.challenge_exploration_turns, 2);
  assert.equal(active.challenge_feeling_answered, true);
  assert.doesNotMatch(JSON.stringify(projection), /PRIVATE/);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.deepEqual(full.responses.sessions.challenge_active.data.discovery, discovery);
});

test('challenge exports distinguish no follow-ups from older or malformed dialogue', () => {
  const count = discovery => projectRun(runPath, { ...paid, sessions: {
    challenge_active: { completedAt: paid.completedAt, data: { discovery: { gapSource: 'own', ...discovery } } },
  } }).sessions[0].challenge_exploration_turns;
  const pair = { question: 'q'.repeat(400), answer: 'a'.repeat(800) };
  assert.equal(count({}), '');
  assert.equal(count({ exploration: [] }), 0);
  assert.equal(count({ exploration: Array(32).fill(pair) }), 32);
  assert.equal(count({ gapSource: 'PRIVATE', exploration: [pair] }), '');
  for (const exploration of [null, 'PRIVATE', [null], [pair, {}], [{ ...pair, question: ' ' }],
    [{ ...pair, answer: false }], [{ ...pair, answer: ' ' }], [{ ...pair, question: 'q'.repeat(401) }],
    [{ ...pair, answer: 'a'.repeat(801) }], Array(33).fill(pair)]) {
    assert.equal(count({ exploration }), '');
  }
});

function dialogueMessages(turns) {
  return Array.from({ length: 2 * turns + 1 }, (_, index) => ({
    role: index % 2 ? 'user' : 'assistant', content: 'PRIVATE DIALOGUE',
  }));
}

test('philosophy exports adaptive dialogue depth and compatible choices without the conversation', () => {
  const data = {
    inquiry: { status: 'edited', text: 'PRIVATE INQUIRY' },
    stages: ['explore', 'compare', 'deepen', 'deepen', 'deepen', 'summary'],
    messages: dialogueMessages(5), stances: ['revise_aspiration', 'revise_expectation'], guided: false,
  };
  const run = { ...paid, sessions: {
    philosophy_baseline: { completedAt: paid.completedAt, data },
    philosophy_active: { completedAt: paid.completedAt, data },
  } };
  const projected = projectRun(runPath, run);
  const [baseline, active] = projected.sessions;
  assert.equal(active.philosophy_inquiry_status, 'edited');
  assert.equal(active.philosophy_chat_user_turns, 5);
  assert.equal(active.philosophy_stance, 'revise_expectation|revise_aspiration');
  assert.equal(active.philosophy_guided_fallback, false);
  assert.equal(baseline.philosophy_inquiry_status, '');
  assert.equal(baseline.philosophy_chat_user_turns, '');
  assert.equal(baseline.philosophy_stance, '');
  assert.doesNotMatch(JSON.stringify(projected), /PRIVATE/);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.deepEqual(full.responses.sessions.philosophy_active.data, data);
});

test('philosophy export keeps older stances and rejects malformed choices, statuses and transcripts', () => {
  const row = data => projectRun(runPath, { ...paid, sessions: {
    philosophy_active: { completedAt: paid.completedAt, data },
  } }).sessions[0];
  const legacy = row({ stance: 'keep', messages: dialogueMessages(3) });
  assert.equal(legacy.philosophy_stance, 'keep');
  assert.equal(legacy.philosophy_inquiry_status, '');
  assert.equal(legacy.philosophy_chat_user_turns, 3);
  assert.equal(row({ messages: dialogueMessages(12) }).philosophy_chat_user_turns, 12);
  for (const status of ['confirmed', 'edited', 'aligned', 'open']) {
    assert.equal(row({ inquiry: { status } }).philosophy_inquiry_status, status);
  }
  for (const stances of [[], 'none', null, ['PRIVATE'], ['keep', 'unsure'], ['revise_approach', 'unsure'],
    ['keep', 'revise_aspiration'], ['revise_approach', 'revise_approach'], ['revise_approach', 'PRIVATE']]) {
    const bad = row({ stance: 'keep', stances, inquiry: { status: 'PRIVATE' } });
    assert.equal(bad.philosophy_stance, '');
    assert.equal(bad.philosophy_inquiry_status, '');
  }
  for (const messages of [undefined, [], dialogueMessages(2), dialogueMessages(13),
    dialogueMessages(3).slice(1), [null, ...dialogueMessages(3).slice(1)],
    [{ role: 'user', content: 'PRIVATE' }, ...dialogueMessages(3).slice(1)]]) {
    assert.equal(row({ messages }).philosophy_chat_user_turns, '');
  }
});

test('exit survey exports use each exercise’s scale and keep written responses private', () => {
  const run = structuredClone(paid);
  const timestamp = '2026-11-28T12:03:00Z';
  const answers = {
    reflection_baseline: { emotionConfusion: 5, emotionUncertainty: 6, futureApproach: 7,
      newRealization: 'PRIVATE INSIGHT', challengeDifficulty: 3, helpful: 4 },
    philosophy_active: { alternativePaths: 4, differentOutcomes: 7, aspirationOrApproach: 6,
      intendedChanges: 'PRIVATE CHANGE' },
    challenge_baseline: { challengeFrequency: 'Weekly', actionAchievable: 7, challengeDifficulty: 4,
      actionFit: 5, actionAuthenticity: 4, actionCalling: 6, actionPersonalRelevance: 3,
      actionAutonomy: 2, actionPleasantness: 7 },
    challenge_active: { challengeFrequency: 'PRIVATE VALUE', actionAchievable: '7',
      challengeDifficulty: 8, challengeImprovement: 'PRIVATE IDEA' },
  };
  for (const [key, items] of Object.entries(answers)) {
    run.sessions[key] ??= { completedAt: timestamp };
    run.surveys.postIntervention[key] = { answers: { instrument: 'exit-v1', ...items }, submittedAt: timestamp };
  }
  const projected = projectRun(runPath, run);
  const [reflection, philosophy, first, second] = projected.sessions;
  assert.equal(projected.run.surveys_submitted, 4);
  assert.equal(reflection.survey_instrument, 'exit-v1');
  assert.equal(reflection.helpful, '');
  assert.equal(reflection.exit_reflection_emotion_confusion, 5);
  assert.equal(reflection.exit_reflection_emotion_uncertainty, '');
  assert.equal(reflection.exit_reflection_future_approach, 7);
  assert.equal(reflection.exit_reflection_new_perspective, '');
  assert.equal(reflection.exit_challenge_difficulty, '');
  assert.equal(philosophy.exit_philosophy_alternative_paths, 4);
  assert.equal(philosophy.exit_philosophy_different_outcomes, '');
  assert.equal(philosophy.exit_philosophy_aspiration_or_approach, 6);
  assert.equal(first.exit_challenge_frequency, 'Weekly');
  assert.equal(first.exit_challenge_difficulty, 4);
  assert.equal(first.exit_challenge_action_achievable, 7);
  assert.equal(first.survey_instrument, 'exit-v1');
  for (const name of ['fit', 'authenticity', 'calling', 'personal_relevance', 'autonomy', 'pleasantness']) {
    assert.equal(first[`exit_challenge_action_${name}`], '', name);
  }
  assert.equal(second.exit_challenge_frequency, '');
  assert.equal(second.exit_challenge_difficulty, '');
  assert.equal(second.exit_challenge_action_achievable, '');
  assert.equal(JSON.stringify(projected).includes('PRIVATE'), false);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.deepEqual(full.responses.surveys.postIntervention, run.surveys.postIntervention);
});

for (const instrument of ['exit-v2', 'exit-v3']) {
  test(`both ${instrument} Challenge conditions export their ten ratings without written feedback`, () => {
    const run = structuredClone(paid);
    const submittedAt = paid.completedAt;
    for (const key of ['challenge_baseline', 'challenge_active']) {
      run.sessions[key] = { completedAt: submittedAt };
      run.surveys.postIntervention[key] = { submittedAt, answers: {
        instrument, actionFit: key === 'challenge_baseline' ? 1 : 7,
        actionAuthenticity: 2, actionCalling: 3, actionPersonalRelevance: 4, actionAutonomy: 5,
        actionPleasantness: 6, actionAchievable: 7, challengeDifficulty: 3, willingDespiteDiscomfort: 4,
        stepTowardIdealSelf: 5, challengeImprovement: 'PRIVATE FEEDBACK',
        // The active v3 response has a stale but otherwise valid frequency.
        ...(instrument === 'exit-v2' || key === 'challenge_active' ? { challengeFrequency: 'As needed' } : {}),
      } };
    }
    const result = projectRun(runPath, run);
    const [legacy, baseline, active] = result.sessions;
    assert.equal(legacy.exit_challenge_action_fit, '');
    assert.equal(baseline.exit_challenge_action_fit, 1);
    assert.equal(active.exit_challenge_action_fit, 7);
    for (const row of [baseline, active]) {
      assert.equal(row.survey_instrument, instrument);
      assert.equal(row.exit_challenge_action_authenticity, 2);
      assert.equal(row.exit_challenge_action_calling, 3);
      assert.equal(row.exit_challenge_action_personal_relevance, 4);
      assert.equal(row.exit_challenge_action_autonomy, 5);
      assert.equal(row.exit_challenge_action_pleasantness, 6);
      assert.equal(row.exit_challenge_action_achievable, 7);
      assert.equal(row.exit_challenge_difficulty, 3);
      assert.equal(row.exit_challenge_willing_despite_discomfort, 4);
      assert.equal(row.exit_challenge_step_toward_ideal_self, 5);
      assert.equal(row.exit_challenge_frequency, instrument === 'exit-v2' ? 'As needed' : '');
      assert.equal('exit_challenge_improvement' in row, false);
    }
    assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
    const full = projectRun(runPath, run, [], { includeResponses: true });
    assert.deepEqual(full.responses.surveys.postIntervention, run.surveys.postIntervention);
  });

  test(`${instrument} is restricted to Challenge and excludes invalid ratings and non-survey fields`, () => {
    const run = structuredClone(paid);
    for (const key of ['reflection_baseline', 'philosophy_baseline', 'challenge_active']) {
      run.sessions[key] = { completedAt: paid.completedAt };
      run.surveys.postIntervention[key] = { submittedAt: paid.completedAt, answers: {
        instrument, helpful: 4, emotionConfusion: 3, alternativePaths: 2, actionFit: 0,
        actionAuthenticity: '7', actionCalling: 1.5, actionPersonalRelevance: '=PRIVATE()',
        actionAutonomy: 8, actionPleasantness: 7, challengeFrequency: 'PRIVATE',
      } };
    }
    const result = projectRun(runPath, run);
    assert.deepEqual(result.sessions.map(row => row.survey_instrument), ['', '', instrument]);
    for (const row of result.sessions) {
      assert.equal(row.helpful, '');
      for (const [column, value] of Object.entries(row)) {
        if (column.startsWith('exit_')) {
          const valid = row.intervention === 'challenge' && column === 'exit_challenge_action_pleasantness';
          assert.equal(value, valid ? 7 : '', column);
        }
      }
    }
    assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  });
}

test('an empty skipped survey does not reintroduce earlier ratings', () => {
  const run = structuredClone(paid);
  const canonical = run.surveys.postIntervention.reflection_baseline;
  canonical.answers = {};
  canonical.skippedAt = canonical.submittedAt;
  const [row] = projectRun(runPath, run).sessions;
  assert.equal(row.helpful, '');
  assert.equal(row.survey_instrument, '');
});

test('baseline day reflection without its newly required survey remains visible as incomplete', () => {
  const run = structuredClone(paid);
  delete run.surveys.postIntervention.reflection_baseline;
  delete run.sessions.reflection_baseline.survey;
  delete run.sessions.reflection_baseline.surveySubmittedAt;
  run.sessions.reflection_baseline.data = {
    day: '2026-11-27', reflection: 'PRIVATE OVERALL DAY REFLECTION',
  };
  const projected = projectRun(runPath, run, []);
  assert.equal(projected.run.sessions_completed, 1);
  assert.equal(projected.run.surveys_expected, 6);
  assert.equal(projected.run.surveys_submitted, 0);
  assert.equal(projected.sessions[0].survey_expected, true);
  assert.equal(projected.sessions[0].survey_submitted_at, '');
  assert.equal(projected.sessions[0].helpful, '');
  assert.equal(JSON.stringify(projected.sessions).includes('PRIVATE'), false);
});

test('edited reflection time is quantitative metadata and unfinished active draft is opt-in', () => {
  const run = structuredClone(paid);
  run.sessions.reflection_baseline.editedAt = '2026-11-28T12:08:00Z';
  run.reflectionActiveDraft = { day: '2026-11-27', phase: 'alignment',
    eventReflections: { third: { affectDuring: 3, arousalDuring: 4,
      meaningNote: 'PRIVATE DRAFT NOTE' } }, updatedAt: '2026-11-28T12:09:00Z' };
  const projected = projectRun(runPath, run, []);
  assert.equal(projected.sessions[0].response_edited_at, '2026-11-28T12:08:00.000Z');
  assert.equal(JSON.stringify(projected).includes('PRIVATE DRAFT NOTE'), false);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.equal(full.responses.reflection_active_draft.eventReflections.third.meaningNote,
    'PRIVATE DRAFT NOTE');
});

test('reflection conversation exports status and turn count without text by default', () => {
  const run = structuredClone(paid);
  run.sessions.reflection_active = { completedAt: '2026-11-28T12:30:00Z', data: {
    day: '2026-11-27', chatStatus: 'completed',
    events: [], messages: [
      { role: 'assistant', content: 'PRIVATE EUDIA OPENING' },
      { role: 'user', content: 'PRIVATE PARTICIPANT REPLY' },
      { role: 'assistant', content: 'PRIVATE EUDIA RESPONSE' },
    ],
  } };
  const projected = projectRun(runPath, run, []);
  const active = projected.sessions.find((session) => session.session_key === 'reflection_active');
  assert.equal(active.reflection_chat_status, 'completed');
  assert.equal(active.reflection_chat_user_turns, 1);
  assert.equal(active.reflection_affect_skipped, '');
  assert.equal(projected.sessions[0].reflection_chat_status, '');
  assert.equal(JSON.stringify(projected).includes('PRIVATE EUDIA'), false);
  assert.equal(JSON.stringify(projected).includes('PRIVATE PARTICIPANT'), false);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.equal(full.responses.sessions.reflection_active.data.messages[1].content,
    'PRIVATE PARTICIPANT REPLY');
});

test('active reflection export distinguishes skipped feeling ratings from answered ratings', () => {
  const run = structuredClone(paid);
  run.sessions.reflection_active = { completedAt: '2026-11-28T12:30:00Z', data: {
    day: '2026-11-27', affectSkipped: true, chatStatus: 'completed',
    events: ['first', 'second', 'third'].map((eventId) => ({
      eventId, eventTitle: 'PRIVATE EVENT TITLE', alignment: 4,
      meaningNote: 'PRIVATE MEANING NOTE',
    })),
    messages: [],
  } };
  const skipped = projectRun(runPath, run, []);
  const skippedSession = skipped.sessions.find((session) =>
    session.session_key === 'reflection_active');
  assert.equal(skippedSession.reflection_affect_skipped, true);
  assert.equal(JSON.stringify(skipped).includes('PRIVATE'), false);

  run.sessions.reflection_active.data = {
    ...run.sessions.reflection_active.data,
    events: run.sessions.reflection_active.data.events.map((event) => ({
      ...event, affectDuring: 2, arousalDuring: 3, affectNow: 4, arousalNow: 3,
    })),
  };
  delete run.sessions.reflection_active.data.affectSkipped; // Older completed responses.
  const answered = projectRun(runPath, run, []);
  assert.equal(answered.sessions.find((session) =>
    session.session_key === 'reflection_active').reflection_affect_skipped, false);
});

test('both reflection versions report exposure and same-day event matches without identifiers', () => {
  const run = structuredClone(paid);
  const day = '2026-11-27';
  const items = ['private-a', 'private-b', 'private-c'].map(eventId => ({ eventId }));
  run.sessions.reflection_active = { completedAt: paid.completedAt, data: { day, events: [...items].reverse() } };
  const row = key => projectRun(runPath, run, []).sessions.find(r => r.session_key === key);
  assert.equal(row('reflection_baseline').reflection_event_count, '');
  assert.equal(row('reflection_active').reflection_same_events_as_baseline, '');
  run.sessions.reflection_baseline.data = { day, eventReflections: [
    ...items.map(item => ({ ...item, skipped: false })), { eventId: 'private-d', skipped: true },
  ] };
  assert.equal(row('reflection_baseline').reflection_event_count, 3);
  assert.equal(row('reflection_active').reflection_event_count, 3);
  assert.equal(row('reflection_active').reflection_same_events_as_baseline, true);
  assert.equal(JSON.stringify(row('reflection_active')).includes('private-'), false);
  run.sessions.reflection_active.data.day = '2026-11-26';
  assert.equal(row('reflection_active').reflection_same_events_as_baseline, false);
  run.sessions.reflection_active.data.day = day;
  run.sessions.reflection_active.data.events[0] = { eventId: 'private-d' };
  assert.equal(row('reflection_active').reflection_same_events_as_baseline, false);
});

test('per-event reflection skips export only a count unless responses are requested', () => {
  const run = structuredClone(paid);
  run.sessions.reflection_active = { completedAt: '2026-11-28T12:30:00Z', data: {
    day: '2026-11-27', chatStatus: 'completed',
    skippedEventIds: ['private-skip-one', 'private-skip-two'],
    events: ['first', 'second', 'third'].map((eventId) => ({
      eventId, eventTitle: 'PRIVATE EVENT TITLE',
      affectDuring: 2, arousalDuring: 3, alignment: 4,
      affectNow: 4, arousalNow: 3,
    })), messages: [],
  } };
  const projected = projectRun(runPath, run, []);
  const active = projected.sessions.find((session) => session.session_key === 'reflection_active');
  assert.equal(active.reflection_event_skipped_count, 2);
  assert.equal(active.reflection_affect_skipped, false);
  assert.equal(JSON.stringify(projected).includes('private-skip-one'), false);

  run.sessions.reflection_active.data.skippedEventIds = [];
  assert.equal(projectRun(runPath, run, []).sessions.find((session) =>
    session.session_key === 'reflection_active').reflection_event_skipped_count, 0);
  delete run.sessions.reflection_active.data.skippedEventIds;
  assert.equal(projectRun(runPath, run, []).sessions.find((session) =>
    session.session_key === 'reflection_active').reflection_event_skipped_count, '');

  run.sessions.reflection_active.data.skippedEventIds = ['private-skip-one'];
  assert.deepEqual(projectRun(runPath, run, [], { includeResponses: true })
    .responses.sessions.reflection_active.data.skippedEventIds, ['private-skip-one']);
});

test('dated calendar export separates automatic sleep markers from participant events', () => {
  const day = { events: [
    { id: 'system-wake:2026-11-26', title: 'Wake up' },
    { id: 'private-event', title: 'PRIVATE EVENT' },
    { id: 'system-sleep:2026-11-26', title: 'Sleep' },
  ],
    savedAt: '2026-11-27T02:00:00Z', wakeTime: '07:30', bedTime: '00:15' };
  const current = { ...paid, schemaVersion: 5, onboarding: {
    ...paid.onboarding, calendarByDate: { '2026-11-26': day },
  } };
  const projected = projectRun(runPath, current, events);
  assert.equal(projected.calendarDays[0].wake_time, '07:30');
  assert.equal(projected.calendarDays[0].bed_time, '00:15');
  assert.equal(projected.calendarDays[0].bed_after_midnight, 1);
  assert.equal(projected.calendarDays[0].event_count, 3);
  assert.equal(projected.calendarDays[0].participant_event_count, 1);
  assert.equal(projected.calendarDays[0].system_event_count, 2);
  assert.equal(projected.run.calendar_participant_event_count, 1);
  assert.equal(projected.run.calendar_system_event_count, 2);
  assert.equal(JSON.stringify(projected).includes('PRIVATE EVENT'), false);
  const invalid = projectRun(runPath, { ...current, onboarding: { ...current.onboarding,
    calendarByDate: { '2026-11-26': { ...day, wakeTime: '=HYPERLINK()' } },
  } }, events);
  assert.equal(invalid.calendarDays[0].wake_time, '');
  assert.equal(invalid.calendarDays[0].bed_after_midnight, '');
});

test('schema 3 exports age at study start without exposing birth date', () => {
  const current = { ...paid, schemaVersion: 3,
    participant: { ...paid.participant, demographics: {
      birthDate: '1990-11-29', gender: 'woman', country: 'US',
      education: 'bachelors',
    } },
  };
  const projected = projectRun(runPath, current, events);
  assert.equal(projected.run.schema_version, 3);
  assert.equal('analysis_schema_version' in projected.run, false);
  assert.equal(projected.run.participant_age_years, 35);
  assert.equal(projected.run.participant_age_range, '35-44');
  assert.equal(projected.run.participant_country, 'US');
  assert.equal(JSON.stringify(projected).includes('1990-11-29'), false);
  const sensitive = projectRun(runPath, current, events, { includeResponses: true });
  assert.equal(sensitive.responses.participant_demographics.birthDate, '1990-11-29');
});

test('schema 3 malformed birth date or country does not enter default export', () => {
  const current = { ...paid, schemaVersion: 3,
    participant: { ...paid.participant, demographics: {
      birthDate: '1990-02-30', gender: 'woman', country: 'ZZ',
      education: 'bachelors',
    } },
  };
  const run = projectRun(runPath, current, events).run;
  assert.equal(run.participant_age_years, '');
  assert.equal(run.participant_age_range, '');
  assert.equal(run.participant_country, '');
});

test('reflective responses appear only under explicit response option', () => {
  const projected = projectRun(runPath, paid, events, { includeResponses: true });
  assert.match(JSON.stringify(projected.responses), /PRIVATE ESSAY/);
  assert.match(JSON.stringify(projected.responses), /PRIVATE FIRST DAY/);
  assert.match(JSON.stringify(projected.responses), /PRIVATE DEMOGRAPHIC/);
  assert.deepEqual(projected.responses.onboarding.bestPossibleSelf,
    { writeup: 'PRIVATE ESSAY', domains: {} });
  assert.equal('essay' in projected.responses.onboarding, false);
  assert.equal('goal' in projected.responses.onboarding, false);
  assert.deepEqual(projected.responses.calendar_by_date,
    paid.onboarding.calendarByDate);
  const checkpoint = { dateKey: '2026-11-28', wakeTime: '07:30',
    bedTime: '00:15', savedAt: '2026-11-29T01:00:00Z' };
  const pending = projectRun(runPath, { ...paid, calendarSetupDraft: checkpoint },
    events, { includeResponses: true });
  assert.deepEqual(pending.responses.calendar_setup_draft, checkpoint);
  assert.equal(projectRun(runPath, { ...paid, calendarSetupDraft: checkpoint },
    events).responses, undefined);
  assert.equal(JSON.stringify(projected.responses).includes(paid.participant.prolificPid), false);
  const legacyCurrent = projectRun(runPath, { ...paid, onboarding: {
    ...paid.onboarding,
    currentSelf: { essay: 'PRIVATE CURRENT LEGACY', domains: { Relationships: 'Friends' } },
  } }, events, { includeResponses: true });
  assert.deepEqual(legacyCurrent.responses.onboarding.currentSelf,
    { writeup: 'PRIVATE CURRENT LEGACY', domains: { Relationships: 'Friends' } });
});

test('nested onboarding responses retain writeups and domains without a goal field', () => {
  const current = { ...paid, schemaVersion: 4, onboarding: {
    bestPossibleSelf: { writeup: 'PRIVATE FUTURE', domains: {
      'Work & Learning': 'PRIVATE WORK',
    } },
    currentSelf: { writeup: 'PRIVATE CURRENT', domains: {
      Relationships: 'PRIVATE RELATIONSHIPS',
    } },
    calendarByDate: paid.onboarding.calendarByDate,
  } };
  const projected = projectRun(runPath, current, events, { includeResponses: true });
  assert.equal(projected.responses.onboarding.bestPossibleSelf.writeup, 'PRIVATE FUTURE');
  assert.equal(projected.responses.onboarding.bestPossibleSelf.domains['Work & Learning'],
    'PRIVATE WORK');
  assert.equal(projected.responses.onboarding.currentSelf.writeup, 'PRIVATE CURRENT');
  assert.equal(projected.responses.onboarding.currentSelf.domains.Relationships,
    'PRIVATE RELATIONSHIPS');
  assert.equal(projected.run.current_self_present, true);
  assert.equal('goal' in projected.responses.onboarding, false);
  assert.equal('essay' in projected.responses.onboarding.currentSelf, false);
  assert.equal(JSON.stringify(projected).includes('admin_skipped'), false);
  const defaultExport = projectRun(runPath, current, events);
  assert.equal(JSON.stringify(defaultExport).includes('PRIVATE FUTURE'), false);
  assert.equal(JSON.stringify(defaultExport).includes('PRIVATE CURRENT'), false);
});

test('schema 5 exports nested quadrant ratings and action ranks without private text', () => {
  const domains = [
    'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
  ];
  const alignment = Object.fromEntries(domains.map((domain, index) => [domain, {
    gapRating: { userInput: index + 1, modelPredict: index + 2 },
    gapExisting: {
      userInput: index === 0 ? 'PRIVATE EDITED GAP' : `PRIVATE AI GAP ${index}`,
      modelPredict: `PRIVATE AI GAP ${index}`,
    },
  }]));
  const modelPredict = Array.from({ length: 5 }, (_, index) => ({
    id: `action-${index + 1}`, text: `PRIVATE AI ACTION ${index + 1}`,
  }));
  const userInput = modelPredict.map((item, index) => ({
    id: item.id,
    text: index === 0 ? 'PRIVATE EDITED ACTION' : item.text,
    rank: [3, 1, 5, 2, 4][index],
  }));
  const canonical = { ...paid, schemaVersion: 5,
    participant: { ...paid.participant, demographics: {
      birthDate: '1990-11-29', gender: 'woman', country: 'US', education: 'bachelors',
    } },
    onboarding: { bestPossibleSelf: { writeup: 'PRIVATE FUTURE', domains: {} },
      quadrantGap: { alignment, importanceOrder: domains,
        actions: { modelPredict, userInput } } },
  };
  const result = projectRun(runPath, canonical, events);
  assert.equal(result.run.schema_version, 5);
  assert.equal(result.run.participant_age_years, 35);
  assert.equal(result.run.participant_country, 'US');
  assert.equal(result.run.alignment_work_learning, 1);
  assert.equal(result.run.suggested_alignment_work_learning, 2);
  assert.equal(result.run.alignment_growth_well_being, 4);
  assert.equal(result.run.suggested_alignment_growth_well_being, 5);
  assert.equal(result.run.gap_edited_work_learning, true);
  assert.equal(result.run.gap_edited_leisure_enjoyment, false);
  assert.equal(result.run.actions_present, true);
  assert.equal(result.run.actions_ranked, true);
  assert.equal(result.run.action_rank_1, 3);
  assert.equal(result.run.action_rank_2, 1);
  assert.equal(result.run.action_rank_5, 4);
  assert.equal(result.run.action_edited_1, true);
  assert.equal(result.run.action_edited_2, false);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  const sensitive = projectRun(runPath, canonical, events, { includeResponses: true });
  assert.deepEqual(sensitive.responses.quadrant_gap_text_by_domain['Work & Learning'], {
    ai_draft_gap: 'PRIVATE AI GAP 0',
    final_gap: 'PRIVATE EDITED GAP',
    participant_edited: true,
  });
  assert.deepEqual(sensitive.responses.quadrant_actions.model_predict, modelPredict);
  assert.deepEqual(sensitive.responses.quadrant_actions.user_input, userInput);
  assert.equal('insights' in sensitive.responses.onboarding.quadrantGap, false);
});

test('challenge rankings take precedence over onboarding without exposing text in the default export', () => {
  const modelPredict = Array.from({ length: 5 }, (_, index) => ({
    id: `action-${index + 1}`, text: `PRIVATE SUGGESTION ${index + 1}`,
  }));
  const legacy = modelPredict.map((item, index) => ({ ...item, rank: index + 1 }));
  const submitted = modelPredict.map((item, index) => ({
    ...item, rank: 5 - index, text: index === 0 ? 'PRIVATE REVISION' : item.text,
  }));
  const run = { ...paid, onboarding: { quadrantGap: { actions: { userInput: legacy } } },
    sessions: { challenge_active: { completedAt: '2026-11-28T12:05:00Z',
      data: { actions: { modelPredict, userInput: submitted } } } },
  };
  const check = (expected, predicted) => {
    const normal = projectRun(runPath, run);
    assert.equal(normal.run.actions_present, true);
    assert.equal(normal.run.actions_ranked, true);
    assert.equal(normal.run.action_rank_1, expected[0].rank);
    assert.equal(normal.run.action_edited_1, true);
    assert.equal(normal.run.action_edited_2, !predicted.length);
    assert.equal(JSON.stringify(normal).includes('PRIVATE'), false);
    const sensitive = projectRun(runPath, run, [], { includeResponses: true });
    assert.deepEqual(sensitive.responses.quadrant_actions,
      { model_predict: predicted, user_input: expected });
  };
  check(submitted, modelPredict);
  const revised = submitted.map((item, index) => ({
    ...item, text: `PRIVATE MANUAL ${index}`, rank: [2, 3, 4, 5, 1][index],
  }));
  run.challengeActiveDraft = { updatedAt: '2026-11-28T12:06:00Z', actions: { userInput: revised } };
  check(revised, []);
  run.sessions.challenge_active.editedAt = '2026-11-28T12:07:00Z';
  check(submitted, modelPredict);
  delete run.sessions.challenge_active;
  delete run.onboarding.quadrantGap.actions;
  check(revised, []);
  run.challengeActiveDraft.actions.userInput = revised.slice(0, 3);
  run.onboarding.quadrantGap.actions = { userInput: legacy };
  check(legacy, []);
});

test('manual action fallback stays exportable when model predictions are absent', () => {
  const userInput = Array.from({ length: 5 }, (_, index) => ({
    id: `action-${index + 1}`, text: `PRIVATE MANUAL ACTION ${index + 1}`,
    rank: index + 1,
  }));
  const manual = { ...paid, schemaVersion: 5, onboarding: {
    quadrantGap: { alignment: { 'Work & Learning': {
      gapRating: { userInput: 3 },
      gapExisting: { userInput: 'PRIVATE MANUAL GAP' },
    } }, actions: { userInput } },
  } };
  const result = projectRun(runPath, manual, events);
  assert.equal(result.run.alignment_work_learning, 3);
  assert.equal(result.run.suggested_alignment_work_learning, '');
  assert.equal(result.run.gap_edited_work_learning, true);
  assert.equal(result.run.actions_present, true);
  assert.equal(result.run.actions_ranked, true);
  assert.equal(result.run.action_edited_1, true);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  const sensitive = projectRun(runPath, manual, events, { includeResponses: true });
  assert.equal(sensitive.responses.quadrant_gap_text_by_domain['Work & Learning'].final_gap,
    'PRIVATE MANUAL GAP');
  assert.deepEqual(sensitive.responses.quadrant_actions.user_input, userInput);
});

test('demographic fields reject unapproved values and CSV formula text', () => {
  const malformed = { ...paid, participant: { ...paid.participant,
    demographics: {
      ageRange: '21', gender: 'PRIVATE GENDER', country: '=HYPERLINK("bad")',
      education: 'PRIVATE EDUCATION',
    },
  } };
  const run = projectRun(runPath, malformed, events).run;
  assert.equal(run.participant_age_range, '');
  assert.equal(run.participant_gender, '');
  assert.equal(run.participant_country, '');
  assert.equal(run.participant_education, '');
  assert.equal(JSON.stringify(run).includes('PRIVATE'), false);
});

test('Prolific link appears only under explicit link option', () => {
  const normal = projectRun(runPath, paid, events);
  const linked = projectRun(runPath, paid, events, { includeProlificLinks: true });
  assert.equal('participantLink' in normal, false);
  assert.deepEqual(linked.participantLink, {
    prolificPid: paid.participant.prolificPid,
  });
});

test('canonical preview source overrides old launch context', () => {
  const conflicted = { ...paid, participant: { source: 'preview' },
    launchContext: { source: 'prolific', prolificPid: paid.participant.prolificPid } };
  assert.equal(projectRun(runPath, conflicted, events).excluded, 'preview');
});

test('participant details screen is retained as a safe event code', () => {
  const result = projectRun(runPath, paid, [{ id: 'details1', data: {
    name: 'study_screen_view', metadata: { screen: 'details' },
  } }]);
  assert.equal(result.events[0].screen, 'details');
});

test('preview and admin skip runs are excluded unless explicitly included', () => {
  assert.equal(projectRun(runPath, { ...paid, participant: { source: 'preview' } }, events).excluded, 'preview');
  const markedPreview = { ...paid, schemaVersion: 4,
    participant: { source: 'preview' }, onboarding: {
      ...paid.onboarding, adminSkipped: true, skippedAt: '2026-12-02T00:00:00Z',
      calendarByDate: { '2026-11-26': { events: [
        { id: 'preview-admin-event', title: 'PRIVATE PREVIEW EVENT', adminSkipped: true },
      ], savedAt: '2026-11-27T02:00:00Z' } },
  } };
  const includedPreview = projectRun(runPath, markedPreview, events,
    { includePreview: true, includeResponses: true });
  assert.ok(includedPreview.run);
  assert.equal(JSON.stringify(includedPreview).includes('admin_skipped'), false);
  assert.equal(JSON.stringify(includedPreview).includes('adminSkipped'), false);
  assert.equal(includedPreview.responses.onboarding.skippedAt, '2026-12-02T00:00:00Z');
  assert.equal(projectRun(runPath, { ...paid, onboarding: {
    ...paid.onboarding, adminSkipped: true,
  } }, events).excluded, 'admin_skip');
  assert.ok(projectRun(runPath, { ...paid, onboarding: {
    ...paid.onboarding, adminSkipped: true,
  } }, events, { includeAdminSkips: true }).run);
});

test('legacy runs have a stable path-derived pseudonym and survey fallback', () => {
  const legacy = { ...paid, analysisRunId: undefined,
    onboarding: { essay: 'PRIVATE ESSAY' }, calendarByDate: undefined,
    surveys: undefined };
  const first = projectRun(runPath, legacy, events);
  const second = projectRun(runPath, legacy, events);
  assert.equal(first.run.analysis_id_source, 'derived_legacy');
  assert.equal(first.run.analysis_run_id, second.run.analysis_run_id);
  assert.equal(first.sessions[0].relevant, 5);
  assert.equal(first.run.calendar_day_count, 1);
  assert.equal(first.run.calendar_event_count, 1);
  assert.equal(first.calendarDays[0].calendar_date, '2026-11-27');
  assert.equal(first.calendarDays[0].date_source, 'legacy_reflection_day');
});

test('legacy date falls back to UTC event date when reflection day is absent', () => {
  const legacy = { ...paid, onboarding: { essay: 'PRIVATE ESSAY' },
    calendarByDate: undefined,
    sessions: { reflection_baseline: { ...paid.sessions.reflection_baseline,
      data: { reflection: 'PRIVATE REFLECTION' } } } };
  const result = projectRun(runPath, legacy, events);
  assert.equal(result.calendarDays[0].calendar_date, '2026-11-27');
  assert.equal(result.calendarDays[0].date_source, 'legacy_event_utc');
  assert.equal(result.sessions[0].reflection_day, '');
});

test('dated calendar admin marker excludes run and private event text stays out', () => {
  const marked = { ...paid, onboarding: { ...paid.onboarding,
    calendarByDate: { '2026-11-27': {
      events: [{ id: 'preview-admin-event', title: 'PRIVATE SYNTHETIC' }],
      savedAt: '2026-11-28T02:00:00Z',
    } },
  } };
  assert.equal(projectRun(runPath, marked, events).excluded, 'admin_skip');
  const included = projectRun(runPath, marked, events, { includeAdminSkips: true });
  assert.equal('admin_skipped' in included.calendarDays[0], false);
  assert.equal(JSON.stringify(included).includes('admin_skipped'), false);
  assert.equal(JSON.stringify(included).includes('PRIVATE SYNTHETIC'), false);
});

test('comparative-v2 exports all structured answers by stable exercise ID and protects follow-up text', () => {
  const submittedAt = '2026-11-28T13:00:00Z';
  const answers = {
    instrument: 'comparative-v2',
    gaps: {
      aspirationAction: { choice: 'challenge' },
      actionExperience: { choice: 'multiple', exercises: ['philosophy', 'reflection'] },
      aspirationExperience: { choice: 'none' },
    },
    mechanisms: {
      discovery: ['philosophy', 'reflection', 'challenge'],
      valueClarification: 'none',
      behavioralAdjustment: ['challenge', 'reflection'],
      aspirationRefinement: ['philosophy'],
      expectationAdjustment: ['reflection'],
      acceptance: ['challenge'],
    },
    dimensions: { selfAcceptance: ['challenge'] },
    initiative: {
      reflection: ['scheduled', 'self'], challenge: 'none',
      philosophy: ['exercise', 'pattern', 'context'],
    },
    followUpChoices: { mostHelpful: 'multiple', overlap: 'both', unmetNeeds: 'unsure' },
    followUp: {
      mostHelpful: 'PRIVATE HELP', overlap: 'PRIVATE OVERLAP',
      unmetNeeds: 'PRIVATE NEEDS', sequencingExample: 'PRIVATE SEQUENCE',
    },
    complementarity: { distinctAspects: 7, crossExerciseInsights: 1, personalization: 5, combinedSupport: 2 },
  };
  const run = {
    ...paid, schemaVersion: 5,
    protocol: { exerciseOrder: ['philosophy', 'reflection', 'challenge'] },
    surveys: { comparative: { answers, submittedAt } },
    comparativeFeedbackAnalysis: { preferredExercise: 'reflection',
      preferredConditionByExercise: { challenge: 'active' }, submittedAt },
  };
  const result = projectRun(runPath, run);
  assert.equal(result.run.comparative_feedback_submitted, true);
  assert.deepEqual(result.comparative, {
    analysis_run_id: paid.analysisRunId, submitted_at: '2026-11-28T13:00:00.000Z',
    preferred_exercise: '', reflection_preferred_condition: '', philosophy_preferred_condition: '',
    challenge_preferred_condition: '', comparative_instrument: 'comparative-v2',
    gap_aspiration_action_choice: 'challenge', gap_aspiration_action_exercises: '',
    gap_action_experience_choice: 'multiple', gap_action_experience_exercises: 'reflection|philosophy',
    gap_aspiration_experience_choice: 'none', gap_aspiration_experience_exercises: '',
    mechanism_discovery: 'challenge|reflection|philosophy', mechanism_value_clarification: 'none',
    mechanism_behavioral_adjustment: 'challenge|reflection', mechanism_aspiration_refinement: 'philosophy',
    mechanism_expectation_adjustment: 'reflection', mechanism_acceptance: 'challenge',
    initiative_reflection: 'self|scheduled', initiative_philosophy: 'context|pattern|exercise',
    initiative_challenge: 'none', follow_up_most_helpful: 'multiple',
    follow_up_overlap: 'both', follow_up_unmet_needs: 'unsure', complementarity_distinct_aspects: 7,
    complementarity_cross_exercise_insights: 1, complementarity_personalization: 5,
    complementarity_combined_support: 2,
    dimension_autonomy: '', dimension_competence: '', dimension_environmental_mastery: '',
    dimension_personal_growth: '', dimension_purpose: '', dimension_close_relationships: '',
    dimension_self_acceptance: '', dimension_contribution: '',
  });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.deepEqual(full.comparative, result.comparative);
  assert.deepEqual(full.responses.surveys.comparative.answers.followUp, answers.followUp);
  const summary = { ...answers, submittedAt };
  delete summary.followUp;
  assert.deepEqual(projectRun(runPath, { ...paid, comparativeFeedbackAnalysis: summary }).comparative,
    result.comparative);
});

test('comparative-v3 exports dimensions separately from v2 mechanisms and preserves shared sections', () => {
  const answers = {
    instrument: 'comparative-v3',
    gaps: { aspirationAction: { choice: 'multiple', exercises: ['reflection', 'challenge'] } },
    dimensions: {
      autonomy: ['philosophy', 'reflection', 'challenge'], competence: ['reflection', 'challenge'],
      environmentalMastery: ['challenge'],
      personalGrowth: ['reflection'], purpose: ['philosophy'],
      closeRelationships: ['philosophy', 'challenge'], selfAcceptance: 'none', contribution: ['reflection', 'philosophy'],
    },
    mechanisms: { discovery: ['reflection'], acceptance: ['challenge'] },
    initiative: { reflection: ['context', 'self'] },
    followUpChoices: { mostHelpful: 'challenge', overlap: 'different', unmetNeeds: 'yes' },
    followUp: { mostHelpful: 'PRIVATE EXPLANATION', sequencingExample: 'PRIVATE SEQUENCE' },
    complementarity: { combinedSupport: 7 },
  };
  const submittedAt = paid.completedAt;
  const run = { ...paid, surveys: { comparative: { answers, submittedAt } } };
  const result = projectRun(runPath, run);
  const row = result.comparative;
  assert.equal(row.comparative_instrument, 'comparative-v3');
  assert.equal(row.gap_aspiration_action_exercises, 'challenge|reflection');
  assert.equal(row.initiative_reflection, 'self|context');
  assert.equal(row.follow_up_most_helpful, 'challenge');
  assert.equal(row.complementarity_combined_support, 7);
  assert.equal(row.preferred_exercise, '');
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith('mechanism_')) assert.equal(value, '', key);
  }
  assert.equal(row.dimension_autonomy, 'challenge|reflection|philosophy');
  assert.equal(row.dimension_competence, 'challenge|reflection');
  assert.equal(row.dimension_environmental_mastery, 'challenge');
  assert.equal(row.dimension_personal_growth, 'reflection');
  assert.equal(row.dimension_purpose, 'philosophy');
  assert.equal(row.dimension_close_relationships, 'challenge|philosophy');
  assert.equal(row.dimension_self_acceptance, 'none');
  assert.equal(row.dimension_contribution, 'reflection|philosophy');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  const full = projectRun(runPath, run, [], { includeResponses: true });
  assert.deepEqual(full.comparative, row);
  assert.deepEqual(full.responses.surveys.comparative.answers.followUp, answers.followUp);
  const summary = { ...answers, submittedAt };
  delete summary.followUp;
  assert.deepEqual(projectRun(runPath, { ...paid, comparativeFeedbackAnalysis: summary }).comparative, row);
});

test('dimension exports reject unsafe or invalid selections and ignore unknown fields', () => {
  const answers = { instrument: 'comparative-v3', dimensions: {
    autonomy: ['reflection', '=PRIVATE()'], environmentalMastery: ['challenge', 'challenge'],
    personalGrowth: ['none'], purpose: 'PRIVATE', closeRelationships: [], unexpected: 'PRIVATE',
  } };
  const run = { ...paid, surveys: { comparative: { answers, submittedAt: paid.completedAt } } };
  const result = projectRun(runPath, run);
  for (const [key, value] of Object.entries(result.comparative)) {
    if (key.startsWith('dimension_')) assert.equal(value, '', key);
  }
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('comparative follow-up codes are allowlisted per question and never inferred from written answers', () => {
  const answers = { instrument: 'comparative-v2',
    followUp: { mostHelpful: 'challenge', overlap: 'both', unmetNeeds: 'yes', sequencingExample: 'PRIVATE' } };
  const run = { ...paid, surveys: { comparative: { answers, submittedAt: paid.completedAt } } };
  function exportedChoices() {
    const { comparative } = projectRun(runPath, run);
    assert.equal(JSON.stringify(comparative).includes('PRIVATE'), false);
    return [comparative.follow_up_most_helpful, comparative.follow_up_overlap, comparative.follow_up_unmet_needs];
  }
  assert.deepEqual(exportedChoices(), ['', '', '']);
  answers.followUpChoices = { mostHelpful: '=PRIVATE()', overlap: 'challenge', unmetNeeds: ['yes'] };
  assert.deepEqual(exportedChoices(), ['', '', '']);
  for (const [mostHelpful, overlap, unmetNeeds] of [
    ['challenge', 'different', 'yes'], ['reflection', 'overlapping', 'no'],
    ['philosophy', 'both', 'unsure'], ['multiple', 'neither', 'no'], ['none', 'unsure', 'yes'],
  ]) {
    answers.followUpChoices = { mostHelpful, overlap, unmetNeeds };
    assert.deepEqual(exportedChoices(), [mostHelpful, overlap, unmetNeeds]);
  }
});

test('comparative export rejects invalid ties, unsafe codes and out-of-scale ratings', () => {
  const answers = {
    instrument: 'comparative-v2',
    gaps: {
      aspirationAction: { choice: 'multiple', exercises: ['challenge'] },
      actionExperience: { choice: 'multiple', exercises: ['reflection', 'reflection'] },
      aspirationExperience: { choice: 'multiple', exercises: ['philosophy', 'challenge', 'reflection'] },
    },
    mechanisms: { discovery: ['reflection', '=PRIVATE()'], acceptance: ['none'], extra: 'PRIVATE' },
    initiative: { challenge: ['self', 'self'], philosophy: 'PRIVATE', reflection: [] },
    complementarity: { distinctAspects: 8, crossExerciseInsights: '7', personalization: 0, combinedSupport: 1.5 },
  };
  const run = { ...paid, surveys: { comparative: { answers, submittedAt: paid.completedAt } } };
  const { comparative } = projectRun(runPath, run);
  assert.equal(comparative.gap_aspiration_experience_choice, 'multiple');
  assert.equal(comparative.gap_aspiration_experience_exercises, 'challenge|reflection|philosophy');
  for (const [key, value] of Object.entries(comparative)) {
    if (/^(gap_aspiration_action|gap_action_experience|mechanism_|initiative_|complementarity_)/.test(key)) {
      assert.equal(value, '', key);
    }
  }
  answers.instrument = 'PRIVATE';
  const unknown = projectRun(runPath, run);
  assert.equal(unknown.comparative.comparative_instrument, '');
  assert.equal(unknown.comparative.gap_aspiration_experience_exercises, '');
  assert.equal(JSON.stringify(unknown).includes('PRIVATE'), false);
});

test('an explicitly skipped comparison cannot surface older comparative feedback', () => {
  const run = { ...paid, surveys: { comparative: {
    answers: {}, submittedAt: paid.completedAt, skippedAt: paid.completedAt,
  } }, comparativeFeedback: { preferredExercise: 'philosophy', submittedAt: paid.startedAt },
  comparativeFeedbackAnalysis: { preferredExercise: 'reflection' } };
  const { comparative } = projectRun(runPath, run);
  assert.equal(comparative.comparative_instrument, '');
  assert.equal(comparative.preferred_exercise, '');
  assert.equal(comparative.gap_aspiration_action_choice, '');
});

test('one saved exercise order drives exported sessions and nested comparative ratings', () => {
  const exerciseOrder = ['challenge', 'reflection', 'philosophy'];
  const sessionOrder = exerciseOrder.flatMap((exercise) =>
    [`${exercise}_baseline`, `${exercise}_active`]);
  const assigned = {
    ...paid,
    protocol: {
      id: 'web-pilot-v1', version: 1, assignmentStrategy: 'randomized',
      exerciseOrder,
    },
    onboarding: {
      ...paid.onboarding,
      quadrantGap: { alignment: {
        'Work & Learning': 2, 'Leisure & Enjoyment': 3,
        Relationships: 4, 'Growth & Well-being': 5,
      }, suggestedAlignment: {
        'Work & Learning': 4, 'Leisure & Enjoyment': 1,
        Relationships: 3, 'Growth & Well-being': 5,
      }, largestGap: 'PRIVATE GAP',
      importanceOrder: [
        'Relationships', 'Work & Learning',
        'Growth & Well-being', 'Leisure & Enjoyment',
      ],
      insights: {
        'Work & Learning': {
          gap: 'PRIVATE GAP INSIGHT', actionDirection: 'PRIVATE ACTION DIRECTION',
        },
      },
      editedGaps: {
        'Work & Learning': 'PRIVATE PARTICIPANT GAP',
        Relationships: '',
      } },
    },
    sessions: {
      ...paid.sessions,
      challenge_baseline: { completedAt: '2026-11-28T11:00:00Z', data: {} },
    },
    surveys: {
      ...paid.surveys,
      comparative: {
        submittedAt: '2026-11-28T13:00:00Z',
        answers: { preferredExercise: 'challenge',
          preferredConditionByExercise: {
            reflection: 'same', philosophy: 'baseline', challenge: 'active',
          }, comment: 'PRIVATE COMPARATIVE COMMENT' },
      },
    },
  };
  const result = projectRun(runPath, assigned, events);
  assert.equal(result.run.assignment_strategy, 'randomized');
  assert.equal(result.run.exercise_order, exerciseOrder.join('|'));
  assert.equal(result.run.session_order, sessionOrder.join('|'));
  assert.equal(result.sessions[0].session_key, 'challenge_baseline');
  assert.equal(result.sessions[0].order_index, 0);
  const legacyWithRedundantOrder = projectRun(runPath, {
    ...assigned, protocol: { ...assigned.protocol,
      conditionOrder: ['baseline', 'active'], sessionOrder },
  }, events);
  assert.equal(legacyWithRedundantOrder.run.session_order, sessionOrder.join('|'));
  assert.equal(legacyWithRedundantOrder.run.assignment_strategy, 'randomized');
  assert.equal(result.run.alignment_work_learning, 2);
  assert.equal(result.run.suggested_alignment_work_learning, 4);
  assert.equal(result.run.suggested_alignment_leisure_enjoyment, 1);
  assert.equal(result.run.suggested_alignment_relationships, 3);
  assert.equal(result.run.suggested_alignment_growth_well_being, 5);
  assert.equal(result.run.importance_rank_relationships, 1);
  assert.equal(result.run.importance_rank_work_learning, 2);
  assert.equal(result.run.importance_rank_growth_well_being, 3);
  assert.equal(result.run.importance_rank_leisure_enjoyment, 4);
  assert.equal(result.run.gap_edited_work_learning, true);
  assert.equal(result.run.gap_edited_leisure_enjoyment, false);
  assert.equal(result.run.gap_edited_relationships, true);
  assert.equal(result.run.gap_edited_growth_well_being, false);
  assert.equal(result.comparative.preferred_exercise, 'challenge');
  assert.equal(result.comparative.challenge_preferred_condition, 'active');
  assert.equal(result.comparative.comparative_instrument, 'legacy');
  assert.equal(result.comparative.gap_aspiration_action_choice, '');
  assert.equal(result.comparative.dimension_self_acceptance, '');
  assert.equal(result.comparative.mechanism_acceptance, '');
  assert.equal(result.comparative.initiative_challenge, '');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  const sensitive = projectRun(runPath, assigned, events, { includeResponses: true });
  assert.equal(sensitive.responses.onboarding.quadrantGap.insights['Work & Learning'].gap,
    'PRIVATE GAP INSIGHT');
  assert.equal(sensitive.responses.onboarding.quadrantGap.insights['Work & Learning'].actionDirection,
    'PRIVATE ACTION DIRECTION');
  assert.deepEqual(sensitive.responses.quadrant_gap_text_by_domain['Work & Learning'], {
    ai_draft_gap: 'PRIVATE GAP INSIGHT',
    final_gap: 'PRIVATE PARTICIPANT GAP',
    participant_edited: true,
  });
  assert.deepEqual(sensitive.responses.quadrant_gap_text_by_domain.Relationships, {
    ai_draft_gap: '', final_gap: '', participant_edited: true,
  });
  assert.deepEqual(sensitive.responses.quadrant_gap_text_by_domain['Leisure & Enjoyment'], {
    ai_draft_gap: '', final_gap: '', participant_edited: false,
  });
  const malformed = projectRun(runPath, { ...assigned, onboarding: {
    ...assigned.onboarding, quadrantGap: {
      ...assigned.onboarding.quadrantGap,
      importanceOrder: ['Relationships', 'Relationships', 'PRIVATE DOMAIN', 'Work & Learning'],
    },
  } }, events).run;
  assert.equal(malformed.importance_rank_relationships, '');
  assert.equal(JSON.stringify(malformed).includes('PRIVATE DOMAIN'), false);
  const malformedSuggestion = projectRun(runPath, { ...assigned, onboarding: {
    ...assigned.onboarding, quadrantGap: {
      ...assigned.onboarding.quadrantGap,
      suggestedAlignment: { 'Work & Learning': 0, Relationships: 'PRIVATE RATING' },
    },
  } }, events).run;
  assert.equal(malformedSuggestion.suggested_alignment_work_learning, '');
  assert.equal(malformedSuggestion.suggested_alignment_relationships, '');
  assert.equal(JSON.stringify(malformedSuggestion).includes('PRIVATE RATING'), false);
});
