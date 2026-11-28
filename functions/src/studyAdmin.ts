import { createHmac } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { verifyAdminPassword } from './studyAdminPassword';
import { nextRateCounter } from './studyAdminRateLimit';

const REGION = 'us-central1';
const ADMIN_USERNAME = 'eudia-admin';
const ADMIN_UID = 'eudia-study-admin';
const ADMIN_PASSWORD_HASH = defineSecret('STUDY_ADMIN_PASSWORD_HASH');
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_IP_ATTEMPTS = 6;
const MAX_GLOBAL_ATTEMPTS = 60;

/** Count all attempts before checking credentials; never store a plaintext IP. */
async function reserveLoginAttempt(ip: string, secret: string): Promise<void> {
  const db = getFirestore();
  const ipKey = createHmac('sha256', secret).update(ip).digest('hex');
  const globalRef = db.collection('studyAdminLoginLimits').doc('global');
  const ipRef = db.collection('studyAdminLoginLimits').doc(`ip_${ipKey}`);
  await db.runTransaction(async (tx) => {
    const [globalSnap, ipSnap] = await Promise.all([tx.get(globalRef), tx.get(ipRef)]);
    const now = Date.now();
    const global = nextRateCounter(globalSnap.data(), now, MAX_GLOBAL_ATTEMPTS, RATE_WINDOW_MS);
    const perIp = nextRateCounter(ipSnap.data(), now, MAX_IP_ATTEMPTS, RATE_WINDOW_MS);
    if (!global || !perIp) {
      throw new HttpsError('resource-exhausted', 'Too many sign-in attempts. Try again later.');
    }
    tx.set(globalRef, {
      ...global,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(ipRef, {
      ...perIp,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/** Public callable: password is checked server-side, then exchanged for Firebase Auth. */
export const studyAdminLogin = onCall({
  region: REGION,
  secrets: [ADMIN_PASSWORD_HASH],
  memory: '256MiB',
  timeoutSeconds: 20,
  maxInstances: 2,
  concurrency: 10,
}, async (request): Promise<{ token: string }> => {
  const data = request.data && typeof request.data === 'object' && !Array.isArray(request.data)
    ? request.data as Record<string, unknown> : {};
  const username = data['username'];
  const password = data['password'];
  let storedHash: string;
  try {
    storedHash = ADMIN_PASSWORD_HASH.value().trim();
  } catch {
    throw new HttpsError('unavailable', 'Admin sign-in is not configured.');
  }
  const ip = request.rawRequest.ip || request.rawRequest.socket.remoteAddress || 'unknown';
  await reserveLoginAttempt(ip, storedHash);
  if (typeof username !== 'string' || typeof password !== 'string' ||
      username.length > 64 || password.length < 1 || password.length > 256) {
    throw new HttpsError('unauthenticated', 'Invalid admin credentials.');
  }
  let validPassword: boolean;
  try {
    validPassword = verifyAdminPassword(password, storedHash);
  } catch {
    throw new HttpsError('unavailable', 'Admin sign-in is not configured.');
  }
  if (username !== ADMIN_USERNAME || !validPassword) {
    throw new HttpsError('unauthenticated', 'Invalid admin credentials.');
  }
  try {
    return { token: await getAuth().createCustomToken(ADMIN_UID, { studyAdmin: true }) };
  } catch {
    throw new HttpsError('unavailable', 'Admin sign-in is temporarily unavailable.');
  }
});
