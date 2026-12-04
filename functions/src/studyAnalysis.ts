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

// Each of the six activity versions needs its short check-in before the next
// activity can start.
export function sessionCompleteForProgress(
  _key: SessionKey,
  session: { completedAt?: string; surveySubmittedAt?: string } | undefined,
): boolean {
  return !!session?.completedAt && !!session.surveySubmittedAt;
}

export interface StudyProtocol {
  id: 'web-pilot-v1';
  version: 1;
  assignmentStrategy: AssignmentStrategy;
  exerciseOrder: Intervention[];
  conditionOrder: ['baseline', 'active'];
  sessionOrder: SessionKey[];
}

// Only exerciseOrder varies between runs. The two other orders are derived at
// read time, so they are never written into a participant document.
export type StoredStudyProtocol = Omit<StudyProtocol, 'conditionOrder' | 'sessionOrder'>;

export function protocolForStorage(protocol: StudyProtocol): StoredStudyProtocol {
  return {
    id: protocol.id,
    version: protocol.version,
    assignmentStrategy: protocol.assignmentStrategy,
    exerciseOrder: [...protocol.exerciseOrder],
  };
}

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
  completedAt: string;
  surveySubmittedAt?: string;
  survey?: RatingSummary;
  skippedAt?: string;
  reflectedEventCount?: number;
  skippedEventCount?: number;
}

function baselineEventCounts(data: unknown): {
  reflectedEventCount: number; skippedEventCount: number;
} | Record<string, never> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const events = (data as Record<string, unknown>)['eventReflections'];
  if (!Array.isArray(events)) return {}; // Legacy overall day reflections.
  const skippedEventCount = events.filter((item) =>
    item && typeof item === 'object' && !Array.isArray(item) && item.skipped === true).length;
  return { reflectedEventCount: events.length - skippedEventCount, skippedEventCount };
}

export function summarizeSession(
  key: SessionKey,
  completedAt: string,
  data: unknown,
  survey?: RatingSummary,
  surveySubmittedAt?: string,
  skippedAt?: string,
): SessionAnalysis {
  const [intervention, condition] = key.split('_') as [Intervention, Condition];
  return {
    sessionKey: key,
    intervention,
    condition,
    completedAt,
    ...(surveySubmittedAt ? { surveySubmittedAt } : {}),
    ...(skippedAt ? { skippedAt } : {}),
    ...(key === 'reflection_baseline' ? baselineEventCounts(data) : {}),
    ...(survey ? { survey: {
      helpful: survey.helpful,
      relevant: survey.relevant,
      clarity: survey.clarity,
      motivation: survey.motivation,
    } } : {}),
  };
}
