import assert from 'node:assert/strict';
import test from 'node:test';
import { actionSuggestionSource, challengeContextFromDocument } from './studyAi';
import { parseOnboardingProfile, parseQuadrantActions } from './studyState';
import {
  challengeChatDraft, isChallengeSaveRetry, parseChallengeFinalResponse, parseChallengeMessages,
  parseStoredChallengeDraft, validateChallengeFinalResponse,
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

const domains = ['Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being'];
const summaries = Object.fromEntries(domains.map(name => [name, 'My thoughts on ' + name]));
const profile = {
  bestPossibleSelf: { writeup: 'I write books.', domains: summaries },
  currentSelf: { writeup: 'I am learning to write.', domains: summaries },
  quadrantGap: {
    alignment: Object.fromEntries(domains.map(name => [name, {
      gapRating: { userInput: 2 }, gapExisting: { userInput: 'A gap in ' + name },
    }])),
    importanceOrder: [...domains].reverse(),
  },
};
const modelPredict = domains.concat('Writing').map((text, index) => ({
  id: 'action-' + (index + 1), text: 'Suggested ' + text,
}));
const userInput = modelPredict.map(({ id }, index) => ({
  id, rank: 5 - index, text: 'Edited choice ' + (5 - index),
}));
const actions = parseQuadrantActions({ modelPredict, userInput }, true);

test('onboarding ends with a complete values map and preserves legacy rankings on edits', () => {
  const saved = parseOnboardingProfile(profile);
  assert.ok(saved.quadrantGap && !('actions' in saved.quadrantGap));
  assert.deepEqual(parseOnboardingProfile(profile, actions).quadrantGap?.actions, actions);
  assert.deepEqual(parseOnboardingProfile({ ...profile,
    quadrantGap: { ...profile.quadrantGap, actions } }).quadrantGap?.actions, actions);
  assert.throws(() => parseOnboardingProfile({ ...profile, quadrantGap: { alignment: {} } }));
  assert.throws(() => parseOnboardingProfile({ ...profile,
    quadrantGap: { ...profile.quadrantGap, actions: { userInput: [] } } }));
  const rated = actionSuggestionSource({ onboarding: saved }, false).context;
  assert.deepEqual(rated?.valuesMap.importanceOrder, profile.quadrantGap.importanceOrder);
  assert.equal(rated?.valuesMap.areas.Relationships.participantGap, 'A gap in Relationships');
});

test('only an editable admin preview can request suggestions with an incomplete profile', () => {
  assert.throws(() => actionSuggestionSource({}, false), /Complete both self reflections/);
  const preview = actionSuggestionSource({}, true);
  assert.equal(preview.actions?.length, 5);
  assert.deepEqual(preview.actions?.map(item => item.id), modelPredict.map(item => item.id));
  assert.ok(actionSuggestionSource({ onboarding: profile }, true).context);
});

test('the newly ranked first choice takes priority over older onboarding actions and predictions', () => {
  const { context: prompt } = challengeContextFromDocument({ onboarding: { ...profile,
    quadrantGap: { ...profile.quadrantGap, actions: { userInput: [{ text: 'Old ranking.' }] } },
  } }, actions);
  assert.deepEqual(JSON.parse(prompt).rankedActions,
    [1, 2, 3, 4, 5].map(rank => ({ rank, text: 'Edited choice ' + rank })));
  assert.ok(!prompt.includes('Old ranking.'));
  assert.ok(!prompt.includes('Suggested '));
  assert.throws(() => parseQuadrantActions({ modelPredict }, true));
  assert.throws(() => parseQuadrantActions({ userInput: userInput.slice(1) }, true));
  assert.throws(() => parseQuadrantActions({ userInput: userInput.map(item => ({ ...item, rank: 1 })) }, true));
  assert.throws(() => parseQuadrantActions({ userInput: userInput.map(item => ({ ...item, id: 'action-1' })) }, true));
  assert.throws(() => parseQuadrantActions({ userInput: userInput.map(item => ({ ...item, text: ' ' })) }, true));
});

test('ranking survives proposal, chat, reload, final save and retries, with no substitution at finish', () => {
  const proposal = parseStoredChallengeDraft({ phase: 'proposal', proposal: context.proposal,
    actions: { modelPredict, userInput }, updatedAt: '2026-12-03T12:00:00.000Z' });
  assert.deepEqual(proposal?.actions, actions);
  const pending = challengeChatDraft(proposal!, context, exchanged.slice(0, 2));
  const chat = parseStoredChallengeDraft(challengeChatDraft(pending, context, exchanged));
  assert.deepEqual(chat?.actions, actions);
  const payload = { ...context, messages: exchanged, chatStatus: 'completed' };
  const saved = validateChallengeFinalResponse(payload, chat);
  assert.deepEqual(saved.actions, actions);
  assert.deepEqual(validateChallengeFinalResponse({ ...payload, actions }, chat), saved);
  const reordered = Object.fromEntries(Object.entries(saved).reverse());
  assert.equal(isChallengeSaveRetry(reordered, { ...payload, actions }), true);
  assert.equal(isChallengeSaveRetry(reordered, payload), true);
  assert.equal(isChallengeSaveRetry({}, payload), false);
  const changed = { ...payload, actions: { modelPredict,
    userInput: userInput.map(item => ({ ...item, text: 'A different action' })) } };
  assert.throws(() => validateChallengeFinalResponse(changed, chat), /ranking changed/);
  assert.equal(isChallengeSaveRetry(saved, changed), false);
});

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
