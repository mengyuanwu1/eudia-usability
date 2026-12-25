#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { COUNTRY_CODES } from './countryCodes.mjs';

export const SESSION_ORDER = [
  'reflection_baseline', 'reflection_active',
  'philosophy_baseline', 'philosophy_active',
  'challenge_baseline', 'challenge_active',
];
const EXERCISES = ['reflection', 'philosophy', 'challenge'];
const exitSurveys = createRequire(import.meta.url)('../functions/src/exitSurveys.json');
const EXIT_FREQUENCIES = new Set(exitSurveys.frequencyOptions);
// Keep retired columns in historical exports without adding them to current responses.
const EXIT_ITEMS = EXERCISES.flatMap((exercise) => [
  ...exitSurveys.exercises[exercise],
  ...(exercise === 'challenge' ? exitSurveys.retiredChallengeItems.map(item => ({ ...item, retired: true })) : []),
]
  .filter(({ type }) => type === 'frequency' || Object.hasOwn(exitSurveys.scales, type))
  .map(({ key, type, since = 'exit-v1', retired = false }) => {
    const name = columnName(key);
    const column = name.startsWith(`${exercise}_`) ? `exit_${name}` : `exit_${exercise}_${name}`;
    return { exercise, key, type, since, retired, column };
  }));
const GAP_DOMAINS = [
  'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
];
const ACTION_IDS = Array.from({ length: 5 }, (_, index) => `action-${index + 1}`);
const AGE_RANGES = new Set([
  '18-24', '25-34', '35-44', '45-54', '55-64', '65+', 'prefer_not_to_say',
]);
const GENDERS = new Set([
  'woman', 'man', 'nonbinary', 'another_identity', 'prefer_not_to_say',
]);
const EDUCATION_LEVELS = new Set([
  'high_school_or_less', 'some_college', 'bachelors', 'masters',
  'doctorate', 'other', 'prefer_not_to_say',
]);
const EVENT_NAMES = new Set([
  'study_screen_view', 'activity_started', 'activity_completed',
  'survey_submitted', 'calendar_saved', 'ai_request',
  'challenge_started', 'challenge_returned', 'onboarding_saved',
  'completion_redirect', 'study_resumed', 'visibility_changed', 'admin_skip',
  'comparative_feedback_submitted',
]);
const SCREENS = new Set([
  'signin', 'onboarding', 'onboarding_intro', 'onboarding_imagery',
  'onboarding_essay', 'onboarding_domains', 'onboarding_current_self',
  'onboarding_current_self_domains', 'details',
  'onboarding_quadrant_gap', 'onboarding_actions', 'calendar', 'session', 'survey', 'comparative', 'complete',
]);
const OPERATIONS = new Set([
  'categorize_bps', 'categorize_current_self', 'recommend_philosopher', 'philosophy_turn',
  'generate_challenge', 'transcribe_bps', 'suggest_quadrant_gap', 'suggest_aligned_actions',
  'reflection_turn', 'challenge_discovery', 'challenge_turn',
]);
const OUTCOMES = new Set(['success', 'error', 'done', 'partly', 'not_today']);
const VISIBILITY = new Set(['visible', 'hidden']);
const PHILOSOPHY_STANCES = ['keep', 'revise_expectation', 'revise_approach', 'revise_aspiration', 'unsure'];
const PHILOSOPHY_INQUIRY = new Set(['confirmed', 'edited', 'aligned', 'open']);

const RUN_COLUMNS = [
  'analysis_run_id', 'analysis_id_source', 'protocol_id', 'protocol_version',
  'schema_version', 'assignment_strategy', 'exercise_order',
  'condition_order', 'session_order', 'source',
  'participant_age_years', 'participant_age_range', 'participant_gender', 'participant_country',
  'participant_education',
  'started_at', 'completed_at', 'created_at', 'updated_at',
  'onboarding_saved_at', 'calendar_saved_at',
  'onboarding_present', 'calendar_day_count', 'calendar_dates',
  'calendar_event_count', 'calendar_participant_event_count',
  'calendar_system_event_count', 'sessions_completed',
  'surveys_expected', 'surveys_submitted', 'event_count', 'comparative_feedback_submitted',
  'current_self_present', 'quadrant_gap_present',
  'alignment_work_learning', 'alignment_leisure_enjoyment',
  'alignment_relationships', 'alignment_growth_well_being',
  'suggested_alignment_work_learning', 'suggested_alignment_leisure_enjoyment',
  'suggested_alignment_relationships', 'suggested_alignment_growth_well_being',
  'importance_rank_work_learning', 'importance_rank_leisure_enjoyment',
  'importance_rank_relationships', 'importance_rank_growth_well_being',
  'gap_edited_work_learning', 'gap_edited_leisure_enjoyment',
  'gap_edited_relationships', 'gap_edited_growth_well_being',
  'actions_present', 'actions_ranked',
  'action_rank_1', 'action_rank_2', 'action_rank_3', 'action_rank_4', 'action_rank_5',
  'action_edited_1', 'action_edited_2', 'action_edited_3', 'action_edited_4', 'action_edited_5',
];
const SESSION_COLUMNS = [
  'analysis_run_id', 'protocol_version', 'session_key', 'intervention',
  'condition', 'order_index', 'reflection_day', 'completed_at', 'response_edited_at',
  'reflection_affect_skipped', 'reflection_event_skipped_count', 'reflection_event_count',
  'reflection_same_events_as_baseline',
  'reflection_chat_status', 'reflection_chat_user_turns',
  'reflection_comparison_view', 'reflection_focus_selected', 'reflection_takeaway_status',
  'philosophy_inquiry_status', 'philosophy_chat_user_turns', 'philosophy_stance', 'philosophy_guided_fallback',
  'challenge_outcome', 'challenge_focus_source', 'challenge_barrier_answered',
  'challenge_feeling_answered', 'challenge_exploration_turns', 'challenge_plan_saved',
  'survey_expected', 'survey_submitted_at', 'survey_instrument',
  'helpful', 'relevant', 'clarity', 'motivation',
  ...EXIT_ITEMS.map(({ column }) => column),
];
const CALENDAR_DAY_COLUMNS = [
  'analysis_run_id', 'calendar_date', 'date_source', 'event_count',
  'participant_event_count', 'system_event_count',
  'wake_time', 'bed_time', 'bed_after_midnight', 'saved_at',
];
const EVENT_COLUMNS = [
  'analysis_run_id', 'protocol_version', 'event_id', 'name', 'recorded_at',
  'screen', 'session_key', 'count', 'operation', 'outcome', 'visibility',
  'latency_ms', 'elapsed_seconds',
];
const LINK_COLUMNS = ['analysis_run_id', 'prolific_pid'];
// Match the survey's canonical option order, which differs from the default
// protocol order. Only these allowlisted keys are eligible for summary export.
const COMPARATIVE_EXERCISES = ['challenge', 'reflection', 'philosophy'];
const GAP_CHOICES = new Set([...COMPARATIVE_EXERCISES, 'none']);
const PREFERRED_CONDITIONS = new Set(['baseline', 'active', 'same']);
const COMPARATIVE_GAPS = ['aspirationAction', 'actionExperience', 'aspirationExperience'];
const MECHANISMS = ['discovery', 'valueClarification', 'behavioralAdjustment',
  'aspirationRefinement', 'expectationAdjustment', 'acceptance'];
