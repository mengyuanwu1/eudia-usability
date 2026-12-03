import assert from 'node:assert/strict';
import test from 'node:test';
import {
  philosopherContextFromDocument, shouldSkipCurrentSelfDraft, verifiedCurrentSelfDraft,
} from './studyAi';

test('philosopher context includes saved current life and Exercise 2 baseline answers', () => {
  const { context } = philosopherContextFromDocument({
    onboarding: {
      bestPossibleSelf: { writeup: 'I hope to teach children.' },
      currentSelf: { writeup: 'I currently study at night.' },
      quadrantGap: {
        importanceOrder: ['Work & Learning'],
        alignment: { 'Work & Learning': { gapExisting: { userInput: 'I need practice teaching.' } } },
        actions: { userInput: [{ text: 'Volunteer at the library.' }] },
      },
    },
    sessions: { philosophy_baseline: { data: { answers: [
      'A good life includes learning.', 'Hardship can teach patience.', 'I would listen first.',
    ] } } },
  });
  for (const phrase of ['teach children', 'study at night', 'practice teaching',
    'Volunteer at the library', 'Hardship can teach patience']) {
    assert.ok(context.includes(phrase), phrase);
  }
  assert.ok(context.length <= 9000);
});

test('all three philosophy answers remain in context even with long onboarding writing', () => {
  const domains = {
    'Work & Learning': 'work '.repeat(600),
    'Leisure & Enjoyment': 'leisure '.repeat(375),
    Relationships: 'relationships '.repeat(200),
    'Growth & Well-being': 'growth '.repeat(425),
  };
  const { context } = philosopherContextFromDocument({
    onboarding: {
      bestPossibleSelf: { writeup: 'best '.repeat(2400), domains },
      currentSelf: { writeup: 'current '.repeat(1500), domains },
    },
    sessions: { philosophy_baseline: { data: { answers: [
      'First answer: friendship.', 'Second answer: uncertainty.', 'Third answer: learning.',
    ] } } },
  });
  assert.ok(context.length <= 9000);
  for (const answer of ['First answer:', 'Second answer:', 'Third answer:']) {
    assert.ok(context.includes(answer), answer);
  }
});

test('short generic current-life text does not trigger an AI draft', () => {
  assert.equal(shouldSkipCurrentSelfDraft('Synthetic current self response for preview testing.'), true);
  assert.equal(shouldSkipCurrentSelfDraft(
    'I work at a bakery and study at night. I paint on weekends and call my sister often.'), false);
  assert.equal(shouldSkipCurrentSelfDraft('我现在的生活有许多不同的部分。'.repeat(8)), false);
});

test('current-life notes retain only exact excerpts from the writeup', () => {
  const essay = 'I work at a bakery and study at night. On weekends I paint. I call my sister often. I walk every morning.';
  assert.deepEqual(verifiedCurrentSelfDraft(essay, {
    'Work & Learning': 'I work at a bakery and study at night.',
    'Leisure & Enjoyment': 'On weekends I enjoy hiking.',
    Relationships: 'I call my sister often.',
    'Growth & Well-being': 'I walk every morning.',
  }), {
    'Work & Learning': 'I work at a bakery and study at night.',
    'Leisure & Enjoyment': '',
    Relationships: 'I call my sister often.',
    'Growth & Well-being': 'I walk every morning.',
  });
});

test('unsupported and malformed drafts leave editable areas blank', () => {
  const essay = 'I paint on weekends.';
  assert.deepEqual(verifiedCurrentSelfDraft(essay, {
    'Work & Learning': 42,
    'Leisure & Enjoyment': 'I paint on weekends.',
    Relationships: 'I',
    'Growth & Well-being': 'I am healthy.',
  }), {
    'Work & Learning': '',
    'Leisure & Enjoyment': 'I paint on weekends.',
    Relationships: '',
    'Growth & Well-being': '',
  });
});
