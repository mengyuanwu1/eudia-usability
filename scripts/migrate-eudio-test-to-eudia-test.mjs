import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const PROJECT_ID = 'eudia-usability-study-2026';
const OLD_USERNAME = 'eudio-test';
const NEW_USERNAME = 'eudia-test';
const OLD_UID = `study-admin-${OLD_USERNAME}`;
const NEW_UID = `study-admin-${NEW_USERNAME}`;
const DOMAINS = [
  'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
];
const MODES = new Set(['--preflight', '--copy', '--verify', '--cleanup']);

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function comparableStudyDocument(value) {
  const data = record(value);
  const result = { ...data };
  delete result.analysisSchemaVersion;
  if (data.protocol !== undefined) {
    result.protocol = { ...record(data.protocol) };
    delete result.protocol.sessionOrder;
    delete result.protocol.conditionOrder;
  }
  if (data.sessionAnalysis !== undefined) {
    result.sessionAnalysis = Object.fromEntries(Object.entries(record(data.sessionAnalysis))
      .map(([key, summary]) => {
        const compact = { ...record(summary) };
        delete compact.orderIndex;
        delete compact.protocolVersion;
        return [key, compact];
      }));
  }
  if (data.comparativeFeedbackAnalysis !== undefined) {
    result.comparativeFeedbackAnalysis = { ...record(data.comparativeFeedbackAnalysis) };
    delete result.comparativeFeedbackAnalysis.protocolVersion;
  }
  return result;
}

function isDeepSubsetValue(source, target) {
  if (isDeepStrictEqual(source, target)) return true;
  if (Array.isArray(source) || !source || typeof source !== 'object' ||
    !target || typeof target !== 'object' || Array.isArray(target) ||
    Object.getPrototypeOf(source) !== Object.prototype ||
    Object.getPrototypeOf(target) !== Object.prototype) return false;
  return Object.keys(source).every((key) =>
    key === 'updatedAt' || isDeepSubsetValue(source[key], target[key]));
}

function isDeepSubset(source, target) {
  return isDeepSubsetValue(comparableStudyDocument(source),
    comparableStudyDocument(target));
}

function quotaPreserved(name, source, target) {
  if (!source) return true;
  if (!target) return false;
  if (name === 'studyEventQuota') return target.total >= source.total;
  // The AI counter is daily and may legitimately roll to a newer day after QA.
  if (target.day > source.day) return true;
  return target.day === source.day && Object.entries(record(source.counts))
    .every(([endpoint, count]) => Number(record(target.counts)[endpoint] ?? 0) >= count);
}

/** Require the distinctive fictional onboarding record before any migration or deletion. */
export function assertSyntheticTestDocument(value) {
  const data = record(value);
  const onboarding = record(data.onboarding);
  const best = record(onboarding.bestPossibleSelf);
  const current = record(onboarding.currentSelf);
  const quadrant = record(onboarding.quadrantGap);
  const calendar = record(onboarding.calendarByDate);
  const day = record(calendar['2026-12-02']);
  const protocol = record(data.protocol);
  if (data.schemaVersion !== 5 ||
    (data.analysisSchemaVersion !== undefined && data.analysisSchemaVersion !== 6) ||
    !/^[a-f0-9]{32}$/.test(data.analysisRunId ?? '') ||
    record(data.participant).source !== 'preview' ||
    protocol.id !== 'web-pilot-v1' || protocol.version !== 1 ||
    protocol.assignmentStrategy !== 'fixed_admin' ||
    !isDeepStrictEqual(protocol.exerciseOrder, ['reflection', 'philosophy', 'challenge']) ||
    (protocol.conditionOrder !== undefined &&
      !isDeepStrictEqual(protocol.conditionOrder, ['baseline', 'active'])) ||
    (protocol.sessionOrder !== undefined &&
      !isDeepStrictEqual(protocol.sessionOrder, [
      'reflection_baseline', 'reflection_active', 'philosophy_baseline',
      'philosophy_active', 'challenge_baseline', 'challenge_active',
      ])) ||
    typeof best.writeup !== 'string' ||
    !best.writeup.startsWith('Synthetic Eudia test profile:') ||
    typeof current.writeup !== 'string' ||
    !current.writeup.startsWith('Synthetic Eudia test profile:') ||
    !DOMAINS.every((domain) => typeof record(best.domains)[domain] === 'string' &&
      typeof record(current.domains)[domain] === 'string' &&
      typeof record(quadrant.alignment)[domain] === 'object') ||
    !Array.isArray(record(quadrant.actions).modelPredict) ||
    record(quadrant.actions).modelPredict.length !== 5 ||
    !Array.isArray(record(quadrant.actions).userInput) ||
    record(quadrant.actions).userInput.length !== 5 ||
    !Array.isArray(day.events) || day.events.length < 2 || day.events.length > 15 ||
    !day.events.some((event) => event?.id === 'system-wake:2026-12-02') ||
    !day.events.some((event) => event?.id === 'system-sleep:2026-12-02')) {
    throw new Error('The legacy document does not match the known fictional test fixture; review manually.');
  }
  return data;
}