const DIMENSIONS = ['autonomy', 'competence', 'environmentalMastery', 'personalGrowth',
  'purpose', 'closeRelationships', 'selfAcceptance', 'contribution'];
const INITIATIVE_OPTIONS = ['self', 'scheduled', 'context', 'pattern', 'exercise'];
const FOLLOW_UP_CHOICES = {
  mostHelpful: new Set([...COMPARATIVE_EXERCISES, 'multiple', 'none']),
  overlap: new Set(['different', 'overlapping', 'both', 'neither', 'unsure']),
  unmetNeeds: new Set(['yes', 'no', 'unsure']),
};
const COMPLEMENTARITY = ['distinctAspects', 'crossExerciseInsights', 'personalization', 'combinedSupport'];
const FEEDBACK_COLUMNS = [
  'analysis_run_id', 'submitted_at', ...Object.keys(comparativeFields({})),
];

function columnName(key) {
  return key.replace(/[A-Z]/g, '_$&').toLowerCase();
}

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function canonicalOnboarding(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const saved = object(value);
  const bestPossibleSelf = object(saved.bestPossibleSelf);
  const currentSelf = object(saved.currentSelf);
  const bestWriteup = bestPossibleSelf.writeup ?? bestPossibleSelf.essay ?? saved.essay;
  const bestDomains = bestPossibleSelf.domains ?? saved.domains;
  const currentWriteup = currentSelf.writeup ?? currentSelf.essay;
  return {
    ...(bestWriteup !== undefined || bestDomains !== undefined ? {
      bestPossibleSelf: { writeup: bestWriteup ?? '', domains: object(bestDomains) },
    } : {}),
    ...(currentWriteup !== undefined || currentSelf.domains !== undefined ? {
      currentSelf: { writeup: currentWriteup ?? '', domains: object(currentSelf.domains) },
    } : {}),
    ...(saved.quadrantGap !== undefined ? { quadrantGap: saved.quadrantGap } : {}),
    ...(saved.calendarByDate !== undefined ? { calendarByDate: saved.calendarByDate } : {}),
    ...(saved.skippedAt !== undefined ? { skippedAt: saved.skippedAt } : {}),
  };
}

function withoutLegacySkipMarker(row) {
  const result = { ...row };
  delete result.admin_skipped;
  return result;
}

function withoutLegacyAdminFlags(value) {
  if (Array.isArray(value)) return value.map(withoutLegacyAdminFlags);
  if (value && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => key !== 'adminSkipped')
      .map(([key, entry]) => [key, withoutLegacyAdminFlags(entry)]));
  }
  return value;
}

function iso(value) {
  if (typeof value === 'string') {
    const millis = Date.parse(value);
    return Number.isFinite(millis) ? new Date(millis).toISOString() : '';
  }
  if (typeof value?.toDate === 'function') return value.toDate().toISOString();
  if (Number.isFinite(value?._seconds)) return new Date(value._seconds * 1000).toISOString();
  return '';
}

function rating(value, max = 7) {
  return Number.isInteger(value) && value >= 1 && value <= max ? value : '';
}

function surveyFields(survey, intervention) {
  const legacy = survey.instrument === undefined ? survey : {};
  const fields = {
    helpful: rating(legacy.helpful),
    relevant: rating(legacy.relevant),
    clarity: rating(legacy.clarity),
    motivation: rating(legacy.motivation),
  };
  const isV3 = intervention === 'challenge' && survey.instrument === 'exit-v3';
  const isExit = isV3 || survey.instrument === 'exit-v1' ||
    (intervention === 'challenge' && survey.instrument === 'exit-v2');
  fields.survey_instrument = isExit ? survey.instrument : Object.values(fields).some(Boolean) ? 'legacy' : '';
  for (const { exercise, key, type, since, retired, column } of EXIT_ITEMS) {
    const included = isV3 ? !retired : since === 'exit-v1' || since === survey.instrument;
    const value = isExit && exercise === intervention && included ? survey[key] : undefined;
    fields[column] = type === 'frequency' ? allowed(value, EXIT_FREQUENCIES)
      : rating(value, exitSurveys.scales[type].max);
  }
  return fields;
}

