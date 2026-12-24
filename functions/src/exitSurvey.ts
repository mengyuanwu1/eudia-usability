import definition from './exitSurveys.json';

type Exercise = keyof typeof definition.exercises;
type Scale = keyof typeof definition.scales;
export type SurveyAnswers = Record<string, number | string>;
export interface SurveyItem {
  key: string;
  label: string;
  type: Scale | 'frequency' | 'text';
  optional?: boolean;
}

export const EXIT_INSTRUMENT = 'exit-v1';
export const TEXT_LIMIT = 1000;
export const { frequencyOptions } = definition;
export const scales: Record<Scale, { max: number; low: string; middle?: string; high: string }> = definition.scales;
export const exitSurveys = definition.exercises as Record<Exercise, SurveyItem[]>;

function validRating(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
}

export function validResponse(item: SurveyItem, value: unknown): value is number | string {
  if (item.type === 'text') return typeof value === 'string' && value.length <= TEXT_LIMIT;
  if (item.type === 'frequency') return typeof value === 'string' && frequencyOptions.includes(value);
  return validRating(value, scales[item.type].max);
}

export function validateExitSurvey(exercise: Exercise, input: unknown): SurveyAnswers {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Missing exit survey.');
  const raw = input as Record<string, unknown>;
  const items = exitSurveys[exercise];
  if (raw.instrument !== EXIT_INSTRUMENT ||
      Object.keys(raw).some(key => key !== 'instrument' && !items.some(item => item.key === key))) {
    throw new Error('These answers do not match this exit survey.');
  }
  const answers: SurveyAnswers = { instrument: EXIT_INSTRUMENT };
  for (const item of items) {
    const value = raw[item.key];
    if (value === undefined && item.optional) continue;
    if (!validResponse(item, value)) throw new Error(`Invalid response for ${item.key}.`);
    if (typeof value === 'string' && !value.trim()) continue;
    answers[item.key] = typeof value === 'string' ? value.trim() : value;
  }
  return answers;
}

// Never copy written responses or arbitrary string fields into the analysis summary.
export function quantitativeSurvey(exercise: Exercise, answers: SurveyAnswers): SurveyAnswers {
  const summary: SurveyAnswers = {};
  if (answers.instrument === EXIT_INSTRUMENT) {
    summary.instrument = EXIT_INSTRUMENT;
    for (const item of exitSurveys[exercise]) {
      const value = answers[item.key];
      if (item.type !== 'text' && validResponse(item, value)) summary[item.key] = value;
    }
  } else {
    for (const key of ['helpful', 'relevant', 'clarity', 'motivation']) {
      if (validRating(answers[key], 7)) summary[key] = answers[key];
    }
  }
  return summary;
}