function assertAccount(account, username) {
  if (!account || account.uid !== `study-admin-${username}` ||
    account.email !== `${username}@users.eudia.invalid` || account.disabled ||
    account.customClaims?.studyAdmin !== true ||
    account.customClaims?.studyAdminUsername !== username) {
    throw new Error(`The ${username} Auth account is absent or has unexpected identity or claims.`);
  }
}

async function getUserIfPresent(auth, uid) {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') return undefined;
    throw error;
  }
}

function assertQuota(name, value) {
  if (!value) return;
  const quota = record(value);
  if (name === 'studyEventQuota') {
    if (!Number.isSafeInteger(quota.total) || quota.total < 0 || quota.total > 500 ||
      !Number.isSafeInteger(quota.minuteStart) ||
      !Number.isSafeInteger(quota.minuteCount) || quota.minuteCount < 0 ||
      quota.minuteCount > quota.total) {
      throw new Error('Legacy event quota has an unexpected shape; review manually.');
    }
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(quota.day ?? '') ||
    Object.values(record(quota.counts)).some((count) =>
      !Number.isSafeInteger(count) || count < 0)) {
    throw new Error('Legacy AI quota has an unexpected shape; review manually.');
  }
}

/** Read and validate every legacy-owned location without revealing reflection text. */
export async function inspectTestMigration(auth, db) {
  const oldRef = db.collection('users').doc(OLD_UID);
  const newRef = db.collection('users').doc(NEW_UID);
  const eventQuotaRef = db.collection('studyEventQuota').doc(OLD_UID);
  const aiQuotaRef = db.collection('studyAiQuota').doc(OLD_UID);
  const newEventQuotaRef = db.collection('studyEventQuota').doc(NEW_UID);
  const newAiQuotaRef = db.collection('studyAiQuota').doc(NEW_UID);
  const [oldAccount, newAccount, oldSnap, newSnap, eventQuota, aiQuota,
    newEventQuota, newAiQuota, subcollections] =
    await Promise.all([
      getUserIfPresent(auth, OLD_UID), getUserIfPresent(auth, NEW_UID),
      oldRef.get(), newRef.get(), eventQuotaRef.get(), aiQuotaRef.get(),
      newEventQuotaRef.get(), newAiQuotaRef.get(), oldRef.listCollections(),
    ]);
  assertAccount(newAccount, NEW_USERNAME);
  if (oldAccount) assertAccount(oldAccount, OLD_USERNAME);
  if (oldSnap.exists && !oldAccount) {
    // A prior cleanup may have removed Auth first; the doc is still safe to inspect.
    if (!newSnap.exists) throw new Error('Legacy Auth is absent and the corrected document is missing.');
  }
  if (!oldSnap.exists && oldAccount) {
    throw new Error('Legacy Auth exists without its source document; review manually.');
  }
  if (subcollections.some((collection) => collection.id !== 'events')) {
    throw new Error('Legacy user has an unexpected subcollection; review manually.');
  }
  const source = oldSnap.exists ? assertSyntheticTestDocument(oldSnap.data()) : undefined;
  const target = newSnap.exists ? assertSyntheticTestDocument(newSnap.data()) : undefined;
  if (!source && !target) throw new Error('Neither the legacy nor corrected synthetic record exists.');
  if (source && target && !isDeepSubset(source, target)) {
    throw new Error('The corrected document does not preserve the legacy document; no overwrite or cleanup is safe.');
  }
  const eventSnap = await oldRef.collection('events').get();
  const newEventSnap = await newRef.collection('events').get();
  if (eventSnap.size > 500) throw new Error('Legacy event collection is unexpectedly large.');
  const runId = source?.analysisRunId ?? target.analysisRunId;
  for (const eventDoc of eventSnap.docs) {
    const event = record(eventDoc.data());
    if (event.analysisRunId !== runId || event.protocolVersion !== 1 ||
      typeof event.name !== 'string' || !event.recordedAt ||
      (await eventDoc.ref.listCollections()).length) {
      throw new Error('Legacy event telemetry has an unexpected shape; review manually.');
    }
  }
  const oldEvents = eventSnap.docs.map((doc) => ({ id: doc.id, data: doc.data() }));
  const newEvents = new Map(newEventSnap.docs.map((doc) => [doc.id, doc.data()]));
  for (const event of oldEvents) {
    if (newEvents.has(event.id) && !isDeepStrictEqual(event.data, newEvents.get(event.id))) {
      throw new Error('A corrected telemetry event conflicts with the legacy event ID.');
    }
  }
  const oldEventQuota = eventQuota.exists ? eventQuota.data() : undefined;
  const oldAiQuota = aiQuota.exists ? aiQuota.data() : undefined;
  const targetEventQuota = newEventQuota.exists ? newEventQuota.data() : undefined;
  const targetAiQuota = newAiQuota.exists ? newAiQuota.data() : undefined;
  assertQuota('studyEventQuota', oldEventQuota);
  assertQuota('studyAiQuota', oldAiQuota);
  assertQuota('studyEventQuota', targetEventQuota);
  assertQuota('studyAiQuota', targetAiQuota);
  return {
    oldAccount, source, target, oldRef, newRef, eventQuotaRef, aiQuotaRef,
    newEventQuotaRef, newAiQuotaRef, oldEvents, newEvents,
    oldEventQuota, oldAiQuota, targetEventQuota, targetAiQuota,
    eventCount: eventSnap.size, eventQuotaExists: eventQuota.exists,
    aiQuotaExists: aiQuota.exists,
  };
}

