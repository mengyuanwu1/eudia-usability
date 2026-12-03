import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyStudyAuth, isEditableEudiaTestRun, uidOrThrow } from './studyAuth';
import { CallableRequest } from 'firebase-functions/v2/https';

const now = 1_800_000_000;

function token(email: string, provider = 'password', extras: Record<string, unknown> = {}) {
  return { email, firebase: { sign_in_provider: provider }, auth_time: now, ...extras };
}

test('participants need a claimed custom token with a derived UID', () => {
  const uid = `study-participant-${'a'.repeat(64)}`;
  const participantToken = {
    firebase: { sign_in_provider: 'custom' },
    studyParticipant: true,
    auth_time: now,
  };
  assert.equal(classifyStudyAuth(uid, participantToken, now), 'participant');
  assert.equal(classifyStudyAuth(uid, { ...participantToken, studyParticipant: false }, now),
    'invalid_user');
  assert.equal(classifyStudyAuth('participant-1', participantToken, now), 'invalid_user');
  assert.equal(classifyStudyAuth(uid, {
    ...participantToken, firebase: { sign_in_provider: 'password' },
  }, now), 'invalid_user');
  assert.equal(classifyStudyAuth(uid, {
    ...participantToken, email: 'alex_01@users.eudia.invalid',
  }, now), 'invalid_user');
  assert.equal(classifyStudyAuth('participant-1', token('alex_01@users.eudia.invalid'), now),
    'invalid_user');
  assert.equal(classifyStudyAuth('participant-1', token('alex_01@users.eudia.invalid', 'anonymous'), now),
    'invalid_user');
  assert.equal(classifyStudyAuth('participant-1', token('alex@example.com'), now),
    'invalid_user');
  assert.equal(classifyStudyAuth('participant-1', token('Alex@users.eudia.invalid'), now),
    'invalid_user');
  assert.equal(classifyStudyAuth('participant-1', token('a@users.eudia.invalid'), now),
    'invalid_user');
  assert.equal(classifyStudyAuth(undefined, undefined, now), 'missing');
});

test('admin identity needs its fixed UID, claim, and recent sign-in', () => {
  const uid = 'study-admin-eudia-millie';
  const email = 'eudia-millie@users.eudia.invalid';
  const valid = token(email, 'password', { studyAdmin: true });
  assert.equal(classifyStudyAuth(uid, valid, now), 'admin');
  assert.equal(classifyStudyAuth(uid, token(email), now), 'invalid_admin');
  assert.equal(classifyStudyAuth('participant-1', valid, now), 'invalid_admin');
  assert.equal(classifyStudyAuth(uid, token('eudia-ryan@users.eudia.invalid', 'password',
    { studyAdmin: true }), now), 'invalid_admin');
  assert.equal(classifyStudyAuth(uid, token(email, 'custom', { studyAdmin: true }), now),
    'invalid_admin');
  assert.equal(classifyStudyAuth(uid, token(email, 'custom', {
    studyAdmin: true, studyAdminUsername: 'eudia-millie',
  }), now), 'admin');
  assert.equal(classifyStudyAuth(uid, {
    firebase: { sign_in_provider: 'custom' },
    studyAdmin: true, studyAdminUsername: 'eudia-millie',
    auth_time: now,
  }, now), 'admin');
  assert.equal(classifyStudyAuth(uid, token('wrong@example.com', 'custom', {
    studyAdmin: true, studyAdminUsername: 'eudia-millie',
  }), now), 'invalid_admin');
  assert.equal(classifyStudyAuth(uid, token(email, 'custom', {
    studyAdmin: true, studyAdminUsername: 'eudia-ryan',
  }), now), 'invalid_admin');
  assert.equal(classifyStudyAuth(uid, token(email, 'custom', {
    studyAdmin: true, studyAdminUsername: 'eudia-millie', studyParticipant: true,
  }), now), 'invalid_admin');
  assert.equal(classifyStudyAuth(uid, { ...valid, auth_time: now - 8 * 60 * 60 }, now),
    'invalid_admin');
  assert.equal(classifyStudyAuth('eudia-study-admin',
    token('eudia-admin@users.eudia.invalid', 'custom', { studyAdmin: true }), now),
  'invalid_admin');
});

test('a reserved admin alias cannot be used as a participant', () => {
  const email = 'eudia-annie@users.eudia.invalid';
  assert.equal(classifyStudyAuth('attacker-uid', token(email), now), 'invalid_admin');
  assert.equal(classifyStudyAuth('attacker-uid',
    token('eudia-other@users.eudia.invalid'), now), 'invalid_admin');
  const request = { auth: {
    uid: 'attacker-uid',
    token: token(email),
  } } as unknown as CallableRequest<unknown>;
  assert.throws(() => uidOrThrow(request), (error: unknown) =>
    typeof error === 'object' && error !== null &&
    'code' in error && error.code === 'unauthenticated');
});

test('only the signed synthetic preview account can edit exercises freely', () => {
  const authTime = Math.floor(Date.now() / 1000);
  const request = (uid: string, username: string, studyAdmin = true) => ({ auth: {
    uid,
    token: { firebase: { sign_in_provider: 'custom' }, auth_time: authTime,
      studyAdmin, studyAdminUsername: username },
  } }) as unknown as CallableRequest<unknown>;
  const testAdmin = request('study-admin-eudia-test', 'eudia-test');
  const preview = { participant: { source: 'preview' } };
  assert.equal(isEditableEudiaTestRun(testAdmin, preview), true);
  assert.equal(isEditableEudiaTestRun(testAdmin, { participant: { source: 'prolific' } }), false);
  assert.equal(isEditableEudiaTestRun(testAdmin, {
    ...preview, launchContext: { source: 'prolific' },
  }), false);
  assert.equal(isEditableEudiaTestRun(request('study-admin-eudia-millie', 'eudia-millie'), preview), false);
  assert.equal(isEditableEudiaTestRun(request('study-admin-eudia-test', 'eudia-test', false), preview), false);
  assert.equal(isEditableEudiaTestRun(request('study-admin-eudia-test', 'eudia-millie'), preview), false);
});