// Emit only known codes in a fixed order, independent of each participant's
// exercise order. A missing or malformed selection is distinct from "none".
function selectionCodes(value, options, minimum = 1) {
  if (minimum === 1 && value === 'none') return 'none';
  if (!Array.isArray(value) || value.length < minimum || value.length > options.length) return '';
  const selected = options.filter((option) => value.includes(option));
  return selected.length === value.length ? selected.join('|') : '';
}

function comparativeFields(answers, summary = {}) {
  const legacy = answers.instrument === undefined ? answers : {};
  const fallback = answers.instrument === undefined && summary.instrument === undefined ? summary : {};
  const preferences = object(legacy.preferredConditionByExercise);
  const savedPreferences = object(fallback.preferredConditionByExercise);
  const fields = { preferred_exercise: allowed(legacy.preferredExercise || fallback.preferredExercise,
    new Set(EXERCISES)) };
  for (const exercise of EXERCISES) {
    fields[`${exercise}_preferred_condition`] = allowed(preferences[exercise] || savedPreferences[exercise],
      PREFERRED_CONDITIONS);
  }
  const isV2 = answers.instrument === 'comparative-v2';
  const isV3 = answers.instrument === 'comparative-v3';
  const survey = isV2 || isV3 ? answers : {};
  fields.comparative_instrument = survey.instrument ?? (Object.values(fields).some(Boolean) ? 'legacy' : '');
  for (const key of COMPARATIVE_GAPS) {
    const gap = object(object(survey.gaps)[key]);
    const column = `gap_${columnName(key)}`;
    const tied = gap.choice === 'multiple' ? selectionCodes(gap.exercises, COMPARATIVE_EXERCISES, 2) : '';
    fields[`${column}_choice`] = tied ? 'multiple' : allowed(gap.choice, GAP_CHOICES);
    fields[`${column}_exercises`] = tied;
  }
  // Section 2 measures different constructs in each version. Never populate
  // one instrument's columns from the other's answers, even on mixed records.
  const mechanisms = isV2 ? object(survey.mechanisms) : {};
  for (const key of MECHANISMS) {
    fields[`mechanism_${columnName(key)}`] = selectionCodes(mechanisms[key], COMPARATIVE_EXERCISES);
  }
  for (const exercise of EXERCISES) {
    fields[`initiative_${exercise}`] = selectionCodes(object(survey.initiative)[exercise], INITIATIVE_OPTIONS);
  }
  // The similarly named followUp fields hold private written responses.
  for (const [key, options] of Object.entries(FOLLOW_UP_CHOICES)) {
    fields[`follow_up_${columnName(key)}`] = allowed(object(survey.followUpChoices)[key], options);
  }
  for (const key of COMPLEMENTARITY) {
    fields[`complementarity_${columnName(key)}`] = rating(object(survey.complementarity)[key]);
  }
  const dimensions = isV3 ? object(survey.dimensions) : {};
  for (const key of DIMENSIONS) {
    fields[`dimension_${columnName(key)}`] = selectionCodes(dimensions[key], COMPARATIVE_EXERCISES);
  }
  return fields;
}

function alignmentRating(value) {
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : '';
}

function hasEditedGap(editedGaps, domain) {
  return Object.hasOwn(editedGaps, domain) && typeof editedGaps[domain] === 'string';
}

function domainGap(gap, domain) {
  const alignment = object(gap.alignment);
  const section = object(alignment[domain]);
  const gapRating = object(section.gapRating);
  const gapExisting = object(section.gapExisting);
  if (Object.keys(section).length) {
    const original = typeof gapExisting.modelPredict === 'string' ? gapExisting.modelPredict : '';
    const hasUserText = typeof gapExisting.userInput === 'string';
    const final = hasUserText ? gapExisting.userInput : original;
    return {
      userRating: alignmentRating(gapRating.userInput),
      modelRating: alignmentRating(gapRating.modelPredict),
      original,
      final,
      edited: hasUserText && final !== original,
    };
  }
  const insights = object(gap.insights);
  const editedGaps = object(gap.editedGaps);
  const original = object(insights[domain]).gap;
  const aiDraftGap = typeof original === 'string' ? original : '';
  const edited = hasEditedGap(editedGaps, domain);
  return {
    userRating: alignmentRating(alignment[domain]),
    modelRating: alignmentRating(object(gap.suggestedAlignment)[domain]),
    original: aiDraftGap,
    final: edited ? editedGaps[domain] : aiDraftGap,
    edited,
  };
}

function quadrantGapTextByDomain(gap) {
  return Object.fromEntries(GAP_DOMAINS.map((domain) => {
    const details = domainGap(gap, domain);
    return [domain, {
      ai_draft_gap: details.original,
      final_gap: details.final,
      participant_edited: details.edited,
    }];
  }));
}

function quadrantActions(source) {
  const actions = object(source.actions);
  const predicted = Array.isArray(actions.modelPredict) ? actions.modelPredict.map(object) : [];
  const submitted = Array.isArray(actions.userInput) ? actions.userInput.map(object) : [];
  const byPredictedId = new Map(predicted.filter((item) => ACTION_IDS.includes(item.id))
    .map((item) => [item.id, item]));
  const bySubmittedId = new Map(submitted.filter((item) => ACTION_IDS.includes(item.id))
    .map((item) => [item.id, item]));
  const ranks = Object.fromEntries(ACTION_IDS.map((id) => {
    const value = bySubmittedId.get(id)?.rank;
    return [id, Number.isInteger(value) && value >= 1 && value <= 5 ? value : ''];
  }));
  const validRanks = Object.values(ranks).filter((value) => value !== '');
  return {
    present: byPredictedId.size === 5 || bySubmittedId.size === 5,
    ranked: validRanks.length === 5 && new Set(validRanks).size === 5,
    ranks,
    edited: Object.fromEntries(ACTION_IDS.map((id) => {
      const final = bySubmittedId.get(id)?.text;
      const original = byPredictedId.get(id)?.text;
      return [id, typeof final === 'string' && final !== original];
    })),
    modelPredict: predicted,
    userInput: submitted,
  };
}