function assertCopiedArtifacts(state) {
  if (!state.target || state.oldEvents.some((event) =>
    !isDeepStrictEqual(event.data, state.newEvents.get(event.id))) ||
    !quotaPreserved('studyEventQuota', state.oldEventQuota, state.targetEventQuota) ||
    !quotaPreserved('studyAiQuota', state.oldAiQuota, state.targetAiQuota)) {
    throw new Error('Corrected account does not yet contain all legacy events and quotas.');
  }
}

async function createOnly(ref, data, preserved) {
  const existing = await ref.get();
  if (existing.exists) {
    if (!preserved(data, existing.data())) throw new Error('Corrected record conflicts with legacy data.');
    return;
  }
  try {
    await ref.create(data);
  } catch (error) {
    if (error?.code !== 6 && error?.code !== 'already-exists') throw error;
    const raced = await ref.get();
    if (!raced.exists || !preserved(data, raced.data())) throw error;
  }
}

export async function runTestMigration(auth, db, mode) {
  if (!MODES.has(mode)) throw new Error('Invalid migration mode.');
  const state = await inspectTestMigration(auth, db);
  if (mode === '--preflight') {
    return `Preflight passed: legacy ${state.source ? 'present' : 'absent'}, corrected ${state.target ? 'present' : 'absent'}, legacy telemetry ${state.eventCount} events; no changes made.`;
  }
  if (mode === '--copy') {
    if (!state.source || !state.oldAccount) {
      throw new Error('Legacy source and Auth account are required for copy.');
    }
    // Snapshot data is passed directly to create(), retaining Firestore Timestamp
    // and other native field values. Existing corrected records are never replaced.
    await createOnly(state.newRef, state.source, isDeepSubset);
    for (const event of state.oldEvents) {
      await createOnly(state.newRef.collection('events').doc(event.id),
        event.data, isDeepStrictEqual);
    }
    if (state.oldEventQuota) {
      await createOnly(state.newEventQuotaRef, state.oldEventQuota,
        (source, target) => quotaPreserved('studyEventQuota', source, target));
    }
    if (state.oldAiQuota) {
      await createOnly(state.newAiQuotaRef, state.oldAiQuota,
        (source, target) => quotaPreserved('studyAiQuota', source, target));
    }
    return `Copied or verified the synthetic document, ${state.oldEvents.length} telemetry events and UID-scoped quotas; old account retained.`;
  }
  if (mode === '--verify') {
    assertCopiedArtifacts(state);
    if (state.source) return `Verified corrected document, ${state.oldEvents.length} legacy events and UID-scoped quotas.`;
    if (state.oldAccount || state.eventCount || state.eventQuotaExists || state.aiQuotaExists) {
      throw new Error('Legacy cleanup is incomplete.');
    }
    return 'Verified corrected synthetic document and completed legacy cleanup.';
  }
  assertCopiedArtifacts(state);
  if (!state.source && !state.oldAccount && !state.eventCount &&
    !state.eventQuotaExists && !state.aiQuotaExists) {
    return 'Legacy account and data are already absent; no changes made.';
  }
  // The inspection above established canonical root data, every legacy event ID,
  // and both UID-scoped counters under the corrected account. Global quotas are shared.
  if (state.oldAccount) await auth.deleteUser(OLD_UID);
  if (state.eventQuotaExists) await state.eventQuotaRef.delete();
  if (state.aiQuotaExists) await state.aiQuotaRef.delete();
  await db.recursiveDelete(state.oldRef);
  return 'Removed the legacy synthetic Auth account, document, events and UID-scoped quotas.';
}

function parseArgs(args) {
  if (args.length !== 3 || args[0] !== '--project' || args[1] !== PROJECT_ID ||
    !MODES.has(args[2])) {
    throw new Error(`Usage: node scripts/migrate-eudio-test-to-eudia-test.mjs --project ${PROJECT_ID} --preflight|--copy|--verify|--cleanup`);
  }
  return args[2];
}

async function main() {
  const mode = parseArgs(process.argv.slice(2));
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
  process.stdout.write(`${await runTestMigration(getAuth(app), getFirestore(app), mode)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Synthetic account migration failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    process.exitCode = 1;
  });
}
