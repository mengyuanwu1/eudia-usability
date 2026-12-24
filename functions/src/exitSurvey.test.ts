import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exitSurveys, frequencyOptions, scales, validateExitSurvey, quantitativeSurvey, TEXT_LIMIT, type SurveyAnswers,
} from './exitSurvey';

for (const exercise of ['challenge', 'reflection', 'philosophy'] as const) {
  const items = exitSurveys[exercise];
  const required: SurveyAnswers = { instrument: 'exit-v1' };
  for (const item of items) {
    if (!item.optional) required[item.key] = item.type === 'frequency' ? 'As needed' : 1;
  }

  test(`${exercise} accepts a complete set, keeps skipped items missing and enforces each scale`, () => {
    assert.equal(items.length, exercise === 'challenge' ? 6 : 8);
    assert.equal(new Set(items.map(item => item.key)).size, items.length);
    assert.deepEqual(validateExitSurvey(exercise, required), required);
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
