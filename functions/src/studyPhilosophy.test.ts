import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_PHILOSOPHY_TURNS, parsePhilosophyMessages,
  legacyPhilosophyRequest, parseExperience, parsePerspective, philosophyPrompt, validatePhilosophyResponse,
  validateCompletedPhilosophySession, validatePhilosophyTurnRequest,
} from './studyPhilosophy';
import { guidedPhilosophyReply, matchExperience, philosophyStances } from './philosophyExperience';
import { PHILOSOPHERS, findPhilosopher } from './studyPhilosopherCatalog';

function conversation(turns: number) {
  const messages: { role: 'assistant' | 'user'; content: string }[] = [
    { role: 'assistant', content: 'What matters to you here?' },
  ];
  for (let i = 0; i < turns; i += 1) {
    messages.push({ role: 'user', content: `Participant reply ${i + 1}` });
    messages.push({ role: 'assistant', content: `Eudia reply ${i + 1}` });
  }
  return messages;
}

test('a completed conversation can continue beyond three turns, through the twelfth', () => {
  for (const turns of [3, 4, MAX_PHILOSOPHY_TURNS]) {
    assert.doesNotThrow(() => validateCompletedPhilosophySession(conversation(turns)));
  }
  assert.throws(() => validateCompletedPhilosophySession(conversation(2)));
  assert.throws(() => validateCompletedPhilosophySession(conversation(MAX_PHILOSOPHY_TURNS + 1)));
});

test('the API accepts the twelfth participant reply and stops after the twelfth Eudia reply', () => {
  const beforeReply = [...conversation(MAX_PHILOSOPHY_TURNS - 1),
    { role: 'user', content: 'One more thought' }];
  assert.doesNotThrow(() => validatePhilosophyTurnRequest(parsePhilosophyMessages(beforeReply)));
  assert.throws(() => validatePhilosophyTurnRequest(parsePhilosophyMessages(conversation(MAX_PHILOSOPHY_TURNS))));
});

test('the transcript cannot skip, repeat, or finish on a participant message', () => {
  assert.throws(() => parsePhilosophyMessages([
    { role: 'user', content: 'A reply without an opener' },
  ]));
  assert.throws(() => parsePhilosophyMessages([
    { role: 'assistant', content: 'First' },
    { role: 'assistant', content: 'Second' },
  ]));
  assert.throws(() => validateCompletedPhilosophySession([
    ...conversation(3), { role: 'user', content: 'Unanswered' },
  ]));
});

const experience = {
  aspiration: 'Build community', expectedFeeling: 'connected',
  episode: 'I hosted a dinner for my friends.', actualFeeling: 'connected',
};

test('only an old profile-shaped request can use the pre-episode matching and chat path', () => {
  const profile = { bestPossibleSelf: { writeup: 'Teach others' } };
  const turn = { profile, philosopher: 'aristotle', messages: conversation(3).slice(0, -1) };
  assert.equal(legacyPhilosophyRequest({ profile }), true);
  assert.equal(legacyPhilosophyRequest(turn), true);
  for (const partial of [{}, { profile: {} }, { experience }, { ...turn, experience: null },
    { ...turn, stance: 'unsure' }, { ...turn, recommendationReason: 'Chosen' }]) {
    assert.equal(legacyPhilosophyRequest(partial), false);
  }
});

test('open legacy tabs can finish without inventing new data, but incomplete new sessions fail', () => {
  const person = PHILOSOPHERS[2];
  const old = { philosopher: person.id, philosopherName: person.name, education: person.education,
    recommendation: PHILOSOPHERS[0].id, recommendationOptions: PHILOSOPHERS.slice(0, 4).map(p => p.id),
    recommendationReason: 'One reason', messages: conversation(5) };
  assert.doesNotThrow(() => validatePhilosophyResponse(old));
  for (const invalid of [{ messages: conversation(2) }, { experience: null }, { guided: false },
    { stance: 'keep' }, { philosopherName: 'Someone else' }, { experience }]) {
    assert.throws(() => validatePhilosophyResponse({ ...old, ...invalid }), { code: 'invalid-argument' });
  }
});

