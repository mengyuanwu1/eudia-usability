// Shared by the web form and the callable. Keys identify the exercise, independent
// of its position in a participant's randomized study order.
export const COMPARATIVE_INSTRUMENT = 'comparative-v2';
export const COMPARATIVE_TEXT_LIMIT = 2000;
export const COMPARATIVE_EXERCISES = ['challenge', 'reflection', 'philosophy'] as const;
export const GAP_KEYS = ['aspirationAction', 'actionExperience', 'aspirationExperience'] as const;
export const MECHANISM_KEYS = [
  'discovery', 'valueClarification', 'behavioralAdjustment',
  'aspirationRefinement', 'expectationAdjustment', 'acceptance',
] as const;
export const INITIATIVE_KEYS = ['self', 'scheduled', 'context', 'pattern', 'exercise'] as const;
export const FOLLOW_UP_OPTIONS = {
  mostHelpful: [...COMPARATIVE_EXERCISES, 'multiple', 'none'],
  overlap: ['different', 'overlapping', 'both', 'neither', 'unsure'],
  unmetNeeds: ['yes', 'no', 'unsure'],
} as const;
export const FOLLOW_UP_KEYS = ['mostHelpful', 'overlap', 'unmetNeeds', 'sequencingExample'] as const;
export const AGREEMENT_KEYS = [
  'distinctAspects', 'crossExerciseInsights', 'personalization', 'combinedSupport',
] as const;

type Exercise = typeof COMPARATIVE_EXERCISES[number];
type GapAnswer = { choice: Exercise | 'none' } | { choice: 'multiple'; exercises: Exercise[] };
export interface ComparativeAnswers {
  instrument: typeof COMPARATIVE_INSTRUMENT;
  gaps: Record<typeof GAP_KEYS[number], GapAnswer>;
  mechanisms: Record<typeof MECHANISM_KEYS[number], Exercise[] | 'none'>;
  initiative: Record<Exercise, (typeof INITIATIVE_KEYS[number])[] | 'none'>;
  followUpChoices: { [K in keyof typeof FOLLOW_UP_OPTIONS]: (typeof FOLLOW_UP_OPTIONS)[K][number] };
  followUp: Partial<Record<typeof FOLLOW_UP_KEYS[number], string>>;
  complementarity: Record<typeof AGREEMENT_KEYS[number], number>;
}

function fields(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) {
    throw new Error('These answers do not match the comparative feedback survey.');
  }
  return value as Record<string, unknown>;
}

function requiredItems<K extends string, T>(
  value: unknown, keys: readonly K[], parse: (answer: unknown) => T,
): Record<K, T> {
  const raw = fields(value, keys);
  return Object.fromEntries(keys.map(key => [key, parse(raw[key])])) as Record<K, T>;
}

function selections<T extends string>(value: unknown, options: readonly T[], minimum = 1): T[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > options.length) {
    throw new Error(minimum === 2 ? 'Specify at least two exercises.' : 'Choose at least one option.');
  }
  // Canonical order makes retries independent of the order boxes were checked.
  const selected = options.filter(option => value.includes(option));
  if (selected.length !== value.length) throw new Error('Choose distinct options from the list.');
  return selected;
}

function parseGap(value: unknown): GapAnswer {
  const raw = fields(value, ['choice', 'exercises']);
  if (raw.choice === 'multiple') {
    return { choice: 'multiple', exercises: selections(raw.exercises, COMPARATIVE_EXERCISES, 2) };
  }
  const choice = raw.choice === 'none' ? 'none' : COMPARATIVE_EXERCISES.find(id => id === raw.choice);
  if (!choice || 'exercises' in raw) throw new Error('Choose one response for each gap.');
  return { choice };
}

function singleChoice<T extends string>(value: unknown, options: readonly T[]): T {
  const choice = options.find(option => option === value);
  if (!choice) throw new Error('Choose one response for each follow-up question.');
  return choice;
}

export function parseComparativeAnswers(value: unknown): ComparativeAnswers {
  const raw = fields(value, [
    'instrument', 'gaps', 'mechanisms', 'initiative', 'followUpChoices', 'followUp', 'complementarity',
  ]);
  if (raw.instrument !== COMPARATIVE_INSTRUMENT) throw new Error('Unknown comparative survey.');
  const choices = fields(raw.followUpChoices, Object.keys(FOLLOW_UP_OPTIONS));
  const responses = fields(raw.followUp === undefined ? {} : raw.followUp, FOLLOW_UP_KEYS);
  const followUp: ComparativeAnswers['followUp'] = {};
  for (const key of FOLLOW_UP_KEYS) {
    const text = responses[key];
    if (text === undefined) continue;
    if (typeof text !== 'string' || text.length > COMPARATIVE_TEXT_LIMIT) {
      throw new Error(`Written responses must be at most ${COMPARATIVE_TEXT_LIMIT} characters.`);
    }
    if (text.trim()) followUp[key] = text.trim();
  }
  return {
    instrument: COMPARATIVE_INSTRUMENT,
    gaps: requiredItems(raw.gaps, GAP_KEYS, parseGap),
    mechanisms: requiredItems(raw.mechanisms, MECHANISM_KEYS, answer =>
      answer === 'none' ? 'none' : selections(answer, COMPARATIVE_EXERCISES)),
    initiative: requiredItems(raw.initiative, COMPARATIVE_EXERCISES, answer =>
      answer === 'none' ? 'none' : selections(answer, INITIATIVE_KEYS)),
    followUpChoices: {
      mostHelpful: singleChoice(choices.mostHelpful, FOLLOW_UP_OPTIONS.mostHelpful),
      overlap: singleChoice(choices.overlap, FOLLOW_UP_OPTIONS.overlap),
      unmetNeeds: singleChoice(choices.unmetNeeds, FOLLOW_UP_OPTIONS.unmetNeeds),
    },
    followUp,
    complementarity: requiredItems(raw.complementarity, AGREEMENT_KEYS, answer => {
      if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 1 || answer > 7) {
        throw new Error('Rate each statement on the 1–7 scale.');
      }
      return answer;
    }),
  };
}