function actionRankings(data, gap) {
  const session = object(object(data.sessions).challenge_active);
  const saved = object(session.data);
  const draft = object(data.challengeActiveDraft);
  // An admin can be editing a completed run. Prefer the newer complete ranking
  // and keep the model suggestions paired with that same submission.
  const draftIsNewer = iso(draft.updatedAt) > (iso(session.editedAt) || iso(session.completedAt));
  const sources = draftIsNewer ? [draft, saved] : [saved, draft];
  for (const source of sources) {
    if (!source.actions) continue;
    const actions = quadrantActions(source);
    if (actions.ranked) return actions;
  }
  return quadrantActions(gap);
}

function importanceRanks(value) {
  if (!Array.isArray(value) || value.length !== GAP_DOMAINS.length ||
    new Set(value).size !== GAP_DOMAINS.length ||
    value.some((domain) => !GAP_DOMAINS.includes(domain))) return {};
  return Object.fromEntries(value.map((domain, index) => [domain, index + 1]));
}

function allowed(value, values) {
  return typeof value === 'string' && values.has(value) ? value : '';
}

function country(value, schemaVersion) {
  if (value === 'prefer_not_to_say') return value;
  if (schemaVersion >= 3) return COUNTRY_CODES.has(value) ? value : '';
  if (typeof value !== 'string' || value.length > 80 ||
    !/^[\p{L}\p{M}][\p{L}\p{M}\p{Zs}.'’(),-]*$/u.test(value)) return '';
  return value.trim().replace(/\p{Zs}+/gu, ' ');
}

function ageYearsAtStart(birthDate, startedAt) {
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) ||
    !startedAt) return '';
  const birth = new Date(`${birthDate}T00:00:00Z`);
  const start = new Date(startedAt);
  if (!Number.isFinite(birth.valueOf()) || !Number.isFinite(start.valueOf()) ||
    birth.toISOString().slice(0, 10) !== birthDate) return '';
  const age = start.getUTCFullYear() - birth.getUTCFullYear() -
    (start.getUTCMonth() < birth.getUTCMonth() ||
      (start.getUTCMonth() === birth.getUTCMonth() &&
        start.getUTCDate() < birth.getUTCDate()) ? 1 : 0);
  return age >= 18 && age <= 120 ? age : '';
}

function ageRange(age) {
  if (age === '') return '';
  if (age <= 24) return '18-24';
  if (age <= 34) return '25-34';
  if (age <= 44) return '35-44';
  if (age <= 54) return '45-54';
  if (age <= 64) return '55-64';
  return '65+';
}

function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
    ? value : '';
}

function localClockTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value : '';
}

function isAdminCalendarEvent(value) {
  const event = object(value);
  return event.adminSkipped === true || String(event.id ?? '').startsWith('preview-admin-');
}

function isSystemCalendarEvent(value) {
  const id = String(object(value).id ?? '');
  return id.startsWith('system-wake:') || id.startsWith('system-sleep:');
}

function calendarDayRows(analysisRunId, data) {
  const onboarding = object(data.onboarding);
  const nested = object(onboarding.calendarByDate);
  const byDate = Object.keys(nested).length ? nested : object(data.calendarByDate);
  const current = Object.entries(byDate).flatMap(([date, value]) => {
    const validDate = calendarDate(date);
    if (!validDate) return [];
    const entry = object(value);
    const events = Array.isArray(entry.events) ? entry.events : [];
    const wakeTime = localClockTime(entry.wakeTime);
    const bedTime = localClockTime(entry.bedTime);
    return [{
      analysis_run_id: analysisRunId,
      calendar_date: validDate,
      date_source: 'saved_date',
      event_count: events.length,
      participant_event_count: events.filter((event) => !isSystemCalendarEvent(event)).length,
      system_event_count: events.filter(isSystemCalendarEvent).length,
      wake_time: wakeTime,
      bed_time: bedTime,
      bed_after_midnight: wakeTime && bedTime ? Number(bedTime <= wakeTime) : '',
      saved_at: iso(entry.savedAt),
      admin_skipped: events.some(isAdminCalendarEvent),
    }];
  });
  if (current.length) return current.sort((a, b) =>
    a.calendar_date.localeCompare(b.calendar_date));

  // Older pilot runs stored one undated calendar array. Prefer a saved
  // reflection day; ISO event dates are UTC and may differ from local dates.
  const legacy = Array.isArray(data.calendarEvents) ? data.calendarEvents : [];
  if (!legacy.length) return [];
  const savedSessions = object(data.sessions);
  const reflectionDay = ['reflection_baseline', 'reflection_active']
    .map((key) => calendarDate(object(object(savedSessions[key]).data).day))
    .find(Boolean);
  const firstStart = object(legacy[0]).start;
  const utcDate = typeof firstStart === 'string' ? calendarDate(firstStart.slice(0, 10)) : '';
  return [{
    analysis_run_id: analysisRunId,
    calendar_date: reflectionDay || utcDate,
    date_source: reflectionDay ? 'legacy_reflection_day' :
      utcDate ? 'legacy_event_utc' : 'legacy_unknown',
    event_count: legacy.length,
    participant_event_count: legacy.filter((event) => !isSystemCalendarEvent(event)).length,
    system_event_count: legacy.filter(isSystemCalendarEvent).length,
    wake_time: '',
    bed_time: '',
    bed_after_midnight: '',
    saved_at: iso(data.calendarSavedAt),
    admin_skipped: legacy.some(isAdminCalendarEvent),
  }];
}