test('fallback pairs the two feeling descriptions without cutting a short sentence or doubling punctuation', () => {
  const pair = { ...experience, expectedFeeling: 'I hoped to belong.',
    actualFeeling: 'I felt like an outsider, busy cleaning the kitchen.' };
  for (const { reason } of matchExperience(pair).options) {
    assert.ok(reason.includes('I hoped to belong”'));
    assert.ok(reason.includes('I felt like an outsider, busy cleaning the kitchen”'));
    assert.ok(!reason.includes('.”'));
  }
  const long = { ...experience, expectedFeeling: 'x'.repeat(180), actualFeeling: 'y'.repeat(180) };
  for (let i = 0; i < PHILOSOPHERS.length; i += 4) {
    const options = PHILOSOPHERS.slice(i, i + 4).map(p => ({ id: p.id }));
    assert.ok(matchExperience(long, { options }).options.every(item => item.reason.length <= 240));
  }
});

test('the episode may fit the expectation, be unclear or contain mixed feelings', () => {
  for (const actualFeeling of ['connected', 'unsure', 'nervous and proud']) {
    assert.equal(parseExperience({ ...experience, actualFeeling }).actualFeeling, actualFeeling);
  }
  for (const invalid of [{ episode: ' ' }, { aspiration: 2 }, { expectedFeeling: '' },
    { actualFeeling: 'x'.repeat(181) }, { extra: 'private' }]) {
    assert.throws(() => parseExperience({ ...experience, ...invalid }), { code: 'invalid-argument' });
  }
});

test('invalid model options fall back to four distinct lenses for this particular episode', () => {
  const first = matchExperience(experience, { options: [{ id: 'unknown' }] });
  const second = matchExperience({ ...experience, aspiration: 'Study new skills',
    episode: 'I tried a research experiment at school.', actualFeeling: 'curious' });
  assert.equal(new Set(first.options.map(item => item.id)).size, 4);
  assert.deepEqual(first, matchExperience(experience));
  assert.notDeepEqual(first.options.map(item => item.id), second.options.map(item => item.id));
  assert.equal(new Set(first.options.map(item => item.reason)).size, 4);
  assert.ok(first.options.every(item => item.reason.length <= 240 && item.reason.includes(experience.actualFeeling)));
});

test('a non-default choice carries its own rationale into the second turn and final response', () => {
  const result = matchExperience(experience);
  const choice = result.options[2];
  const person = findPhilosopher(choice.id)!;
  const answers = ['I care about my friends.', 'I enjoyed helping.', 'I would keep this.'];
  const replies = [0, 1, 2, 3].map(index =>
    guidedPhilosophyReply(person, experience, answers.slice(0, index), choice.reason));
  assert.ok(replies[1].includes(choice.reason));
  assert.ok(!replies[1].includes(result.reason));
  assert.ok(replies.slice(0, 3).every(reply => reply.includes('?')));
  assert.ok(replies[3].includes(answers[2]));
  assert.ok(!replies[3].includes('?'));
  const response = { experience, messages: conversation(3), recommendation: result.id,
    recommendationOptions: result.options.map(item => item.id), philosopher: person.id, recommendationReason: choice.reason };
  assert.doesNotThrow(() => validatePhilosophyResponse(response));
  assert.equal(parsePerspective(response, 3).stance, undefined);
  for (const stance of Object.keys(philosophyStances)) {
    assert.doesNotThrow(() => validatePhilosophyResponse({ ...response, stance }));
    assert.throws(() => parsePerspective({ ...response, stance }, 2));
  }
  for (const invalid of [{ stance: 'forced' }, { stance: 'constructor' }, { recommendationReason: '' },
    { recommendationOptions: [] }, { messages: conversation(4) }, { messages: conversation(2) }]) {
    assert.throws(() => validatePhilosophyResponse({ ...response, ...invalid }), { code: 'invalid-argument' });
  }
});

test('every lens has distinct guided prompts and ends with a synthesis rather than another question', () => {
  const alternatives = PHILOSOPHERS.map(person => {
    assert.match(philosophyPrompt(person, 0), /concrete observation/);
    assert.match(philosophyPrompt(person, 1), /different, tentative interpretation/);
    assert.match(philosophyPrompt(person, 2), /keep or reconsider/);
    assert.match(philosophyPrompt(person, 3), /No question/);
    return guidedPhilosophyReply(person, experience, ['uncertain'], 'One interpretation.');
  });
  assert.equal(new Set(alternatives).size, PHILOSOPHERS.length);
  assert.ok(alternatives.every(answer => answer.endsWith('?')));
});
