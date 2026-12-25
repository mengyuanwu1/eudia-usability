import { reflectionEvidence, TAKEAWAY_LIMIT, type ReflectionComparison, type ReflectionFocus } from '../functions/src/reflectionEvidence';
import { COMPARATIVE_INSTRUMENT, parseComparativeAnswers, type ComparativeAnswers, type ComparativeAnswersV2 } from '../functions/src/comparativeFeedback';
import { validateExitSurvey, type SurveyAnswers } from '../functions/src/exitSurvey';
import type { ChallengeDiscovery, DiscoveryOpening } from '../functions/src/challengeDiscovery';
export type { SurveyAnswers } from '../functions/src/exitSurvey';
import { FirebaseError, getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithCustomToken,
  signOut,
  type User,
} from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { PHILOSOPHERS, type PhilosopherRecommendation } from '../functions/src/studyPhilosopherCatalog';
import { guidedPhilosophyReply, type PhilosophyExperience, type PhilosophyStance } from '../functions/src/philosophyExperience';
import { guidedDialogue, guidedInquiry, matchInquiry, type PhilosophyInquiry, type PhilosophyStage } from '../functions/src/philosophyDialogue';

export const DOMAINS = [
  'Work & Learning',
  'Leisure & Enjoyment',
  'Relationships',
  'Growth & Well-being',
] as const;

export type Domain = (typeof DOMAINS)[number];
export type DomainSummaries = Record<Domain, string>;
export interface QuadrantGapArea {
  gapRating: { userInput: number; modelPredict?: number };
  gapExisting: { userInput: string; modelPredict?: string };
}
export interface ActionItem { id: string; text: string }
export interface RankedActionItem extends ActionItem { rank: number }
export interface QuadrantGapActions {
  modelPredict?: ActionItem[];
  userInput?: RankedActionItem[];
}
export interface QuadrantGapRecord {
  alignment: Record<Domain, QuadrantGapArea>;
  importanceOrder?: Domain[];
  actions?: QuadrantGapActions;
}
/** Transient model response; canonical Firestore stores it within alignment. */
export type QuadrantGapInsights = Record<Domain, { gap: string }>;
export interface QuadrantGapSuggestion {
  alignment: Record<Domain, number>;
  insights: QuadrantGapInsights;
}
export type SessionKey =
  | 'reflection_baseline'
  | 'reflection_active'
  | 'philosophy_baseline'
  | 'philosophy_active'
  | 'challenge_baseline'
  | 'challenge_active';

export const SESSION_ORDER: SessionKey[] = [
  'reflection_baseline',
  'reflection_active',
  'philosophy_baseline',
  'philosophy_active',
  'challenge_baseline',
  'challenge_active',
];

export interface ParticipantProfile {
  bestPossibleSelf: { writeup: string; domains: DomainSummaries };
  currentSelf?: { writeup: string; domains: DomainSummaries };
  quadrantGap?: QuadrantGapRecord;
  calendarByDate?: Record<string, CalendarDay>;
}

export interface BestPossibleSelfDraft {
  writeup: string;
  domains?: DomainSummaries;
  updatedAt?: string;
}

export type OnboardingProgressStage =
  | 'intro' | 'imagery' | 'essay' | 'domains'
  | 'current_self' | 'current_self_domains' | 'quadrant_gap' | 'quadrant_actions';

export interface OnboardingProgressInput {
  stage: OnboardingProgressStage;
  bestPossibleSelf?: { writeup?: string; domains?: DomainSummaries };
  currentSelf?: { writeup?: string; domains?: DomainSummaries };
  quadrantGap?: Partial<QuadrantGapRecord>;
}

export interface OnboardingProgressDraft {
  stage?: OnboardingProgressStage;
  bestPossibleSelf?: BestPossibleSelfDraft;
  currentSelf?: { writeup?: string; domains?: DomainSummaries; updatedAt?: string };
  quadrantGap?: Partial<QuadrantGapRecord> & { updatedAt?: string };
  updatedAt?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  notes?: string;
  dateKey?: string;
}

export interface BaselineEventReflection {
  eventId: string;
  reflection?: string;
  skipped: boolean;
}

export interface BaselineReflectionData {
  day: string;
  selectedEventIds?: string[];
  eventReflections: BaselineEventReflection[];
}

export interface LegacyBaselineReflectionData {
  day: string;
  reflection: string;
}

export interface CalendarDay {
  events: CalendarEvent[];
  savedAt: string;
  editedAt?: string;
  wakeTime?: string;
  bedTime?: string;
}

export interface CalendarSetupDraft {
  dateKey: string;
  wakeTime: string;
  bedTime: string;
  savedAt: string;
}

export type ReflectionActivePhase = 'during' | 'alignment' | 'now' | 'chat';
export type { ReflectionFocus } from '../functions/src/reflectionEvidence';

export interface ReflectionActiveDraft {
  day: string;
  selectedEventIds?: string[];
  phase: ReflectionActivePhase;
  affectSkipped?: boolean;
  eventReflections: Record<string, {
    skipped?: true;
    affectDuring?: number;
    arousalDuring?: number;
    meaningRating?: number;
    alignment?: number;
    affectNow?: number;
    arousalNow?: number;
    meaningNote?: string;
  }>;
  messages?: ChatMessage[];
  comparison?: ReflectionComparison;
  suggestedTakeaway?: string;
  updatedAt: string;
}

export interface Demographics {
  birthDate: string;
  gender: string;
  country: string;
  education: string;
}

export type ExerciseKind = 'reflection' | 'philosophy' | 'challenge';
export type ConditionPreference = 'baseline' | 'active' | 'same';

export interface StudyProtocol {
  id: 'web-pilot-v1';
  version: 1;
  assignmentStrategy: 'randomized' | 'fixed_admin' | 'legacy_fixed';
  exerciseOrder: ExerciseKind[];
  conditionOrder: ['baseline', 'active'];
  sessionOrder: SessionKey[];
}

const fixedProtocol = (): StudyProtocol => ({
  id: 'web-pilot-v1',
  version: 1,
  assignmentStrategy: 'legacy_fixed',
  exerciseOrder: ['reflection', 'philosophy', 'challenge'],
  conditionOrder: ['baseline', 'active'],
  sessionOrder: [...SESSION_ORDER],
});

function randomizedDemoProtocol(): StudyProtocol {
  const exerciseOrder: ExerciseKind[] = ['reflection', 'philosophy', 'challenge'];
  for (let index = exerciseOrder.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [exerciseOrder[index], exerciseOrder[swap]] = [exerciseOrder[swap], exerciseOrder[index]];
  }
  return {
    ...fixedProtocol(), assignmentStrategy: 'randomized', exerciseOrder,
    sessionOrder: exerciseOrder.flatMap((exercise) =>
      [`${exercise}_baseline`, `${exercise}_active`] as SessionKey[]),
  };
}

export type ComparativeInput = {
  [K in Exclude<keyof ComparativeAnswers, 'instrument'>]: Partial<ComparativeAnswers[K]>;
};

// Earlier runs used a version preference for each exercise. Skips have no answers.
type StoredComparativeAnswers = ComparativeAnswers | ComparativeAnswersV2 | {
  instrument?: never;
  preferredExercise?: ExerciseKind;
  preferredConditionByExercise?: Record<ExerciseKind, ConditionPreference>;
  comment?: string;
};

export type ComparativeFeedback = StoredComparativeAnswers & {
  submittedAt: string;
  skippedAt?: string;
};

export interface StudySession {
  data: unknown;
  completedAt: string;
  editedAt?: string;
  survey?: SurveyAnswers;
  surveySubmittedAt?: string;
  skippedAt?: string;
}

export function sessionCompleteForProgress(_key: SessionKey, session: StudySession | undefined): boolean {
  return !!session?.completedAt && !!session.surveySubmittedAt;
}

export interface StudyState {
  protocol: StudyProtocol;
  onboarding?: ParticipantProfile;
  onboardingDraft?: OnboardingProgressDraft;
  onboardingSavedAt?: string;
  calendarSkippedAt?: string;
  calendarSetupDraft?: CalendarSetupDraft;
  reflectionActiveDraft?: ReflectionActiveDraft;
  challengeActiveDraft?: ChallengeActiveDraft;
  participant?: {
    source: 'prolific' | 'preview';
    prolificPid?: string;
    demographics?: Demographics;
  };
  startedAt?: string;
  completedAt?: string;
  calendarEvents: CalendarEvent[];
  sessions: Partial<Record<SessionKey, StudySession>>;
  surveys?: {
    postIntervention?: Partial<Record<SessionKey, { answers: SurveyAnswers; submittedAt: string; skippedAt?: string }>>;
    comparative?: { answers: StoredComparativeAnswers; submittedAt: string; skippedAt?: string };
  };
  comparativeFeedback?: ComparativeFeedback;
  launchContext?: StoredLaunchContext;
}