function identifier(runPath, data) {
  if (typeof data.analysisRunId === 'string' && /^[a-f0-9]{32}$/.test(data.analysisRunId)) {
    return { id: data.analysisRunId, source: 'persisted_random' };
  }
  // Existing pilot records may predate analysisRunId. Firebase anonymous UIDs
  // are random; hashing the full internal path gives a stable export join key.
  return {
    id: createHash('sha256').update(`eudia-legacy-run:${runPath}`).digest('hex').slice(0, 32),
    source: 'derived_legacy',
  };
}

function assignedProtocol(data) {
  const raw = object(data.protocol);
  const order = raw.exerciseOrder;
  const validOrder = Array.isArray(order) && order.length === 3 &&
    new Set(order).size === 3 && order.every((item) => EXERCISES.includes(item));
  const exerciseOrder = validOrder ? order : EXERCISES;
  const sessionOrder = exerciseOrder.flatMap((exercise) =>
    [`${exercise}_baseline`, `${exercise}_active`]);
  const strategy = validOrder &&
    ['randomized', 'fixed_admin', 'legacy_fixed'].includes(raw.assignmentStrategy)
    ? raw.assignmentStrategy : 'legacy_fixed';
  return { exerciseOrder, sessionOrder, strategy };
}

function philosophyStance({ stance, stances = [stance] }) {
  if (!Array.isArray(stances) ||
      (stances.length > 1 && (stances.includes('keep') || stances.includes('unsure')))) return '';
  return selectionCodes(stances, PHILOSOPHY_STANCES);
}

function philosophyUserTurns(messages) {
  // The philosopher opens and closes. Include the participant's final reflection.
  if (!Array.isArray(messages)) return '';
  const turns = (messages.length - 1) / 2;
  if (!Number.isInteger(turns) || turns < 3 || turns > 12) return '';
  for (const [index, entry] of messages.entries()) {
    if (entry?.role !== (index % 2 ? 'user' : 'assistant') ||
        typeof entry.content !== 'string' || !entry.content.trim() || entry.content.length > 2000) return '';
  }
  return turns;
}

function challengeExplorationTurns(exploration) {
  // The first feeling is separate. An empty list means the participant went
  // straight to a step. Older sessions have no list and remain unscored.
  if (!Array.isArray(exploration) || exploration.length > 32) return '';
  for (const entry of exploration) {
    if (typeof entry?.question !== 'string' || !entry.question.trim() || entry.question.length > 400 ||
        typeof entry.answer !== 'string' || !entry.answer.trim() || entry.answer.length > 800) return '';
  }
  return exploration.length;
}

// Export explicit choices and response presence, never the content of
// responses, calendar identifiers, inferred emotions, or model suggestions.
function interventionFields(key, raw) {
  const comparison = object(raw.comparison);
  const discovery = object(raw.discovery);
  const answered = value => typeof value === 'string' && !!value.trim();
  const source = key === 'challenge_active'
    ? allowed(discovery.gapSource, new Set(['confirmed', 'edited', 'own'])) : '';
  const view = key === 'reflection_active'
    ? allowed(comparison.view, new Set(['day', 'energy', 'pleasantness'])) : '';
  return {
    reflection_comparison_view: view,
    reflection_focus_selected: view && typeof comparison.selected === 'boolean' ? comparison.selected : '',
    reflection_takeaway_status: key === 'reflection_active'
      ? allowed(object(raw.takeaway).status, new Set(['confirmed', 'dismissed'])) : '',
    philosophy_inquiry_status: key === 'philosophy_active' ? allowed(object(raw.inquiry).status, PHILOSOPHY_INQUIRY) : '',
    philosophy_chat_user_turns: key === 'philosophy_active' ? philosophyUserTurns(raw.messages) : '',
    philosophy_stance: key === 'philosophy_active' ? philosophyStance(raw) : '',
    philosophy_guided_fallback: key === 'philosophy_active' && typeof raw.guided === 'boolean' ? raw.guided : '',
    challenge_outcome: key.startsWith('challenge_') ? allowed(raw.outcome, new Set(['done', 'partly', 'not_today'])) : '',
    challenge_focus_source: source,
    challenge_barrier_answered: source ? answered(discovery.barrier) : '',
    challenge_feeling_answered: source ? answered(discovery.feeling) : '',
    challenge_exploration_turns: source ? challengeExplorationTurns(discovery.exploration) : '',
    challenge_plan_saved: source ? answered(raw.ifThenPlan) : '',
  };
}

function reflectedEventIds(data, baseline) {
  const rows = baseline ? data.eventReflections : data.events;
  if (!Array.isArray(rows) || rows.length > 15) return;
  const ids = new Set();
  for (const entry of rows) {
    const { eventId, skipped } = object(entry);
    if (typeof eventId !== 'string' || !eventId || (baseline && typeof skipped !== 'boolean')) return;
    if (!baseline || !skipped) ids.add(eventId);
  }
  return ids;
}

