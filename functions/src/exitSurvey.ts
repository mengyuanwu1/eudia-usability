import definition from './exitSurveys.json';

type Exercise = keyof typeof definition.exercises;
type Scale = keyof typeof definition.scales;
export type SurveyAnswers = Record<string, number | string>;
export interface SurveyItem {
  key: string;
  label: string;
  type: Scale | 'frequency' | 'text';
  optional?: boolean;
  since?: typeof CHALLENGE_EXIT_V2;
}

export const EXIT_INSTRUMENT = 'exit-v1';
export const CHALLENGE_EXIT_V2 = 'exit-v2';
export const CHALLENGE_EXIT_INSTRUMENT = 'exit-v3';
const revisions: readonly unknown[] = [EXIT_INSTRUMENT, CHALLENGE_EXIT_V2, CHALLENGE_EXIT_INSTRUMENT];

// An older tab or draft must not replace a more recent saved questionnaire.
export function isOlderExitSurvey(candidate: unknown, saved: unknown) {
  return revisions.indexOf(candidate) < revisions.indexOf(saved);
}

export const TEXT_LIMIT = 1000;
export const { frequencyOptions } = definition;
export const scales: Record<Scale, { max: number; low: string; middle?: string; high: string }> = definition.scales;
export const exitSurveys = definition.exercises as Record<Exercise, SurveyItem[]>;

export function exitInstrument(exercise: Exercise) {
  return exercise === 'challenge' ? CHALLENGE_EXIT_INSTRUMENT : EXIT_INSTRUMENT;
}

// Accept frequency only from the two previous Challenge forms, including tabs still open.
const previousChallengeItems = [...exitSurveys.challenge, ...definition.retiredChallengeItems as SurveyItem[]];

function surveyVersion(exercise: Exercise, instrument: unknown) {
  const current = exitInstrument(exercise);
  if (instrument === current) return { instrument: current, items: exitSurveys[exercise] };
  if (exercise !== 'challenge') return undefined;
  if (instrument === CHALLENGE_EXIT_V2) return { instrument, items: previousChallengeItems };
  if (instrument === EXIT_INSTRUMENT) {
    return { instrument, items: previousChallengeItems.filter(item => !item.since) };
  }
  return undefined;
}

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
  const version = surveyVersion(exercise, raw.instrument);
  if (!version ||
      Object.keys(raw).some(key => key !== 'instrument' && !version.items.some(item => item.key === key))) {
    throw new Error('These answers do not match this exit survey.');
  }
  const answers: SurveyAnswers = { instrument: version.instrument };
  for (const item of version.items) {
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
  const version = surveyVersion(exercise, answers.instrument);
  if (version) {
    summary.instrument = version.instrument;
    for (const item of version.items) {
      const value = answers[item.key];
      if (item.type !== 'text' && validResponse(item, value)) summary[item.key] = value;
    }
  } else if (answers.instrument === undefined) {
    for (const key of ['helpful', 'relevant', 'clarity', 'motivation']) {
      if (validRating(answers[key], 7)) summary[key] = answers[key];
    }
  }
  return summary;
}
