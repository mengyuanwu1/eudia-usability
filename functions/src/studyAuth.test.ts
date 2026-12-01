import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyStudyAuth, uidOrThrow } from './studyAuth';
import { CallableRequest } from 'firebase-functions/v2/https';

const now = 1_800_000_000;

function token(email: string, provider = 'password', extras: Record<string, unknown> = {}) {
  return { email, firebase: { sign_in_provider: provider }, auth_time: now, ...extras };
}

test('only password accounts with a valid study username alias can enter', () => {
  assert.equal(classifyStudyAuth('participant-1', token('alex_01@users.eudia.invalid'), now),
    'participant');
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

test('admin identity needs its fixed UID, reserved alias, claim, and recent password sign-in', () => {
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