function sessionRows(analysisRunId, data, sessionOrder) {
  const saved = object(data.sessions);
  const baseline = object(object(saved.reflection_baseline).data);
  const baselineIds = reflectedEventIds(baseline, true);
  const summaries = object(data.sessionAnalysis);
  const postIntervention = object(object(data.surveys).postIntervention);
  return sessionOrder.flatMap((key, orderIndex) => {
    const session = object(saved[key]);
    if (!session.completedAt) return [];
    const summary = object(summaries[key]);
    const canonical = object(postIntervention[key]);
    const canonicalAnswers = object(canonical.answers ?? canonical.survey ?? canonical);
    // An explicit empty answer set (admin skip) supersedes older saved scores.
    const survey = Object.hasOwn(canonical, 'answers') || Object.keys(canonicalAnswers).length
      ? canonicalAnswers : object(Object.keys(object(summary.survey)).length ? summary.survey : session.survey);
    const [intervention, condition] = key.split('_');
    const raw = object(session.data);
    const ids = key === 'reflection_baseline' ? baselineIds
      : key === 'reflection_active' ? reflectedEventIds(raw, false) : undefined;
    const affectRatingsPresent = Array.isArray(raw.events) && raw.events.filter((entry) =>
      ['affectDuring', 'arousalDuring', 'affectNow', 'arousalNow'].every((field) =>
        alignmentRating(object(entry)[field]) !== '')).length >= 3;
    const affectSkipped = key !== 'reflection_active' ? '' : raw.affectSkipped === true
      ? true : affectRatingsPresent ? false : '';
    const skippedIds = raw.skippedEventIds;
    const skippedCount = key === 'reflection_active' && Array.isArray(skippedIds) &&
      skippedIds.length <= 15 && skippedIds.every((eventId) => typeof eventId === 'string') &&
      new Set(skippedIds).size === skippedIds.length ? skippedIds.length : '';
    return [{
      analysis_run_id: analysisRunId,
      protocol_version: 1,
      session_key: key,
      intervention,
      condition,
      order_index: orderIndex,
      reflection_day: intervention === 'reflection' ? calendarDate(raw.day) : '',
      completed_at: iso(summary.completedAt || session.completedAt),
      response_edited_at: iso(session.editedAt),
      reflection_affect_skipped: affectSkipped,
      reflection_event_skipped_count: skippedCount,
      reflection_event_count: ids?.size ?? '',
      reflection_same_events_as_baseline: key === 'reflection_active' && baselineIds && ids &&
        calendarDate(baseline.day) && calendarDate(raw.day)
        ? baseline.day === raw.day && ids.size === baselineIds.size && [...ids].every(id => baselineIds.has(id)) : '',
      ...interventionFields(key, raw),
      reflection_chat_status: key === 'reflection_active' &&
        ['completed', 'unavailable'].includes(raw.chatStatus) ? raw.chatStatus : '',
      reflection_chat_user_turns: key === 'reflection_active' &&
        Array.isArray(raw.messages) ? Math.min(3, raw.messages.filter((entry) =>
          object(entry).role === 'user').length) : '',
      survey_expected: true,
      survey_submitted_at: iso(canonical.submittedAt || canonical.surveySubmittedAt ||
        summary.surveySubmittedAt || session.surveySubmittedAt),
      ...surveyFields(survey, intervention),
      admin_skipped: summary.adminSkipped === true || raw.adminSkipped === true || raw.preview === true,
    }];
  });
}

function eventRows(analysisRunId, eventDocs) {
  return eventDocs.map(({ id, data }) => {
    const event = object(data);
    const metadata = object(event.metadata);
    return {
      analysis_run_id: analysisRunId,
      protocol_version: Number.isInteger(event.protocolVersion) ? event.protocolVersion : 1,
      event_id: typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : '',
      name: allowed(event.name, EVENT_NAMES),
      recorded_at: iso(event.recordedAt),
      screen: allowed(metadata.screen, SCREENS),
      session_key: allowed(metadata.sessionKey, new Set(SESSION_ORDER)),
      count: Number.isInteger(metadata.count) ? metadata.count : '',
      operation: allowed(metadata.operation, OPERATIONS),
      outcome: allowed(metadata.outcome, OUTCOMES),
      visibility: allowed(metadata.visibility, VISIBILITY),
      latency_ms: Number.isInteger(metadata.latencyMs) ? metadata.latencyMs : '',
      elapsed_seconds: Number.isInteger(metadata.elapsedSeconds) ? metadata.elapsedSeconds : '',
    };
  });
}

