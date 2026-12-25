import assert from 'node:assert/strict';
import test from 'node:test';
import {
  guidedDialogue, guidedInquiry, matchInquiry, MAX_DIALOGUE_REPLIES, nextStages, validInquiry, validStances,
  type PhilosophyInquiry, type PhilosophyStage,
} from './philosophyDialogue';
import {
  dialoguePrompt, parseInquiry, parsePerspective, readDialogueReply, readInquirySuggestion, validatePhilosophyResponse,
} from './studyPhilosophy';
import { PHILOSOPHERS } from './studyPhilosopherCatalog';

const experience = {
  kind: 'aspiration_experience' as const,
  aspiration: 'Open a bookshop to meet neighbors.',
  episode: 'I hosted a reading and spent most of it finding seats for guests.',
};
const inquiry: PhilosophyInquiry = { status: 'edited', text: 'I enjoy hosting. I wanted to join the discussion too.' };
const opening = { experience, inquiry, recommendationReason: 'Look at what it means to share a reading.',
  perspectiveQuestion: 'How did the evening compare with the one you imagined?', stages: [], closing: false };
const dialogue = (stages: PhilosophyStage[], closing = false) => ({ inquiry, stages, closing, stances: [] });

test('only a chosen focus or explicit open/aligned decision is sent to matching', () => {
  for (const value of [inquiry, { status: 'open' }, { status: 'aligned' },
    { status: 'confirmed', text: 'x'.repeat(360) }]) assert.deepEqual(parseInquiry(value), value);
  for (const value of [null, {}, { status: 'declined' }, { status: 'aligned', text: 'Discarded hypothesis' },
    { status: 'open', text: '' }, { status: 'edited', text: ' ' }, { status: 'confirmed', text: 'x'.repeat(361) },
    { status: 'edited', text: 3 }, { ...inquiry, unrelated: 'extra' }]) {
    assert.equal(validInquiry(value), false);
    assert.throws(() => parseInquiry(value), { code: 'invalid-argument' });
  }
  for (const text of ['A claim.', 'Why? How?', '?', 'x'.repeat(360) + '?', 1]) {
    assert.equal(readInquirySuggestion(text), undefined);
  }
  const fallback = guidedInquiry({ ...experience, episode: 'How did it feel? '.repeat(40) });
  assert.equal(readInquirySuggestion(fallback), fallback);
  const match = (text: string) => matchInquiry(experience, { status: 'edited', text });
  assert.equal(match('resource access health opportunity').id, 'martha_nussbaum');
  assert.equal(match('practice routine character habit').id, 'aristotle');
});

test('the fallback leaves room for a match and compares earlier reported feelings without inventing a conflict', () => {
  const prompt = guidedInquiry(experience);
  assert.equal(readInquirySuggestion(prompt), prompt);
  assert.match(prompt, /what, if anything, feels different/);
  const earlier = guidedInquiry({ aspiration: experience.aspiration, episode: experience.episode,
    expectedFeeling: 'Close to my friends', actualFeeling: 'Proud but alone' });
  assert.match(earlier, /Close to my friends/);
  assert.match(earlier, /Proud but alone/);
  assert.equal(readInquirySuggestion(earlier), earlier);
  const long = 'I wonder? '.repeat(17);
  const guarded = guidedInquiry({ aspiration: 'Make a studio', episode: 'A busy day',
    expectedFeeling: long, actualFeeling: long });
  assert.equal(readInquirySuggestion(guarded), guarded);
});

test('a participant can replace the suggestion with a statement and take it into the conversation', () => {
  const text = 'I wanted to belong but spent the evening making room for everyone else.';
  const own = parseInquiry({ status: 'edited', text });
  const result = matchInquiry(experience, own);
  const person = PHILOSOPHERS.find(p => p.id === result.id)!;
  const start = guidedDialogue(person, experience, [], [], false, own);
  assert.ok(start.reply.includes(text.slice(0, -1)));
  assert.deepEqual(parsePerspective({ ...opening, inquiry: own }, 0).dialogue?.inquiry, own);
});

test('responses follow one inquiry, an optional clarification, comparison and as much depth as chosen', () => {
  assert.deepEqual(nextStages([], false), ['explore']);
  assert.deepEqual(nextStages(['explore'], false), ['compare', 'explore']);
  assert.deepEqual(nextStages(['explore', 'explore'], false), ['compare']);
  for (const clarified of [true, false]) {
    const stages: PhilosophyStage[] = clarified ? ['explore', 'explore', 'compare'] : ['explore', 'compare'];
    assert.deepEqual(nextStages(stages, true), []);
    while (stages.length < MAX_DIALOGUE_REPLIES) {
      assert.deepEqual(nextStages(stages, false), ['deepen']);
      stages.push('deepen');
      assert.doesNotThrow(() => parsePerspective({ ...opening, closing: true, stages }, stages.length));
    }
    assert.deepEqual(nextStages(stages, false), []);
    assert.deepEqual(nextStages(stages, true), ['summary']);
    assert.deepEqual(nextStages([...stages, 'summary'], true), []);
    assert.deepEqual(nextStages([...stages, 'summary'], false), []);
  }
  for (const invalid of [
    { stages: ['compare'] }, { stages: ['explore', 'explore', 'explore'] }, { stages: ['explore', 'deepen'] },
    { stages: ['explore', 'compare', 'summary'] }, { stages: ['explore', 'compare'], closing: true },
    { stages: ['explore', 'compare', 'deepen', 'summary'] }, { stages: ['explore', 'compare', 'deepen', 'compare'] },
    { stages: ['explore', 'compare', ...Array(10).fill('deepen')] },
  ]) assert.throws(() => parsePerspective({ ...opening, ...invalid }, invalid.stages.length), { code: 'invalid-argument' });
  for (const invalid of [{ closing: 'false' }, { stages: 'explore' }, { inquiry: undefined },
    { closing: true }, { stances: ['keep'] }, { stages: ['explore'] }]) {
    assert.throws(() => parsePerspective({ ...opening, ...invalid }, 0), { code: 'invalid-argument' });
  }
});