export interface LaunchContext {
  prolificPid?: string;
  source: 'prolific' | 'preview';
  error?: string;
}

export interface StoredLaunchContext extends LaunchContext {
  verified: false;
  capturedAt: string;
}

export type StudyEventName =
  | 'study_screen_view'
  | 'activity_started'
  | 'activity_completed'
  | 'survey_submitted'
  | 'calendar_saved'
  | 'onboarding_saved'
  | 'ai_request'
  | 'challenge_started'
  | 'challenge_returned'
  | 'completion_redirect'
  | 'study_resumed'
  | 'visibility_changed'
  | 'admin_skip'
  | 'comparative_feedback_submitted';

export interface StudyEventMetadata {
  screen?: 'signin' | 'details' | 'onboarding' | 'onboarding_intro' | 'onboarding_imagery' |
    'onboarding_essay' | 'onboarding_domains' | 'onboarding_current_self' |
    'onboarding_current_self_domains' |
    'onboarding_quadrant_gap' | 'onboarding_quadrant_actions' | 'calendar' | 'session' | 'survey' | 'comparative' | 'complete';
  sessionKey?: SessionKey;
  count?: number;
  operation?: 'categorize_bps' | 'categorize_current_self' | 'recommend_philosopher' | 'philosophy_turn' |
    'reflection_turn' | 'challenge_discovery' | 'generate_challenge' | 'challenge_turn' | 'transcribe_bps' | 'suggest_quadrant_gap' | 'suggest_aligned_actions';
  outcome?: 'success' | 'error' | 'done' | 'partly' | 'not_today';
  visibility?: 'visible' | 'hidden';
  latencyMs?: number;
  elapsedSeconds?: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type { PhilosopherOption, PhilosopherRecommendation } from '../functions/src/studyPhilosopherCatalog';

export interface GeneratedChallenge {
  title: string;
  action: string;
  why: string;
  durationMinutes: 5;
}

export type { ChallengeDiscovery, DiscoveryOpening } from '../functions/src/challengeDiscovery';

export interface ChallengeActiveDraft {
  discovery?: ChallengeDiscovery;
  phase: 'proposal' | 'chat';
  proposal: GeneratedChallenge;
  actions?: QuadrantGapActions;
  action?: string;
  outcome?: 'done' | 'partly' | 'not_today';
  note?: string;
  startedAt?: string;
  returnedAt?: string;
  messages?: ChatMessage[];
  chatUnavailableAt?: string;
  updatedAt: string;
}

export interface ChallengeTurnInput {
  proposal: GeneratedChallenge;
  action: string;
  outcome: 'done' | 'partly' | 'not_today';
  note?: string;
  startedAt: string;
  returnedAt: string;
  messages: ChatMessage[];
}

export interface StudyUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  isAdmin: boolean;
}

export const getPhilosophers = () => PHILOSOPHERS;

const backendMode =
  import.meta.env.VITE_STUDY_BACKEND_MODE ?? (import.meta.env.DEV ? 'demo' : 'firebase');
const STORAGE_KEY = 'eudia-study-web-v1';
const LAUNCH_KEY = 'eudia-study-prolific-launch-v1';
const PARTICIPANT_PID_KEY = 'eudia-study-participant-pid-v1';
const PARTICIPANT_UID_PATTERN = /^study-participant-[0-9a-f]{64}$/;
const USERNAME_ALIAS_DOMAIN = 'users.eudia.invalid';
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000;
const ADMIN_UIDS = new Set([
  'study-admin-eudia-millie',
  'study-admin-eudia-ryan',
  'study-admin-eudia-orson',
  'study-admin-eudia-grace',
  'study-admin-eudia-annie',
  'study-admin-eudia-test',
]);

function validProlificPid(value: string | null): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized && /^[0-9a-f]{24}$/.test(normalized) ? normalized : undefined;
}

export function normalizeProlificPid(value: string): string {
  const normalized = validProlificPid(value);
  if (!normalized) throw new Error('Enter the 24-character Prolific ID from your study page.');
  return normalized;
}

function captureLaunchContext(): LaunchContext {
  if (typeof window === 'undefined') return { source: 'preview' };
  const url = new URL(window.location.href);
  const names = ['PROLIFIC_PID', 'STUDY_ID', 'SESSION_ID'] as const;
  const hasQuery = names.some((name) => url.searchParams.has(name));
  if (hasQuery) {
    const prolificPid = validProlificPid(url.searchParams.get('PROLIFIC_PID'));
    const context: LaunchContext = prolificPid
      ? { prolificPid, source: 'prolific' }
      : { source: 'preview', error: 'Invalid Prolific participant link.' };
    if (context.source === 'prolific') {
      sessionStorage.setItem(LAUNCH_KEY, JSON.stringify(context));
    } else {
      sessionStorage.removeItem(LAUNCH_KEY);
    }
    for (const name of names) url.searchParams.delete(name);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    return context;
  }
  try {
    const raw = sessionStorage.getItem(LAUNCH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const prolificPid = validProlificPid(
        typeof parsed.prolificPid === 'string' ? parsed.prolificPid : null,
      );
      const context: LaunchContext = {
        prolificPid,
        source: 'prolific',
      };
      if (prolificPid) return context;
      sessionStorage.removeItem(LAUNCH_KEY);
    }
  } catch {
    // Invalid cached launch metadata is ignored; no raw URL is retained.
  }
  return { source: 'preview' };
}

let launchContext = captureLaunchContext();
export function getLaunchContext(): LaunchContext {
  return { ...launchContext };
}

export function getParticipantPid(): string {
  if (launchContext.source === 'prolific' && launchContext.prolificPid) {
    return launchContext.prolificPid;
  }
  if (typeof window === 'undefined') return '';
  return validProlificPid(sessionStorage.getItem(PARTICIPANT_PID_KEY)) ?? '';
}

/** Remember a typed ID without treating it as proof of a paid Prolific launch. */
export function setParticipantPid(value: string): LaunchContext {
  const prolificPid = normalizeProlificPid(value);
  if (launchContext.source === 'prolific' && launchContext.prolificPid !== prolificPid) {
    throw new Error('This ID does not match your Prolific study link. Use the ID shown in Prolific.');
  }
  if (typeof window !== 'undefined') sessionStorage.setItem(PARTICIPANT_PID_KEY, prolificPid);
  if (launchContext.source !== 'prolific') {
    launchContext = { source: 'preview' };
  }
  return getLaunchContext();
}
const emptyState = (): StudyState => ({
  protocol: randomizedDemoProtocol(),
  participant: {
    source: launchContext.source,
    ...(launchContext.prolificPid ? { prolificPid: launchContext.prolificPid } : {}),
  },
  startedAt: new Date().toISOString(),
  calendarEvents: [],
  sessions: {},
});

function savedCalendarDays(value: unknown): Record<string, CalendarDay> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([dateKey, day]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(dateKey) && day && typeof day === 'object' &&
    !Array.isArray(day) && Array.isArray((day as CalendarDay).events)));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function textField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function domainSummaries(value: unknown): DomainSummaries {
  const fields = record(value);
  return Object.fromEntries(DOMAINS.map((domain) => [domain, textField(fields[domain])])) as DomainSummaries;
}

function gapInsights(value: unknown): Record<Domain, { gap: string }> | undefined {
  const fields = record(value);
  if (DOMAINS.some((domain) => {
    const item = record(fields[domain]);
    return !textField(item.gap).trim();
  })) return undefined;
  return Object.fromEntries(DOMAINS.map((domain) => {
    const item = record(fields[domain]);
    return [domain, { gap: textField(item.gap) }];
  })) as Record<Domain, { gap: string }>;
}

function completeAlignment(value: unknown): Record<Domain, number> | undefined {
  const fields = record(value);
  if (DOMAINS.some((domain) => !Number.isInteger(fields[domain]) ||
    (fields[domain] as number) < 1 || (fields[domain] as number) > 5)) return undefined;
  return Object.fromEntries(DOMAINS.map((domain) => [domain, fields[domain]])) as Record<Domain, number>;
}

