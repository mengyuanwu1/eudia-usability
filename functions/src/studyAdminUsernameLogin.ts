import { createHash } from 'node:crypto';
import { getAuth, UserRecord } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminUidForUsername, STUDY_EMAIL_DOMAIN } from './studyAuth';

const REGION = 'us-central1';
const WINDOW_MS = 15 * 60 * 1000;
const PER_IP_LIMIT = 15;
const GLOBAL_LIMIT = 300;

type Counter = { windowStart: number; count: number };

export function canonicalAdminUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const username = value.trim().toLowerCase();
  return adminUidForUsername(username) ? username : null;
}

export function adminAccountReady(
  username: string,
  account: Pick<UserRecord, 'disabled' | 'email' | 'customClaims'>,
): boolean {
  return !account.disabled && account.email === `${username}@${STUDY_EMAIL_DOMAIN}` &&
    account.customClaims?.['studyAdmin'] === true &&
    account.customClaims?.['studyAdminUsername'] === username;
}

export function nextAdminLoginCounter(
  value: unknown, now: number, limit: number,
): Counter | null {
  const raw = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const windowStart = raw['windowStart'];
  const count = raw['count'];
  if (typeof windowStart !== 'number' || !Number.isFinite(windowStart) ||
    typeof count !== 'number' || !Number.isInteger(count) || count < 0 ||
    now < windowStart || now - windowStart >= WINDOW_MS) {
    return { windowStart: now, count: 1 };
  }
  return count >= limit ? null : { windowStart, count: count + 1 };
}

async function reserveLoginAttempt(ip: string): Promise<void> {
  // Store a hash rather than the request IP in operational Firestore counters.
  const ipKey = createHash('sha256').update('eudia-admin-login-v2\0')
    .update(ip).digest('hex').slice(0, 32);
  const quota = getFirestore().collection('studyAdminLoginLimits');
  const globalRef = quota.doc('global_username_v1');
  const ipRef = quota.doc(`username_ip_${ipKey}`);
  const now = Date.now();
  await getFirestore().runTransaction(async (tx) => {
    const [global, individual] = await Promise.all([
      tx.get(globalRef), tx.get(ipRef),
    ]);
    const nextGlobal = nextAdminLoginCounter(global.data(), now, GLOBAL_LIMIT);
    const nextIp = nextAdminLoginCounter(individual.data(), now, PER_IP_LIMIT);
    if (!nextGlobal || !nextIp) {
      throw new HttpsError('resource-exhausted', 'Too many admin sign-ins. Try again later.');
    }
    tx.set(globalRef, { ...nextGlobal, updatedAt: FieldValue.serverTimestamp() });
    tx.set(ipRef, { ...nextIp, updatedAt: FieldValue.serverTimestamp() });
  });
}

export const studyAdminUsernameLogin = onCall({
  region: REGION,
  maxInstances: 5,
}, async (request) => {
  const ip = request.rawRequest.ip || request.rawRequest.socket.remoteAddress || 'unknown';
  await reserveLoginAttempt(ip);
  const data = request.data && typeof request.data === 'object' && !Array.isArray(request.data)
    ? request.data as Record<string, unknown> : {};
  const username = canonicalAdminUsername(data['username']);
  if (!username) throw new HttpsError('invalid-argument', 'Choose a listed admin username.');
  const uid = adminUidForUsername(username)!;
  const account = await getAuth().getUser(uid);
  if (!adminAccountReady(username, account)) {
    throw new HttpsError('failed-precondition', 'Admin account configuration is invalid.');
  }
  const token = await getAuth().createCustomToken(uid, {
    studyAdmin: true,
    studyAdminUsername: username,
  });
  return { token, username };
});
