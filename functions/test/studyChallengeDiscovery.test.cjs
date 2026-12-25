const assert = require('node:assert/strict');
const test = require('node:test');
const admin = require('firebase-admin');
const OpenAI = require('openai');
const { studyChallengeDiscoveryTurn } = require('../lib/studyAi.js');

const app = admin.initializeApp({ projectId: 'demo-challenge-discovery' });
test.after(() => app.delete());
const auth = {
  uid: 'study-participant-' + 'b'.repeat(64),
  token: { firebase: { sign_in_provider: 'custom' }, studyParticipant: true },
};
const discovery = {
  gap: 'Write more stories.', gapSource: 'confirmed', domain: 'Work & Learning',
  barrier: 'Late meetings.', feeling: 'My private answer.',
};
const question = 'What does writing stories mean to you?';

const opening = {
  focus: 'What would you like to focus on today?',
  barrier: 'What got in the way last time?',
  skipped: 'What comes up when you imagine taking this step?',
};

function mockDiscovery(t, answer = { question }) {
  const db = admin.firestore();
  const doc = { onboardingSavedAt: '2026-12-01T00:00:00Z', sessions: {},
    onboarding: { bestPossibleSelf: { writeup: 'Private onboarding answer.' } } };
  t.mock.method(Object.getPrototypeOf(db.doc('users/test')), 'get',
    async () => ({ exists: true, data: () => doc }));
  const quota = t.mock.method(db, 'runTransaction', fn => fn({
    get: async () => ({ data: () => undefined }), set() {},
  }));
  const originalKey = process.env.OPENAI_KEY;
  process.env.OPENAI_KEY = 'unit-test-only';
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_KEY;
    else process.env.OPENAI_KEY = originalKey;
  });
  const create = t.mock.method(OpenAI.Chat.Completions.prototype, 'create',
    async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  return { doc, quota, create };
}

test('opening questions use the same model request with or without participant details', async t => {
  const { create, doc } = mockDiscovery(t, opening);
  const extra = 'Private extra input.';
  for (const data of [{ stage: 'opening' }, { stage: 'opening', discovery, extra }]) {
    assert.deepEqual(await studyChallengeDiscoveryTurn.run({ auth, data }), opening);
  }
  assert.equal(create.mock.callCount(), 2);
  const [bare, withDetails] = create.mock.calls.map(call => call.arguments[0]);
  assert.deepEqual(withDetails, bare);
  const payload = JSON.stringify(withDetails);
  for (const value of [auth.uid, doc.onboarding.bestPossibleSelf.writeup, extra, discovery.gap,
    discovery.domain, discovery.barrier, discovery.feeling]) {
    assert.ok(!payload.includes(value), 'opening request included private information');
  }
});

test('legacy discovery sends only gap and barrier and returns one question', async t => {
  const { create } = mockDiscovery(t);
  for (const input of [discovery, { gap: 'Take a short walk.', gapSource: 'own' }]) {
    const reply = await studyChallengeDiscoveryTurn.run({ auth, data: { discovery: input } });
    assert.deepEqual(reply, { question });
    const { messages } = create.mock.calls.at(-1).arguments[0];
    assert.deepEqual(messages.map(m => m.role), ['system', 'user']);
    assert.deepEqual(JSON.parse(messages[1].content), { gap: input.gap, barrier: input.barrier ?? '' });
    assert.ok(!JSON.stringify(messages).includes(discovery.feeling));
  }
});

test('unknown stages and ineligible requests never spend quota or reach the model', async t => {
  const { create, doc, quota } = mockDiscovery(t, opening);
  const data = { stage: 'opening' };
  await assert.rejects(studyChallengeDiscoveryTurn.run({ data }), { code: 'unauthenticated' });
  await assert.rejects(studyChallengeDiscoveryTurn.run({ auth, data: { stage: 'other', discovery } }),
    { code: 'invalid-argument' });
  doc.sessions.challenge_active = { completedAt: '2026-12-02T00:00:00Z' };
  await assert.rejects(studyChallengeDiscoveryTurn.run({ auth, data }), { code: 'failed-precondition' });
  assert.equal(quota.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});

test('a two-question opening is retried once with no private text or previous response', async t => {
  const { create, quota } = mockDiscovery(t, opening);
  t.mock.method(require('firebase-functions/logger'), 'warn', () => {});
  const malformed = { ...opening, barrier: 'Can you remember a time? What got in the way?' };
  create.mock.mockImplementationOnce(async () => ({ choices: [{ message: { content: JSON.stringify(malformed) } }] }));
  assert.deepEqual(await studyChallengeDiscoveryTurn.run({ auth, data: { stage: 'opening', discovery } }), opening);
  assert.equal(create.mock.callCount(), 2);
  assert.equal(quota.mock.callCount(), 1);
  const repair = JSON.stringify(create.mock.calls[1].arguments[0]);
  for (const text of [discovery.gap, discovery.barrier, discovery.feeling, malformed.barrier]) {
    assert.ok(!repair.includes(text));
  }
});

test('both modes reject malformed model replies without substituting generic questions', async t => {
  const { create } = mockDiscovery(t);
  t.mock.method(require('firebase-functions/logger'), 'error', () => {});
  t.mock.method(require('firebase-functions/logger'), 'warn', () => {});
  const twice = 'What happened? How did you feel?';
  const invalid = [undefined, 42, '  ', 'Tell me more.', twice];
  const reject = async (data, content) => {
    create.mock.mockImplementation(async () => ({ choices: [{ message: { content } }] }));
    await assert.rejects(studyChallengeDiscoveryTurn.run({ auth, data }));
  };
  await reject({ stage: 'opening' }, 'invalid JSON');
  for (const value of invalid) {
    await reject({ discovery }, JSON.stringify({ question: value }));
    for (const field of Object.keys(opening)) {
      await reject({ stage: 'opening' }, JSON.stringify({ ...opening, [field]: value }));
    }
  }
  assert.equal(create.mock.callCount(), 2 + invalid.length * 7);
});
