#!/usr/bin/env node
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const DOMAINS = [
  'Work & Learning', 'Leisure & Enjoyment',
  'Relationships', 'Growth & Well-being',
];
const SESSION_KEYS = [
  'reflection_baseline', 'reflection_active',
  'philosophy_baseline', 'philosophy_active',
  'challenge_baseline', 'challenge_active',
];

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function stripAdminSkipped(value) {
  if (Array.isArray(value)) return value.map(stripAdminSkipped);
  if (!value || typeof value !== 'object' ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    return value;
  }
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'adminSkipped')
    .map(([key, item]) => [key, stripAdminSkipped(item)]));
}

function syntheticText(value, expected) {
  return typeof value === 'string' && value === expected;
}

function normalizeSelf(value, legacyWriteup, legacyDomains, kind, skipped) {
  const original = object(value);
  const result = { ...original };
  const expectedWriteup = kind === 'bestPossibleSelf'
    ? 'Preview admin skip: synthetic Best Possible Self response for interface testing.'
    : 'Synthetic current self response for preview testing.';
  const usable = (candidate, synthetic) =>
    skipped && syntheticText(candidate, synthetic) ? '' : candidate;
  const writeup = [original.writeup, original.essay, legacyWriteup]
    .map((candidate) => usable(candidate, expectedWriteup))
    .find((candidate) => typeof candidate === 'string' && candidate.length > 0) ??
    (original.writeup ?? original.essay ?? legacyWriteup);
  const domains = original.domains ?? legacyDomains;
  delete result.essay;
  delete result.goal;
  delete result.adminSkipped;
  if (writeup !== undefined) {
    result.writeup = usable(writeup, expectedWriteup);
  }
  if (domains !== undefined || legacyDomains !== undefined) {
    const raw = object(domains);
    const legacy = object(legacyDomains);
    const next = { ...legacy, ...raw };
    for (const domain of DOMAINS) {
      const expected = kind === 'bestPossibleSelf'
        ? `Synthetic preview summary for ${domain}.`
        : `Synthetic current situation for ${domain}.`;
      next[domain] = [raw[domain], legacy[domain]]
        .map((candidate) => usable(candidate, expected))
        .find((candidate) => typeof candidate === 'string' && candidate.length > 0) ??
        usable(raw[domain] ?? legacy[domain] ?? '', expected);
    }
    result.domains = stripAdminSkipped(next);
  }
  return stripAdminSkipped(result);
}

function normalizeOnboarding(value) {
  const original = object(value);
  const skipped = original.adminSkipped === true;
  const result = { ...original };
  delete result.essay;
  delete result.domains;
  delete result.goal;
  delete result.adminSkipped;
  if (original.bestPossibleSelf !== undefined || original.essay !== undefined ||
    original.domains !== undefined) {
    result.bestPossibleSelf = normalizeSelf(original.bestPossibleSelf,
      original.essay, original.domains, 'bestPossibleSelf', skipped);
  }
  if (original.currentSelf !== undefined) {
    result.currentSelf = normalizeSelf(original.currentSelf,
      undefined, undefined, 'currentSelf', skipped);
  }
  if (original.quadrantGap !== undefined) {
    const gap = { ...object(original.quadrantGap) };
    if (skipped && syntheticText(gap.largestGap, 'Synthetic preview values gap.')) {
      gap.largestGap = '';
      gap.alignment = {};
    }
    result.quadrantGap = stripAdminSkipped(gap);
  }
  return { result: stripAdminSkipped(result), skipped };
}

function normalizeDraft(value, skipped) {
  const original = object(value);
  const result = { ...original };
  delete result.adminSkipped;
  if (original.bestPossibleSelf !== undefined) {
    result.bestPossibleSelf = normalizeSelf(original.bestPossibleSelf,
      undefined, undefined, 'bestPossibleSelf', skipped ||
        object(original.bestPossibleSelf).adminSkipped === true);
  }
  if (original.currentSelf !== undefined) {
    result.currentSelf = normalizeSelf(original.currentSelf,
      undefined, undefined, 'currentSelf', skipped ||
        object(original.currentSelf).adminSkipped === true);
  }
  if (original.quadrantGap !== undefined) {
    const gap = { ...object(original.quadrantGap) };
    if (skipped && syntheticText(gap.largestGap, 'Synthetic preview values gap.')) {
      gap.largestGap = '';
      gap.alignment = {};
    }
    result.quadrantGap = stripAdminSkipped(gap);
  }
  return stripAdminSkipped(result);
}

