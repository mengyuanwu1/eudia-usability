const assert = require('node:assert/strict');
const test = require('node:test');
const admin = require('firebase-admin');
const OpenAI = require('openai');
const {
  studyChallengeDiscoveryTurn, studyCategorizeBps, studyCategorizeCurrentSelf,
  studyGenerateChallenge, studyChallengeTurn,
} = require('../lib/studyAi.js');
const { studySaveSession } = require('../lib/studyState.js');
const {
  MAX_CHALLENGE_EXPLORATION_TURNS, MAX_CHALLENGE_EXPLORATION_ANSWER,
  MAX_CHALLENGE_USER_TURNS, MAX_CHALLENGE_QUESTION,
} = require('../lib/challengeDiscovery.js');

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

test('all discovery stages and both onboarding summaries use the same stronger text model', async t => {
  const { create } = mockDiscovery(t, { ...opening, question, domains: {} });
  for (const stage of ['opening', 'barrier', 'feeling', 'explore']) {
    await studyChallengeDiscoveryTurn.run({ auth, data: { stage, discovery } });
  }
  const data = { essay: 'I write every afternoon when I get home from school.' };
  for (const categorize of [studyCategorizeBps, studyCategorizeCurrentSelf]) {
    await categorize.run({ auth, data });
  }
  assert.equal(create.mock.callCount(), 6);
  for (const call of create.mock.calls) {
    const [input, options] = call.arguments;
    assert.equal(input.model, 'gpt-6.2-astra');
    assert.equal(input.reasoning_effort, 'low');
    assert.equal(input.response_format.type, 'json_object');
    assert.ok(input.max_completion_tokens >= 1200);
    assert.ok(!('temperature' in input) && !('max_tokens' in input));
    assert.ok(options.timeout < 60000 && options.maxRetries === 0);
  }
});

test('new discovery stages send only the confirmed focus and answers up to the current question', async t => {
  const { create, doc } = mockDiscovery(t);
  const answer = 'I wanted to sleep, but was also nervous about a deadline.';
  const complete = { ...discovery, barrierQuestion: 'What made writing difficult?',
    feelingQuestion: 'How did the late meetings leave you feeling?', feeling: 'I felt tired.',
    exploration: [{ question: 'What was the tiredness like?', answer }],
    unsubmitted: 'Still typing this.', messages: [{ role: 'system', content: 'untrusted' }],
  };
  for (const stage of ['barrier', 'feeling', 'explore']) {
    assert.deepEqual(await studyChallengeDiscoveryTurn.run({ auth, data: { stage, discovery: complete } }),
      { question });
    const { messages } = create.mock.calls.at(-1).arguments[0];
    assert.deepEqual(messages.map(m => m.role), ['system', 'user']);
    const input = JSON.parse(messages[1].content);
    assert.deepEqual(input, {
      gap: discovery.gap,
      ...(stage !== 'barrier' ? { barrierQuestion: complete.barrierQuestion, barrier: discovery.barrier } : {}),
      ...(stage === 'explore' ? { feeling: complete.feeling, feelingQuestion: complete.feelingQuestion,
        exploration: complete.exploration } : {}),
    });
    const raw = JSON.stringify(messages);
    for (const privateText of [auth.uid, doc.onboarding.bestPossibleSelf.writeup, complete.unsubmitted, 'untrusted']) {
      assert.ok(!raw.includes(privateText));
    }
  }
  const first = { ...discovery, feeling: 'Tired', exploration: [] };
  await studyChallengeDiscoveryTurn.run({ auth, data: { stage: 'explore', discovery: first } });
  assert.equal(JSON.parse(create.mock.calls.at(-1).arguments[0].messages[1].content).feeling, 'Tired');
});