function importanceOrder(value: unknown): Domain[] | undefined {
  if (!Array.isArray(value) || value.length !== DOMAINS.length ||
    value.some((domain) => !DOMAINS.includes(domain as Domain)) ||
    new Set(value).size !== DOMAINS.length) return undefined;
  return [...value] as Domain[];
}

function actionItems(value: unknown): ActionItem[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 5).flatMap((entry) => {
    const item = record(entry);
    return typeof item.id === 'string' && /^action-[1-5]$/.test(item.id) &&
      typeof item.text === 'string' && item.text.length <= 500
      ? [{ id: item.id, text: item.text }] : [];
  });
}

function normalizeGapRecord(value: unknown): QuadrantGapRecord {
  const raw = record(value);
  const rawAlignment = record(raw.alignment);
  const legacySuggested = completeAlignment(raw.suggestedAlignment);
  const legacyInsights = gapInsights(raw.insights);
  const legacyOverrides = record(raw.editedGaps);
  const alignment = Object.fromEntries(DOMAINS.map((domain) => {
    const section = record(rawAlignment[domain]);
    const rating = record(section.gapRating);
    const existing = record(section.gapExisting);
    const legacyRating = rawAlignment[domain];
    const userRating = typeof rating.userInput === 'number' ? rating.userInput
      : typeof legacyRating === 'number' ? legacyRating : 0;
    const modelRating = typeof rating.modelPredict === 'number' ? rating.modelPredict
      : legacySuggested?.[domain];
    const userGap = typeof existing.userInput === 'string' ? existing.userInput
      : typeof legacyOverrides[domain] === 'string' ? legacyOverrides[domain] as string
        : legacyInsights?.[domain]?.gap ?? '';
    const modelGap = typeof existing.modelPredict === 'string' ? existing.modelPredict
      : legacyInsights?.[domain]?.gap;
    return [domain, {
      gapRating: { userInput: userRating, ...(modelRating !== undefined ? { modelPredict: modelRating } : {}) },
      gapExisting: { userInput: userGap, ...(modelGap !== undefined ? { modelPredict: modelGap } : {}) },
    }];
  })) as Record<Domain, QuadrantGapArea>;
  const rawActions = record(raw.actions);
  const predictedActions = actionItems(rawActions.modelPredict);
  const rankedActions = Array.isArray(rawActions.userInput)
    ? rawActions.userInput.slice(0, 5).flatMap((entry) => {
      const item = record(entry);
      return typeof item.id === 'string' && /^action-[1-5]$/.test(item.id) &&
        typeof item.text === 'string' && item.text.length <= 500 &&
        typeof item.rank === 'number' && Number.isInteger(item.rank)
        ? [{ id: item.id, text: item.text, rank: item.rank }] : [];
    }) : [];
  const order = importanceOrder(raw.importanceOrder);
  return {
    alignment,
    ...(order ? { importanceOrder: order } : {}),
    ...(raw.actions ? { actions: {
      ...(rawActions.modelPredict !== undefined ? { modelPredict: predictedActions } : {}),
      ...(rawActions.userInput !== undefined ? { userInput: rankedActions } : {}),
    } } : {}),
  };
}

function normalizeProfile(value: unknown): ParticipantProfile | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = record(value);
  const bestPossibleSelf = record(raw.bestPossibleSelf);
  const currentSelf = record(raw.currentSelf);
  const gap = record(raw.quadrantGap);
  return {
    bestPossibleSelf: {
      writeup: textField('writeup' in bestPossibleSelf ? bestPossibleSelf.writeup : raw.essay),
      domains: domainSummaries(bestPossibleSelf.domains ?? raw.domains),
    },
    ...(raw.currentSelf ? { currentSelf: {
      writeup: textField('writeup' in currentSelf ? currentSelf.writeup : currentSelf.essay),
      domains: domainSummaries(currentSelf.domains),
    } } : {}),
    ...(raw.quadrantGap ? { quadrantGap: normalizeGapRecord(gap) } : {}),
    calendarByDate: savedCalendarDays(raw.calendarByDate),
  };
}