function isSyntheticEvent(value) {
  const event = object(value);
  return event.adminSkipped === true ||
    (typeof event.id === 'string' && event.id.startsWith('preview-admin-'));
}

function cleanCalendar(onboarding, topLevelEvents) {
  let skippedAt;
  let removedEvents = 0;
  const next = { ...onboarding };
  if (onboarding.calendarByDate !== undefined) {
    const calendar = {};
    for (const [date, dayValue] of Object.entries(object(onboarding.calendarByDate))) {
      const day = object(dayValue);
      const events = Array.isArray(day.events) ? day.events : [];
      const kept = events.filter((event) => !isSyntheticEvent(event));
      removedEvents += events.length - kept.length;
      if (kept.length || !events.length) {
        calendar[date] = stripAdminSkipped({ ...day, events: kept });
      } else {
        skippedAt ??= day.savedAt;
      }
    }
    next.calendarByDate = calendar;
  }
  let legacyEvents = topLevelEvents;
  if (Array.isArray(topLevelEvents)) {
    legacyEvents = topLevelEvents.filter((event) => !isSyntheticEvent(event));
    removedEvents += topLevelEvents.length - legacyEvents.length;
  }
  return { onboarding: next, calendarEvents: stripAdminSkipped(legacyEvents),
    skippedAt, removedEvents };
}

function isSyntheticSurvey(value) {
  const raw = object(value);
  return raw.adminSkipped === true ||
    (raw.comment === 'Preview admin skip' &&
      ['helpful', 'relevant', 'clarity', 'motivation'].every((field) => raw[field] === 4));
}

function normalizeSessions(data) {
  const original = object(data.sessions);
  const surveys = { ...object(data.surveys) };
  const post = { ...object(surveys.postIntervention) };
  const analysis = { ...object(data.sessionAnalysis) };
  const sessions = { ...original };
  let sessionsCleared = 0;
  let surveysCleared = 0;
  const isPreview = object(data.participant).source === 'preview';
  for (const key of SESSION_KEYS) {
    if (original[key] === undefined) continue;
    const session = { ...object(original[key]) };
    const response = object(session.data);
    const wasSkipped = response.adminSkipped === true;
    if (wasSkipped) {
      session.data = {};
      if (session.completedAt !== undefined) session.skippedAt ??= session.completedAt;
      sessionsCleared++;
    } else {
      session.data = stripAdminSkipped(session.data);
    }
    const surveyWasSynthetic = (isPreview || wasSkipped) &&
      isSyntheticSurvey(session.survey);
    if (surveyWasSynthetic) {
      session.survey = {};
      surveysCleared++;
    } else if (session.survey !== undefined) {
      session.survey = stripAdminSkipped(session.survey);
    }
    let canonicalSurveyWasSynthetic = false;
    if (post[key] !== undefined) {
      const entry = { ...object(post[key]) };
      canonicalSurveyWasSynthetic = (isPreview || wasSkipped) &&
        isSyntheticSurvey(entry.answers);
      if (canonicalSurveyWasSynthetic) {
        entry.answers = {};
        entry.skippedAt ??= entry.submittedAt;
        surveysCleared++;
      } else if (entry.answers !== undefined) {
        entry.answers = stripAdminSkipped(entry.answers);
      }
      post[key] = stripAdminSkipped(entry);
    }
    sessions[key] = stripAdminSkipped(session);
    if (analysis[key] !== undefined) {
      const summary = { ...object(analysis[key]) };
      delete summary.adminSkipped;
      if (wasSkipped) summary.skippedAt ??= session.skippedAt;
      if (surveyWasSynthetic || canonicalSurveyWasSynthetic) {
        delete summary.survey;
      }
      analysis[key] = stripAdminSkipped(summary);
    }
  }
  if (Object.hasOwn(surveys, 'postIntervention') || Object.keys(post).length) {
    surveys.postIntervention = post;
  }
  return { sessions: stripAdminSkipped(sessions), surveys: stripAdminSkipped(surveys),
    sessionAnalysis: stripAdminSkipped(analysis), sessionsCleared, surveysCleared };
}