test('the model can clarify but cannot choose a summary, repeat a reading or omit the second interpretation', () => {
  const first = dialogue(['explore']);
  const clarify = { stage: 'explore', reply: 'What did you hope you might hear?' };
  assert.deepEqual(readDialogueReply(clarify, first), clarify);
  assert.equal(readDialogueReply(clarify, dialogue(['explore', 'explore'])), undefined);
  const contrast = { stage: 'compare', first: 'Hosting might be part of connecting.',
    second: 'You might want to join the reading too.', question: 'How well does either fit?' };
  assert.deepEqual(readDialogueReply(contrast, first),
    { stage: 'compare', reply: [contrast.first, contrast.second, contrast.question].join('\n\n') });
  for (const invalid of [null, 3, {}, { stage: 'summary', reply: 'Keep hosting.' }, { ...contrast, first: '' },
    { ...contrast, second: contrast.first.toUpperCase() }, { ...contrast, question: 'One? Two?' },
    { ...contrast, first: 'One?' }, { ...contrast, second: 7 },
    { ...contrast, question: 'No question.' }, { ...clarify, reply: 'x'.repeat(1199) + '?' }]) {
    assert.equal(readDialogueReply(invalid, first), undefined);
  }
  const last = dialogue(['explore', 'compare', 'deepen'], true);
  assert.equal(readDialogueReply({ stage: 'summary', reply: 'One more question?' }, last), undefined);
  const ending = { stage: 'summary', reply: 'You want to keep hosting and join the story too.' };
  assert.deepEqual(readDialogueReply(ending, last), ending);
  const deep = dialoguePrompt(PHILOSOPHERS[0], dialogue(['explore', 'compare', 'deepen']));
  assert.match(deep, /answer it through your lens/);
  assert.match(deep, /drop rejected interpretations/);
  assert.match(deep, /Do not close/);
  assert.match(dialoguePrompt(PHILOSOPHERS[0], first), /TWO distinct plausible interpretations/);
  assert.match(dialoguePrompt(PHILOSOPHERS[0], last), /own final takeaway/);
});

test('the final response accepts compatible decisions and validates the entire stage history', () => {
  const rec = matchInquiry(experience, inquiry);
  const messages = Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: 'Turn ' + i }));
  const saved = {
    experience, inquiry, philosopher: rec.id, recommendation: rec.id,
    recommendationOptions: rec.options.map(item => item.id), recommendationReason: rec.reason,
    perspectiveQuestion: rec.options[0].question, stages: ['explore', 'compare', 'deepen', 'summary'], messages,
  };
  assert.doesNotThrow(() => validatePhilosophyResponse(saved));
  const revisions = ['revise_expectation', 'revise_approach', 'revise_aspiration'];
  for (const stances of [[], ['keep'], ['unsure'], revisions, revisions.slice(1)]) {
    assert.equal(validStances(stances), true);
    assert.doesNotThrow(() => validatePhilosophyResponse({ ...saved, stances }));
  }
  for (const stances of [['keep', 'revise_approach'], ['unsure', 'keep'], ['revise_expectation', 'unsure'],
    ['revise_approach', 'revise_approach'], ['constructor'], ['keep', 4], 'keep', null]) {
    assert.equal(validStances(stances), false);
    assert.throws(() => validatePhilosophyResponse({ ...saved, stances }), { code: 'invalid-argument' });
  }
  for (const invalid of [{ stance: 'keep' }, { closing: true }, { stages: saved.stages.slice(0, 3) },
    { stages: ['explore', 'compare', 'deepen', 'deepen'] }, { messages: messages.slice(0, 5) },
    { messages: [...messages.slice(0, 6), { role: 'assistant', content: 'x'.repeat(2001) }] }]) {
    assert.throws(() => validatePhilosophyResponse({ ...saved, ...invalid }), { code: 'invalid-argument' });
  }
  const earlier = { aspiration: 'Host a dinner', episode: 'Cooking', expectedFeeling: 'relaxed', actualFeeling: 'busy' };
  assert.doesNotThrow(() => validatePhilosophyResponse({ ...saved, experience: earlier }));
});

test('guided replies follow the same constraints through the twelfth participant message', () => {
  const openings = new Set<string>();
  for (const person of PHILOSOPHERS) {
    const stages: PhilosophyStage[] = [];
    const replies: string[] = [];
    for (let i = 0; i <= MAX_DIALOGUE_REPLIES; i++) {
      const closing = i === MAX_DIALOGUE_REPLIES;
      const answer = guidedDialogue(person, experience, replies, stages, closing, inquiry,
        closing ? ['revise_expectation', 'revise_approach'] : []);
      if (i === 0) openings.add(answer.reply);
      assert.equal(answer.guided, true);
      assert.ok(nextStages(stages, closing).includes(answer.stage));
      assert.equal((answer.reply.match(/[?？]/g) ?? []).length, Number(!closing));
      assert.doesNotMatch(answer.reply, /undefined/);
      if (i > 0) assert.ok(answer.reply.includes('Detail ' + i));
      stages.push(answer.stage);
      replies.push('Detail ' + (i + 1) + ' about my evening?');
    }
    assert.equal(stages.at(-1), 'summary');
  }
  assert.equal(openings.size, PHILOSOPHERS.length);
});
