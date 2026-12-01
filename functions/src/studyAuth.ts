import { CallableRequest, HttpsError } from 'firebase-functions/v2/https';

export const STUDY_USERNAME_PATTERN = /^[a-z][a-z0-9_-]{2,29}$/;
export const STUDY_EMAIL_DOMAIN = 'users.eudia.invalid';
export const ADMIN_USERNAMES = [
  'eudia-millie', 'eudia-ryan', 'eudia-orson', 'eudia-grace', 'eudia-annie',
] as const;

const ADMIN_UID_BY_USERNAME = new Map<string, string>(
  ADMIN_USERNAMES.map((username) => [username, `study-admin-${username}`]),
);
const ADMIN_UIDS = new Set(ADMIN_UID_BY_USERNAME.values());
const LEGACY_ADMIN_UID = 'eudia-study-admin';

export type StudyAuthRole = 'admin' | 'participant' | 'missing' | 'invalid_admin' | 'invalid_user';

function studyUsername(email: unknown): string | undefined {
  if (typeof email !== 'string') return undefined;
  const suffix = `@${STUDY_EMAIL_DOMAIN}`;
  if (!email.endsWith(suffix)) return undefined;
  const username = email.slice(0, -suffix.length);
  return STUDY_USERNAME_PATTERN.test(username) ? username : undefined;
}

/** Classify only the signed Firebase ID-token claims passed by Cloud Functions. */
export function classifyStudyAuth(
  uid: unknown,
  token: Record<string, unknown> | undefined,
  nowSeconds = Date.now() / 1000,
): StudyAuthRole {
  if (typeof uid !== 'string' || !uid) return 'missing';
  const firebaseClaims = token?.['firebase'];
  const provider = firebaseClaims && typeof firebaseClaims === 'object' && !Array.isArray(firebaseClaims)
    ? (firebaseClaims as Record<string, unknown>)['sign_in_provider']
    : undefined;
  const username = studyUsername(token?.['email']);
  const reservedUsername = username?.startsWith('eudia-') === true;
  const reservedUid = uid === LEGACY_ADMIN_UID || ADMIN_UIDS.has(uid);
  const claimedAdmin = token?.['studyAdmin'] === true;

  if (reservedUid || reservedUsername || claimedAdmin) {
    if (provider !== 'password' || !username ||
      ADMIN_UID_BY_USERNAME.get(username) !== uid || !claimedAdmin) {
      return 'invalid_admin';
    }
    const authTime = token?.['auth_time'];
    const ageSeconds = nowSeconds - (typeof authTime === 'number' ? authTime : Number.NaN);
    return Number.isFinite(ageSeconds) && ageSeconds >= -60 && ageSeconds < 8 * 60 * 60
      ? 'admin' : 'invalid_admin';
  }

  return provider === 'password' && username ? 'participant' : 'invalid_user';
}

export function isStudyAdmin(request: CallableRequest<unknown>): boolean {
  return classifyStudyAuth(request.auth?.uid, request.auth?.token) === 'admin';
}

export function uidOrThrow(request: CallableRequest<unknown>): string {
  const uid = request.auth?.uid;
  const role = classifyStudyAuth(uid, request.auth?.token);
  if (role === 'missing') throw new HttpsError('unauthenticated', 'Sign in to continue.');
  if (role === 'invalid_admin') {
    throw new HttpsError('unauthenticated', 'Admin session expired or invalid. Sign in again.');
  }
  if (role === 'invalid_user') {
    throw new HttpsError('permission-denied', 'Use the study sign-in to continue.');
  }
  return uid as string;
}