export function migrateUserDocument(data) {
  const source = object(data);
  const updates = {};
  const counts = { onboarding: 0, drafts: 0, calendarEventsRemoved: 0,
    sessionsCleared: 0, surveysCleared: 0, comparativeCleared: 0 };
  let skippedOnboarding = false;
  if (source.onboarding !== undefined) {
    const normalized = normalizeOnboarding(source.onboarding);
    skippedOnboarding = normalized.skipped;
    const calendar = cleanCalendar(normalized.result, source.calendarEvents);
    counts.calendarEventsRemoved = calendar.removedEvents;
    if (!isDeepStrictEqual(calendar.onboarding, source.onboarding)) {
      updates.onboarding = calendar.onboarding;
      counts.onboarding = 1;
    }
    if (source.calendarEvents !== undefined &&
      !isDeepStrictEqual(calendar.calendarEvents, source.calendarEvents)) {
      updates.calendarEvents = calendar.calendarEvents;
    }
    if (calendar.skippedAt && !source.calendarSkippedAt) {
      updates.calendarSkippedAt = calendar.skippedAt;
    }
  } else if (Array.isArray(source.calendarEvents)) {
    const filtered = source.calendarEvents.filter((event) => !isSyntheticEvent(event));
    counts.calendarEventsRemoved = source.calendarEvents.length - filtered.length;
    if (!isDeepStrictEqual(filtered, source.calendarEvents)) {
      updates.calendarEvents = filtered;
    }
  }
  if (source.onboardingDraft !== undefined) {
    const draft = normalizeDraft(source.onboardingDraft, skippedOnboarding);
    if (!isDeepStrictEqual(draft, source.onboardingDraft)) {
      updates.onboardingDraft = draft;
      counts.drafts = 1;
    }
  }
  if (source.onboarding !== undefined && !source.onboardingSavedAt &&
    (source.updatedAt || source.startedAt || skippedOnboarding)) {
    updates.onboardingSavedAt = source.updatedAt ?? source.startedAt ?? new Date().toISOString();
  }
  const normalizedSessions = normalizeSessions(source);
  counts.sessionsCleared = normalizedSessions.sessionsCleared;
  counts.surveysCleared = normalizedSessions.surveysCleared;
  for (const field of ['sessions', 'surveys', 'sessionAnalysis']) {
    if (source[field] !== undefined &&
      !isDeepStrictEqual(normalizedSessions[field], source[field])) {
      updates[field] = normalizedSessions[field];
    }
  }
  const surveys = { ...object(updates.surveys ?? source.surveys) };
  const oldComparative = object(surveys.comparative);
  const oldFeedback = object(source.comparativeFeedback);
  const comparativeSkipped = object(oldComparative.answers).adminSkipped === true ||
    oldFeedback.adminSkipped === true;
  if (comparativeSkipped) {
    const submittedAt = oldComparative.submittedAt ?? oldFeedback.submittedAt ??
      source.completedAt ?? source.updatedAt ?? new Date().toISOString();
    surveys.comparative = { ...oldComparative, answers: {}, submittedAt,
      skippedAt: oldComparative.skippedAt ?? submittedAt };
    updates.surveys = stripAdminSkipped(surveys);
    counts.comparativeCleared = 1;
  }
  if (source.comparativeFeedback !== undefined) {
    const feedback = comparativeSkipped
      ? { ...(oldFeedback.submittedAt ?? oldComparative.submittedAt ? {
        submittedAt: oldFeedback.submittedAt ?? oldComparative.submittedAt } : {}),
        ...(oldFeedback.skippedAt ?? oldFeedback.submittedAt ??
          oldComparative.submittedAt ? { skippedAt: oldFeedback.skippedAt ??
          oldFeedback.submittedAt ?? oldComparative.submittedAt } : {}) }
      : stripAdminSkipped(source.comparativeFeedback);
    if (!isDeepStrictEqual(feedback, source.comparativeFeedback)) {
      updates.comparativeFeedback = feedback;
    }
  }
  if (source.comparativeFeedbackAnalysis !== undefined) {
    const analysis = comparativeSkipped
      ? { ...(object(source.comparativeFeedbackAnalysis).submittedAt ??
          oldComparative.submittedAt ? { submittedAt:
          object(source.comparativeFeedbackAnalysis).submittedAt ?? oldComparative.submittedAt } : {}),
        ...(object(source.comparativeFeedbackAnalysis).skippedAt ??
          oldComparative.submittedAt ? { skippedAt:
          object(source.comparativeFeedbackAnalysis).skippedAt ?? oldComparative.submittedAt } : {}),
        ...(object(source.comparativeFeedbackAnalysis).protocolVersion !== undefined ? {
          protocolVersion: object(source.comparativeFeedbackAnalysis).protocolVersion } : {}) }
      : stripAdminSkipped(source.comparativeFeedbackAnalysis);
    if (!isDeepStrictEqual(analysis, source.comparativeFeedbackAnalysis)) {
      updates.comparativeFeedbackAnalysis = analysis;
    }
  }
  if (source.adminSkipped !== undefined) updates.adminSkipped = undefined;
  if (Number(source.schemaVersion ?? 0) < 4) updates.schemaVersion = 4;
  if (Number(source.analysisSchemaVersion ?? 0) < 4) updates.analysisSchemaVersion = 4;
  return { updates, counts };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const projectArg = args.find((arg) => arg.startsWith('--project='));
  if (!projectArg || args.some((arg) => arg !== '--apply' && arg !== projectArg)) {
    throw new Error('Usage: node scripts/migrate-onboarding-schema.mjs --project=PROJECT_ID [--apply]');
  }
  const projectId = projectArg.slice('--project='.length);
  if (!/^[a-z][a-z0-9-]{5,29}$/.test(projectId)) {
    throw new Error('Invalid Firebase project ID.');
  }
  const { createRequire } = await import('node:module');
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId });
  const db = admin.firestore();
  const snapshots = await db.collection('users').get();
  const summary = { mode: apply ? 'apply' : 'dry-run', projectId,
    usersScanned: snapshots.size, usersChanged: 0,
    onboardingChanged: 0, draftsChanged: 0, calendarEventsRemoved: 0,
    sessionsCleared: 0, surveysCleared: 0, comparativeCleared: 0 };
  for (const snapshot of snapshots.docs) {
    let plan = migrateUserDocument(snapshot.data());
    if (!Object.keys(plan.updates).length) continue;
    if (apply) {
      plan = await db.runTransaction(async (tx) => {
        const current = await tx.get(snapshot.ref);
        const fresh = migrateUserDocument(current.data());
        if (Object.keys(fresh.updates).length) {
          const updates = { ...fresh.updates };
          if (Object.hasOwn(updates, 'adminSkipped')) {
            updates.adminSkipped = admin.firestore.FieldValue.delete();
          }
          tx.update(snapshot.ref, updates);
        }
        return fresh;
      });
      if (!Object.keys(plan.updates).length) continue;
    }
    summary.usersChanged++;
    summary.onboardingChanged += plan.counts.onboarding;
    summary.draftsChanged += plan.counts.drafts;
    summary.calendarEventsRemoved += plan.counts.calendarEventsRemoved;
    summary.sessionsCleared += plan.counts.sessionsCleared;
    summary.surveysCleared += plan.counts.surveysCleared;
    summary.comparativeCleared += plan.counts.comparativeCleared;
  }
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    process.stderr.write(`Migration failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
