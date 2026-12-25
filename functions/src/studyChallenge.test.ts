import assert from 'node:assert/strict';
import test from 'node:test';
import { actionSuggestionSource, challengeContextFromDocument } from './studyAi';
import { parseOnboardingProfile, parseQuadrantActions } from './studyState';
import {
  MAX_CHALLENGE_EXPLORATION_TURNS, MAX_CHALLENGE_EXPLORATION_ANSWER,
  MAX_CHALLENGE_QUESTION, MAX_CHALLENGE_USER_TURNS,
} from './challengeDiscovery';
import {
  challengeChatDraft, isChallengeSaveRetry, parseChallengeFinalResponse, parseChallengeMessages,
  parseChallengeDiscovery, challengeCoachingPrompt, challengeSuggestionPrompt,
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
const discovery = parseChallengeDiscovery({
  gap: 'I want to write but keep waiting for a free afternoon.',
  gapSource: 'edited', domain: 'Work & Learning',
  barrier: 'I only have a few minutes.', feeling: 'Overwhelmed.',
});

test('discovery accepts uncertainty without inventing a barrier or emotion', () => {
  assert.deepEqual(parseChallengeDiscovery({ gap: ' Write a story. ', gapSource: 'own' }),
    { gap: 'Write a story.', gapSource: 'own', barrier: '', feeling: '' });
  assert.equal(parseChallengeDiscovery({ ...discovery, barrier: ' ', feeling: 'Unsure' }).feeling, 'Unsure');
  for (const change of [{ gap: '' }, { gap: 'x'.repeat(1001) }, { domain: 'Other' },
    { gapSource: 'predicted' }, { barrier: {} }, { feeling: 'x'.repeat(501) }]) {
    assert.throws(() => parseChallengeDiscovery({ ...discovery, ...change }), { code: 'invalid-argument' });
  }
});

test('optional exploration distinguishes no follow-ups from a legacy run and validates every pair', () => {
  const question = 'How did the tiredness show up?';
  const answer = '  I had trouble focusing.  ';
  const turn = { question, answer, extra: 'unsubmitted content' };
  assert.equal(parseChallengeDiscovery(discovery).exploration, undefined);
  assert.deepEqual(parseChallengeDiscovery({ ...discovery, feeling: '', exploration: [] }).exploration, []);
  assert.deepEqual(parseChallengeDiscovery({ ...discovery, exploration: [turn] }).exploration,
    [{ question, answer: answer.trim() }]);
  for (const invalid of [
    { exploration: null }, { exploration: [null] }, { exploration: [turn], feeling: '' },
    { barrierQuestion: [] }, { feelingQuestion: 'a'.repeat(MAX_CHALLENGE_QUESTION + 1) },
    { exploration: [{ question, answer: '' }] }, { exploration: [{ question: '', answer }] },
    { exploration: [{ question, answer: 'a'.repeat(MAX_CHALLENGE_EXPLORATION_ANSWER + 1) }] },
    { exploration: [{ question: 'a'.repeat(MAX_CHALLENGE_QUESTION + 1), answer }] },
    { exploration: Array(MAX_CHALLENGE_EXPLORATION_TURNS + 1).fill(turn) },
  ]) {
    assert.throws(() => parseChallengeDiscovery({ ...discovery, ...invalid }), { code: 'invalid-argument' });
  }
});

test('long discovery reaches the proposal, coaching, resume and retry without dropping corrections', () => {
  const history = { ...discovery, barrierQuestion: 'What made it hard?', feelingQuestion: 'How did that feel?',
    exploration: Array.from({ length: MAX_CHALLENGE_EXPLORATION_TURNS }, (_, index) => ({
      question: 'q'.repeat(MAX_CHALLENGE_QUESTION - 1) + '?',
      answer: String(index).padEnd(MAX_CHALLENGE_EXPLORATION_ANSWER, 'a'),
    })),
  };
  history.exploration.at(-1)!.answer = 'I changed my mind. Reading aloud would fit better.';
  const proposal = parseStoredChallengeDraft({ phase: 'proposal', proposal: context.proposal,
    discovery: history, updatedAt: context.startedAt });
  assert.deepEqual(proposal?.discovery, history);
  const chat = parseStoredChallengeDraft(challengeChatDraft(proposal!, context, exchanged));
  assert.deepEqual(chat?.discovery, history);
  for (const draft of [proposal, chat]) {
    const saved = challengeContextFromDocument({ onboarding: profile }, undefined, draft!.discovery);
    assert.deepEqual(JSON.parse(saved.context).discovery, history);
  }
  const payload = { ...context, messages: exchanged, chatStatus: 'completed', discovery: history };
  const saved = validateChallengeFinalResponse(payload, chat);
  assert.deepEqual(saved.discovery, history);
  assert.equal(isChallengeSaveRetry(saved, payload), true);
  const stale = { ...payload, discovery: { ...history, exploration: history.exploration.slice(0, -1) } };
  assert.equal(isChallengeSaveRetry(saved, stale), false);
  assert.throws(() => validateChallengeFinalResponse(stale, chat), /focus changed/);
});

test('challenge uses one chosen area and avoids the previous action on regeneration', () => {
  const saved = { onboarding: { ...profile, quadrantGap: { ...profile.quadrantGap, actions } } };
  const result = challengeContextFromDocument(saved, undefined, discovery, 'List story titles.');
  assert.deepEqual(JSON.parse(result.context), {
    discovery, bestPossibleSelf: summaries['Work & Learning'],
    currentRealisticSelf: summaries['Work & Learning'], previousActionToAvoid: 'List story titles.',
  });
  assert.equal(result.hasBestPossibleSelf, true);
  assert.match(challengeSuggestionPrompt(true, true), /previousActionToAvoid/);
  assert.doesNotMatch(challengeSuggestionPrompt(true, false), /rankedActions|previousActionToAvoid/);
  const own = parseChallengeDiscovery({ gap: 'A different goal.', gapSource: 'own' });
  const withoutArea = JSON.parse(challengeContextFromDocument(saved, actions, own).context);
  assert.equal(withoutArea.bestPossibleSelf, profile.bestPossibleSelf.writeup);
  assert.equal(withoutArea.currentRealisticSelf, profile.currentSelf.writeup);
  assert.equal(withoutArea.rankedActions, undefined);
});

test('an unconfirmed gap or suggested ranking never becomes participant evidence', () => {
  const saved = { onboarding: { ...profile, quadrantGap: { alignment: { Relationships: {
    gapExisting: { userInput: '', modelPredict: 'Model-only gap' }, gapRating: { userInput: 4 },
  } }, actions: { modelPredict } } } };
  const legacy = JSON.parse(challengeContextFromDocument(saved).context);
  assert.deepEqual(legacy.gaps, [{ domain: 'Relationships', alignmentRating: 4 }]);
  assert.deepEqual(legacy.rankedActions, []);
  assert.doesNotMatch(challengeContextFromDocument(saved, undefined, discovery).context, /Model-only gap/);
});

test('confirmed discovery and optional plan survive save, reload and retry independently of rankings', () => {
  const proposal = parseStoredChallengeDraft({ phase: 'proposal', proposal: context.proposal,
    discovery, updatedAt: context.startedAt });
  assert.deepEqual(proposal?.discovery, discovery);
  const pending = challengeChatDraft(proposal!, context, exchanged.slice(0, 2));
  const chat = parseStoredChallengeDraft(challengeChatDraft(pending, context, exchanged));
  assert.deepEqual(chat?.discovery, discovery);
  const payload = { ...context, messages: exchanged, chatStatus: 'completed',
    ifThenPlan: '  If I have five minutes, then I will write one sentence.  ' };
  const saved = validateChallengeFinalResponse(payload, chat);
  assert.equal(saved.ifThenPlan, payload.ifThenPlan.trim());
  assert.equal(saved.actions, undefined);
  assert.deepEqual(saved.discovery, discovery);
  assert.deepEqual(validateChallengeFinalResponse({ ...payload, discovery }, chat), saved);
  assert.equal(isChallengeSaveRetry(saved, payload), true);
  assert.equal(isChallengeSaveRetry(saved, { ...payload, ifThenPlan: 'Changed.' }), false);
  const changed = { ...payload, discovery: { ...discovery, gap: 'Different gap' } };
  assert.equal(isChallengeSaveRetry(saved, changed), false);
  assert.throws(() => validateChallengeFinalResponse(changed, chat), /focus changed/);
  assert.throws(() => validateChallengeFinalResponse({ ...payload, ifThenPlan: 'a'.repeat(1001) }, chat));
  assert.throws(() => validateChallengeFinalResponse({ ...payload, ifThenPlan: false }, chat));
  assert.equal(validateChallengeFinalResponse({ ...payload, ifThenPlan: ' ' }, chat).ifThenPlan, undefined);
});

test('coach distinguishes partial progress from not starting and only offers a plan after a reply', () => {
  assert.match(challengeCoachingPrompt('done', 0), /repeat it/);
  assert.match(challengeCoachingPrompt('partly', 0), /smaller remaining step/);
  assert.match(challengeCoachingPrompt('not_today', 0), /Do not assume they started/);
  assert.doesNotMatch(challengeCoachingPrompt('done', 0), /then I will/);
  assert.match(challengeCoachingPrompt('partly', 1), /own line.*then I will/);
  assert.doesNotMatch(challengeCoachingPrompt('not_today', 6), /Close without another question/);
  assert.match(challengeCoachingPrompt('not_today', MAX_CHALLENGE_USER_TURNS), /Close without another question/);
});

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
  assert.throws(() => parseChallengeMessages(Array.from({ length: MAX_CHALLENGE_USER_TURNS * 2 + 2 }, (_, index) => ({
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
