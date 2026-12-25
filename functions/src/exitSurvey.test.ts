import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exitInstrument, exitSurveys, frequencyOptions, scales, validateExitSurvey, quantitativeSurvey,
  TEXT_LIMIT, type SurveyAnswers,
} from './exitSurvey';

for (const exercise of ['challenge', 'reflection', 'philosophy'] as const) {
  const items = exitSurveys[exercise];
  const required: SurveyAnswers = { instrument: exitInstrument(exercise) };
  for (const item of items) {
    if (!item.optional) required[item.key] = item.type === 'frequency' ? 'As needed' : 1;
  }

  test(`${exercise} accepts a complete set, keeps skipped items missing and enforces each scale`, () => {
    assert.equal(items.length, exercise === 'challenge' ? 12 : 8);
    assert.equal(required.instrument, exercise === 'challenge' ? 'exit-v2' : 'exit-v1');
    assert.equal(new Set(items.map(item => item.key)).size, items.length);
    assert.deepEqual(validateExitSurvey(exercise, required), required);
    assert.deepEqual(quantitativeSurvey(exercise, required), required);
    if (exercise !== 'challenge') {
      const wrongVersion = { ...required, instrument: 'exit-v2' };
      assert.throws(() => validateExitSurvey(exercise, wrongVersion));
      assert.deepEqual(quantitativeSurvey(exercise, wrongVersion), {});
    }
    assert.throws(() => validateExitSurvey(exercise, { ...required, unexpected: 5 }));
    assert.throws(() => validateExitSurvey(exercise, { ...required, instrument: 'unknown' }));
    for (const { key, type, optional } of items) {
      const withResponse = (value: unknown) => validateExitSurvey(exercise, { ...required, [key]: value });
      if (!optional) assert.throws(() => withResponse(undefined));
      if (type === 'text') {
        assert.deepEqual(withResponse('   '), required);
        assert.throws(() => withResponse(3));
        assert.throws(() => withResponse('a'.repeat(TEXT_LIMIT + 1)));
        const data = withResponse('  Private.  ');
        assert.equal(data[key], 'Private.');
        assert.equal(quantitativeSurvey(exercise, data)[key], undefined);
      } else if (type === 'frequency') {
        for (const option of frequencyOptions) assert.equal(withResponse(option)[key], option);
        assert.throws(() => withResponse('Unknown'));
      } else {
        const { max } = scales[type];
        assert.equal(withResponse(max)[key], max);
        for (const invalid of [0, 1.5, max + 1, '1', null]) assert.throws(() => withResponse(invalid));
      }
    }
  });
}

test('the original Challenge instrument accepts only its original items', () => {
  const original = {
    instrument: 'exit-v1', actionAchievable: 4, challengeDifficulty: 3, willingDespiteDiscomfort: 7,
    stepTowardIdealSelf: 1, challengeFrequency: 'Daily',
  };
  assert.deepEqual(validateExitSurvey('challenge', original), original);
  assert.throws(() => validateExitSurvey('challenge', { ...original, instrument: 'exit-v2' }));
  assert.throws(() => validateExitSurvey('challenge', { ...original, challengeDifficulty: 8 }));
  const additions = exitSurveys.challenge.filter(item => item.since === 'exit-v2');
  assert.equal(additions.length, 6);
  for (const item of additions) {
    assert.equal(item.optional, undefined);
    assert.ok(item.type === 'agreement' || item.type === 'pleasantness');
    assert.equal(scales[item.type].max, 7);
    const mixed = { ...original, [item.key]: 4 };
    assert.throws(() => validateExitSurvey('challenge', mixed));
    assert.deepEqual(quantitativeSurvey('challenge', mixed), original);
  }
});