export function projectRun(runPath, rawData, eventDocs = [], options = {}) {
  const data = object(rawData);
  const participant = object(data.participant);
  const demographics = object(participant.demographics);
  const legacyLaunch = object(data.launchContext);
  const source = participant.source === 'prolific' || participant.source === 'preview'
    ? participant.source : legacyLaunch.source === 'prolific' ? 'prolific' : 'preview';
  const { id, source: idSource } = identifier(runPath, data);
  const assigned = assignedProtocol(data);
  const sessions = sessionRows(id, data, assigned.sessionOrder);
  const events = eventRows(id, eventDocs);
  const calendarDays = calendarDayRows(id, data);
  const feedback = object(data.comparativeFeedbackAnalysis);
  const canonicalComparative = object(object(data.surveys).comparative);
  const canonicalComparativeAnswers = object(canonicalComparative.answers ??
    canonicalComparative.feedback ?? canonicalComparative);
  // A canonical response (including an explicit skip) supersedes any previous
  // instrument. Never mix old preferences into a new comparison.
  const rawFeedback = Object.hasOwn(canonicalComparative, 'answers') || Object.keys(canonicalComparativeAnswers).length
    ? canonicalComparativeAnswers : object(data.comparativeFeedback ?? feedback);
  const comparativeSubmittedAt = canonicalComparative.submittedAt ||
    rawFeedback.submittedAt || feedback.submittedAt;
  const adminSkipped = object(data.onboarding).adminSkipped === true ||
    calendarDays.some((row) => row.admin_skipped) ||
    sessions.some((row) => row.admin_skipped) || events.some((row) => row.name === 'admin_skip') ||
    feedback.adminSkipped === true || rawFeedback.adminSkipped === true;
  if (source === 'preview' && !options.includePreview) return { excluded: 'preview' };
  // Preview status is authoritative for new admin runs. Legacy skip markers
  // remain useful for excluding anomalous paid runs from the default export.
  if (source === 'prolific' && adminSkipped && !options.includeAdminSkips) {
    return { excluded: 'admin_skip' };
  }
  const protocol = object(data.protocol);
  const gap = object(object(data.onboarding).quadrantGap);
  const gapDetails = Object.fromEntries(GAP_DOMAINS.map((domain) =>
    [domain, domainGap(gap, domain)]));
  const importance = importanceRanks(gap.importanceOrder);
  const actions = actionRankings(data, gap);
  const startedAt = iso(data.startedAt || data.createdAt);
  const participantAgeYears = ageYearsAtStart(demographics.birthDate, startedAt);
  const run = {
    analysis_run_id: id,
    analysis_id_source: idSource,
    protocol_id: protocol.id === 'web-pilot-v1' ? protocol.id : 'web-pilot-v1',
    protocol_version: Number.isInteger(protocol.version) ? protocol.version : 1,
    assignment_strategy: assigned.strategy,
    exercise_order: assigned.exerciseOrder.join('|'),
    condition_order: 'baseline|active',
    session_order: assigned.sessionOrder.join('|'),
    source,
    participant_age_years: participantAgeYears,
    participant_age_range: participantAgeYears === ''
      ? allowed(demographics.ageRange, AGE_RANGES) : ageRange(participantAgeYears),
    participant_gender: allowed(demographics.gender, GENDERS),
    participant_country: country(demographics.country, data.schemaVersion),
    participant_education: allowed(demographics.education, EDUCATION_LEVELS),
    schema_version: Number.isInteger(data.schemaVersion) ? data.schemaVersion : 0,
    started_at: startedAt,
    completed_at: iso(data.completedAt),
    created_at: iso(data.createdAt || data.startedAt),
    updated_at: iso(data.updatedAt),
    onboarding_saved_at: iso(data.onboardingSavedAt),
    calendar_saved_at: calendarDays.map((row) => row.saved_at).filter(Boolean).sort().at(-1) ||
      iso(data.calendarSavedAt),
    onboarding_present: Boolean(data.onboarding),
    calendar_day_count: calendarDays.length,
    calendar_dates: calendarDays.map((row) => row.calendar_date).filter(Boolean).join('|'),
    calendar_event_count: calendarDays.reduce((sum, row) => sum + row.event_count, 0),
    calendar_participant_event_count: calendarDays.reduce((sum, row) => sum + row.participant_event_count, 0),
    calendar_system_event_count: calendarDays.reduce((sum, row) => sum + row.system_event_count, 0),
    sessions_completed: sessions.length,
    surveys_expected: assigned.sessionOrder.length,
    surveys_submitted: sessions.filter((row) => row.survey_submitted_at).length,
    event_count: events.length,
    comparative_feedback_submitted: Boolean(comparativeSubmittedAt),
    current_self_present: Boolean(object(data.onboarding).currentSelf),
    quadrant_gap_present: Boolean(object(data.onboarding).quadrantGap),
    alignment_work_learning: gapDetails['Work & Learning'].userRating,
    alignment_leisure_enjoyment: gapDetails['Leisure & Enjoyment'].userRating,
    alignment_relationships: gapDetails.Relationships.userRating,
    alignment_growth_well_being: gapDetails['Growth & Well-being'].userRating,
    suggested_alignment_work_learning: gapDetails['Work & Learning'].modelRating,
    suggested_alignment_leisure_enjoyment: gapDetails['Leisure & Enjoyment'].modelRating,
    suggested_alignment_relationships: gapDetails.Relationships.modelRating,
    suggested_alignment_growth_well_being: gapDetails['Growth & Well-being'].modelRating,
    importance_rank_work_learning: importance['Work & Learning'] ?? '',
    importance_rank_leisure_enjoyment: importance['Leisure & Enjoyment'] ?? '',
    importance_rank_relationships: importance.Relationships ?? '',
    importance_rank_growth_well_being: importance['Growth & Well-being'] ?? '',
    gap_edited_work_learning: gapDetails['Work & Learning'].edited,
    gap_edited_leisure_enjoyment: gapDetails['Leisure & Enjoyment'].edited,
    gap_edited_relationships: gapDetails.Relationships.edited,
    gap_edited_growth_well_being: gapDetails['Growth & Well-being'].edited,
    actions_present: actions.present,
    actions_ranked: actions.ranked,
    ...Object.fromEntries(ACTION_IDS.flatMap((id, index) => [
      [`action_rank_${index + 1}`, actions.ranks[id]],
      [`action_edited_${index + 1}`, actions.edited[id]],
    ])),
  };
  const comparative = comparativeSubmittedAt ? {
    analysis_run_id: id,
    submitted_at: iso(comparativeSubmittedAt),
    ...comparativeFields(rawFeedback, canonicalComparative.skippedAt || rawFeedback.skippedAt ||
      !Object.keys(rawFeedback).length ? {} : feedback),
  } : undefined;
  const responseCalendarByDate = Object.keys(object(object(data.onboarding).calendarByDate)).length
    ? object(object(data.onboarding).calendarByDate) : data.calendarByDate ?? {};
  const responses = options.includeResponses ? {
    analysis_run_id: id,
    protocol_id: run.protocol_id,
    protocol_version: run.protocol_version,
    onboarding: withoutLegacyAdminFlags(canonicalOnboarding(data.onboarding)),
    quadrant_gap_text_by_domain: quadrantGapTextByDomain(gap),
    quadrant_actions: {
      model_predict: actions.modelPredict.map((item) => ({ id: item.id, text: item.text })),
      user_input: actions.userInput.map((item) => ({ id: item.id, text: item.text, rank: item.rank })),
    },
    calendar_by_date: withoutLegacyAdminFlags(responseCalendarByDate),
    calendar_setup_draft: withoutLegacyAdminFlags(data.calendarSetupDraft ?? null),
    reflection_active_draft: withoutLegacyAdminFlags(data.reflectionActiveDraft ?? null),
    calendar_events: withoutLegacyAdminFlags(data.calendarEvents ?? []),
    sessions: withoutLegacyAdminFlags(data.sessions ?? {}),
    surveys: withoutLegacyAdminFlags(data.surveys ?? null),
    participant_demographics: participant.demographics ?? null,
    comparative_feedback: withoutLegacyAdminFlags(data.comparativeFeedback ?? null),
  } : undefined;
  return {
    run,
    sessions: sessions.map(withoutLegacySkipMarker),
    events,
    calendarDays: calendarDays.map(withoutLegacySkipMarker),
    analysisRunId: id,
    ...(comparative ? { comparative } : {}),
    ...(responses ? { responses } : {}),
    ...(options.includeProlificLinks ? {
      participantLink: { prolificPid: Object.keys(participant).length
        ? participant.prolificPid : legacyLaunch.prolificPid },
    } : {}),
  };
}

