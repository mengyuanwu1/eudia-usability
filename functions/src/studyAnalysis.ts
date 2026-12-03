// Persisted study design and text-free analysis summaries. Exercise types are
// assigned once per run; each exercise always keeps baseline before active.
export const EXERCISES = ['reflection', 'philosophy', 'challenge'] as const;
export const SESSION_ORDER = [
  'reflection_baseline',
  'reflection_active',
  'philosophy_baseline',
  'philosophy_active',
  'challenge_baseline',
  'challenge_active',
] as const;

export type SessionKey = (typeof SESSION_ORDER)[number];
export type Intervention = (typeof EXERCISES)[number];
export type Condition = 'baseline' | 'active';
export type AssignmentStrategy = 'randomized' | 'fixed_admin' | 'legacy_fixed';

// Calendar reflection is completed by its day-level response. The other five
// activities need their short check-in before the next activity can start.
export function sessionCompleteForProgress(
  key: SessionKey,
  session: { completedAt?: string; surveySubmittedAt?: string } | undefined,
): boolean {
  return !!session?.completedAt &&
    (key === 'reflection_baseline' || !!session.surveySubmittedAt);
}

export interface StudyProtocol {
  id: 'web-pilot-v1';
  version: 1;
  assignmentStrategy: AssignmentStrategy;
  exerciseOrder: Intervention[];
  conditionOrder: ['baseline', 'active'];
  sessionOrder: SessionKey[];
}

export const ANALYSIS_SCHEMA_VERSION = 5 as const;
export function buildProtocol(
  exerciseOrder: readonly Intervention[],
  assignmentStrategy: AssignmentStrategy,
): StudyProtocol {
  if (exerciseOrder.length !== EXERCISES.length ||
    new Set(exerciseOrder).size !== EXERCISES.length ||
    exerciseOrder.some((exercise) => !EXERCISES.includes(exercise))) {
    throw new Error('Invalid exercise assignment');
  }
  return {
    id: 'web-pilot-v1',
    version: 1,
    assignmentStrategy,
    exerciseOrder: [...exerciseOrder],
    conditionOrder: ['baseline', 'active'],
    sessionOrder: exerciseOrder.flatMap((exercise) => [
      `${exercise}_baseline`, `${exercise}_active`,
    ]) as SessionKey[],
  };
}

export const PROTOCOL = buildProtocol(EXERCISES, 'legacy_fixed');

export interface RatingSummary {
  helpful: number;
  relevant: number;
  clarity: number;
  motivation: number;
}

export interface SessionAnalysis {
  sessionKey: SessionKey;
  intervention: Intervention;
  condition: Condition;
  orderIndex: number;
  protocolVersion: 1;
  completedAt: string;
  surveySubmittedAt?: string;
  survey?: RatingSummary;
  skippedAt?: string;
}

export function summarizeSession(
  key: SessionKey,
  completedAt: string,
  data: unknown,
  survey?: RatingSummary,
  surveySubmittedAt?: string,
  protocol: StudyProtocol = PROTOCOL,
  skippedAt?: string,
): SessionAnalysis {
  const [intervention, condition] = key.split('_') as [Intervention, Condition];
  return {
    sessionKey: key,
    intervention,
    condition,
    orderIndex: protocol.sessionOrder.indexOf(key),
    protocolVersion: protocol.version,
    completedAt,
    ...(surveySubmittedAt ? { surveySubmittedAt } : {}),
    ...(skippedAt ? { skippedAt } : {}),
    ...(survey ? { survey: {
      helpful: survey.helpful,
      relevant: survey.relevant,
      clarity: survey.clarity,
      motivation: survey.motivation,
    } } : {}),
  };
}
