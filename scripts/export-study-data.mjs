#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SESSION_ORDER = [
  'reflection_baseline', 'reflection_active',
  'philosophy_baseline', 'philosophy_active',
  'challenge_baseline', 'challenge_active',
];
const EXERCISES = ['reflection', 'philosophy', 'challenge'];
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
  'onboarding_quadrant_gap', 'calendar', 'session', 'survey', 'comparative', 'complete',
]);
const OPERATIONS = new Set([
  'categorize_bps', 'recommend_philosopher', 'philosophy_turn',
  'generate_challenge', 'transcribe_bps',
]);
const OUTCOMES = new Set(['success', 'error', 'done', 'partly', 'not_today']);
const VISIBILITY = new Set(['visible', 'hidden']);

const RUN_COLUMNS = [
  'analysis_run_id', 'analysis_id_source', 'protocol_id', 'protocol_version',
  'analysis_schema_version', 'assignment_strategy', 'exercise_order',
  'condition_order', 'session_order', 'source', 'prolific_verified',
  'created_at', 'updated_at', 'onboarding_saved_at', 'calendar_saved_at',
  'onboarding_present', 'calendar_event_count', 'sessions_completed',
  'surveys_submitted', 'event_count', 'comparative_feedback_submitted',
  'current_self_present', 'quadrant_gap_present',
  'alignment_work_learning', 'alignment_leisure_enjoyment',
  'alignment_relationships', 'alignment_growth_well_being',
  'admin_skipped',
];
const SESSION_COLUMNS = [
  'analysis_run_id', 'protocol_version', 'session_key', 'intervention',
  'condition', 'order_index', 'completed_at', 'survey_submitted_at',
  'helpful', 'relevant', 'clarity', 'motivation', 'admin_skipped',
];
const EVENT_COLUMNS = [
  'analysis_run_id', 'protocol_version', 'event_id', 'name', 'recorded_at',
  'screen', 'session_key', 'count', 'operation', 'outcome', 'visibility',
  'latency_ms', 'elapsed_seconds',
];
const LINK_COLUMNS = [
  'analysis_run_id', 'prolific_pid', 'study_id', 'session_id',
  'verified', 'captured_at', 'link_source',
];
const FEEDBACK_COLUMNS = [
  'analysis_run_id', 'submitted_at', 'preferred_exercise',
  'reflection_preferred_condition', 'philosophy_preferred_condition',
  'challenge_preferred_condition', 'admin_skipped',
];

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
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

function rating(value) {
  return Number.isInteger(value) && value >= 1 && value <= 7 ? value : '';
}

function alignmentRating(value) {
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : '';
}

function allowed(value, values) {
  return typeof value === 'string' && values.has(value) ? value : '';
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
  const validStoredOrder = JSON.stringify(raw.sessionOrder) === JSON.stringify(sessionOrder);
  const strategy = validOrder && validStoredOrder &&
    ['randomized', 'fixed_admin', 'legacy_fixed'].includes(raw.assignmentStrategy)
    ? raw.assignmentStrategy : 'legacy_fixed';
  return { exerciseOrder: strategy === 'legacy_fixed' && !validStoredOrder
    ? EXERCISES : exerciseOrder, sessionOrder: strategy === 'legacy_fixed' &&
    !validStoredOrder ? SESSION_ORDER : sessionOrder, strategy };
}

