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
    assert.deepEqual(parseExperience({ ...experience, actualFeeling }), { ...experience, actualFeeling });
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

const focus = {
  kind: 'aspiration_experience' as const,
  aspiration: 'Build a neighborhood bookshop.',
  episode: 'I listen to my family and mentor a friend.',
};

test('a confirmed pair requires two bounded accounts without any inferred or extra fields', () => {
  assert.deepEqual(parseExperience(focus), focus);
  const longest = { ...focus, aspiration: 'a'.repeat(600), episode: 'b'.repeat(900) };
  assert.deepEqual(parseExperience(longest), longest);
  for (const invalid of [{ kind: undefined }, { kind: 'unknown' }, { aspiration: ' ' }, { episode: [] },
    { episode: '' }, { aspiration: 'a'.repeat(601) }, { episode: 'b'.repeat(901) }, { actualFeeling: 'sad' },
    { expectedFeeling: 'proud', actualFeeling: 'confident' }, { essay: 'extra' }]) {
    assert.throws(() => parseExperience({ ...focus, ...invalid }), { code: 'invalid-argument' });
  }
});

test('the same aspiration elicits different lenses and explanations when lived experience changes', () => {
  const a = matchExperience(focus);
  const research = { ...focus, episode: 'I study and learn through research at school.' };
  const b = matchExperience(research);
  assert.equal(a.id, 'confucius');
  assert.equal(b.id, 'john_dewey');
  assert.notDeepEqual(a.options.map(p => p.id), b.options.map(p => p.id));
  for (const [match, detail] of [[a, 'mentor a friend'], [b, 'research at school']] as const) {
    assert.equal(new Set(match.options.map(p => p.question)).size, 4);
    assert.equal(new Set(match.options.map(p => p.reason)).size, 4);
    for (const option of match.options) {
      assert.ok(option.reason.includes('neighborhood bookshop') && option.reason.includes(detail));
      assert.ok(option.question?.includes(detail));
      assert.doesNotMatch(option.reason + option.question, /undefined|you felt|you expected to feel|your gap/i);
    }
  }
  assert.equal(matchExperience(experience).options.some(option => 'question' in option), false);
});

test('a complete model response supplies four distinct invitations using trusted catalog identities', () => {
  const options = PHILOSOPHERS.slice(3, 7).map(person => ({
    id: person.id, name: 'Untrusted name', reason: 'A link between the bookshop and ' + person.theme,
    question: 'What might mentoring a friend teach you about ' + person.theme + '?',
  }));
  const accepted = matchExperience(focus, { options });
  assert.deepEqual(accepted.options.map(option => option.question), options.map(opt => opt.question));
  assert.deepEqual(accepted.options.map(option => option.reason), options.map(opt => opt.reason));
  assert.equal(accepted.options[0].name, PHILOSOPHERS[3].name);
  const fallback = matchExperience(focus);
  for (const invalid of [{ id: 'unknown' }, { id: options[2].id }, { reason: ' ' },
    { reason: 'x'.repeat(241) }, { reason: options[2].reason.toUpperCase() }, { question: 'No question' },
    { question: 'One? Two?' }, { question: 'x'.repeat(180) + '?' }, { question: options[2].question }]) {
    assert.deepEqual(matchExperience(focus, {
      options: [{ ...options[0], ...invalid }, ...options.slice(1)],
    }), fallback);
  }
});

test('a chosen question stays with the dialogue through completion, including a corrected interpretation', () => {
  const offered = matchExperience(focus);
  const option = offered.options[2];
  const selected = findPhilosopher(option.id)!;
  const perspectiveQuestion = 'What were you hoping for when you offered to mentor your friend?';
  const response = { philosopher: option.id, experience: focus, recommendation: offered.id,
    recommendationOptions: offered.options.map(item => item.id), recommendationReason: option.reason,
    perspectiveQuestion, messages: conversation(3), stance: 'keep' };
  assert.doesNotThrow(() => validatePhilosophyResponse(response));
  assert.equal(parsePerspective(response, 3).question, perspectiveQuestion);
  for (const invalid of [' ', 'Not a question', 'Why? What?', 'x'.repeat(180) + '?', 42]) {
    assert.throws(() => validatePhilosophyResponse({ ...response, perspectiveQuestion: invalid }),
      { code: 'invalid-argument' });
  }
  const answers = ['I wanted a quiet space.', 'I actually liked the noise.', 'I want to keep this.'];
  const replies = [0, 1, 2, 3].map(index => guidedPhilosophyReply(selected, focus, answers.slice(0, index),
    option.reason, index === 3 ? 'keep' : undefined, perspectiveQuestion));
  assert.ok(replies[0].includes(perspectiveQuestion));
  assert.match(replies[1], /quiet space.*what you expected and how it actually felt/);
  assert.match(replies[2], /liked the noise.*keep or reconsider/);
  assert.match(replies[3], /Keep things as they are.*I want to keep this/);
  assert.ok(replies.every((reply, i) => (reply.match(/[?？]/g)?.length ?? 0) === Number(i < 3)));
  assert.ok(replies.every(reply => !reply.includes(option.reason)));
  assert.match(philosophyPrompt(selected, 0, focus), /hoped it would feel like/);
  assert.match(philosophyPrompt(selected, 1, focus), /correction.*different, tentative interpretation/);
  assert.match(philosophyPrompt(selected, 2, focus), /setting aside.*keep or reconsider/);
  assert.match(philosophyPrompt(selected, 3, focus), /only if they supplied them.*No question/);
});

test('all twelve guided lenses fit callable limits and ask a single question even with lengthy or punctuated text', () => {
  const openings = new Set<string>();
  const followups = new Set<string>();
  for (const person of PHILOSOPHERS) {
    const long = { ...focus, aspiration: 'a'.repeat(600), episode: person.signals.join(' ') + ' ' + 'b'.repeat(600) };
    const offered = matchExperience(long);
    const card = offered.options.find(option => option.id === person.id)!;
    assert.ok(card && card.reason.length <= 240 && card.question && card.question.length <= 180);
    assert.doesNotThrow(() => parsePerspective({
      experience: long, recommendationReason: card.reason, perspectiveQuestion: card.question,
    }, 0));
    const ambiguous = { ...focus, episode: 'What happened? I still wonder.' };
    openings.add(guidedPhilosophyReply(person, ambiguous, [], card.reason));
    followups.add(guidedPhilosophyReply(person, ambiguous, ['Do I know? Maybe.'], card.reason));
  }
  for (const turns of [openings, followups]) {
    assert.equal(turns.size, PHILOSOPHERS.length);
    assert.ok([...turns].every(turn => turn.match(/[?？]/g)?.length === 1));
  }
});
