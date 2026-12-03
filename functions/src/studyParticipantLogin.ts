import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { Auth, getAuth } from 'firebase-admin/auth';
import { FieldValue, Firestore, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import {
  ANALYSIS_SCHEMA_VERSION, EXERCISES, buildProtocol, type Intervention,
} from './studyAnalysis';
import { classifyStudyAuth } from './studyAuth';

const REGION = 'us-central1';
const PID_HMAC_KEY = defineSecret('STUDY_PID_HMAC_KEY');
const PID_PATTERN = /^[0-9a-fA-F]{24}$/;
const WINDOW_MS = 15 * 60 * 1000;
const PER_IP_LIMIT = 20;
const GLOBAL_LIMIT = 600;

type Source = 'prolific' | 'preview';
type Counter = { windowStart: number; count: number };

export function canonicalProlificPid(value: unknown): string | null {
  return typeof value === 'string' && PID_PATTERN.test(value) ? value.toLowerCase() : null;
}

function hmac(key: string, purpose: string, value: string): string {
  if (Buffer.byteLength(key, 'utf8') < 32) {
    throw new Error('STUDY_PID_HMAC_KEY must contain at least 32 bytes of secret material.');
  }
  return createHmac('sha256', key).update(purpose).update('\0').update(value).digest('hex');
}

export function participantUidForPid(canonicalPid: string, key: string): string {
  if (!canonicalProlificPid(canonicalPid) || canonicalPid !== canonicalPid.toLowerCase()) {
    throw new Error('Expected a canonical Prolific PID.');
  }
  return `study-participant-${hmac(key, 'eudia-study-pid-uid-v1', canonicalPid)}`;
}

export function nextRateCounter(
  value: unknown, now: number, limit: number, windowMs = WINDOW_MS,
): Counter | null {
  const raw = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const windowStart = raw['windowStart'];
  const count = raw['count'];
  if (typeof windowStart !== 'number' || !Number.isFinite(windowStart) ||
    typeof count !== 'number' || !Number.isInteger(count) || count < 0 ||
    now < windowStart || now - windowStart >= windowMs) {
    return { windowStart: now, count: 1 };
  }
  return count >= limit ? null : { windowStart, count: count + 1 };
}

export function requestedSource(data: Record<string, unknown>, pid: string): Source {
  if (data['launchContext'] === undefined || data['launchContext'] === null) return 'preview';
  const launch = data['launchContext'];
  if (!launch || typeof launch !== 'object' || Array.isArray(launch)) {
    throw new HttpsError('invalid-argument', 'Invalid Prolific launch context.');
  }
  const fields = launch as Record<string, unknown>;
  if (fields['source'] !== 'prolific' || canonicalProlificPid(fields['prolificPid']) !== pid) {
    throw new HttpsError('invalid-argument', 'The Prolific launch ID must match your sign-in ID.');
  }
  return 'prolific';
}

function shuffledExercises(): Intervention[] {
  const order: Intervention[] = [...EXERCISES];
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}

export async function createOrResumeParticipantRun(
  db: Firestore, uid: string, pid: string, source: Source,
): Promise<Source> {
  const ref = db.collection('users').doc(uid);
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    if (snapshot.exists) {
      const participant = snapshot.data()?.['participant'] as Record<string, unknown> | undefined;
      if (!participant || participant['prolificPid'] !== pid ||
        (participant['source'] !== 'prolific' && participant['source'] !== 'preview')) {
        throw new HttpsError('failed-precondition',
          'This study account has conflicting participant details. Contact the study team.');
      }
      if (participant['source'] === 'preview' && source === 'prolific') {
        throw new HttpsError('failed-precondition',
          'This ID was already used for a preview. Contact the study team before a paid study.');
      }
      return participant['source'];
    }
    const protocol = buildProtocol(shuffledExercises(), 'randomized');
    tx.create(ref, {
      schemaVersion: 3,
      analysisSchemaVersion: ANALYSIS_SCHEMA_VERSION,
      analysisRunId: randomBytes(16).toString('hex'),
      protocol,
      participant: { source, prolificPid: pid },
      startedAt: FieldValue.serverTimestamp(),
      sessions: {},
      surveys: { postIntervention: {} },
      sessionAnalysis: {},
      updatedAt: FieldValue.serverTimestamp(),
    });
    return source;
  });
}

/** Persist the role so refreshed Firebase ID tokens retain participant access. */
export async function ensureParticipantAuthUser(auth: Auth, uid: string): Promise<void> {
  let user;
  try {
    user = await auth.getUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
    try {
      user = await auth.createUser({ uid });
    } catch (createError) {
      if ((createError as { code?: string }).code !== 'auth/uid-already-exists') {
        throw createError;
      }
      user = await auth.getUser(uid);
    }
  }
  if (user.disabled || user.email || user.customClaims?.['studyAdmin'] === true) {
    throw new HttpsError('failed-precondition',
      'This study account has conflicting authentication details. Contact the study team.');
  }
  if (user.customClaims?.['studyParticipant'] !== true) {
    await auth.setCustomUserClaims(uid, {
      ...user.customClaims,
      studyParticipant: true,
    });
  }
}

async function reserveLoginQuota(db: Firestore, ip: string, key: string): Promise<void> {
  const quota = db.collection('studyParticipantLoginLimits');
  const globalRef = quota.doc('global');
  const ipRef = quota.doc(`ip_${hmac(key, 'eudia-study-login-ip-v1', ip).slice(0, 32)}`);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const [global, ipSnapshot] = await Promise.all([tx.get(globalRef), tx.get(ipRef)]);
    const nextGlobal = nextRateCounter(global.data(), now, GLOBAL_LIMIT);
    const nextIp = nextRateCounter(ipSnapshot.data(), now, PER_IP_LIMIT);
    if (!nextGlobal || !nextIp) {
      throw new HttpsError('resource-exhausted', 'Too many sign-in attempts. Try again later.');
    }
    tx.set(globalRef, { ...nextGlobal, updatedAt: FieldValue.serverTimestamp() });
    tx.set(ipRef, { ...nextIp, updatedAt: FieldValue.serverTimestamp() });
  });
}

export const studyParticipantLogin = onCall({
  region: REGION,
  secrets: [PID_HMAC_KEY],
  maxInstances: 5,
}, async (request) => {
  const currentRole = classifyStudyAuth(request.auth?.uid, request.auth?.token);
  if (currentRole === 'admin' || currentRole === 'invalid_admin') {
    throw new HttpsError('permission-denied', 'Admin accounts use the admin preview.');
  }
  const key = PID_HMAC_KEY.value();
  const db = getFirestore();
  const ip = request.rawRequest.ip || request.rawRequest.socket.remoteAddress || 'unknown';
  await reserveLoginQuota(db, ip, key);
  const data = request.data && typeof request.data === 'object' && !Array.isArray(request.data)
    ? request.data as Record<string, unknown> : {};
  const prolificPid = canonicalProlificPid(data['prolificPid']);
  if (!prolificPid) {
    throw new HttpsError('invalid-argument', 'Enter a valid 24-character Prolific ID.');
  }
  const source = requestedSource(data, prolificPid);
  const uid = participantUidForPid(prolificPid, key);
  const savedSource = await createOrResumeParticipantRun(db, uid, prolificPid, source);
  const auth = getAuth();
  await ensureParticipantAuthUser(auth, uid);
  const token = await auth.createCustomToken(uid, { studyParticipant: true });
  return { token, prolificPid, source: savedSource };
});