function sessionRows(analysisRunId, data, sessionOrder) {
  const saved = object(data.sessions);
  const summaries = object(data.sessionAnalysis);
  return sessionOrder.flatMap((key, orderIndex) => {
    const session = object(saved[key]);
    if (!session.completedAt) return [];
    const summary = object(summaries[key]);
    const survey = object(Object.keys(object(summary.survey)).length
      ? summary.survey : session.survey);
    const [intervention, condition] = key.split('_');
    const raw = object(session.data);
    return [{
      analysis_run_id: analysisRunId,
      protocol_version: 1,
      session_key: key,
      intervention,
      condition,
      order_index: orderIndex,
      completed_at: iso(summary.completedAt || session.completedAt),
      survey_submitted_at: iso(summary.surveySubmittedAt || session.surveySubmittedAt),
      helpful: rating(survey.helpful),
      relevant: rating(survey.relevant),
      clarity: rating(survey.clarity),
      motivation: rating(survey.motivation),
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
  const launch = object(data.launchContext);
  const source = launch.source === 'prolific' ? 'prolific' : 'preview';
  const { id, source: idSource } = identifier(runPath, data);
  const assigned = assignedProtocol(data);
  const sessions = sessionRows(id, data, assigned.sessionOrder);
  const events = eventRows(id, eventDocs);
  const feedback = object(data.comparativeFeedbackAnalysis);
  const rawFeedback = object(data.comparativeFeedback);
  const adminSkipped = object(data.onboarding).adminSkipped === true ||
    (Array.isArray(data.calendarEvents) && data.calendarEvents.some((entry) =>
      object(entry).adminSkipped === true || String(object(entry).id ?? '').startsWith('preview-admin-'))) ||
    sessions.some((row) => row.admin_skipped) || events.some((row) => row.name === 'admin_skip') ||
    feedback.adminSkipped === true || rawFeedback.adminSkipped === true;
  if (source === 'preview' && !options.includePreview) return { excluded: 'preview' };
  if (adminSkipped && !options.includeAdminSkips) return { excluded: 'admin_skip' };
  const protocol = object(data.protocol);
  const gap = object(object(data.onboarding).quadrantGap);
  const alignment = object(gap.alignment);
  const run = {
    analysis_run_id: id,
    analysis_id_source: idSource,
    protocol_id: protocol.id === 'web-pilot-v1' ? protocol.id : 'web-pilot-v1',
    protocol_version: Number.isInteger(protocol.version) ? protocol.version : 1,
    analysis_schema_version: Number.isInteger(data.analysisSchemaVersion)
      ? data.analysisSchemaVersion : 0,
    assignment_strategy: assigned.strategy,
    exercise_order: assigned.exerciseOrder.join('|'),
    condition_order: 'baseline|active',
    session_order: assigned.sessionOrder.join('|'),
    source,
    prolific_verified: launch.verified === true,
    created_at: iso(data.createdAt),
    updated_at: iso(data.updatedAt),
    onboarding_saved_at: iso(data.onboardingSavedAt),
    calendar_saved_at: iso(data.calendarSavedAt),
    onboarding_present: Boolean(data.onboarding),
    calendar_event_count: Array.isArray(data.calendarEvents) ? data.calendarEvents.length : 0,
    sessions_completed: sessions.length,
    surveys_submitted: sessions.filter((row) => row.survey_submitted_at).length,
    event_count: events.length,
    comparative_feedback_submitted: Boolean(rawFeedback.submittedAt),
    current_self_present: Boolean(object(data.onboarding).currentSelf),
    quadrant_gap_present: Boolean(object(data.onboarding).quadrantGap),
    alignment_work_learning: alignmentRating(alignment['Work & Learning']),
    alignment_leisure_enjoyment: alignmentRating(alignment['Leisure & Enjoyment']),
    alignment_relationships: alignmentRating(alignment.Relationships),
    alignment_growth_well_being: alignmentRating(alignment['Growth & Well-being']),
    admin_skipped: adminSkipped,
  };
  const choices = object(feedback.preferredConditionByExercise);
  const legacyChoices = object(rawFeedback.preferredConditionByExercise);
  const comparative = rawFeedback.submittedAt ? {
    analysis_run_id: id,
    submitted_at: iso(feedback.submittedAt || rawFeedback.submittedAt),
    preferred_exercise: allowed(feedback.preferredExercise || rawFeedback.preferredExercise,
      new Set(EXERCISES)),
    reflection_preferred_condition: allowed(choices.reflection || legacyChoices.reflection,
      new Set(['baseline', 'active', 'same'])),
    philosophy_preferred_condition: allowed(choices.philosophy || legacyChoices.philosophy,
      new Set(['baseline', 'active', 'same'])),
    challenge_preferred_condition: allowed(choices.challenge || legacyChoices.challenge,
      new Set(['baseline', 'active', 'same'])),
    admin_skipped: adminSkipped,
  } : undefined;
  const responses = options.includeResponses ? {
    analysis_run_id: id,
    protocol_id: run.protocol_id,
    protocol_version: run.protocol_version,
    onboarding: data.onboarding ?? null,
    calendar_events: data.calendarEvents ?? [],
    sessions: data.sessions ?? {},
    comparative_feedback: data.comparativeFeedback ?? null,
  } : undefined;
  return {
    run, sessions, events, analysisRunId: id,
    ...(comparative ? { comparative } : {}),
    ...(responses ? { responses } : {}),
    ...(options.includeProlificLinks ? { legacyLaunch: launch } : {}),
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

Default: paid, non-admin runs only; writes runs/sessions/events/comparative_feedback CSV and JSONL.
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
  const sessions = [];
  const events = [];
  const feedback = [];
  const responses = [];
  const links = [];
  const excluded = { preview: 0, admin_skip: 0 };
  for await (const snapshot of db.collectionGroup('studyRuns').stream()) {
    if (snapshot.id !== 'web-pilot-v1') continue;
    const eventSnapshot = await snapshot.ref.collection('events').get();
    const projected = projectRun(snapshot.ref.path, snapshot.data(),
      eventSnapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() })), options);
    if (projected.excluded) { excluded[projected.excluded] += 1; continue; }
    runs.push(projected.run);
    sessions.push(...projected.sessions);
    events.push(...projected.events);
    if (projected.comparative) feedback.push(projected.comparative);
    if (options.includeResponses) responses.push(projected.responses);
    if (options.includeProlificLinks && projected.run.source === 'prolific') {
      const legacy = projected.legacyLaunch;
      const linked = await db.collection('studyParticipantLinks').doc(projected.analysisRunId).get();
      const identity = linked.exists ? object(linked.data()) : legacy;
      if (typeof identity.prolificPid !== 'string') {
        throw new Error(`Missing participant link for analysis run ${projected.analysisRunId}`);
      }
      links.push({
        analysis_run_id: projected.analysisRunId,
        prolific_pid: identity.prolificPid,
        study_id: identity.studyId ?? '',
        session_id: identity.sessionId ?? '',
        verified: identity.verified === true,
        captured_at: iso(identity.capturedAt),
        link_source: linked.exists ? 'segregated' : 'legacy_embedded',
      });
    }
  }
  const out = path.resolve(options.out);
  await mkdir(out, { mode: 0o700 });
  await writeTable(out, 'runs', RUN_COLUMNS, runs);
  await writeTable(out, 'sessions', SESSION_COLUMNS, sessions);
  await writeTable(out, 'events', EVENT_COLUMNS, events);
  await writeTable(out, 'comparative_feedback', FEEDBACK_COLUMNS, feedback);
  if (options.includeResponses) {
    await writeFile(path.join(out, 'responses.jsonl'),
      responses.map((row) => JSON.stringify(row)).join('\n') + (responses.length ? '\n' : ''),
      { flag: 'wx', mode: 0o600 });
  }
  if (options.includeProlificLinks) await writeTable(out, 'participant_links', LINK_COLUMNS, links);
  process.stdout.write(`Exported ${runs.length} runs, ${sessions.length} sessions, ${events.length} events. ` +
    `Excluded ${excluded.preview} preview and ${excluded.admin_skip} admin-skip runs.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
