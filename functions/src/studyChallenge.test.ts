import assert from 'node:assert/strict';
import test from 'node:test';
import { challengeContextFromDocument } from './studyAi';
import {
  parseChallengeFinalResponse, parseChallengeMessages, validateChallengeFinalResponse,
  type ChallengeContext, type ChallengeDraft,
} from './studyChallenge';

const context: ChallengeContext = {
  proposal: { title: 'A small beginning', action: 'Write one sentence.',
    why: 'Writing supports the direction you described.', durationMinutes: 5 },
  action: 'Write one sentence.', outcome: 'done', note: '',
  startedAt: '2026-12-03T12:00:00.000Z', returnedAt: '2026-12-03T12:05:00.000Z',
};
const exchanged = [
  { role: 'assistant' as const, content: 'What helped you begin?' },
  { role: 'user' as const, content: 'The short timer helped.' },
  { role: 'assistant' as const, content: 'How might you make that repeatable?' },
];

test('challenge context uses canonical saved onboarding and edited priorities', () => {
  const { context: prompt, hasBestPossibleSelf } = challengeContextFromDocument({
    onboarding: {
      bestPossibleSelf: { writeup: 'I write books that help people.' },
      currentSelf: { writeup: 'I have not written recently.' },
      quadrantGap: {
        importanceOrder: ['Work & Learning', 'Relationships'],
        alignment: { 'Work & Learning': {
          gapRating: { userInput: 2, modelPredict: 5 },
          gapExisting: { userInput: 'I do not make time to write.',
            modelPredict: 'A model guessed a different gap.' },
        } },
        actions: { userInput: [
          { rank: 2, text: 'Open my draft.' },
          { rank: 1, text: 'Write one sentence.' },
        ], modelPredict: [{ text: 'Ignore my edited actions.' }] },
      },
    },
    onboardingDraft: { bestPossibleSelf: { writeup: 'Unsubmitted replacement.' } },
  });
  assert.equal(hasBestPossibleSelf, true);
  const saved = JSON.parse(prompt);
  assert.equal(saved.bestPossibleSelf.writeup, 'I write books that help people.');
  assert.equal(saved.currentRealisticSelf.writeup, 'I have not written recently.');
  assert.equal(saved.gaps[0].alignmentRating, 2);
  assert.equal(saved.gaps[0].mostImportantGap, 'I do not make time to write.');
  assert.deepEqual(saved.rankedActions.map((item: { text: string }) => item.text),
    ['Write one sentence.', 'Open my draft.']);
  assert.ok(!prompt.includes('Unsubmitted replacement'));
  assert.ok(!prompt.includes('Ignore my edited actions'));
  assert.ok(prompt.length < 9000);
});

test('challenge messages must alternate and have a bounded number of turns', () => {
  assert.deepEqual(parseChallengeMessages(exchanged), exchanged);
  assert.throws(() => parseChallengeMessages([
    { role: 'user', content: 'I should not open the chat.' },
  ]));
  assert.throws(() => parseChallengeMessages(Array.from({ length: 14 }, (_, index) => ({
    role: index % 2 === 0 ? 'assistant' : 'user', content: 'message',
  }))));
});

test('completed challenge requires a saved exchange matching its outcome and action', () => {
  const draft: ChallengeDraft = { phase: 'chat', ...context,
    messages: exchanged, updatedAt: '2026-12-03T12:06:00.000Z' };
  assert.deepEqual(validateChallengeFinalResponse({ ...context,
    messages: exchanged, chatStatus: 'completed' }, draft).messages, exchanged);
  assert.throws(() => validateChallengeFinalResponse({ ...context, action: 'Different action.',
    messages: exchanged, chatStatus: 'completed' }, draft));
  assert.throws(() => validateChallengeFinalResponse({ ...context,
    messages: exchanged.slice(0, 1), chatStatus: 'completed' }, {
    ...draft, messages: exchanged.slice(0, 1),
  }));
});

test('unavailable finish needs a server-recorded failed turn', () => {
  const draft: ChallengeDraft = { phase: 'chat', ...context,
    messages: [], updatedAt: '2026-12-03T12:06:00.000Z' };
  assert.throws(() => validateChallengeFinalResponse({ ...context,
    messages: [], chatStatus: 'unavailable' }, draft));
  const failed = { ...draft, chatUnavailableAt: '2026-12-03T12:06:30.000Z' };
  assert.equal(validateChallengeFinalResponse({ ...context,
    messages: [], chatStatus: 'unavailable' }, failed).chatStatus, 'unavailable');
});

test('final response parser normalizes optional note for save retries', () => {
  const { note, chatStatus } = parseChallengeFinalResponse({
    ...context, note: undefined, messages: exchanged, chatStatus: 'completed',
  });
  assert.equal(note, '');
  assert.equal(chatStatus, 'completed');
});
