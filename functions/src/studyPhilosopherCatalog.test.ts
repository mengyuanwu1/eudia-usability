import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PHILOSOPHERS, buildPhilosopherRecommendation, rankPhilosophersForContext,
  validPhilosopherOptionIds,
} from './studyPhilosopherCatalog';

test('the catalog supports more than one contextual set of four', () => {
  assert.equal(PHILOSOPHERS.length, 12);
  const relationships = 'I want to care for my family and friends, build trust, and listen in my relationships.';
  const inquiry = 'I want to study, learn, research, experiment, solve a problem, and build a skill.';
  const first = buildPhilosopherRecommendation({}, relationships);
  const second = buildPhilosopherRecommendation({}, inquiry);
  assert.equal(first.selectionVersion, 2);
  assert.equal(first.options.length, 4);
  assert.equal(second.options.length, 4);
  assert.notDeepEqual(first.options.map((option) => option.id),
    second.options.map((option) => option.id));
  assert.ok(first.options.some((option) => option.id === 'bell_hooks'));
  assert.ok(second.options.some((option) => option.id === 'john_dewey'));
});

test('valid model choices keep four distinct context-ranked philosophers with concise reasons', () => {
  const context = 'I feel uncertain about a choice and want more freedom while supporting my family.';
  const shortlist = rankPhilosophersForContext(context).slice(0, 6);
  const raw = { options: shortlist.slice(1, 5).map((person) => ({
    id: person.id, reason: `A concrete connection to ${person.theme}.`,
  })) };
  const result = buildPhilosopherRecommendation(raw, context, shortlist);
  assert.deepEqual(result.options.map((option) => option.id), shortlist.slice(1, 5).map((person) => person.id));
  assert.equal(result.id, result.options[0].id);
  assert.ok(result.options.every((option) => option.reason.length > 0 && option.reason.length <= 240));
});

test('duplicate, unknown, and out-of-shortlist model choices use stable contextual fallback', () => {
  const context = 'My family needs care and trust; I want to listen and support my friends.';
  const fallback = buildPhilosopherRecommendation({}, context);
  for (const raw of [
    { options: [{ id: 'aristotle' }, { id: 'aristotle' }, { id: 'aristotle' }, { id: 'aristotle' }] },
    { options: [{ id: 'unknown' }, { id: 'epictetus' }, { id: 'confucius' }, { id: 'bell_hooks' }] },
    { options: rankPhilosophersForContext(context).slice(6, 10).map(({ id }) => ({ id })) },
  ]) {
    assert.deepEqual(buildPhilosopherRecommendation(raw, context), fallback);
  }
  assert.equal(new Set(fallback.options.map((option) => option.id)).size, 4);
});

test('saved option IDs must name four distinct catalog members including the chosen philosopher', () => {
  const ids = PHILOSOPHERS.slice(0, 4).map((person) => person.id);
  assert.equal(validPhilosopherOptionIds(ids, ids[2]), true);
  assert.equal(validPhilosopherOptionIds([...ids.slice(0, 3), ids[0]], ids[0]), false);
  assert.equal(validPhilosopherOptionIds(ids, 'bell_hooks'), false);
  assert.equal(validPhilosopherOptionIds(['unknown', ...ids.slice(0, 3)], ids[1]), false);
});