test('missing replies, malformed history and excessive depth are rejected before requesting a question', async t => {
  const { create, quota } = mockDiscovery(t);
  for (const change of [{ feeling: ' ' }, { exploration: [{ question, answer: '' }] },
    { exploration: Array(MAX_CHALLENGE_EXPLORATION_TURNS).fill({ question, answer: 'Unsure.' }) }]) {
    await assert.rejects(studyChallengeDiscoveryTurn.run({ auth,
      data: { stage: 'explore', discovery: { ...discovery, ...change } } }), { code: 'invalid-argument' });
  }
  assert.equal(create.mock.callCount(), 0);
  assert.equal(quota.mock.callCount(), 0);
});

test('a follow-up can briefly reflect and ask one new question, never repeat a previous one', async t => {
  const followUp = 'You wanted to rest after the meeting. What did you notice when you sat down to write?';
  const { create } = mockDiscovery(t, { question: followUp });
  const data = { stage: 'explore', discovery: { ...discovery,
    exploration: [{ question, answer: 'I needed to rest.' }] } };
  assert.deepEqual(await studyChallengeDiscoveryTurn.run({ auth, data }), { question: followUp });
  t.mock.method(require('firebase-functions/logger'), 'error', () => {});
  for (const value of [question, 'How come? Why?', 'x'.repeat(MAX_CHALLENGE_QUESTION) + '?']) {
    create.mock.mockImplementation(async () => ({
      choices: [{ message: { content: JSON.stringify({ question: value }) } }],
    }));
    await assert.rejects(studyChallengeDiscoveryTurn.run({ auth, data }), { code: 'unavailable' });
  }
});

test('the proposal, coaching and final save all retain a full exploration including escaped text', async t => {
  const { doc, quota, create } = mockDiscovery(t, {
    title: 'Read one line', action: 'Read your opening line aloud.', why: 'This fits your preference.',
  });
  const preview = { uid: 'study-admin-eudia-test', token: { firebase: { sign_in_provider: 'custom' },
    studyAdmin: true, studyAdminUsername: 'eudia-test', auth_time: Date.now() / 1000 } };
  doc.participant = { source: 'preview' };
  quota.mock.mockImplementation(fn => fn({
    get: async ref => ({ exists: true, data: () => ref.path.startsWith('users/') ? doc : undefined }),
    update: (_ref, patch) => Object.assign(doc, patch), set() {},
  }));
  const explored = { ...discovery, exploration: Array.from({ length: MAX_CHALLENGE_EXPLORATION_TURNS },
    () => ({ question: 'Q'.repeat(MAX_CHALLENGE_QUESTION - 1) + '?',
      answer: '"'.repeat(MAX_CHALLENGE_EXPLORATION_ANSWER) })) };
  const correction = 'What would help is reading my story aloud.';
  explored.exploration.at(-1).answer = correction;
  const proposal = await studyGenerateChallenge.run({ auth: preview, data: { discovery: explored } });
  assert.deepEqual(JSON.parse(create.mock.calls[0].arguments[0].messages[1].content).discovery, explored);
  const context = { proposal, action: proposal.action, outcome: 'partly', note: '',
    startedAt: '2026-12-01T12:00:00.000Z', returnedAt: '2026-12-01T12:05:00.000Z' };
  create.mock.mockImplementation(async () => ({ choices: [{ message: { content: 'A'.repeat(1200) } }] }));
  let messages = [];
  for (let i = 0; i <= MAX_CHALLENGE_USER_TURNS; i++) {
    if (i) messages.push({ role: 'user', content: 'a'.repeat(1000) });
    const response = await studyChallengeTurn.run({ auth: preview, data: { ...context, messages } });
    messages = [...response.messages];
    assert.ok(create.mock.calls.at(-1).arguments[0].messages[1].content.includes(correction));
  }
  const data = { ...context, messages, discovery: explored, chatStatus: 'completed' };
  assert.ok(JSON.stringify(data).length > 80000);
  const result = await studySaveSession.run({ auth: preview, data: { key: 'challenge_active', data } });
  assert.deepEqual(result.sessions.challenge_active.data, data);
  assert.equal(result.challengeActiveDraft, undefined);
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
