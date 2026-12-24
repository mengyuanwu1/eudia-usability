import assert from 'node:assert/strict';
import test from 'node:test';
import {
  philosopherContextFromDocument, shouldSkipCurrentSelfDraft, verifiedCurrentSelfDraft,
} from './studyAi';

test('a participant’s chosen episode, not their V1 answer or full essay, drives perspective matching', () => {
  const focus = { aspiration: 'Teach', episode: 'My first class', expectedFeeling: 'proud', actualFeeling: 'unsure' };
  const { experience, profile } = philosopherContextFromDocument({
    onboarding: { bestPossibleSelf: { writeup: 'I hope to teach children.' } },
    sessions: { philosophy_baseline: { data: { answers: ['Abstract reflection'] } } },
  }, focus);
  assert.equal(profile.bestPossibleSelf.writeup, 'I hope to teach children.');
  assert.deepEqual(experience, focus);
});

test('missing lived experience cannot be substituted with an earlier answer', () => {
  assert.throws(() => philosopherContextFromDocument({
    sessions: { philosophy_baseline: { data: { answers: ['Abstract reflection'] } } },
  }, undefined), { code: 'invalid-argument' });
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