function normalizeCalendarSetupDraft(value: unknown): CalendarSetupDraft | undefined {
  const raw = record(value);
  const { dateKey, wakeTime, bedTime, savedAt } = raw;
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
    typeof wakeTime !== 'string' || typeof bedTime !== 'string' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(wakeTime) ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(bedTime) ||
    typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) return undefined;
  const date = new Date(`${dateKey}T12:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === dateKey
    ? { dateKey, wakeTime, bedTime, savedAt } : undefined;
}

function normalizeReflectionActiveDraft(value: unknown): ReflectionActiveDraft | undefined {
  const raw = record(value);
  if (typeof raw.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day) ||
    !['during', 'alignment', 'now', 'chat'].includes(String(raw.phase)) ||
    typeof raw.updatedAt !== 'string' || !Number.isFinite(Date.parse(raw.updatedAt)) ||
    !raw.eventReflections || typeof raw.eventReflections !== 'object' ||
    Array.isArray(raw.eventReflections)) return undefined;
  return raw as unknown as ReflectionActiveDraft;
}

function normalizeProgressDraft(value: unknown): OnboardingProgressDraft | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = record(value);
  const bestPossibleSelf = record(raw.bestPossibleSelf);
  const currentSelf = record(raw.currentSelf);
  const gap = record(raw.quadrantGap);
  return {
    ...(typeof raw.stage === 'string' ? { stage: raw.stage as OnboardingProgressStage } : {}),
    ...(raw.bestPossibleSelf ? { bestPossibleSelf: {
      writeup: textField('writeup' in bestPossibleSelf ? bestPossibleSelf.writeup : bestPossibleSelf.essay),
      ...(bestPossibleSelf.domains ? { domains: domainSummaries(bestPossibleSelf.domains) } : {}),
      ...(bestPossibleSelf.updatedAt ? { updatedAt: textField(bestPossibleSelf.updatedAt) } : {}),
    } } : {}),
    ...(raw.currentSelf ? { currentSelf: {
      ...(('writeup' in currentSelf || 'essay' in currentSelf)
        ? { writeup: textField('writeup' in currentSelf ? currentSelf.writeup : currentSelf.essay) } : {}),
      ...(currentSelf.domains ? { domains: domainSummaries(currentSelf.domains) } : {}),
      ...(currentSelf.updatedAt ? { updatedAt: textField(currentSelf.updatedAt) } : {}),
    } } : {}),
    ...(raw.quadrantGap ? { quadrantGap: {
      ...normalizeGapRecord(gap),
      ...(gap.updatedAt ? { updatedAt: textField(gap.updatedAt) } : {}),
    } } : {}),
    ...(raw.updatedAt ? { updatedAt: textField(raw.updatedAt) } : {}),
  };
}

function demoState(): StudyState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return saveDemoState(emptyState());
    const parsed = JSON.parse(raw) as Partial<StudyState>;
    return {
      protocol: parsed.protocol ?? fixedProtocol(),
      onboarding: normalizeProfile(parsed.onboarding),
      onboardingDraft: normalizeProgressDraft(parsed.onboardingDraft),
      onboardingSavedAt: parsed.onboardingSavedAt,
      calendarSkippedAt: parsed.calendarSkippedAt,
      calendarSetupDraft: normalizeCalendarSetupDraft(parsed.calendarSetupDraft),
      reflectionActiveDraft: normalizeReflectionActiveDraft(parsed.reflectionActiveDraft),
      challengeActiveDraft: parsed.challengeActiveDraft,
      participant: parsed.participant,
      startedAt: parsed.startedAt,
      completedAt: parsed.completedAt,
      calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [],
      sessions: parsed.sessions ?? {},
      surveys: parsed.surveys,
      comparativeFeedback: parsed.comparativeFeedback,
      launchContext: parsed.launchContext,
    };
  } catch {
    return saveDemoState(emptyState());
  }
}

function saveDemoState(state: StudyState): StudyState {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  return state;
}

function authInstance() {
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
    const appId = import.meta.env.VITE_FIREBASE_APP_ID;
    const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
    const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
    if (!projectId || !appId || !apiKey || !authDomain) {
      throw new Error('Study backend configuration is missing. Contact the study team.');
    }
    const app = getApps().length
      ? getApp()
      : initializeApp({ projectId, appId, apiKey, authDomain });
    return getAuth(app);
}

function publicUser(user: User, isAdmin = false): StudyUser {
  const username = studyUsername(user) ?? user.displayName;
  return {
    uid: user.uid,
    displayName: username ?? (isAdmin ? 'Study admin' : 'Study participant'),
    email: null,
    photoURL: null,
    isAdmin,
  };
}

function studyUsername(user: User): string | null {
  const suffix = `@${USERNAME_ALIAS_DOMAIN}`;
  const username = user.email?.endsWith(suffix) ? user.email.slice(0, -suffix.length) : '';
  return /^[a-z][a-z0-9_-]{2,29}$/.test(username) ? username : null;
}

function claimedAdmin(user: User, claim: unknown, claimedUsername: unknown): boolean {
  const username = studyUsername(user);
  return claim === true && ADMIN_UIDS.has(user.uid) && username !== null &&
    user.uid === `study-admin-${username}` && claimedUsername === username;
}

export function normalizeStudyUsername(value: string): string {
  const username = value.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_-]{2,29}$/.test(username)) {
    throw new Error('Use 3–30 letters, numbers, underscores, or hyphens, starting with a letter.');
  }
  return username;
}

export function studyAuthError(cause: unknown, action: 'participant' | 'admin' = 'participant'): string {
  if (cause instanceof FirebaseError) {
    if (cause.code === 'auth/too-many-requests' || cause.code === 'functions/resource-exhausted') return 'Too many attempts. Wait a little and try again.';
    if (cause.code === 'auth/network-request-failed') return 'Could not connect. Check your connection and try again.';
    if (cause.code === 'functions/invalid-argument') return action === 'admin'
      ? 'Enter one of the assigned admin usernames.' : 'Enter a valid 24-character Prolific ID.';
    if (cause.code === 'functions/failed-precondition') {
      if (action === 'admin') return 'Admin account configuration is invalid. Contact the study team.';
      return cause.message.includes('already used for a preview')
        ? 'This ID was already used for a preview. Contact the study team before a paid study.'
        : 'This study ID has conflicting saved details. Contact the study team.';
    }
    if (cause.code === 'functions/permission-denied') return action === 'admin'
      ? 'This admin preview cannot be opened. Contact the study team.'
      : 'Sign out of the admin account before opening a participant study.';
    if (cause.code === 'auth/invalid-custom-token' || cause.code === 'functions/internal') return action === 'admin'
      ? 'Could not open the admin preview. Try again or contact the study team.'
      : 'Could not verify this Prolific ID. Try again or contact the study team.';
    if (cause.code === 'functions/unavailable') return 'The study is temporarily unavailable. Please try again.';
    return 'Could not complete this request. Please try again.';
  }
  return cause instanceof Error ? cause.message : 'Could not complete this request. Please try again.';
}

let resolvingUser: Promise<StudyUser | null> | null = null;

export async function getCurrentUser(): Promise<StudyUser | null> {
  if (backendMode === 'demo') {
    return { uid: 'demo', displayName: 'Demo participant', email: null, photoURL: null, isAdmin: false };
  }
  if (!resolvingUser) {
    resolvingUser = (async () => {
      const auth = authInstance();
      const user = await new Promise<User | null>((resolve) => {
        let unsubscribe = () => {};
        unsubscribe = onAuthStateChanged(auth, (current) => {
          unsubscribe();
          resolve(current);
        }, () => {
          unsubscribe();
          resolve(null);
        });
      });
      if (!user) return null;
      const token = await user.getIdTokenResult();
      if (token.signInProvider === 'custom' && token.claims.studyParticipant === true &&
        token.claims.studyAdmin !== true && PARTICIPANT_UID_PATTERN.test(user.uid) &&
        studyUsername(user) === null) {
        return publicUser(user);
      }
      if (token.signInProvider === 'custom' && token.claims.studyParticipant !== true &&
        claimedAdmin(user, token.claims.studyAdmin, token.claims.studyAdminUsername)) {
        if (!Number.isFinite(Date.parse(token.authTime)) ||
          Date.now() - Date.parse(token.authTime) >= ADMIN_SESSION_MS) {
          await signOut(auth);
          return null;
        }
        return publicUser(user, true);
      }
      await signOut(auth);
      return null;
    })().finally(() => {
      resolvingUser = null;
    });
  }
  return resolvingUser;
}

export async function signIn(): Promise<StudyUser> {
  if (backendMode === 'demo') return (await getCurrentUser())!;
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in to continue.');
  return user;
}

export async function signInStudyParticipant(prolificPidInput: string): Promise<StudyUser> {
  const prolificPid = normalizeProlificPid(prolificPidInput);
  if (launchContext.source === 'prolific' && launchContext.prolificPid !== prolificPid) {
    throw new Error('This ID does not match your Prolific study link. Use the ID shown in Prolific.');
  }
  if (backendMode === 'demo') {
    setParticipantPid(prolificPid);
    return (await getCurrentUser())!;
  }
  const auth = authInstance();
  const paidLaunch = launchContext.source === 'prolific' && launchContext.prolificPid === prolificPid
    ? { source: 'prolific' as const, prolificPid }
    : undefined;
  const fn = httpsCallable<
    { prolificPid: string; launchContext?: { source: 'prolific'; prolificPid: string } },
    { token: string; prolificPid: string; source: 'preview' | 'prolific' }
  >(getFunctions(getApp(), 'us-central1'), 'studyParticipantLogin');
  const result = await fn({ prolificPid, ...(paidLaunch ? { launchContext: paidLaunch } : {}) });
  if (normalizeProlificPid(result.data.prolificPid) !== prolificPid || !result.data.token) {
    throw new Error('Study sign-in returned an invalid session. Contact the study team.');
  }
  const credentials = await signInWithCustomToken(auth, result.data.token);
  const token = await credentials.user.getIdTokenResult(true);
  if (token.signInProvider !== 'custom' || token.claims.studyParticipant !== true ||
    token.claims.studyAdmin === true || !PARTICIPANT_UID_PATTERN.test(credentials.user.uid) ||
    studyUsername(credentials.user) !== null) {
    await signOut(auth);
    throw new Error('Study sign-in could not be verified. Contact the study team.');
  }
  setParticipantPid(prolificPid);
  return publicUser(credentials.user);
}

export async function signInStudyAdmin(usernameInput: string): Promise<StudyUser> {
  const username = normalizeStudyUsername(usernameInput);
  if (!ADMIN_UIDS.has(`study-admin-${username}`)) throw new Error('Enter your study admin username.');
  if (backendMode === 'demo') return (await getCurrentUser())!;
  const auth = authInstance();
  const fn = httpsCallable<{ username: string }, { token: string; username: string }>(
    getFunctions(getApp(), 'us-central1'), 'studyAdminUsernameLogin');
  const result = await fn({ username });
  if (normalizeStudyUsername(result.data.username) !== username || !result.data.token) {
    throw new Error('Admin sign-in returned an invalid session. Contact the study team.');
  }
  const credentials = await signInWithCustomToken(auth, result.data.token);
  const token = await credentials.user.getIdTokenResult(true);
  if (token.signInProvider !== 'custom' || token.claims.studyParticipant === true ||
    !claimedAdmin(credentials.user, token.claims.studyAdmin, token.claims.studyAdminUsername)) {
    await signOut(auth);
    throw new Error('This admin account is unavailable. Contact the study team.');
  }
  return publicUser(credentials.user, true);
}

export async function signOutStudy(): Promise<void> {
  if (backendMode !== 'demo') await signOut(authInstance());
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem(PARTICIPANT_PID_KEY);
    sessionStorage.removeItem(LAUNCH_KEY);
  }
  launchContext = { source: 'preview' };
}

async function studyUser(): Promise<StudyUser> {
  const user = await getCurrentUser();
  if (!user) throw new Error('Please sign in to continue.');
  return user;
}

async function callStudy<T>(name: string, data: unknown): Promise<T> {
  await studyUser();
  const app = getApp();
  const options = name === 'studyRecommendPhilosopher' || name === 'studyPhilosophyTurn' ||
    name === 'studySuggestQuadrantGap' || name === 'studySuggestAlignedActions' ||
    name === 'studyReflectionTurn' || name === 'studyChallengeTurn' ||
    name === 'studyChallengeDiscoveryTurn' || name === 'studyGenerateChallenge' ||
    name === 'studyCategorizeBps' || name === 'studyCategorizeCurrentSelf'
    ? { timeout: 130000 } : undefined;
  const fn = httpsCallable<unknown, T>(getFunctions(app, 'us-central1'), name, options);
  const result = await fn(data);
  return result.data;
}

function cleanState(value: StudyState): StudyState {
  return {
    protocol: value.protocol ?? fixedProtocol(),
    onboarding: normalizeProfile(value.onboarding),
    onboardingDraft: normalizeProgressDraft(value.onboardingDraft),
    onboardingSavedAt: value.onboardingSavedAt,
    calendarSkippedAt: value.calendarSkippedAt,
    calendarSetupDraft: normalizeCalendarSetupDraft(value.calendarSetupDraft),
    reflectionActiveDraft: normalizeReflectionActiveDraft(value.reflectionActiveDraft),
    challengeActiveDraft: value.challengeActiveDraft,
    participant: value.participant,
    startedAt: value.startedAt,
    completedAt: value.completedAt,
    calendarEvents: Array.isArray(value.calendarEvents) ? value.calendarEvents : [],
    sessions: value.sessions ?? {},
    surveys: value.surveys,
    comparativeFeedback: value.comparativeFeedback,
    launchContext: value.launchContext,
  };
}

export async function getStudy(): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    if (!state.launchContext && launchContext.source === 'prolific') {
      state.launchContext = { ...launchContext, verified: false, capturedAt: new Date().toISOString() };
      saveDemoState(state);
    }
    return state;
  }
  const state = await callStudy<StudyState>('studyGetState', { launchContext });
  return cleanState(state);
}

export async function trackEvent(
  name: StudyEventName,
  metadata: StudyEventMetadata = {},
): Promise<void> {
  if (backendMode === 'demo') return;
  await callStudy<{ ok: true }>('studyLogEvent', { name, metadata });
}

export async function saveOnboarding(data: ParticipantProfile): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    const legacy = state.onboarding?.quadrantGap?.actions ?? state.onboardingDraft?.quadrantGap?.actions;
    return saveDemoState({ ...state, onboardingDraft: undefined,
      onboardingSavedAt: new Date().toISOString(), onboarding: {
      ...data, calendarByDate: state.onboarding?.calendarByDate ?? {},
      ...(legacy && data.quadrantGap ? { quadrantGap: { ...data.quadrantGap, actions: legacy } } : {}),
    } });
  }
  return cleanState(await callStudy<StudyState>('studySaveOnboarding', { data }));
}

export async function saveBestPossibleSelfDraft(
  data: { writeup: string; domains?: DomainSummaries },
): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    if (state.onboarding) {
      return saveDemoState({
        ...state,
        onboardingDraft: undefined,
        onboarding: {
          ...state.onboarding,
          bestPossibleSelf: {
            writeup: data.writeup,
            domains: data.domains ?? state.onboarding.bestPossibleSelf.domains,
          },
        },
      });
    }
    return saveDemoState({
      ...state,
      onboardingDraft: {
        ...state.onboardingDraft,
        bestPossibleSelf: { ...data, updatedAt: new Date().toISOString() },
      },
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveBestPossibleSelfDraft', {
    data: { essay: data.writeup, ...(data.domains ? { domains: data.domains } : {}) },
  }));
}

export async function saveOnboardingProgress(data: OnboardingProgressInput): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    const updatedAt = new Date().toISOString();
    const previousDraft = state.onboardingDraft;
    const previousBps = previousDraft?.bestPossibleSelf;
    const bpsInput = data.bestPossibleSelf;
    const writeup = bpsInput?.writeup ?? previousBps?.writeup ?? state.onboarding?.bestPossibleSelf.writeup;
    const onboardingDraft: OnboardingProgressDraft = {
      ...previousDraft,
      stage: data.stage,
      updatedAt,
      ...(bpsInput && writeup ? {
        bestPossibleSelf: {
          ...previousBps,
          writeup,
          ...(bpsInput.domains !== undefined ? { domains: bpsInput.domains } : {}),
          updatedAt,
        },
      } : {}),
      ...(data.currentSelf ? {
        currentSelf: { ...previousDraft?.currentSelf, ...data.currentSelf, updatedAt },
      } : {}),
      ...(data.quadrantGap ? {
        quadrantGap: { ...previousDraft?.quadrantGap, ...data.quadrantGap, updatedAt },
      } : {}),
    };
    const completeDomains = (domains?: DomainSummaries) =>
      !!domains && DOMAINS.every((domain) => !!domains[domain]?.trim());
    const currentSelf = state.onboarding?.currentSelf && data.currentSelf
      ? {
        writeup: data.currentSelf.writeup || state.onboarding.currentSelf.writeup,
        domains: completeDomains(data.currentSelf.domains)
          ? data.currentSelf.domains! : state.onboarding.currentSelf.domains,
      }
      : state.onboarding?.currentSelf;
    const quadrantGap = state.onboarding?.quadrantGap && data.quadrantGap
      ? {
        alignment: data.quadrantGap.alignment ?? state.onboarding.quadrantGap.alignment,
        importanceOrder: data.quadrantGap.importanceOrder ?? state.onboarding.quadrantGap.importanceOrder,
        actions: data.quadrantGap.actions ?? state.onboarding.quadrantGap.actions,
      }
      : state.onboarding?.quadrantGap;
    const onboarding = state.onboarding ? {
      ...state.onboarding,
      bestPossibleSelf: {
        writeup: bpsInput?.writeup || state.onboarding.bestPossibleSelf.writeup,
        domains: bpsInput?.domains && completeDomains(bpsInput.domains)
          ? bpsInput.domains : state.onboarding.bestPossibleSelf.domains,
      },
      ...(currentSelf ? { currentSelf } : {}),
      ...(quadrantGap ? { quadrantGap } : {}),
    } : undefined;
    return saveDemoState({
      ...state,
      onboardingDraft,
      ...(onboarding ? { onboarding } : {}),
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveOnboardingProgress', { data }));
}

export type AdminSkippableStep = 'onboarding' | 'calendar' | 'session' | 'survey' | 'comparative';

export interface AdminSkipInput {
  step: AdminSkippableStep;
  key?: SessionKey;
  onboarding?: {
    bestPossibleSelf?: { writeup?: string; domains?: DomainSummaries };
    currentSelf?: { writeup?: string; domains?: DomainSummaries };
    quadrantGap?: Omit<Partial<QuadrantGapRecord>, 'alignment'> & {
      alignment?: Partial<Record<Domain, {
        gapRating: Partial<QuadrantGapArea['gapRating']>;
        gapExisting: Partial<QuadrantGapArea['gapExisting']>;
      }>>;
    };
  };
}

export async function adminSkipStep(input: AdminSkipInput): Promise<StudyState> {
  const { step, key } = input;
  if (backendMode === 'demo') {
    const state = demoState();
    const skippedAt = new Date().toISOString();
    if (step === 'onboarding') {
      const emptyDomains = domainSummaries({});
      const savedBps = state.onboarding?.bestPossibleSelf ?? state.onboardingDraft?.bestPossibleSelf;
      const savedCurrent = state.onboarding?.currentSelf ?? state.onboardingDraft?.currentSelf;
      const savedGap = state.onboarding?.quadrantGap ?? state.onboardingDraft?.quadrantGap;
      return saveDemoState({ ...state, onboardingDraft: undefined, onboardingSavedAt: skippedAt,
        onboarding: {
          bestPossibleSelf: {
            writeup: input.onboarding?.bestPossibleSelf?.writeup ?? savedBps?.writeup ?? '',
            domains: input.onboarding?.bestPossibleSelf?.domains ?? savedBps?.domains ?? emptyDomains,
          },
          currentSelf: {
            writeup: input.onboarding?.currentSelf?.writeup ?? savedCurrent?.writeup ?? '',
            domains: input.onboarding?.currentSelf?.domains ?? savedCurrent?.domains ?? emptyDomains,
          },
          quadrantGap: {
            alignment: {
              ...savedGap?.alignment,
              ...input.onboarding?.quadrantGap?.alignment,
            } as Record<Domain, QuadrantGapArea>,
            importanceOrder: input.onboarding?.quadrantGap?.importanceOrder ?? savedGap?.importanceOrder,
            actions: input.onboarding?.quadrantGap?.actions ?? savedGap?.actions,
          },
          calendarByDate: state.onboarding?.calendarByDate ?? {},
        } });
    }
    if (step === 'calendar') return saveDemoState({ ...state,
      calendarSkippedAt: skippedAt, calendarSetupDraft: undefined });
    if ((step === 'session' || step === 'survey') && !key) {
      throw new Error('Choose an activity to skip.');
    }
    if (step === 'session' && key) {
      return saveDemoState({ ...state,
        ...(key === 'reflection_active' ? { reflectionActiveDraft: undefined } : {}),
        ...(key === 'challenge_active' ? { challengeActiveDraft: undefined } : {}),
        sessions: {
          ...state.sessions, [key]: { data: {}, completedAt: skippedAt, skippedAt, ...demoSavedSurvey(state, key) },
        } });
    }
    if (step === 'survey' && key) {
      const session = state.sessions[key];
      if (!session) throw new Error('Finish the activity before its survey.');
      return saveDemoState({ ...state,
        sessions: { ...state.sessions, [key]: {
          ...session, survey: {}, surveySubmittedAt: skippedAt,
        } },
        surveys: { ...state.surveys, postIntervention: {
          ...state.surveys?.postIntervention,
          [key]: { answers: {}, submittedAt: skippedAt, skippedAt },
        } },
      });
    }
    return saveDemoState({ ...state,
      comparativeFeedback: { submittedAt: skippedAt, skippedAt }, completedAt: skippedAt,
      surveys: { ...state.surveys,
        comparative: { answers: {}, submittedAt: skippedAt, skippedAt } },
    });
  }
  return cleanState(await callStudy<StudyState>('studyAdminSkipStep', input));
}

export async function saveDemographics(data: Demographics): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    return saveDemoState({ ...state, participant: {
      source: state.participant?.source ?? 'preview',
      ...(state.participant?.prolificPid
        ? { prolificPid: state.participant.prolificPid } : {}),
      demographics: data,
    } });
  }
  return cleanState(await callStudy<StudyState>('studySaveDemographics', { data }));
}

export async function saveCalendarEvents(events: CalendarEvent[]): Promise<StudyState> {
  if (backendMode === 'demo') return saveDemoState({ ...demoState(), calendarEvents: events });
  return cleanState(await callStudy<StudyState>('studySaveCalendarEvents', { events }));
}

export async function saveCalendarSetup(
  dateKey: string, timing: { wakeTime: string; bedTime: string },
): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    if (!state.onboarding) throw new Error('Finish onboarding first.');
    return saveDemoState({ ...state, calendarSetupDraft: {
      dateKey, ...timing, savedAt: new Date().toISOString(),
    } });
  }
  return cleanState(await callStudy<StudyState>('studySaveCalendarSetup',
    { dateKey, ...timing }));
}

export async function saveCalendarDate(
  dateKey: string, events: CalendarEvent[], timing?: { wakeTime: string; bedTime: string },
): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    if (!state.onboarding) throw new Error('Finish onboarding first.');
    const existing = state.onboarding.calendarByDate?.[dateKey];
    return saveDemoState({
      ...state,
      calendarSetupDraft: undefined,
      onboarding: {
        ...state.onboarding,
        calendarByDate: {
          ...state.onboarding.calendarByDate,
          [dateKey]: { events, savedAt: new Date().toISOString(),
            ...(timing ?? (existing?.wakeTime && existing?.bedTime
              ? { wakeTime: existing.wakeTime, bedTime: existing.bedTime } : {})),
          },
        },
      },
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveCalendarDate',
    { dateKey, events, ...(timing ?? {}) }));
}

export async function updateReflectionCalendarDate(
  dateKey: string, events: CalendarEvent[], timing: { wakeTime: string; bedTime: string },
): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    if (!(await getCurrentUser())?.isAdmin) throw new Error('This reflection has already been submitted.');
    const existing = state.onboarding?.calendarByDate?.[dateKey];
    if (!state.onboarding || !existing) throw new Error('Open a saved calendar date first.');
    const eventIds = new Set(events.map((event) => event.id));
    const baseline = record(state.sessions.reflection_baseline?.data);
    const active = record(state.sessions.reflection_active?.data);
    const activeEvents = Array.isArray(active.events) ? active.events : [];
    const protectedIds = [
      ...(baseline.day === dateKey && typeof baseline.eventId === 'string' ? [baseline.eventId] : []),
      ...(active.day === dateKey ? activeEvents.map((event) => record(event).eventId).filter((id): id is string => typeof id === 'string') : []),
      ...(state.reflectionActiveDraft?.day === dateKey ? Object.keys(state.reflectionActiveDraft.eventReflections) : []),
    ];
    if (protectedIds.some((id) => !eventIds.has(id))) {
      throw new Error('An event used in a reflection cannot be removed.');
    }
    return saveDemoState({ ...state, onboarding: { ...state.onboarding,
      calendarByDate: { ...state.onboarding.calendarByDate,
        [dateKey]: { ...existing, events, wakeTime: timing.wakeTime, bedTime: timing.bedTime,
          editedAt: new Date().toISOString() },
      },
    } });
  }
  return cleanState(await callStudy<StudyState>('studyUpdateReflectionCalendarDate',
    { dateKey, events, ...timing }));
}

function demoSavedSurvey(state: StudyState, key: SessionKey) {
  const saved = state.surveys?.postIntervention?.[key];
  return saved ? { survey: saved.answers, surveySubmittedAt: saved.submittedAt } : {};
}

export async function saveSession(key: SessionKey, data: unknown): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    const previous = state.sessions[key];
    if (previous?.completedAt && !(await getCurrentUser())?.isAdmin) {
      if (JSON.stringify(previous.data) === JSON.stringify(data)) return state;
      throw new Error('This activity has already been submitted.');
    }
    return saveDemoState({
      ...state,
      ...(key === 'reflection_active' ? { reflectionActiveDraft: undefined } : {}),
      ...(key === 'challenge_active' ? { challengeActiveDraft: undefined } : {}),
      sessions: {
        ...state.sessions,
        [key]: { ...previous, ...demoSavedSurvey(state, key), data, completedAt: previous?.completedAt ?? new Date().toISOString() },
      },
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveSession', { key, data }));
}

export async function resetTestSession(key: SessionKey): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    const sessions = { ...state.sessions };
    const postIntervention = { ...state.surveys?.postIntervention };
    delete sessions[key];
    delete postIntervention[key];
    return saveDemoState({
      ...state,
      completedAt: undefined,
      comparativeFeedback: undefined,
      ...(key === 'reflection_active' ? { reflectionActiveDraft: undefined } : {}),
      ...(key === 'challenge_active' ? { challengeActiveDraft: undefined } : {}),
      sessions,
      surveys: { ...state.surveys, postIntervention, comparative: undefined },
    });
  }
  return cleanState(await callStudy<StudyState>('studyResetTestSession', { key }));
}

export async function saveReflectionActiveDraft(data: Omit<ReflectionActiveDraft, 'updatedAt'>): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    return saveDemoState({ ...state,
      reflectionActiveDraft: { ...data,
        ...(data.messages?.length && state.reflectionActiveDraft?.comparison
          ? { comparison: state.reflectionActiveDraft.comparison } : {}),
        ...(data.messages?.at(-1)?.role === 'assistant' && state.reflectionActiveDraft?.suggestedTakeaway
          ? { suggestedTakeaway: state.reflectionActiveDraft.suggestedTakeaway } : {}),
        updatedAt: new Date().toISOString() },
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveReflectionActiveDraft', { data }));
}

export async function updateBaselineReflection(data: BaselineReflectionData | LegacyBaselineReflectionData): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    const previous = state.sessions.reflection_baseline;
    if (!previous?.completedAt || previous.skippedAt || !(await getCurrentUser())?.isAdmin) {
      throw new Error('This day reflection cannot be edited.');
    }
    const previousDay = record(previous.data).day;
    const dayChanged = previousDay !== data.day;
    return saveDemoState({ ...state,
      ...(dayChanged ? { reflectionActiveDraft: undefined } : {}),
      sessions: { ...state.sessions,
        reflection_baseline: { ...previous, data, editedAt: new Date().toISOString() },
      },
    });
  }
  return cleanState(await callStudy<StudyState>('studyUpdateBaselineReflection', { data }));
}

export async function saveSurvey(key: SessionKey, answers: SurveyAnswers): Promise<StudyState> {
  if (backendMode === 'demo') {
    const state = demoState();
    const session = state.sessions[key];
    const admin = (await getCurrentUser())?.isAdmin;
    if (!admin && !session?.completedAt) throw new Error('Finish the session before its survey.');
    if (!admin && session?.surveySubmittedAt) throw new Error('Survey already submitted.');
    answers = validateExitSurvey(key.split('_')[0] as ExerciseKind, answers);
    const submittedAt = state.surveys?.postIntervention?.[key]?.submittedAt ?? new Date().toISOString();
    return saveDemoState({
      ...state,
      surveys: {
        ...state.surveys,
        postIntervention: {
          ...state.surveys?.postIntervention,
          [key]: { answers, submittedAt },
        },
      },
      sessions: session ? {
        ...state.sessions,
        [key]: { ...session, survey: answers, surveySubmittedAt: submittedAt },
      } : state.sessions,
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveSurvey', { key, answers }));
}

export async function saveComparativeFeedback(input: ComparativeInput): Promise<StudyState> {
  const data = parseComparativeAnswers({ instrument: COMPARATIVE_INSTRUMENT, ...input });
  if (backendMode === 'demo') {
    const state = demoState();
    const admin = (await getCurrentUser())?.isAdmin;
    if (!admin && (state.protocol?.sessionOrder ?? SESSION_ORDER).some((key) =>
      !sessionCompleteForProgress(key, state.sessions[key]))) {
      throw new Error('Finish all activities and their check-ins before comparative feedback.');
    }
    if (state.comparativeFeedback && !admin) return state;
    const submittedAt = state.comparativeFeedback?.submittedAt ?? new Date().toISOString();
    return saveDemoState({
      ...state,
      comparativeFeedback: { ...data, submittedAt },
      completedAt: submittedAt,
      surveys: { ...state.surveys, comparative: { answers: data, submittedAt } },
    });
  }
  return cleanState(await callStudy<StudyState>('studySaveComparativeFeedback', { data }));
}

function demoCategories(essay: string, fallbackDomain: Domain | null = 'Growth & Well-being'): DomainSummaries {
  const sentences = essay.match(/[^.!?]+[.!?]?/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const result = Object.fromEntries(DOMAINS.map((domain) => [domain, ''])) as DomainSummaries;
  const patterns: Record<Domain, RegExp> = {
    'Work & Learning': /work|career|job|study|learn|school|business|create|research/i,
    'Leisure & Enjoyment': /leisure|play|fun|travel|hobby|music|art|enjoy|rest/i,
    Relationships: /friend|family|partner|love|community|connect|relationship/i,
    'Growth & Well-being': /grow|health|well|exercise|mind|body|develop|improve/i,
  };
  for (const sentence of sentences) {
    const match = DOMAINS.find((domain) => patterns[domain].test(sentence));
    const domain = match ?? fallbackDomain;
    if (!domain) continue;
    result[domain] = [result[domain], sentence].filter(Boolean).join(' ');
  }
  return result;
}

export async function categorizeBps(essay: string): Promise<DomainSummaries> {
  if (backendMode === 'demo') return demoCategories(essay);
  const result = await callStudy<{ domains: DomainSummaries }>('studyCategorizeBps', { essay });
  return result.domains;
}

export async function categorizeCurrentSelf(essay: string): Promise<DomainSummaries> {
  if (!essay.trim()) throw new Error('Write about your current life first.');
  if (backendMode === 'demo') return demoCategories(essay, null);
  const result = await callStudy<{ domains: DomainSummaries }>('studyCategorizeCurrentSelf', { essay });
  return result.domains;
}

export async function suggestQuadrantGap(): Promise<QuadrantGapSuggestion> {
  if (backendMode === 'demo') {
    const state = demoState();
    const best = state.onboarding?.bestPossibleSelf.domains ?? state.onboardingDraft?.bestPossibleSelf?.domains;
    const current = state.onboarding?.currentSelf?.domains ?? state.onboardingDraft?.currentSelf?.domains;
    const words = (text: string) => new Set((text.toLowerCase().match(/[a-z]{3,}/g) ?? [])
      .filter((word) => !['the', 'and', 'for', 'with', 'that', 'this', 'have', 'want', 'will', 'from', 'into'].includes(word)));
    const alignment = Object.fromEntries(DOMAINS.map((domain) => {
      const desired = words(best?.[domain] ?? '');
      const present = words(current?.[domain] ?? '');
      const shared = [...desired].filter((word) => present.has(word)).length;
      const overlap = desired.size && present.size ? shared / Math.min(desired.size, present.size) : 0;
      return [domain, !desired.size || !present.size ? 3
        : Math.max(1, Math.min(5, 1 + Math.round(overlap * 4)))];
    })) as Record<Domain, number>;
    const insights = Object.fromEntries(DOMAINS.map((domain) => {
      const desired = (best?.[domain] ?? '').trim();
      const present = (current?.[domain] ?? '').trim();
      return [domain, {
        gap: desired && present
          ? `Current: ${present.slice(0, 130)} Future direction: ${desired.slice(0, 130)}`
          : 'Your reflections do not yet give enough detail to describe this gap.',
      }];
    })) as Record<Domain, { gap: string }>;
    return { alignment, insights };
  }
  const result = await callStudy<QuadrantGapSuggestion>('studySuggestQuadrantGap', {});
  if (DOMAINS.some((domain) => !Number.isInteger(result.alignment?.[domain]) ||
    result.alignment[domain] < 1 || result.alignment[domain] > 5)) {
    throw new Error('Eudia could not estimate the four areas. Please choose a rating for each one.');
  }
  const insights = gapInsights(result.insights);
  if (!insights || DOMAINS.some((domain) => insights[domain].gap.length > 500)) {
    throw new Error('Eudia could not explain the four suggested gaps. Please try again.');
  }
  return { alignment: result.alignment, insights };
}

export const standardOpening: DiscoveryOpening = {
  focus: 'Would you like to explore what might get in the way of this goal?',
  barrier: 'Think of the last time you wanted to work toward this goal. What, if anything, got in the way?',
  skipped: 'When you picture working toward this goal, what feelings come up, if any?',
};

// The opening questions do not require a profile, goal or draft reply.
export async function getChallengeOpening(): Promise<DiscoveryOpening> {
  if (backendMode === 'demo') return standardOpening;
  return callStudy<DiscoveryOpening>('studyChallengeDiscoveryTurn', { stage: 'opening' });
}

export async function askChallengeQuestion(
  stage: 'barrier' | 'feeling' | 'explore', discovery: ChallengeDiscovery,
): Promise<string> {
  if (backendMode === 'demo') {
    if (stage === 'barrier') return standardOpening.barrier;
    if (stage === 'feeling') return /time|busy|deadline/i.test(discovery.barrier)
      ? 'With so little time, what was it like to think about taking that step?'
      : 'When that happened, what did you notice yourself feeling, if anything?';
    const turns = discovery.exploration ?? [];
    const last = turns.at(-1)?.answer ?? discovery.feeling;
    if (!turns.length && /tired|exhausted|drained/i.test(last)) {
      return 'What was that tiredness like for you as you thought about starting?';
    }
    const prompts = [
      'What stands out to you about that moment?',
      'How did that influence what you wanted to do next?',
      'Was there a time when this felt different? What was different then?',
      'What would you want to make room for, given how that felt?',
      'What else feels important to understand about this?',
    ];
    return prompts[turns.length % prompts.length];
  }
  // Existing deployments and older clients use an untagged first feeling request.
  const { question } = await callStudy<{ question: string }>('studyChallengeDiscoveryTurn',
    stage === 'feeling' ? { discovery } : { stage, discovery });
  return question;
}

/** Transcribes a short recording in memory. The audio itself is never saved by this app. */
export async function transcribeBpsAudio(blob: Blob): Promise<string> {
  const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
  if (!blob.size || blob.size > MAX_AUDIO_BYTES) {
    throw new Error('Recordings must be 4 MB or smaller.');
  }
  const mimeType = blob.type.toLowerCase();
  const baseMime = mimeType.split(';', 1)[0].trim();
  if (!['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a',
    'audio/x-m4a', 'audio/wav', 'audio/x-wav'].includes(baseMime)) {
    throw new Error('This recording format is not supported.');
  }
  if (backendMode === 'demo') {
    throw new Error('Audio transcription is available in the live study only.');
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  const result = await callStudy<{ text: string }>('studyTranscribeBps', {
    base64: btoa(binary),
    mimeType,
  });
  if (!result.text?.trim()) throw new Error('The recording could not be transcribed.');
  return result.text.trim();
}

export async function preparePhilosophyInquiry(experience: PhilosophyExperience) {
  if (backendMode === 'demo') return { suggestion: guidedInquiry(experience), guided: true };
  return callStudy<{ suggestion: string; guided?: boolean }>('studyRecommendPhilosopher', { experience, prepareInquiry: true });
}

export async function recommendPhilosopher(experience: PhilosophyExperience, inquiry: PhilosophyInquiry) {
  if (backendMode === 'demo') return matchInquiry(experience, inquiry);
  return callStudy<PhilosopherRecommendation>('studyRecommendPhilosopher', { experience, inquiry });
}

type PhilosophyTurn = {
  philosopher: string;
  messages: ChatMessage[];
  experience: PhilosophyExperience;
  recommendationReason: string;
  perspectiveQuestion?: string;
} & ({ inquiry: PhilosophyInquiry; stages: PhilosophyStage[]; closing: boolean; stances?: PhilosophyStance[] }
   | { stance?: PhilosophyStance });
export type PhilosophyReply = { reply: string; stage?: PhilosophyStage; guided?: boolean; offerRetry?: boolean };

function localPhilosophyTurn(input: PhilosophyTurn): PhilosophyReply {
  const person = PHILOSOPHERS.find(item => item.id === input.philosopher);
  if (!person) throw new Error('Choose a listed philosopher.');
  const replies = input.messages.filter(message => message.role === 'user').map(message => message.content);
  if ('inquiry' in input) {
    return guidedDialogue(person, input.experience, replies, input.stages, input.closing,
      input.inquiry, input.stances, input.perspectiveQuestion);
  }
  return { reply: guidedPhilosophyReply(person, input.experience, replies, input.recommendationReason,
    input.stance, input.perspectiveQuestion), guided: true };
}

export async function runPhilosophy(input: PhilosophyTurn): Promise<PhilosophyReply> {
  if (backendMode === 'demo') return localPhilosophyTurn(input);
  try {
    const result = await callStudy<PhilosophyReply>('studyPhilosophyTurn', input);
    if ('inquiry' in input && !result.stage) throw new Error('The conversation needs a new reply.');
    return result.guided ? { ...result, offerRetry: true } : result;
  } catch (error) {
    // Keep authorization and validation errors visible. With transport errors
    // the participant can retry the exact turn or explicitly choose a prompt.
    if (error instanceof FirebaseError && !['functions/unavailable', 'functions/deadline-exceeded',
      'functions/internal', 'functions/resource-exhausted'].includes(error.code)) throw error;
    return { ...localPhilosophyTurn(input), offerRetry: true };
  }
}

type ReflectionReply = { reply: string; messages: ChatMessage[]; comparison?: ReflectionComparison; suggestedTakeaway?: string };

export async function runReflectionTurn(input: {
  day: string;
  messages: ChatMessage[];
  focus?: ReflectionFocus;
}): Promise<ReflectionReply> {
  if (backendMode === 'demo') {
    const state = demoState();
    const draft = state.reflectionActiveDraft;
    if (!draft || draft.day !== input.day || draft.phase !== 'chat') {
      throw new Error('Finish your event reflection before talking with Eudia.');
    }
    const saved = draft.messages ?? [];
    if (saved.length === input.messages.length + 1 &&
      JSON.stringify(saved.slice(0, -1)) === JSON.stringify(input.messages) &&
      saved.at(-1)?.role === 'assistant') {
      return { reply: saved.at(-1)!.content, messages: saved, comparison: draft.comparison,
        suggestedTakeaway: draft.suggestedTakeaway };
    }
    const calendar = state.onboarding?.calendarByDate?.[input.day]?.events ?? state.calendarEvents ?? [];
    const evidence = draft.affectSkipped ? undefined : reflectionEvidence(calendar.map(event => ({
      eventId: event.id, eventTitle: event.title, ...draft.eventReflections[event.id],
    })), !input.messages.length ? input.focus : draft.comparison?.selected ? draft.comparison : { view: draft.comparison?.view });
    const comparison = evidence?.comparison;
    const text = input.messages.at(-1)?.content.trim() ?? '';
    const suggestedTakeaway = text && text.length <= TAKEAWAY_LIMIT ? text : undefined;
    const reply = !input.messages.length
      ? evidence ? evidence.observation + ' ' + evidence.question : 'Which moment stood out for what it meant to you?'
      : input.messages.length === 2 ? 'How much of that came from the activity itself, and how much from the circumstances?'
        : input.messages.length === 4 ? 'Did another moment fit that idea or make you see it differently?'
          : 'You can keep what fits this day and leave the rest open.';
    const messages: ChatMessage[] = [...input.messages, { role: 'assistant', content: reply }];
    saveDemoState({ ...state, reflectionActiveDraft: {
      ...draft, messages, comparison, suggestedTakeaway, updatedAt: new Date().toISOString(),
    } });
    return { reply, messages, comparison, suggestedTakeaway };
  }
  return callStudy<ReflectionReply>('studyReflectionTurn', input);
}

export async function generateChallenge(discovery?: ChallengeDiscovery, actions?: QuadrantGapActions): Promise<GeneratedChallenge> {
  if (backendMode === 'demo') {
    const state = demoState();
    const profile = state.onboarding;
    const rankedAction = !discovery && (actions ?? profile?.quadrantGap?.actions)?.userInput
      ?.slice().sort((a, b) => a.rank - b.rank).find((item) => item.text.trim())?.text.trim();
    const topArea = profile?.quadrantGap?.importanceOrder?.[0];
    const shortOnTime = /time|busy|overwhelm|tired|exhausted/i.test([
      discovery?.barrier, discovery?.feeling, ...(discovery?.exploration ?? []).map(turn => turn.answer),
    ].join(' '));
    const proposal: GeneratedChallenge = discovery ? {
      title: shortOnTime ? 'A one-minute start' : 'Give yourself a first draft',
      action: shortOnTime
        ? 'Set aside one minute. Write the smallest step you can take on your own and start it now.'
        : 'In a private note, write one rough sentence about what you want to try. Add one detail that would make it easier to start today.',
      why: 'A small experiment lets you explore this direction without having to finish everything today.',
      durationMinutes: 5,
    } : {
      title: 'One small move',
      action: rankedAction
        ? `Set a five-minute timer and begin this step: ${rankedAction}`
        : `Spend five minutes planning one concrete step in ${topArea?.toLowerCase() ?? 'an area that matters to you'}.`,
      why: rankedAction
        ? 'This is a first step toward the action you put at the top of your list.'
        : 'A small action can make the direction you described during onboarding tangible today.',
      durationMinutes: 5,
    };
    saveDemoState({ ...state, challengeActiveDraft: {
      phase: 'proposal', proposal, discovery, actions, updatedAt: new Date().toISOString(),
    } });
    return proposal;
  }
  return callStudy<GeneratedChallenge>('studyGenerateChallenge', discovery ? { discovery } : actions ? { actions } : {});
}

export async function runChallengeTurn(input: ChallengeTurnInput): Promise<{
  reply: string;
  messages: ChatMessage[];
}> {
  if (backendMode === 'demo') {
    const state = demoState();
    const reply = input.messages.length === 0
      ? input.outcome === 'done'
        ? 'You took the step. What did you notice, and what might be a useful next move?'
        : input.outcome === 'partly'
          ? 'You made part of the move. What helped, and how could you make the next step fit better?'
          : 'The step did not happen today. What got in the way, and what smaller plan might fit your situation?'
      : input.outcome === 'done' ? 'If I have a few minutes in the same situation, then I will repeat the step that worked.'
        : input.outcome === 'partly' ? 'If I return to this task, then I will start with the next unfinished piece.'
          : 'If I find a quiet moment, then I will try just the first minute of this step.';
    const messages: ChatMessage[] = [...input.messages, { role: 'assistant', content: reply }];
    saveDemoState({ ...state, challengeActiveDraft: {
      phase: 'chat', ...input, discovery: state.challengeActiveDraft?.discovery, actions: state.challengeActiveDraft?.actions, messages, updatedAt: new Date().toISOString(),
    } });
    return { reply, messages };
  }
  return callStudy<{ reply: string; messages: ChatMessage[] }>('studyChallengeTurn', input);
}