function csvCell(value) {
  if (value === undefined || value === null) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function writeTable(out, name, columns, rows) {
  const csv = [columns.join(','), ...rows.map((row) =>
    columns.map((column) => csvCell(row[column])).join(','))].join('\n') + '\n';
  const jsonl = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
  await writeFile(path.join(out, `${name}.csv`), csv, { flag: 'wx', mode: 0o600 });
  await writeFile(path.join(out, `${name}.jsonl`), jsonl, { flag: 'wx', mode: 0o600 });
}

function usage() {
  return `Usage: node scripts/export-study-data.mjs --project FIREBASE_PROJECT --out NEW_DIRECTORY

Default: paid, non-admin runs only; writes runs/calendar_days/sessions/events/comparative_feedback CSV and JSONL.
Optional: --include-preview --include-admin-skips --include-responses --include-prolific-links
`;
}

function parseArgs(argv) {
  const options = { includePreview: false, includeAdminSkips: false,
    includeResponses: false, includeProlificLinks: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help') return { help: true };
    if (arg === '--project' || arg === '--out') {
      if (!argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error(`${arg} needs a value`);
      options[arg === '--project' ? 'project' : 'out'] = argv[++index];
    } else if (arg === '--include-preview') options.includePreview = true;
    else if (arg === '--include-admin-skips') options.includeAdminSkips = true;
    else if (arg === '--include-responses') options.includeResponses = true;
    else if (arg === '--include-prolific-links') options.includeProlificLinks = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.project || !options.out) throw new Error('--project and --out are required');
  if (!/^[a-z][a-z0-9-]{3,62}$/.test(options.project)) throw new Error('Invalid project ID');
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { process.stdout.write(usage()); return; }
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const admin = require('firebase-admin');
  admin.initializeApp({ projectId: options.project });
  const db = admin.firestore();
  const runs = [];
  const calendarDays = [];
  const sessions = [];
  const events = [];
  const feedback = [];
  const responses = [];
  const links = [];
  const excluded = { preview: 0, admin_skip: 0 };
  for (const schemaVersion of [2, 3, 4, 5]) {
    for await (const snapshot of db.collection('users')
      .where('schemaVersion', '==', schemaVersion).stream()) {
      const eventSnapshot = await snapshot.ref.collection('events').get();
      const projected = projectRun(snapshot.ref.path, snapshot.data(),
        eventSnapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() })), options);
      if (projected.excluded) { excluded[projected.excluded] += 1; continue; }
      runs.push(projected.run);
      calendarDays.push(...projected.calendarDays);
      sessions.push(...projected.sessions);
      events.push(...projected.events);
      if (projected.comparative) feedback.push(projected.comparative);
      if (options.includeResponses) responses.push(projected.responses);
      if (options.includeProlificLinks && projected.run.source === 'prolific') {
        const identity = object(projected.participantLink);
        if (typeof identity.prolificPid !== 'string') {
          throw new Error(`Missing participant link for analysis run ${projected.analysisRunId}`);
        }
        links.push({
          analysis_run_id: projected.analysisRunId,
          prolific_pid: identity.prolificPid,
        });
      }
    }
  }
  const out = path.resolve(options.out);
  await mkdir(out, { mode: 0o700 });
  await writeTable(out, 'runs', RUN_COLUMNS, runs);
  await writeTable(out, 'calendar_days', CALENDAR_DAY_COLUMNS, calendarDays);
  await writeTable(out, 'sessions', SESSION_COLUMNS, sessions);
  await writeTable(out, 'events', EVENT_COLUMNS, events);
  await writeTable(out, 'comparative_feedback', FEEDBACK_COLUMNS, feedback);
  if (options.includeResponses) {
    await writeFile(path.join(out, 'responses.jsonl'),
      responses.map((row) => JSON.stringify(row)).join('\n') + (responses.length ? '\n' : ''),
      { flag: 'wx', mode: 0o600 });
  }
  if (options.includeProlificLinks) await writeTable(out, 'participant_links', LINK_COLUMNS, links);
  process.stdout.write(`Exported ${runs.length} runs, ${calendarDays.length} calendar days, ` +
    `${sessions.length} sessions, ${events.length} events. ` +
    `Excluded ${excluded.preview} preview and ${excluded.admin_skip} admin-skip runs.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
