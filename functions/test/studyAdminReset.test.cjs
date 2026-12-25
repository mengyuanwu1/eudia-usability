const assert = require('node:assert/strict');
const test = require('node:test');
const admin = require('firebase-admin');
const { ADMIN_USERNAMES } = require('../lib/studyAuth.js');
const { studyResetTestSession } = require('../lib/studyState.js');

const app = admin.initializeApp({ projectId: 'demo-admin-reset' });
test.after(() => app.delete());

const key = 'challenge_baseline';
const participant = {
  uid: 'study-participant-' + 'a'.repeat(64),
  token: { firebase: { sign_in_provider: 'custom' }, studyParticipant: true },
};
function adminAuth(username) {
  return { uid: 'study-admin-' + username, token: { firebase: { sign_in_provider: 'custom' },
    studyAdmin: true, studyAdminUsername: username, auth_time: Date.now() / 1000 } };
}

test('each admin can reset only their own preview version and its survey', async t => {
  const completedAt = '2026-12-01T00:00:00Z';
  const doc = { participant: { source: 'preview' },
    sessions: { [key]: { completedAt }, challenge_active: { completedAt } },
    surveys: { postIntervention: { [key]: { answers: {}, submittedAt: completedAt } } } };
  const update = t.mock.fn();
  const get = t.mock.fn(async () => ({ exists: true, data: () => doc }));
  t.mock.method(admin.firestore(), 'runTransaction', fn => fn({ get, update }));

  for (const username of ADMIN_USERNAMES) {
    const auth = adminAuth(username);
    const state = await studyResetTestSession.run({ auth, data: { key, uid: participant.uid } });
    assert.equal(get.mock.calls.at(-1).arguments[0].path, 'users/' + auth.uid);
    const [ref, patch] = update.mock.calls.at(-1).arguments;
    assert.equal(ref.path, 'users/' + auth.uid);
    assert.equal(patch['sessions.' + key], admin.firestore.FieldValue.delete());
    assert.equal(patch['surveys.postIntervention.' + key], admin.firestore.FieldValue.delete());
    assert.equal(state.sessions[key], undefined);
    assert.equal(state.surveys.postIntervention[key], undefined);
    assert.equal(state.sessions.challenge_active.completedAt, completedAt);
  }
  assert.equal(update.mock.callCount(), ADMIN_USERNAMES.length);
});

test('participants and admins on non-preview runs cannot reset a version', async t => {
  const doc = { participant: { source: 'preview' } };
  const get = async () => ({ exists: true, data: () => doc });
  const update = t.mock.fn();
  t.mock.method(admin.firestore(), 'runTransaction', fn => fn({ get, update }));
  const reset = auth => studyResetTestSession.run({ auth, data: { key } });
  await assert.rejects(reset(participant), { code: 'permission-denied' });
  doc.participant.source = 'prolific';
  await assert.rejects(reset(adminAuth('eudia-grace')), { code: 'permission-denied' });
  assert.equal(update.mock.callCount(), 0);
});
