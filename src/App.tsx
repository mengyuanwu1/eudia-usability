import { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { AuthGate, type AuthMode } from './AuthGate';
import { COUNTRY_OPTIONS } from './countries';
import { CurrentSelfWriteScreen, CurrentSelfDomainsScreen, QuadrantGapScreen, orderedByImportance, rankedDomains, type CurrentSelfDraft, type QuadrantGapDraft } from './OnboardingGap';
import { OnboardingActionsScreen, orderedActions } from './OnboardingActions';
import { CalendarDayGrid } from './CalendarDayGrid';
import { AffectReflection, type AffectCheckpoint } from './AffectReflection';
import { PHILOSOPHER_INTRODUCTIONS } from './philosopherIntroductions';
import { PHILOSOPHER_PORTRAITS } from './philosopherPortraits';
import {
  DOMAINS,
  SESSION_ORDER,
  categorizeBps,
  categorizeCurrentSelf,
  generateChallenge,
  getCurrentUser,
  getLaunchContext,
  getPhilosophers,
  contextualPhilosopherChoices,
  getStudy,
  recommendPhilosopher,
  runChallengeTurn,
  runPhilosophy,
  saveReflectionActiveDraft,
  sessionCompleteForProgress,
  saveCalendarDate,
  saveCalendarSetup,
  saveComparativeFeedback,
  saveDemographics,
  adminSkipStep,
  saveOnboardingProgress,
  saveOnboarding,
  saveSession,
  saveSurvey,
  resetTestSession,
  signOutStudy,
  suggestQuadrantGap,
  suggestAlignedActions,
  trackEvent,
  transcribeBpsAudio,
  updateBaselineReflection,
  updateReflectionCalendarDate,
  type BaselineReflectionData,
  type LegacyBaselineReflectionData,
  type CalendarEvent,
  type ChatMessage,
  type ComparativeFeedbackInput,
  type ConditionPreference,
  type Demographics,
  type Domain,
  type DomainSummaries,
  type ExerciseKind,
  type GeneratedChallenge,
  type ParticipantProfile,
  type PhilosopherOption,
  type PhilosopherRecommendation,
  type QuadrantGapInsights,
  type QuadrantGapRecord,
  type QuadrantGapActions,
  type SessionKey,
  type StudyState,
  type StudyUser,
  type SurveyAnswers,
} from './studyApi';

const avatarUrl = `${import.meta.env.BASE_URL}eudia.png`;
const MAX_CALENDAR_DATES = 7;
const MAX_EVENTS_PER_DATE = 15;
const CALENDAR_CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const SYSTEM_WAKE_PREFIX = 'system-wake:';
const SYSTEM_SLEEP_PREFIX = 'system-sleep:';
const FIXED_PHILOSOPHY_QUESTIONS = [
  'What does it mean to live a good life?',
  'Can a difficult experience still be meaningful? Why?',
  'How should someone decide what matters most when values conflict?',
];
const SURVEY_QUESTIONS: Array<{ key: keyof Omit<SurveyAnswers, 'comment'>; label: string }> = [
  { key: 'helpful', label: 'How helpful was this version of the exercise for you?' },
  { key: 'relevant', label: 'How relevant did it feel to your life?' },
  { key: 'clarity', label: 'How much clarity do you have about what matters to you right now?' },
  { key: 'motivation', label: 'How ready do you feel to take a small next step?' },
];
const SESSION_LABELS: Record<SessionKey, string> = {
  reflection_baseline: 'Day reflection',
  reflection_active: 'Affect & meaning reflection',
  philosophy_baseline: 'Philosophy questions',
  philosophy_active: 'Philosophical conversation',
  challenge_baseline: 'Choose a small step',
  challenge_active: 'Five-minute challenge',
};
const EXERCISE_LABELS: Record<ExerciseKind, string> = {
  reflection: 'Reflection',
  philosophy: 'Philosophical conversation',
  challenge: 'Five-minute action',
};

function exerciseForSession(key: SessionKey): ExerciseKind {
  return key.split('_')[0] as ExerciseKind;
}

function sessionsForExercise(exercise: ExerciseKind, order: readonly SessionKey[]): SessionKey[] {
  return order.filter((key) => exerciseForSession(key) === exercise);
}

function sessionVersion(key: SessionKey, order: readonly SessionKey[]): { exerciseNumber: number; versionNumber: number } {
  const exercise = exerciseForSession(key);
  const exerciseOrder = [...new Set(order.map(exerciseForSession))];
  return {
    exerciseNumber: exerciseOrder.indexOf(exercise) + 1,
    versionNumber: sessionsForExercise(exercise, order).indexOf(key) + 1,
  };
}

function sessionVersionLabel(key: SessionKey, order: readonly SessionKey[]): string {
  const { exerciseNumber, versionNumber } = sessionVersion(key, order);
  return `Eudaimonic Exercise ${exerciseNumber} · Version ${versionNumber} of 2`;
}

function comparisonOptionLabel(exercise: ExerciseKind, condition: 'baseline' | 'active', order: readonly SessionKey[]): string {
  const key = `${exercise}_${condition}` as SessionKey;
  return `Version ${sessionVersion(key, order).versionNumber}: ${SESSION_LABELS[key]}`;
}

type OnboardingStage = 'intro' | 'imagery' | 'essay' | 'domains' | 'current_self' | 'current_self_domains' | 'quadrant_gap' | 'quadrant_actions';
const ADMIN_ONBOARDING_STAGES: Array<{ stage: OnboardingStage; label: string }> = [
  { stage: 'essay', label: 'Best possible self' },
  { stage: 'current_self', label: 'Current self' },
  { stage: 'quadrant_actions', label: 'Action' },
];
type MainStep =
  | { kind: 'details' }
  | { kind: 'onboarding' }
  | { kind: 'calendar' }
  | { kind: 'session'; key: SessionKey; index: number }
  | { kind: 'survey'; key: SessionKey; index: number }
  | { kind: 'comparative' }
  | { kind: 'complete' };
type ViewOverride = { step: MainStep; review: boolean; editing?: boolean; testSessionEdit?: boolean };
type AdminPathView = { onboardingStage?: OnboardingStage; calendarStage?: CalendarStage };
type OnboardingDraft = {
  essay: string;
  domains: DomainSummaries;
  imageryEndsAt: number | null;
  currentSelf: CurrentSelfDraft;
  quadrantGap: QuadrantGapDraft;
};
type DraftRecord = Record<string, Record<string, unknown>>;
type ComparativeDraft = {
  preferredExercise: ExerciseKind | '';
  preferredConditionByExercise: Record<ExerciseKind, ConditionPreference | ''>;
  comment: string;
};

function emptyComparativeDraft(): ComparativeDraft {
  return {
    preferredExercise: '',
    preferredConditionByExercise: { reflection: '', philosophy: '', challenge: '' },
    comment: '',
  };
}

function emptyDomains(): DomainSummaries {
  return Object.fromEntries(DOMAINS.map((domain) => [domain, ''])) as DomainSummaries;
}

function emptyCurrentSelf(): CurrentSelfDraft {
  return { essay: '', domains: emptyDomains() };
}

function emptyQuadrantGap(): QuadrantGapDraft {
  return { alignment: Object.fromEntries(DOMAINS.map((domain) => [domain, 0])) as Record<Domain, number>, largestGap: '' };
}

function completeGapInsights(value?: Partial<QuadrantGapInsights>): QuadrantGapInsights | undefined {
  if (!value || DOMAINS.some((domain) => !value[domain]?.gap?.trim())) return undefined;
  return Object.fromEntries(DOMAINS.map((domain) => [domain, {
    gap: value[domain]!.gap.trim(),
  }])) as QuadrantGapInsights;
}

function draftGapFromSaved(saved?: Partial<QuadrantGapRecord>): QuadrantGapDraft {
  if (!saved) return emptyQuadrantGap();
  const alignment = Object.fromEntries(DOMAINS.map((domain) => [domain,
    saved.alignment?.[domain]?.gapRating.userInput ?? 0,
  ])) as Record<Domain, number>;
  const suggestedAlignment = Object.fromEntries(DOMAINS.flatMap((domain) => {
    const rating = saved.alignment?.[domain]?.gapRating.modelPredict;
    return typeof rating === 'number' ? [[domain, rating]] : [];
  })) as Record<Domain, number>;
  const insights = Object.fromEntries(DOMAINS.flatMap((domain) => {
    const gap = saved.alignment?.[domain]?.gapExisting.modelPredict;
    return typeof gap === 'string' && gap.trim() ? [[domain, { gap }]] : [];
  })) as Partial<QuadrantGapInsights>;
  const editedGaps = Object.fromEntries(DOMAINS.flatMap((domain) => {
    const area = saved.alignment?.[domain];
    return area && area.gapExisting.userInput !== area.gapExisting.modelPredict
      ? [[domain, area.gapExisting.userInput]] : [];
  })) as Partial<Record<Domain, string>>;
  return {
    alignment,
    largestGap: rankedDomains(alignment)[0] ?? '',
    ...(Object.keys(suggestedAlignment).length ? { suggestedAlignment } : {}),
    ...(Object.keys(insights).length ? { insights } : {}),
    ...(Object.keys(editedGaps).length ? { editedGaps } : {}),
    importanceOrder: saved.importanceOrder,
    actions: saved.actions,
  };
}

function canonicalGapFromDraft(draft: QuadrantGapDraft): QuadrantGapRecord {
  return {
    alignment: Object.fromEntries(DOMAINS.map((domain) => {
      const modelRating = draft.suggestedAlignment?.[domain];
      const modelGap = draft.insights?.[domain]?.gap;
      const userGap = Object.prototype.hasOwnProperty.call(draft.editedGaps ?? {}, domain)
        ? draft.editedGaps![domain]! : modelGap ?? '';
      return [domain, {
        gapRating: { userInput: draft.alignment[domain] || 0,
          ...(modelRating !== undefined ? { modelPredict: modelRating } : {}) },
        gapExisting: { userInput: userGap,
          ...(modelGap !== undefined ? { modelPredict: modelGap } : {}) },
      }];
    })) as QuadrantGapRecord['alignment'],
    importanceOrder: orderedByImportance(draft.importanceOrder),
    actions: draft.actions ?? { modelPredict: [], userInput: [] },
  };
}

function invalidateActionDraft(draft: OnboardingDraft): OnboardingDraft {
  return { ...draft, quadrantGap: {
    ...(draft.quadrantGap ?? emptyQuadrantGap()),
    suggestedAlignment: undefined, insights: undefined, actions: undefined,
  } };
}

function mergeActionSuggestion(previous: QuadrantGapActions | undefined,
  predicted: NonNullable<QuadrantGapActions['modelPredict']>): QuadrantGapActions {
  const current = orderedActions(previous);
  return {
    modelPredict: predicted,
    userInput: predicted.map((item, index) => {
      const existing = current.find((candidate) => candidate.id === item.id);
      return { id: item.id, text: existing?.text.trim() ? existing.text : item.text,
        rank: existing?.rank ?? index + 1 };
    }),
  };
}

function clearLegacyPreviewAnswers(draft: OnboardingDraft): OnboardingDraft {
  const cleaned = { ...draft };
  delete (cleaned as OnboardingDraft & { goal?: string }).goal;
  const clear = (value: string | undefined, synthetic: string) =>
    value === synthetic || value?.startsWith('Preview admin skip:') ? '' : value ?? '';
  const oldGap = draft.quadrantGap?.largestGap === 'Synthetic preview values gap.';
  return {
    ...cleaned,
    essay: clear(draft.essay, 'Preview admin skip: synthetic Best Possible Self response for interface testing.'),
    domains: Object.fromEntries(DOMAINS.map((domain) => [domain,
      clear(draft.domains?.[domain], `Synthetic preview summary for ${domain}.`),
    ])) as DomainSummaries,
    currentSelf: {
      essay: clear(draft.currentSelf?.essay, 'Synthetic current self response for preview testing.'),
      domains: Object.fromEntries(DOMAINS.map((domain) => [domain,
        clear(draft.currentSelf?.domains?.[domain], `Synthetic current situation for ${domain}.`),
      ])) as DomainSummaries,
    },
    quadrantGap: oldGap ? emptyQuadrantGap() : draft.quadrantGap ?? emptyQuadrantGap(),
  };
}

function initialCalendarDrafts(): Record<string, CalendarEvent[]> {
  try {
    const oldEvents = JSON.parse(localStorage.getItem('eudia-study-calendar-draft') ?? '[]') as unknown;
    const oldDay = JSON.parse(localStorage.getItem('eudia-study-target-day') ?? 'null') as unknown;
    if (Array.isArray(oldEvents) && oldEvents.length && typeof oldDay === 'string') {
      return { [oldDay]: oldEvents as CalendarEvent[] };
    }
  } catch {
    // An invalid old draft is ignored.
  }
  return {};
}

function useStoredState<T>(key: string, initial: T): [T, (value: T | ((prior: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) as T : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue];
}

function deriveStep(state: StudyState, isAdmin: boolean): MainStep {
  const details = state.participant?.demographics;
  const legacySessionStarted = Object.keys(state.sessions).length > 0;
  if (!isAdmin && !legacySessionStarted && (!details?.birthDate || !details.gender || !details.country || !details.education)) return { kind: 'details' };
  if (state.onboardingDraft?.stage === 'quadrant_actions') return { kind: 'onboarding' };
  if (!state.onboardingSavedAt || (!isAdmin && !legacySessionStarted &&
    !state.onboarding?.quadrantGap?.actions?.userInput?.length)) return { kind: 'onboarding' };
  if (!availableCalendarDates(state).length && !state.calendarSkippedAt) return { kind: 'calendar' };
  const order = state.protocol?.sessionOrder ?? SESSION_ORDER;
  for (let index = 0; index < order.length; index += 1) {
    const key = order[index];
    const saved = state.sessions[key];
    if (!saved?.completedAt) return { kind: 'session', key, index };
    if (!saved.surveySubmittedAt) return { kind: 'survey', key, index };
  }
  if (!state.comparativeFeedback?.submittedAt) return { kind: 'comparative' };
  return { kind: 'complete' };
}

function isSavedReview(state: StudyState, target: MainStep): boolean {
  if (target.kind === 'session') return !!state.sessions[target.key]?.completedAt;
  if (target.kind === 'survey') return !!state.sessions[target.key]?.surveySubmittedAt;
  if (target.kind === 'comparative') return !!state.comparativeFeedback?.submittedAt;
  if (target.kind === 'details' || target.kind === 'onboarding' || target.kind === 'calendar') {
    return Object.keys(state.sessions).length > 0;
  }
  return false;
}

function previousStep(step: MainStep, order: SessionKey[]): MainStep | null {
  if (step.kind === 'calendar') return { kind: 'onboarding' };
  if (step.kind === 'session') return step.index === 0
    ? { kind: 'calendar' }
    : { kind: 'survey', key: order[step.index - 1], index: step.index - 1 };
  if (step.kind === 'survey') return { kind: 'session', key: step.key, index: step.index };
  if (step.kind === 'comparative') return { kind: 'survey', key: order[order.length - 1], index: order.length - 1 };
  if (step.kind === 'complete') return { kind: 'comparative' };
  return null;
}

function yesterdayDateKey(): string {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function todayDateKey(): string {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function dateYearsAgo(years: number): string {
  const today = new Date();
  const year = today.getFullYear() - years;
  const day = Math.min(today.getDate(), new Date(year, today.getMonth() + 1, 0).getDate());
  return [year, String(today.getMonth() + 1).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
}

function localDateKey(iso: string): string {
  const date = new Date(iso);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

type CalendarDateEntry = { events: CalendarEvent[]; savedAt: string; wakeTime?: string; bedTime?: string };
type CalendarTimes = { wakeTime: string; bedTime: string };
type CalendarStage = 'setup' | 'plan';

function isSystemCalendarEvent(event: CalendarEvent): boolean {
  return event.id.startsWith(SYSTEM_WAKE_PREFIX) || event.id.startsWith(SYSTEM_SLEEP_PREFIX);
}

function calendarLocalDateTime(dateKey: string, time: string, dayOffset = 0): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(year, month - 1, day + dayOffset, hour, minute);
}

function dayOffsetFromEvent(dateKey: string, iso: string): number {
  const date = new Date(iso);
  const [year, month, day] = dateKey.split('-').map(Number);
  const eventDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((eventDay - Date.UTC(year, month - 1, day)) / 86400000);
}

function withWakeAndSleepEvents(events: CalendarEvent[], dateKey: string, times: CalendarTimes): CalendarEvent[] {
  const wake = calendarLocalDateTime(dateKey, times.wakeTime);
  const wakeEnd = new Date(wake.getTime() + 15 * 60000);
  const bedAfterMidnight = times.bedTime <= times.wakeTime;
  const sleep = calendarLocalDateTime(dateKey, times.bedTime, bedAfterMidnight ? 1 : 0);
  const sleepEnd = new Date(sleep.getTime() + 60 * 60000);
  const fixed: CalendarEvent[] = [
    { id: `${SYSTEM_WAKE_PREFIX}${dateKey}`, title: 'Wake up', start: wake.toISOString(), end: wakeEnd.toISOString(), dateKey },
    { id: `${SYSTEM_SLEEP_PREFIX}${dateKey}`, title: 'Sleep', start: sleep.toISOString(), end: sleepEnd.toISOString(), dateKey },
  ];
  return [...events.filter((event) => !isSystemCalendarEvent(event)), ...fixed]
    .sort((left, right) => left.start.localeCompare(right.start));
}

function calendarDates(state: StudyState): Record<string, CalendarDateEntry> {
  const dated = state.onboarding?.calendarByDate ?? {};
  if (!state.calendarEvents.length) return dated;
  const legacyDay = localDateKey(state.calendarEvents[0].start);
  return dated[legacyDay] ? dated : { ...dated, [legacyDay]: { events: state.calendarEvents, savedAt: '' } };
}

function availableCalendarDates(state: StudyState): string[] {
  const dated = calendarDates(state);
  return Object.keys(dated).filter((key) => dated[key].events.length > 0).sort((a, b) => b.localeCompare(a));
}

function firstUnsavedCalendarDate(state: StudyState): string {
  const saved = calendarDates(state);
  const date = new Date();
  date.setDate(date.getDate() - 1);
  for (let attempt = 0; attempt < 365; attempt += 1) {
    const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    if (!saved[key]?.events.length) return key;
    date.setDate(date.getDate() - 1);
  }
  return yesterdayDateKey();
}

function selectedReflectionDate(state: StudyState, key: SessionKey, draft: Record<string, unknown>): string {
  const dates = availableCalendarDates(state);
  if (typeof draft.day === 'string' && dates.includes(draft.day)) return draft.day;
  if (key === 'reflection_active') {
    const baseline = state.sessions.reflection_baseline?.data as { day?: unknown } | undefined;
    if (typeof baseline?.day === 'string' && dates.includes(baseline.day)) return baseline.day;
  }
  return dates[0] ?? '';
}

function reflectionDay(dateKey: string): { text: string; key: string } {
  if (!dateKey) return { key: '', text: 'a day from your calendar' };
  return { key: dateKey, text: dateKey === yesterdayDateKey() ? 'yesterday' : dayLabel(dateKey) };
}

function dayLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(year, month - 1, day));
}

function clockTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

function timestampMs(value: string | undefined): number {
  const parsed = value ? Date.parse(value) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function calendarEventTimeRange(event: CalendarEvent): string {
  const range = `${clockTime(event.start)}–${clockTime(event.end)}`;
  if (!event.dateKey) return range;
  const startDay = localDateKey(event.start);
  const endDay = localDateKey(event.end);
  if (startDay === endDay && startDay !== event.dateKey) {
    return `${range} (${startDay > event.dateKey ? 'next day' : 'previous day'})`;
  }
  if (endDay > event.dateKey) return `${range} (ends next day)`;
  if (startDay < event.dateKey) return `${range} (starts previous day)`;
  return range;
}

function inputTime(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function minutesAndSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

function trackSafe(name: Parameters<typeof trackEvent>[0], metadata?: Parameters<typeof trackEvent>[1]): void {
  void trackEvent(name, metadata).catch(() => {});
}

function trackAi(operation: 'categorize_bps' | 'categorize_current_self' | 'recommend_philosopher' | 'philosophy_turn' | 'generate_challenge' | 'challenge_turn' | 'transcribe_bps' | 'suggest_quadrant_gap' | 'suggest_aligned_actions', outcome: 'success' | 'error', startedAt: number): void {
  trackSafe('ai_request', { operation, outcome, latencyMs: Math.min(120000, Math.max(0, Math.round(performance.now() - startedAt))) });
}

function trackedElapsedSeconds(startedAt: number, returnedAt: number): number {
  return Math.min(3600, Math.max(0, Math.round((returnedAt - startedAt) / 1000)));
}

function safeProlificCompletionUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' || url.hostname !== 'app.prolific.com' || url.pathname !== '/submissions/complete' || !url.searchParams.get('cc')?.trim()) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function IconCheck() {
  return <span aria-hidden="true">✓</span>;
}

function EudiaMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="eudia-message">
      <img src={avatarUrl} alt="" />
      <div className="eudia-bubble">{children}</div>
    </div>
  );
}

function BpsAudioRecorder({ onTranscript, onBusyChange }: {
  onTranscript: (text: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [status, setStatus] = useState<'idle' | 'requesting' | 'recording' | 'transcribing'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const elapsedTimerRef = useRef<number | null>(null);
  const limitTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);
  const tooLargeRef = useRef(false);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const maxBytes = 4 * 1024 * 1024;
  const supported = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const setPhase = (next: typeof status) => {
    if (!mountedRef.current) return;
    setStatus(next);
    onBusyChange(next !== 'idle');
  };
  const clearTimers = () => {
    if (elapsedTimerRef.current !== null) window.clearInterval(elapsedTimerRef.current);
    if (limitTimerRef.current !== null) window.clearTimeout(limitTimerRef.current);
    elapsedTimerRef.current = null;
    limitTimerRef.current = null;
  };
  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      requestIdRef.current += 1;
      clearTimers();
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      recorderRef.current = null;
      releaseStream();
      chunksRef.current = [];
      onBusyChange(false);
    };
  }, []);

  const start = async () => {
    if (!supported || status !== 'idle') return;
    setError(''); setMessage(''); setSeconds(0);
    cancelledRef.current = false;
    tooLargeRef.current = false;
    chunksRef.current = [];
    const requestId = ++requestIdRef.current;
    setPhase('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current || !mountedRef.current || requestId !== requestIdRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (requestId !== requestIdRef.current) return;
        if (!event.data.size) return;
        chunksRef.current.push(event.data);
        if (chunksRef.current.reduce((sum, chunk) => sum + chunk.size, 0) > maxBytes && recorder.state === 'recording') {
          tooLargeRef.current = true;
          recorder.stop();
        }
      };
      recorder.onerror = () => {
        if (requestId !== requestIdRef.current || !mountedRef.current) return;
        cancelledRef.current = true;
        if (recorder.state === 'recording') recorder.stop();
        clearTimers();
        releaseStream();
        recorderRef.current = null;
        chunksRef.current = [];
        setError('Recording failed. Please try again or type your answer.'); setPhase('idle');
      };
      recorder.onstop = () => {
        if (requestId !== requestIdRef.current) return;
        clearTimers();
        releaseStream();
        recorderRef.current = null;
        if (cancelledRef.current || !mountedRef.current) { chunksRef.current = []; return; }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || chunksRef.current[0]?.type || 'audio/webm' });
        chunksRef.current = [];
        if (tooLargeRef.current || blob.size > maxBytes) {
          setError('Recording reached the 4 MB limit. Please try a shorter answer or type it.');
          setPhase('idle');
          return;
        }
        if (!blob.size) { setError('No audio was captured. Please try again.'); setPhase('idle'); return; }
        setPhase('transcribing');
        const transcribeStartedAt = performance.now();
        void transcribeBpsAudio(blob).then((transcript) => {
          if (!mountedRef.current) return;
          if (!transcript.trim()) throw new Error('No speech was detected. Please try again or type your answer.');
          trackAi('transcribe_bps', 'success', transcribeStartedAt);
          onTranscript(transcript.trim());
          setMessage('Transcript added below. You can edit it before continuing.');
        }).catch((cause) => {
          if (mountedRef.current) { trackAi('transcribe_bps', 'error', transcribeStartedAt); setError(errorText(cause)); }
        }).finally(() => {
          if (mountedRef.current) setPhase('idle');
        });
      };
      recorder.start(1000);
      startedAtRef.current = Date.now();
      setPhase('recording');
      elapsedTimerRef.current = window.setInterval(() => {
        if (requestId !== requestIdRef.current) return;
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setSeconds(Math.min(120, elapsed));
        if (elapsed >= 120 && recorder.state === 'recording') recorder.stop();
      }, 250);
      limitTimerRef.current = window.setTimeout(() => { if (requestId === requestIdRef.current && recorder.state === 'recording') recorder.stop(); }, 120000);
    } catch (cause) {
      if (requestId !== requestIdRef.current || !mountedRef.current) return;
      releaseStream();
      const reason = cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Microphone access was blocked. Allow microphone access in your browser or type your answer.'
        : `Could not start recording. ${errorText(cause)}`;
      if (mountedRef.current) { setError(reason); setPhase('idle'); }
    }
  };

  const stop = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;
    setPhase('transcribing');
    recorder.stop();
  };
  const cancel = () => {
    cancelledRef.current = true;
    requestIdRef.current += 1;
    clearTimers();
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    recorderRef.current = null;
    releaseStream();
    chunksRef.current = [];
    setPhase('idle');
    setMessage('Recording discarded.');
  };

  return <div className="audio-recorder">
    <div className="audio-recorder-copy"><strong>Prefer to speak?</strong><span>Recording is transcribed when you stop. Review the editable text before continuing.</span></div>
    {!supported ? <p className="audio-status">Audio recording is unavailable in this browser. You can type your answer.</p> : <>
      <div className="audio-controls">
        {status === 'idle' && <button type="button" className="btn secondary" onClick={() => void start()}><span aria-hidden="true">🎙</span> Record answer</button>}
        {status === 'requesting' && <><span className="audio-status">Waiting for microphone permission…</span><button type="button" className="btn ghost small" onClick={cancel}>Cancel</button></>}
        {status === 'recording' && <><span className="recording-indicator"><span className="recording-dot" />Recording {minutesAndSeconds(seconds)} / 2:00</span><button type="button" className="btn" onClick={stop}>Stop and transcribe</button><button type="button" className="btn ghost small" onClick={cancel}>Cancel</button></>}
        {status === 'transcribing' && <><span className="spinner audio-spinner" aria-hidden="true" /><span className="audio-status">Turning speech into text…</span></>}
      </div>
    </>}
    {message && <p className="audio-success" role="status">{message}</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}

function SurveyScreen({ sessionKey, sessionOrder, initial, busy, onChange, onSubmit }: {
  sessionKey: SessionKey;
  sessionOrder: readonly SessionKey[];
  initial: Partial<SurveyAnswers>;
  busy: boolean;
  onChange: (answers: Partial<SurveyAnswers>) => void;
  onSubmit: (answers: SurveyAnswers) => void;
}) {
  const [answers, setAnswers] = useState<Partial<SurveyAnswers>>(initial);
  const change = (next: Partial<SurveyAnswers>) => { setAnswers(next); onChange(next); };
  const ready = SURVEY_QUESTIONS.every(({ key }) => typeof answers[key] === 'number');
  const submit = () => {
    if (!ready) return;
    onSubmit(answers as SurveyAnswers);
  };
  return (
    <>
      <p className="eyebrow">Version survey · {sessionVersionLabel(sessionKey, sessionOrder)}</p>
      <h2>How was Version {sessionVersion(sessionKey, sessionOrder).versionNumber}?</h2>
      <p className="lead survey-intro">Four short questions about this version of the exercise.</p>
      {SURVEY_QUESTIONS.map(({ key, label }) => (
        <div className="survey-question" key={key}>
          <p id={`survey-${key}`}>{label}</p>
          <div className="survey-scale" role="group" aria-labelledby={`survey-${key}`}>
            {[1, 2, 3, 4, 5, 6, 7].map((number) => (
              <label key={number}>
                <input type="radio" name={`survey-${key}`} value={number} checked={answers[key] === number} onChange={() => change({ ...answers, [key]: number })} />
                <span>{number}</span>
              </label>
            ))}
          </div>
          <div className="survey-scale-ends"><span>Not at all</span><span>Very much</span></div>
        </div>
      ))}
      <label className="field" style={{ marginTop: 22 }}>
        <span className="field-label">Anything else? <span className="muted small">Optional</span></span>
        <textarea className="textarea" value={answers.comment ?? ''} onChange={(event) => change({ ...answers, comment: event.target.value })} placeholder="What stood out to you?" />
      </label>
      <div className="actions"><button className="btn" disabled={!ready || busy} onClick={submit}>{busy ? 'Saving…' : sessionVersion(sessionKey, sessionOrder).versionNumber === 1 ? 'Continue to Version 2' : 'Continue'}</button></div>
    </>
  );
}

function ComparativeFeedbackScreen({ order, sessionOrder, draft, busy, onChange, onSubmit }: {
  order: ExerciseKind[];
  sessionOrder: readonly SessionKey[];
  draft: ComparativeDraft;
  busy: boolean;
  onChange: (next: ComparativeDraft) => void;
  onSubmit: (data: ComparativeFeedbackInput) => void;
}) {
  const reflection = draft.preferredConditionByExercise.reflection;
  const philosophy = draft.preferredConditionByExercise.philosophy;
  const challenge = draft.preferredConditionByExercise.challenge;
  const ready = !!draft.preferredExercise && !!reflection && !!philosophy && !!challenge;
  const submit = () => {
    if (!draft.preferredExercise || !reflection || !philosophy || !challenge) return;
    onSubmit({
      preferredExercise: draft.preferredExercise,
      preferredConditionByExercise: { reflection, philosophy, challenge },
      ...(draft.comment.trim() ? { comment: draft.comment.trim() } : {}),
    });
  };
  return <>
    <p className="eyebrow">Final check-in</p>
    <h1>Looking back across your experiences</h1>
    <p className="lead">For each pair, choose the version that felt more helpful to you.</p>
    {order.map((exercise, index) => <fieldset className="comparison-group" key={exercise}>
      <legend><span className="comparison-number">{index + 1}</span>{EXERCISE_LABELS[exercise]}</legend>
      <p>Which version was more helpful?</p>
      <div className="comparison-options">
        {sessionsForExercise(exercise, sessionOrder).map((key) => {
          const preference = key.endsWith('_baseline') ? 'baseline' : 'active';
          return <label key={key}>
            <input type="radio" name={`compare-${exercise}`} value={preference} checked={draft.preferredConditionByExercise[exercise] === preference} onChange={() => onChange({ ...draft, preferredConditionByExercise: { ...draft.preferredConditionByExercise, [exercise]: preference } })} />
            <span>{comparisonOptionLabel(exercise, preference, sessionOrder)}</span>
          </label>;
        })}
        <label><input type="radio" name={`compare-${exercise}`} value="same" checked={draft.preferredConditionByExercise[exercise] === 'same'} onChange={() => onChange({ ...draft, preferredConditionByExercise: { ...draft.preferredConditionByExercise, [exercise]: 'same' } })} /><span>About the same</span></label>
      </div>
    </fieldset>)}
    <fieldset className="comparison-group">
      <legend>Which exercise would you choose to do again?</legend>
      <div className="comparison-options">
        {order.map((exercise) => <label key={exercise}>
          <input type="radio" name="preferred-exercise" value={exercise} checked={draft.preferredExercise === exercise} onChange={() => onChange({ ...draft, preferredExercise: exercise })} />
          <span>{EXERCISE_LABELS[exercise]}</span>
        </label>)}
      </div>
    </fieldset>
    <label className="field comparison-comment">
      <span className="field-label">What influenced your choices? <span className="muted small">Optional</span></span>
      <textarea className="textarea" maxLength={1000} value={draft.comment} onChange={(event) => onChange({ ...draft, comment: event.target.value })} placeholder="Tell us what stood out to you." />
    </label>
    <div className="actions"><button type="button" className="btn" disabled={!ready || busy} onClick={submit}>{busy ? 'Saving…' : 'Submit final feedback'}</button></div>
  </>;
}

function SessionContent({
  sessionKey, state, draft, update, busy, preview = false, editingBaseline, editingCalendar, calendarControls,
  reflectionRecovery, onConfirmReflection, onComplete,
}: {
  sessionKey: SessionKey;
  state: StudyState;
  draft: Record<string, unknown>;
  update: (patch: Record<string, unknown>) => void;
  busy: boolean;
  preview?: boolean;
  editingBaseline?: boolean;
  editingCalendar?: boolean;
  calendarControls?: React.ReactNode;
  reflectionRecovery?: React.ReactNode;
  onConfirmReflection?: (checkpoint: AffectCheckpoint) => Promise<unknown>;
  onComplete: (data: unknown) => void;
}) {
  switch (sessionKey) {
    case 'reflection_baseline': return <ReflectionBaseline state={state} draft={draft} update={update} busy={busy} editing={editingBaseline} editingCalendar={editingCalendar} calendarControls={calendarControls} onComplete={onComplete} />;
    case 'reflection_active': return <ReflectionActive state={state} draft={draft} update={update} busy={busy} recoveryControl={reflectionRecovery} onConfirm={onConfirmReflection!} onComplete={onComplete} />;
    case 'philosophy_baseline': return <PhilosophyBaseline draft={draft} update={update} busy={busy} onComplete={onComplete} />;
    case 'philosophy_active': return <PhilosophyActive profile={state.onboarding ?? { bestPossibleSelf: { writeup: '', domains: emptyDomains() } }} baselineAnswers={Array.isArray(asRecord(state.sessions.philosophy_baseline?.data).answers) ? (asRecord(state.sessions.philosophy_baseline?.data).answers as unknown[]).filter((answer): answer is string => typeof answer === 'string') : []} draft={draft} update={update} busy={busy} preview={preview} onComplete={onComplete} />;
    case 'challenge_baseline': return <ChallengeBaseline draft={draft} update={update} busy={busy} onComplete={onComplete} />;
    case 'challenge_active': return <ChallengeActive draft={draft} update={update} busy={busy} onComplete={onComplete} />;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

type BaselineEventDraft = { reflection: string; skipped: boolean };

function baselineEventDrafts(value: unknown): Record<string, BaselineEventDraft> {
  if (Array.isArray(value)) {
    return Object.fromEntries(value.flatMap((item) => {
      const answer = asRecord(item);
      return typeof answer.eventId === 'string' ? [[answer.eventId, {
        reflection: typeof answer.reflection === 'string' ? answer.reflection : '',
        skipped: answer.skipped === true,
      }]] : [];
    }));
  }
  return Object.fromEntries(Object.entries(asRecord(value)).map(([eventId, answer]) => {
    const item = asRecord(answer);
    return [eventId, {
      reflection: typeof item.reflection === 'string' ? item.reflection : '',
      skipped: item.skipped === true,
    }];
  }));
}

function baselineResponsesForEvents(day: string, events: CalendarEvent[], drafts: unknown): BaselineReflectionData {
  const answers = baselineEventDrafts(drafts);
  return { day, eventReflections: events.map((event) => {
    const answer = answers[event.id];
    return answer?.skipped ? { eventId: event.id, skipped: true } : {
      eventId: event.id, reflection: answer?.reflection.trim() ?? '', skipped: false,
    };
  }) };
}

function draftFromSavedTestSession(key: SessionKey, data: unknown): Record<string, unknown> {
  const saved = asRecord(data);
  if (key === 'reflection_baseline') return {
    day: saved.day,
    eventReflections: baselineEventDrafts(saved.eventReflections),
    ...(typeof saved.reflection === 'string' ? { legacyReflection: saved.reflection } : {}),
  };
  if (key === 'reflection_active') {
    const eventReflections: Record<string, Record<string, unknown>> = {};
    const affectSkipped = saved.affectSkipped === true;
    for (const item of Array.isArray(saved.events) ? saved.events : []) {
      const event = asRecord(item);
      if (typeof event.eventId !== 'string') continue;
      const rated = (value: unknown): value is number =>
        typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
      eventReflections[event.eventId] = {
        ...(affectSkipped ? {} : {
          ...(rated(event.affectDuring) ? { affectDuring: event.affectDuring } : {}),
          ...(rated(event.arousalDuring) ? { arousalDuring: event.arousalDuring } : {}),
          ...(rated(event.affectNow) ? { affectNow: event.affectNow } : {}),
          ...(rated(event.arousalNow) ? { arousalNow: event.arousalNow } : {}),
        }),
        ...(rated(event.meaningRating) ? { meaningRating: event.meaningRating }
          : rated(event.alignment) ? { alignment: event.alignment } : {}),
        ...(rated(event.alignment) && !rated(event.meaningRating) &&
          typeof event.meaningNote === 'string' && event.meaningNote.trim()
          ? { meaningNote: event.meaningNote } : {}),
      };
    }
    for (const eventId of Array.isArray(saved.skippedEventIds) ? saved.skippedEventIds : []) {
      if (typeof eventId === 'string' && !eventReflections[eventId]) {
        eventReflections[eventId] = { skipped: true };
      }
    }
    return { day: saved.day, phase: affectSkipped ? 'alignment' : 'during',
      affectSkipped, eventReflections, messages: [] };
  }
  if (key === 'philosophy_baseline') return { answers: saved.answers };
  if (key === 'philosophy_active') return {
    philosopherId: saved.philosopher, phase: 'choose', messages: [],
    recommendationOptions: saved.recommendationOptions,
    recommendationId: saved.recommendation,
    recommendationReason: saved.recommendationReason,
  };
  if (key === 'challenge_baseline' || key === 'challenge_active') return {
    goal: saved.goal, situation: saved.situation, action: saved.action,
    proposal: saved.proposal, outcome: saved.outcome, note: saved.note,
    phase: 'prepare',
  };
  return {};
}

function referencedCalendarEventIds(state: StudyState, dateKey: string): Set<string> {
  const ids = new Set<string>();
  const baseline = asRecord(state.sessions.reflection_baseline?.data);
  if (baseline.day === dateKey && typeof baseline.eventId === 'string') ids.add(baseline.eventId);
  if (baseline.day === dateKey && Array.isArray(baseline.eventReflections)) {
    for (const item of baseline.eventReflections) {
      const eventId = asRecord(item).eventId;
      if (typeof eventId === 'string') ids.add(eventId);
    }
  }
  const active = asRecord(state.sessions.reflection_active?.data);
  if (active.day === dateKey && Array.isArray(active.events)) {
    for (const item of active.events) {
      const eventId = asRecord(item).eventId;
      if (typeof eventId === 'string') ids.add(eventId);
    }
  }
  if (active.day === dateKey && Array.isArray(active.skippedEventIds)) {
    for (const eventId of active.skippedEventIds) {
      if (typeof eventId === 'string') ids.add(eventId);
    }
  }
  if (state.reflectionActiveDraft?.day === dateKey) {
    for (const eventId of Object.keys(state.reflectionActiveDraft.eventReflections)) ids.add(eventId);
  }
  return ids;
}

function savedText(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function ReviewItem({ label, value }: { label: string; value: unknown }) {
  const text = savedText(value);
  return text ? <div className="review-item"><strong>{label}</strong><p>{text}</p></div> : null;
}

function SavedStepReview({ step, state, onEditBaseline, baselineEditSaved }: {
  step: MainStep; state: StudyState; onEditBaseline?: () => void; baselineEditSaved?: boolean;
}) {
  const order = state.protocol?.sessionOrder ?? SESSION_ORDER;
  if (step.kind === 'details') {
    const details = state.participant?.demographics;
    return <><p className="eyebrow">Saved details</p><h2>About you</h2><p className="lead">These details have been saved for this study.</p><div className="panel review-panel">
      <ReviewItem label="Birth date" value={details?.birthDate} /><ReviewItem label="Gender" value={details?.gender?.replaceAll('_', ' ')} />
      <ReviewItem label="Country" value={COUNTRY_OPTIONS.find(({ code }) => code === details?.country)?.name ?? details?.country?.replaceAll('_', ' ')} />
      <ReviewItem label="Education" value={details?.education?.replaceAll('_', ' ')} />
    </div></>;
  }
  if (step.kind === 'onboarding') {
    const profile = state.onboarding;
    const topDomain = profile?.quadrantGap?.importanceOrder?.[0] ??
      rankedDomains(draftGapFromSaved(profile?.quadrantGap).alignment)[0];
    const topGap = topDomain ? profile?.quadrantGap?.alignment[topDomain]?.gapExisting.userInput : '';
    const hasReflection = !!profile?.bestPossibleSelf?.writeup || !!profile?.currentSelf?.writeup ||
      !!topGap || DOMAINS.some((domain) =>
        !!profile?.bestPossibleSelf?.domains?.[domain] || !!profile?.currentSelf?.domains?.[domain]);
    return <><p className="eyebrow">Saved onboarding</p><h2>Your reflections</h2><p className="lead">{hasReflection ? 'Your onboarding responses have been saved.' : 'This phase was skipped.'}</p>
      <div className="panel review-panel"><ReviewItem label="Best possible self" value={profile?.bestPossibleSelf?.writeup} /><ReviewItem label="Current realistic self" value={profile?.currentSelf?.writeup} /><ReviewItem label="Most important gap" value={topGap} /></div>
    </>;
  }
  if (step.kind === 'calendar') {
    const dated = calendarDates(state);
    return <><p className="eyebrow">Saved calendar</p><h2>Your calendar dates</h2><p className="lead">{availableCalendarDates(state).length ? 'These events were used for your reflections.' : 'This phase was skipped.'}</p>
      {availableCalendarDates(state).map((day) => <div className="panel review-panel" key={day}><h3>{dayLabel(day)}</h3>
        {dated[day].events.map((event) => <div className="review-item" key={event.id}><strong>{event.title}</strong><p>{calendarEventTimeRange(event)}{event.notes ? ` · ${event.notes}` : ''}</p></div>)}
      </div>)}
    </>;
  }
  if (step.kind === 'session') {
    const data = asRecord(state.sessions[step.key]?.data);
    const baselineDay = step.key === 'reflection_baseline' && typeof data.day === 'string' ? data.day : '';
    const baselineCalendar = baselineDay ? calendarDates(state)[baselineDay] : undefined;
    const baselineAnswers = baselineEventDrafts(data.eventReflections);
    const rows: Array<{ label: string; value: unknown }> = [];
    if (step.key === 'reflection_baseline') {
      rows.push({ label: 'Date', value: data.day });
      if (typeof data.reflection === 'string') rows.push({ label: 'Your day reflection', value: data.reflection });
    }
    if (step.key === 'reflection_active' && data.affectSkipped === true) rows.push({ label: 'Feeling questions', value: 'Skipped' });
    if (step.key === 'reflection_active' && data.chatStatus === 'unavailable') rows.push({ label: 'Eudia conversation', value: 'Unavailable during this reflection' });
    if (step.key === 'philosophy_active') rows.push(
      { label: 'Philosopher', value: data.philosopherName },
      { label: 'Introduction', value: data.education },
      { label: 'Why Eudia suggested this perspective', value: data.recommendationReason },
    );
    if (step.key === 'challenge_baseline') rows.push(
      { label: 'Situation', value: data.situation }, { label: 'What matters', value: data.goal },
      { label: 'Value', value: data.value }, { label: 'Away from what matters', value: data.away },
      { label: 'Toward what matters', value: data.toward }, { label: 'Five-minute action', value: data.action },
      { label: 'How it went', value: data.outcome }, { label: 'Your note', value: data.note },
    );
    if (step.key === 'challenge_active') rows.push(
      { label: 'Goal', value: data.goal }, { label: 'Situation', value: data.situation },
      { label: 'Eudia’s proposed challenge', value: asRecord(data.proposal).title },
      { label: 'Eudia’s suggested action', value: asRecord(data.proposal).action },
      { label: 'Why Eudia suggested it', value: asRecord(data.proposal).why },
      { label: 'Five-minute action', value: data.action },
      { label: 'How it went', value: data.outcome }, { label: 'Your note', value: data.note },
      { label: 'Eudia conversation', value: data.chatStatus === 'unavailable' ? 'Unavailable during this challenge' : '' },
    );
    const events = Array.isArray(data.events) ? data.events.map(asRecord) : [];
    const answers = Array.isArray(data.answers) ? data.answers : [];
    const questions = Array.isArray(data.questions) ? data.questions : [];
    const messages = Array.isArray(data.messages) ? data.messages.map(asRecord) : [];
    return <><p className="eyebrow">Saved activity · {sessionVersionLabel(step.key, order)}</p><h2>{SESSION_LABELS[step.key]}</h2><p className="lead">{state.sessions[step.key]?.skippedAt ? 'This activity was skipped.' : 'This activity has been saved.'}</p>
      {step.key === 'reflection_baseline' && baselineEditSaved && <p className="field-success" role="status">Changes saved.</p>}
      {step.key === 'reflection_baseline' && onEditBaseline && <button type="button" className="btn secondary" onClick={onEditBaseline}>Edit Version {sessionVersion(step.key, order).versionNumber} response</button>}
      <>
        {!!rows.length && <div className="panel review-panel">{rows.map(({ label, value }) => <ReviewItem key={label} label={label} value={value} />)}</div>}
        {baselineCalendar && <CalendarDayGrid dateKey={baselineDay} events={baselineCalendar.events} wakeTime={baselineCalendar.wakeTime} bedTime={baselineCalendar.bedTime} readOnly heading="Your calendar" onSelectRange={() => {}} onEdit={() => {}} />}
        {step.key === 'reflection_baseline' && baselineCalendar && Array.isArray(data.eventReflections) &&
          <div className="baseline-saved-events" aria-label="Saved event reflections">
            {baselineCalendar.events.map((event) => {
              const answer = baselineAnswers[event.id];
              return <div className="panel review-panel" key={event.id}>
                <h3>{event.title}</h3><p className="field-hint">{calendarEventTimeRange(event)}</p>
                {answer?.skipped ? <p className="body-copy">Skipped this event</p> : <ReviewItem label="Your reflection" value={answer?.reflection} />}
              </div>;
            })}
          </div>}
        {events.map((event, index) => <div className="panel review-panel" key={index}><h3>{savedText(event.eventTitle) || `Event ${index + 1}`}</h3>
          <ReviewItem label="Life area" value={event.domain} />
          <ReviewItem label="Meaning rating" value={event.meaningRating} />
          <ReviewItem label="Value alignment" value={event.alignment} />
          {!(step.key === 'reflection_active' && data.affectSkipped === true) && <><ReviewItem label="Pleasantness during" value={event.affectDuring} /><ReviewItem label="Pleasantness looking back" value={event.affectNow} /><ReviewItem label="Activation during" value={event.arousalDuring} /><ReviewItem label="Activation looking back" value={event.arousalNow} /></>}
          <ReviewItem label="Meaning" value={event.meaning} />
          {typeof event.meaningNote === 'string' && <ReviewItem label="What made it meaningful" value={event.meaningNote} />}
        </div>)}
        {answers.map((answer, index) => <div className="panel review-panel" key={index}><h3>{savedText(questions[index]) || `Question ${index + 1}`}</h3><p className="body-copy">{savedText(answer)}</p></div>)}
        {messages.map((message, index) => <div className="panel review-panel" key={index}><ReviewItem label={message.role === 'user' ? 'You' : 'Eudia'} value={message.content} /></div>)}
      </>
    </>;
  }
  if (step.kind === 'survey') {
    const answers = state.sessions[step.key]?.survey ?? state.surveys?.postIntervention?.[step.key]?.answers;
    return <><p className="eyebrow">Saved survey · {sessionVersionLabel(step.key, order)}</p><h2>{SESSION_LABELS[step.key]}</h2><p className="lead">{state.surveys?.postIntervention?.[step.key]?.skippedAt ? 'This survey was skipped.' : 'Your answers to the version survey have been saved.'}</p><div className="panel review-panel">
      {SURVEY_QUESTIONS.map(({ key, label }) => <ReviewItem key={key} label={label} value={answers?.[key] ? `${answers[key]} / 7` : ''} />)}<ReviewItem label="Anything else" value={answers?.comment} />
    </div></>;
  }
  if (step.kind === 'comparative') {
    const feedback = state.comparativeFeedback ?? state.surveys?.comparative?.answers;
    return <><p className="eyebrow">Saved final feedback</p><h2>Your comparison</h2><p className="lead">{state.comparativeFeedback?.skippedAt ? 'This comparison was skipped.' : 'Your final feedback has been saved.'}</p><div className="panel review-panel">
      {(['reflection', 'philosophy', 'challenge'] as ExerciseKind[]).map((exercise) => <ReviewItem key={exercise} label={EXERCISE_LABELS[exercise]} value={feedback?.preferredConditionByExercise?.[exercise] === 'same' ? 'About the same' : feedback?.preferredConditionByExercise?.[exercise] ? comparisonOptionLabel(exercise, feedback.preferredConditionByExercise[exercise], order) : ''} />)}
      <ReviewItem label="Exercise you would do again" value={feedback?.preferredExercise ? EXERCISE_LABELS[feedback.preferredExercise] : ''} /><ReviewItem label="Your comment" value={feedback?.comment} />
    </div></>;
  }
  return null;
}

export default function App() {
  const [study, setStudy] = useState<StudyState | null>(null);
  const [viewOverride, setViewOverride] = useState<ViewOverride | null>(null);
  const [authUser, setAuthUser] = useState<StudyUser | null>(null);
  const [launch, setLaunch] = useState<ReturnType<typeof getLaunchContext> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [baselineEditSaved, setBaselineEditSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [demographics, setDemographics] = useState<Demographics>({ birthDate: '', gender: '', country: '', education: '' });
  const [onboardingStage, setOnboardingStage] = useStoredState<OnboardingStage>('eudia-study-onboarding-stage', 'intro');
  const [onboarding, setOnboarding] = useStoredState<OnboardingDraft>('eudia-study-onboarding-draft', {
    essay: '', domains: emptyDomains(), imageryEndsAt: null,
    currentSelf: emptyCurrentSelf(), quadrantGap: emptyQuadrantGap(),
  });
  const [targetDay, setTargetDay] = useStoredState('eudia-study-target-day', yesterdayDateKey());
  const [calendarDrafts, setCalendarDrafts] = useStoredState<Record<string, CalendarEvent[]>>('eudia-study-calendar-drafts-v2', initialCalendarDrafts());
  const [calendarTimeDrafts, setCalendarTimeDrafts] = useStoredState<Record<string, CalendarTimes>>('eudia-study-calendar-times-v1', {});
  const [calendarStage, setCalendarStage] = useStoredState<CalendarStage>('eudia-study-calendar-stage-v1', 'setup');
  const [calendarEditorOpen, setCalendarEditorOpen] = useState(false);
  const [editingSavedCalendar, setEditingSavedCalendar] = useState(false);
  const [calendarEditSaved, setCalendarEditSaved] = useState(false);
  const [eventEditorOpen, setEventEditorOpen] = useState(false);
  const [sessionDrafts, setSessionDrafts] = useStoredState<DraftRecord>('eudia-study-session-drafts', {});
  const [surveyDrafts, setSurveyDrafts] = useStoredState<Record<string, Partial<SurveyAnswers>>>('eudia-study-survey-drafts', {});
  const [resetConfirmKey, setResetConfirmKey] = useState<SessionKey | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const resetEpochRef = useRef(0);
  const [comparativeDraft, setComparativeDraft] = useStoredState<ComparativeDraft>('eudia-study-comparative-draft', emptyComparativeDraft());
  const [now, setNow] = useState(Date.now());
  const [eventTitle, setEventTitle] = useState('');
  const eventTitleRef = useRef<HTMLInputElement>(null);
  const [eventStart, setEventStart] = useState('09:00');
  const [eventEnd, setEventEnd] = useState('10:00');
  const [eventStartDayOffset, setEventStartDayOffset] = useState(0);
  const [eventEndDayOffset, setEventEndDayOffset] = useState(0);
  const [eventNotes, setEventNotes] = useState('');
  const [eventError, setEventError] = useState('');
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const lastTrackedStep = useRef('');
  const startupStarted = useRef(false);
  const adminSkipInFlight = useRef(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);
  const adminButtonRef = useRef<HTMLButtonElement>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('participant');
  const [adminAuthBusy, setAdminAuthBusy] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [redirecting, setRedirecting] = useState(false);
  const [gapSuggesting, setGapSuggesting] = useState(false);
  const [gapSuggestionError, setGapSuggestionError] = useState('');
  const gapSuggestionAttempted = useRef('');
  const [actionsSuggesting, setActionsSuggesting] = useState(false);
  const [actionsSuggestionError, setActionsSuggestionError] = useState('');
  const actionsSuggestionAttempted = useRef('');

  const ensureDraftOwner = (uid: string) => {
    const prior = localStorage.getItem('eudia-study-draft-owner');
    if (prior !== uid) {
      setViewOverride(null);
      setOnboardingStage('intro');
      setOnboarding({ essay: '', domains: emptyDomains(), imageryEndsAt: null,
        currentSelf: emptyCurrentSelf(), quadrantGap: emptyQuadrantGap() });
      setTargetDay(yesterdayDateKey());
      setCalendarDrafts({});
      setCalendarTimeDrafts({});
      setCalendarStage('setup');
      setEditingSavedCalendar(false);
      setCalendarEditSaved(false);
      setEventEditorOpen(false);
      setSessionDrafts({});
      setSurveyDrafts({});
      setComparativeDraft(emptyComparativeDraft());
    }
    localStorage.setItem('eudia-study-draft-owner', uid);
  };

  const reload = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const context = getLaunchContext();
      const current = await getCurrentUser();
      setLaunch(context);
      if (!current) {
        setAuthUser(null);
        setStudy(null);
        setViewOverride(null);
        return;
      }
      setAuthUser(current);
      const changedDraftOwner = localStorage.getItem('eudia-study-draft-owner') !== current.uid;
      ensureDraftOwner(current.uid);
      if (current.isAdmin) setOnboarding((previous) => clearLegacyPreviewAnswers(previous));
      const loaded = await getStudy();
      setStudy(loaded);
      setSessionDrafts((previous) => {
        const next: DraftRecord = { ...previous,
          reflection_active: loaded.reflectionActiveDraft ? { ...loaded.reflectionActiveDraft } : {} };
        const saved = loaded.challengeActiveDraft;
        if (saved) {
          const local = asRecord(previous.challenge_active);
          const localProposal = asRecord(local.proposal);
          const keepLocalTimer = saved.phase === 'proposal' &&
            (local.phase === 'doing' || local.phase === 'checkin') &&
            localProposal.title === saved.proposal.title &&
            localProposal.action === saved.proposal.action &&
            localProposal.why === saved.proposal.why &&
            localProposal.durationMinutes === saved.proposal.durationMinutes;
          if (!keepLocalTimer) next.challenge_active = {
            proposal: saved.proposal,
            action: saved.action ?? saved.proposal.action,
            phase: saved.phase,
            outcome: saved.outcome ?? '',
            note: saved.note ?? '',
            startedAt: timestampMs(saved.startedAt),
            returnedAt: timestampMs(saved.returnedAt),
            messages: saved.messages ?? [],
            chatInput: local.chatInput ?? '',
            chatUnavailable: !!saved.chatUnavailableAt,
          };
        } else {
          delete next.challenge_active;
        }
        return next;
      });
      if (loaded.calendarSetupDraft) {
        const setup = loaded.calendarSetupDraft;
        const times = { wakeTime: setup.wakeTime, bedTime: setup.bedTime };
        setTargetDay(setup.dateKey);
        setCalendarTimeDrafts((previous) => ({ ...previous, [setup.dateKey]: times }));
        setCalendarDrafts((previous) => ({ ...previous, [setup.dateKey]:
          withWakeAndSleepEvents(previous[setup.dateKey] ??
            loaded.onboarding?.calendarByDate?.[setup.dateKey]?.events ?? [], setup.dateKey, times),
        }));
        setCalendarStage('plan');
      }
      setViewOverride(null);
      setDemographics(loaded.participant?.demographics ?? { birthDate: '', gender: '', country: '', education: '' });
      const savedProgress = loaded.onboardingDraft;
      const savedBps = savedProgress?.bestPossibleSelf;
      const savedProfile = loaded.onboarding;
      const savedGap = draftGapFromSaved(savedProgress?.quadrantGap ?? savedProfile?.quadrantGap);
      if (savedProgress) {
        setOnboarding((previous) => ({
          ...previous,
          essay: previous.essay.trim() || savedBps?.writeup || savedProfile?.bestPossibleSelf?.writeup || '',
          domains: Object.fromEntries(DOMAINS.map((domain) => [
            domain, previous.domains[domain]?.trim() ||
              (savedBps?.domains ? savedBps.domains[domain] : savedProfile?.bestPossibleSelf?.domains?.[domain]) || '',
          ])) as DomainSummaries,
          currentSelf: {
            essay: previous.currentSelf?.essay.trim() || savedProgress.currentSelf?.writeup || savedProfile?.currentSelf?.writeup || '',
            domains: Object.fromEntries(DOMAINS.map((domain) => [
              domain, previous.currentSelf?.domains[domain]?.trim() ||
                (savedProgress.currentSelf?.domains
                  ? savedProgress.currentSelf.domains[domain] : savedProfile?.currentSelf?.domains?.[domain]) || '',
            ])) as DomainSummaries,
          },
          quadrantGap: {
            alignment: Object.fromEntries(DOMAINS.map((domain) => [
              domain, previous.quadrantGap?.alignment[domain] ||
                savedGap.alignment[domain] || 0,
            ])) as Record<Domain, number>,
            largestGap: previous.quadrantGap?.largestGap.trim() ||
              savedGap.largestGap || '',
            suggestedAlignment: savedProgress.stage === 'quadrant_actions'
              ? previous.quadrantGap?.suggestedAlignment ?? savedGap.suggestedAlignment : undefined,
            insights: savedProgress.stage === 'quadrant_actions'
              ? completeGapInsights(previous.quadrantGap?.insights) ?? savedGap.insights : undefined,
            editedGaps: previous.quadrantGap?.editedGaps ??
              savedGap.editedGaps,
            importanceOrder: previous.quadrantGap?.importanceOrder ??
              savedGap.importanceOrder,
            actions: savedProgress.stage === 'quadrant_actions'
              ? previous.quadrantGap?.actions ?? savedGap.actions : undefined,
          },
        }));
        if (changedDraftOwner) {
          setOnboardingStage(savedProgress.stage ?? (savedBps?.domains ? 'domains' : savedBps?.writeup ? 'essay' : 'intro'));
        }
      } else if (savedProfile?.quadrantGap) {
        setOnboarding((previous) => ({ ...previous, quadrantGap: savedGap }));
        if (!savedProfile.quadrantGap.actions?.userInput?.length &&
          !Object.keys(loaded.sessions).length) setOnboardingStage('quadrant_actions');
      }
      if (loaded.onboarding || availableCalendarDates(loaded).length || Object.keys(loaded.sessions).length) trackSafe('study_resumed');
    } catch (cause) {
      setLoadError(errorText(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (startupStarted.current) return;
    startupStarted.current = true;
    void reload();
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const testSessionEdit = authUser?.isAdmin === true && viewOverride?.testSessionEdit === true;
  useEffect(() => {
    if (!study) return;
    const onVisibility = () => trackSafe('visibility_changed', { visibility: document.visibilityState === 'hidden' ? 'hidden' : 'visible' });
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [!!study]);

  const progressStep = useMemo(() => study ? deriveStep(study, authUser?.isAdmin === true) : { kind: 'details' } as MainStep, [study, authUser?.isAdmin]);
  const step = viewOverride?.step ?? progressStep;
  const isReview = viewOverride?.review === true;
  const visibleOnboardingStage = onboardingStage;
  const visibleCalendarStage = calendarStage;
  const editingBaseline = viewOverride?.editing === true && step.kind === 'session' && step.key === 'reflection_baseline';
  const bestForGap = study?.onboardingDraft?.bestPossibleSelf ?? study?.onboarding?.bestPossibleSelf;
  const currentForGap = study?.onboardingDraft?.currentSelf ?? study?.onboarding?.currentSelf;
  const gapSourceKey = bestForGap?.writeup && currentForGap?.writeup
    ? JSON.stringify([bestForGap.writeup, bestForGap.domains, currentForGap.writeup, currentForGap.domains]) : '';
  const gapContext = `${authUser?.uid ?? ''}:${gapSourceKey}`;
  const gapContextRef = useRef(gapContext);
  gapContextRef.current = gapContext;
  useEffect(() => {
    if (loading || step.kind !== 'onboarding' || onboardingStage !== 'quadrant_gap' || isReview || !gapSourceKey) return;
    const ratings = onboarding.quadrantGap?.alignment;
    const allRated = DOMAINS.every((domain) => Number.isInteger(ratings?.[domain]) &&
      ratings![domain] >= 1 && ratings![domain] <= 5);
    if (allRated && completeGapInsights(onboarding.quadrantGap?.insights)) return;
    if (gapSuggestionAttempted.current === gapSourceKey) return;
    gapSuggestionAttempted.current = gapSourceKey;
    let cancelled = false;
    let settled = false;
    const startedAt = performance.now();
    setGapSuggesting(true);
    setGapSuggestionError('');
    void suggestQuadrantGap().then((suggested) => {
      if (cancelled) return;
      setOnboarding((previous) => {
        const existing = previous.quadrantGap ?? emptyQuadrantGap();
        const alignment = Object.fromEntries(DOMAINS.map((domain) => {
          const rating = existing.alignment[domain];
          return [domain, Number.isInteger(rating) && rating >= 1 && rating <= 5
            ? rating : suggested.alignment[domain]];
        })) as Record<Domain, number>;
        return { ...previous, quadrantGap: {
          ...existing,
          alignment, suggestedAlignment: suggested.alignment,
          insights: suggested.insights,
          largestGap: rankedDomains(alignment)[0] ?? '',
        } };
      });
      trackAi('suggest_quadrant_gap', 'success', startedAt);
    }).catch((cause) => {
      if (cancelled) return;
      setGapSuggestionError(errorText(cause));
      trackAi('suggest_quadrant_gap', 'error', startedAt);
    }).finally(() => {
      settled = true;
      if (!cancelled) setGapSuggesting(false);
    });
    return () => {
      cancelled = true;
      if (!settled && gapSuggestionAttempted.current === gapSourceKey) {
        gapSuggestionAttempted.current = '';
      }
    };
  }, [loading, step.kind, onboardingStage, isReview, gapSourceKey]);
  const refreshGapSuggestions = () => {
    if (!gapSourceKey || gapSuggesting || busy) return;
    const context = gapContext;
    const startedAt = performance.now();
    gapSuggestionAttempted.current = gapSourceKey;
    setGapSuggesting(true);
    setGapSuggestionError('');
    void suggestQuadrantGap().then((suggested) => {
      if (gapContextRef.current !== context) return;
      setOnboarding((previous) => {
        const existing = previous.quadrantGap ?? emptyQuadrantGap();
        const alignment = Object.fromEntries(DOMAINS.map((domain) => {
          const rating = existing.alignment[domain];
          return [domain, Number.isInteger(rating) && rating >= 1 && rating <= 5
            ? rating : suggested.alignment[domain]];
        })) as Record<Domain, number>;
        return { ...previous, quadrantGap: {
          ...existing,
          alignment,
          suggestedAlignment: suggested.alignment,
          insights: suggested.insights,
          largestGap: rankedDomains(alignment)[0] ?? '',
        } };
      });
      trackAi('suggest_quadrant_gap', 'success', startedAt);
    }).catch((cause) => {
      if (gapContextRef.current !== context) return;
      setGapSuggestionError(errorText(cause));
      trackAi('suggest_quadrant_gap', 'error', startedAt);
    }).finally(() => setGapSuggesting(false));
  };
  const savedGapForActions = study?.onboardingDraft?.quadrantGap ?? study?.onboarding?.quadrantGap;
  const actionsSourceKey = savedGapForActions?.alignment && gapSourceKey
    ? JSON.stringify([gapSourceKey, savedGapForActions.alignment, savedGapForActions.importanceOrder]) : '';
  const actionsContext = `${authUser?.uid ?? ''}:${actionsSourceKey}`;
  const actionsContextRef = useRef(actionsContext);
  actionsContextRef.current = actionsContext;
  useEffect(() => {
    if (loading || step.kind !== 'onboarding' || onboardingStage !== 'quadrant_actions' ||
      isReview || !actionsSourceKey ||
      onboarding.quadrantGap?.actions?.modelPredict?.length === 5 ||
      (onboarding.quadrantGap?.actions?.userInput?.length === 5 &&
        onboarding.quadrantGap.actions.userInput.every((item) => item.text.trim()))) return;
    if (actionsSuggestionAttempted.current === actionsSourceKey) return;
    actionsSuggestionAttempted.current = actionsSourceKey;
    let cancelled = false;
    let settled = false;
    const startedAt = performance.now();
    setActionsSuggesting(true);
    setActionsSuggestionError('');
    void suggestAlignedActions().then((predicted) => {
      if (cancelled) return;
      setOnboarding((previous) => ({ ...previous, quadrantGap: {
        ...(previous.quadrantGap ?? emptyQuadrantGap()),
        actions: mergeActionSuggestion(previous.quadrantGap?.actions, predicted),
      } }));
      trackAi('suggest_aligned_actions', 'success', startedAt);
    }).catch((cause) => {
      if (cancelled) return;
      setActionsSuggestionError(errorText(cause));
      trackAi('suggest_aligned_actions', 'error', startedAt);
    }).finally(() => {
      settled = true;
      if (!cancelled) setActionsSuggesting(false);
    });
    return () => {
      cancelled = true;
      if (!settled && actionsSuggestionAttempted.current === actionsSourceKey) {
        actionsSuggestionAttempted.current = '';
      }
    };
  }, [loading, step.kind, onboardingStage, isReview, actionsSourceKey]);
  const retryActionSuggestions = () => {
    if (!actionsSourceKey || actionsSuggesting || busy) return;
    const context = actionsContext;
    const startedAt = performance.now();
    actionsSuggestionAttempted.current = actionsSourceKey;
    setActionsSuggesting(true);
    setActionsSuggestionError('');
    void suggestAlignedActions().then((predicted) => {
      if (actionsContextRef.current !== context) return;
      setOnboarding((previous) => ({ ...previous, quadrantGap: {
        ...(previous.quadrantGap ?? emptyQuadrantGap()),
        actions: mergeActionSuggestion(previous.quadrantGap?.actions, predicted),
      } }));
      trackAi('suggest_aligned_actions', 'success', startedAt);
    }).catch((cause) => {
      if (actionsContextRef.current !== context) return;
      setActionsSuggestionError(errorText(cause));
      trackAi('suggest_aligned_actions', 'error', startedAt);
    }).finally(() => setActionsSuggesting(false));
  };
  const calendarDay = targetDay;
  const calendarSourceStudy = study;
  const savedCalendarDay = calendarSourceStudy ? calendarDates(calendarSourceStudy)[calendarDay] : undefined;
  const calendarTimes = calendarTimeDrafts[calendarDay] ?? {
    wakeTime: savedCalendarDay?.wakeTime ?? '',
    bedTime: savedCalendarDay?.bedTime ?? '',
  };
  const setCalendarTime = (field: keyof CalendarTimes, value: string) => {
    setCalendarTimeDrafts((previous) => ({ ...previous, [calendarDay]: {
      ...(previous[calendarDay] ?? {
        wakeTime: savedCalendarDay?.wakeTime ?? '',
        bedTime: savedCalendarDay?.bedTime ?? '',
      }), [field]: value,
    } }));
  };
  const calendarDraft = calendarDrafts[calendarDay] ?? savedCalendarDay?.events ?? [];
  const setCalendarDraft = (value: CalendarEvent[] | ((prior: CalendarEvent[]) => CalendarEvent[])) => {
    setCalendarDrafts((previous) => {
      const prior = previous[calendarDay] ?? savedCalendarDay?.events ?? [];
      return { ...previous, [calendarDay]: typeof value === 'function' ? value(prior) : value };
    });
  };
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step.kind, step.kind === 'session' || step.kind === 'survey' ? step.key : '', visibleOnboardingStage, visibleCalendarStage]);
  useEffect(() => {
    if (testSessionEdit) document.getElementById('main')?.focus();
  }, [testSessionEdit, step.kind, step.kind === 'session' || step.kind === 'survey' ? step.key : '', visibleOnboardingStage, visibleCalendarStage]);
  useEffect(() => {
    setCalendarEditorOpen(false);
  }, [step.kind, step.kind === 'session' || step.kind === 'survey' ? step.key : '']);
  useEffect(() => {
    if (!study) return;
    const screen = step.kind === 'onboarding' ? (`onboarding_${onboardingStage}` as const) : step.kind;
    const signature = `${authUser?.uid ?? ''}:${screen}:${step.kind === 'session' || step.kind === 'survey' ? step.key : ''}:${isReview ? 'review' : 'current'}`;
    if (lastTrackedStep.current === signature) return;
    lastTrackedStep.current = signature;
    trackSafe('study_screen_view', { screen, ...(step.kind === 'session' || step.kind === 'survey' ? { sessionKey: step.key } : {}) });
    if (step.kind === 'session' && !isReview) trackSafe('activity_started', { sessionKey: step.key });
  }, [study, authUser?.uid, step.kind, step.kind === 'session' || step.kind === 'survey' ? step.key : '', onboardingStage, isReview]);

  const commit = async (operation: () => Promise<StudyState>, onSaved?: () => void) => {
    setError('');
    setBusy(true);
    try {
      setStudy(await operation());
      setViewOverride(null);
      onSaved?.();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const updateSessionDraft = (key: SessionKey, patch: Record<string, unknown>) => {
    setSessionDrafts((previous) => ({ ...previous, [key]: { ...previous[key], ...patch } }));
  };

  const advanceOnboarding = async (
    stage: OnboardingStage,
    data: Omit<Parameters<typeof saveOnboardingProgress>[0], 'stage'> = {},
  ) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setStudy(await saveOnboardingProgress({ stage, ...data }));
      setOnboardingStage(stage);
    } catch (cause) {
      setError(`Your progress could not be saved. Please try again. ${errorText(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCategorize = async () => {
    const essay = onboarding.essay.trim();
    if (!essay) return;
    setBusy(true);
    setError('');
    const hasAreaNotes = DOMAINS.some((domain) => onboarding.domains[domain].trim());
    try {
      setStudy(await saveOnboardingProgress({
        stage: 'domains',
        bestPossibleSelf: { writeup: essay, domains: onboarding.domains },
      }));
    } catch (cause) {
      setError(`Your Best Possible Self response could not be saved. Please try again. ${errorText(cause)}`);
      setBusy(false);
      return;
    }
    if (hasAreaNotes) {
      setOnboardingStage('domains');
      setBusy(false);
      return;
    }
    const startedAt = performance.now();
    try {
      const domains = await categorizeBps(essay);
      setOnboarding((previous) => invalidateActionDraft({ ...previous, domains }));
      trackAi('categorize_bps', 'success', startedAt);
      try {
        setStudy(await saveOnboardingProgress({ stage: 'domains', bestPossibleSelf: { writeup: essay, domains } }));
      } catch (cause) {
        setError(`Your writing was saved, but the suggested area notes could not be saved yet. ${errorText(cause)}`);
      }
    } catch (cause) {
      trackAi('categorize_bps', 'error', startedAt);
      setError(`Eudia could not organize your writing automatically. You can fill the four areas yourself. ${errorText(cause)}`);
    } finally {
      setOnboardingStage('domains');
      setBusy(false);
    }
  };

  const handleContinueFromBpsDomains = async () => {
    const essay = onboarding.essay.trim();
    if (!essay || DOMAINS.some((domain) => !onboarding.domains[domain].trim())) return;
    setBusy(true);
    setError('');
    try {
      const domains = Object.fromEntries(DOMAINS.map((domain) => [
        domain, onboarding.domains[domain].trim(),
      ])) as DomainSummaries;
      setStudy(await saveOnboardingProgress({ stage: 'current_self', bestPossibleSelf: { writeup: essay, domains } }));
      setOnboardingStage('current_self');
    } catch (cause) {
      setError(`Your Best Possible Self response could not be saved. Please try again. ${errorText(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCategorizeCurrentSelf = async () => {
    const essay = onboarding.currentSelf?.essay.trim() ?? '';
    if (!essay) return;
    setBusy(true);
    setError('');
    const existingDomains = onboarding.currentSelf?.domains ?? emptyDomains();
    const hasAreaNotes = DOMAINS.some((domain) => existingDomains[domain]?.trim());
    try {
      setStudy(await saveOnboardingProgress({
        stage: 'current_self_domains',
        currentSelf: { writeup: essay, domains: existingDomains },
      }));
    } catch (cause) {
      setError(`Your Current Realistic Self response could not be saved. Please try again. ${errorText(cause)}`);
      setBusy(false);
      return;
    }
    if (hasAreaNotes) {
      setOnboardingStage('current_self_domains');
      setBusy(false);
      return;
    }
    const startedAt = performance.now();
    try {
      const domains = await categorizeCurrentSelf(essay);
      setOnboarding((previous) => invalidateActionDraft({ ...previous, currentSelf: {
        ...(previous.currentSelf ?? emptyCurrentSelf()), domains,
      } }));
      trackAi('categorize_current_self', 'success', startedAt);
      try {
        setStudy(await saveOnboardingProgress({ stage: 'current_self_domains', currentSelf: { writeup: essay, domains } }));
      } catch (cause) {
        setError(`Your writing was saved, but the suggested area notes could not be saved yet. ${errorText(cause)}`);
      }
    } catch (cause) {
      trackAi('categorize_current_self', 'error', startedAt);
      setError(`Your Current Realistic Self writing was saved. Eudia could not draft the four areas automatically. You can fill them yourself. ${errorText(cause)}`);
    } finally {
      setOnboardingStage('current_self_domains');
      setBusy(false);
    }
  };

  const handleContinueFromCurrentSelfDomains = async () => {
    const currentSelf = onboarding.currentSelf ?? emptyCurrentSelf();
    if (!currentSelf.essay.trim() || DOMAINS.some((domain) => !currentSelf.domains[domain]?.trim())) return;
    await advanceOnboarding('quadrant_gap', {
      currentSelf: {
        writeup: currentSelf.essay.trim(),
        domains: Object.fromEntries(DOMAINS.map((domain) => [
          domain, currentSelf.domains[domain].trim(),
        ])) as DomainSummaries,
      },
    });
  };

  const handleContinueToActions = () => {
    const quadrantGap = onboarding.quadrantGap ?? emptyQuadrantGap();
    const record = canonicalGapFromDraft(quadrantGap);
    if (DOMAINS.some((domain) => !Number.isInteger(record.alignment[domain].gapRating.userInput) ||
      record.alignment[domain].gapRating.userInput < 1 || record.alignment[domain].gapRating.userInput > 5)) {
      setError('Choose a rating for each area before continuing.');
      return;
    }
    if (DOMAINS.some((domain) => !record.alignment[domain].gapExisting.userInput.trim())) {
      setError('Describe the most important gap in each area before continuing.');
      return;
    }
    void commit(() => saveOnboardingProgress({ stage: 'quadrant_actions', quadrantGap: record }),
      () => setOnboardingStage('quadrant_actions'));
  };

  const handleSaveOnboarding = () => {
    const currentSelf = onboarding.currentSelf ?? emptyCurrentSelf();
    const quadrantGap = onboarding.quadrantGap ?? emptyQuadrantGap();
    const savedProfile = study?.onboarding;
    const actions = quadrantGap.actions;
    const ordered = orderedActions(actions);
    if (!actions || ordered.some((item) => !item.text.trim())) {
      setError('Write or review all five actions before continuing.');
      return;
    }
    const canonicalGap = canonicalGapFromDraft(quadrantGap);
    canonicalGap.actions = {
      modelPredict: actions.modelPredict ?? [],
      userInput: ordered.map((item) => ({ ...item, text: item.text.trim() })),
    };
    const profile: ParticipantProfile = {
      bestPossibleSelf: {
        writeup: onboarding.essay.trim() || savedProfile?.bestPossibleSelf?.writeup || '',
        domains: Object.fromEntries(DOMAINS.map((domain) => [
          domain, onboarding.domains[domain].trim() || savedProfile?.bestPossibleSelf?.domains[domain] || '',
        ])) as DomainSummaries,
      },
      currentSelf: {
        writeup: currentSelf.essay.trim() || savedProfile?.currentSelf?.writeup || '',
        domains: Object.fromEntries(DOMAINS.map((domain) => [
          domain, currentSelf.domains[domain].trim() || savedProfile?.currentSelf?.domains[domain] || '',
        ])) as DomainSummaries,
      },
      quadrantGap: canonicalGap,
    };
    void commit(async () => {
      await saveOnboardingProgress({ stage: 'quadrant_actions', quadrantGap: profile.quadrantGap });
      return saveOnboarding(profile);
    }, () => trackSafe('onboarding_saved'));
  };

  const changeCalendarDay = (day: string) => {
    setTargetDay(day);
    setCalendarStage('setup');
    setEventEditorOpen(false);
    setEditingEventId(null);
    setEventTitle('');
    setEventNotes('');
    setEventError('');
  };

  const closeSavedCalendarEditor = () => {
    setCalendarDrafts((previous) => {
      const next = { ...previous };
      delete next[targetDay];
      return next;
    });
    setCalendarTimeDrafts((previous) => {
      const next = { ...previous };
      delete next[targetDay];
      return next;
    });
    setCalendarEditorOpen(false);
    setEditingSavedCalendar(false);
    setEventEditorOpen(false);
    setEditingEventId(null);
    setEventError('');
  };

  const openSavedCalendarEditor = () => {
    if (!study || !editingBaseline || busy) return;
    const selectedDay = selectedReflectionDate(study, 'reflection_baseline', sessionDrafts.reflection_baseline ?? {});
    const saved = calendarDates(study)[selectedDay];
    if (!saved) return;
    const systemWake = saved.events.find((event) => event.id.startsWith(SYSTEM_WAKE_PREFIX));
    const systemSleep = saved.events.find((event) => event.id.startsWith(SYSTEM_SLEEP_PREFIX));
    const timing = {
      wakeTime: saved.wakeTime || (systemWake ? inputTime(systemWake.start) : ''),
      bedTime: saved.bedTime || (systemSleep ? inputTime(systemSleep.start) : ''),
    };
    setTargetDay(selectedDay);
    setCalendarDrafts((previous) => ({ ...previous, [selectedDay]: saved.events.map((event) => ({ ...event })) }));
    setCalendarTimeDrafts((previous) => ({ ...previous, [selectedDay]: timing }));
    setCalendarStage(CALENDAR_CLOCK.test(timing.wakeTime) && CALENDAR_CLOCK.test(timing.bedTime) ? 'plan' : 'setup');
    setEditingSavedCalendar(true);
    setCalendarEditorOpen(true);
    setCalendarEditSaved(false);
    setEventEditorOpen(false);
    setEditingEventId(null);
    setEventError('');
  };

  const updateSavedCalendarTime = (field: keyof CalendarTimes, value: string) => {
    const timing = { ...calendarTimes, [field]: value };
    setCalendarTimeDrafts((previous) => ({ ...previous, [calendarDay]: timing }));
    if (CALENDAR_CLOCK.test(timing.wakeTime) && CALENDAR_CLOCK.test(timing.bedTime)) {
      setCalendarDraft((previous) => withWakeAndSleepEvents(previous, calendarDay, timing));
    }
    setEventError('');
  };

  const continueCalendarSetup = async () => {
    if (!study || busy) return;
    const { wakeTime, bedTime } = calendarTimes;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(calendarDay) ||
      localDateKey(calendarLocalDateTime(calendarDay, '12:00').toISOString()) !== calendarDay ||
      calendarDay > todayDateKey()) {
      setEventError('Choose a valid date that is not in the future.');
      return;
    }
    if (!CALENDAR_CLOCK.test(wakeTime) || !CALENDAR_CLOCK.test(bedTime)) {
      setEventError('Enter both your wake-up time and bedtime.');
      return;
    }
    if (!calendarDates(study)[calendarDay] && availableCalendarDates(study).length >= MAX_CALENDAR_DATES) {
      setEventError(`You can save up to ${MAX_CALENDAR_DATES} calendar dates. Choose a saved date for this reflection.`);
      return;
    }
    setBusy(true);
    setEventError('');
    try {
      const next = await saveCalendarSetup(calendarDay, { wakeTime, bedTime });
      setStudy(next);
      setCalendarDraft((previous) => withWakeAndSleepEvents(previous, calendarDay, calendarTimes));
      setEditingEventId(null);
      setEventEditorOpen(false);
      setCalendarStage('plan');
    } catch (cause) {
      setEventError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCalendar = async () => {
    if (!study || busy) return;
    const { wakeTime, bedTime } = calendarTimes;
    if (!CALENDAR_CLOCK.test(wakeTime) || !CALENDAR_CLOCK.test(bedTime)) {
      setEventError('Enter both your wake time and bed time for this date.');
      return;
    }
    const events = withWakeAndSleepEvents(calendarDraft, calendarDay, calendarTimes)
      .map((event) => ({ ...event, dateKey: calendarDay }));
    if (events.length > MAX_EVENTS_PER_DATE) {
      setEventError(`You can save up to ${MAX_EVENTS_PER_DATE} events for one date.`);
      return;
    }
    if (events.length < 3) {
      setEventError('Add at least one event besides Wake up and Sleep before saving this day.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(calendarDay) || calendarDay > todayDateKey()) {
      setEventError('Choose a valid date that is not in the future.');
      return;
    }
    if (!calendarDates(study)[calendarDay] && availableCalendarDates(study).length >= MAX_CALENDAR_DATES) {
      setEventError(`You can save up to ${MAX_CALENDAR_DATES} calendar dates. Choose a saved date for this reflection.`);
      return;
    }
    setBusy(true);
    setError('');
    setEventError('');
    try {
      let next = await saveCalendarDate(calendarDay, events,
        wakeTime && bedTime ? { wakeTime, bedTime } : undefined);
      if (step.kind === 'session' && step.key === 'reflection_active') {
        next = await saveReflectionActiveDraft({ day: calendarDay, phase: 'during', eventReflections: {} });
      }
      setStudy(next);
      setViewOverride(null);
      setCalendarDrafts((previous) => {
        const drafts = { ...previous };
        delete drafts[calendarDay];
        return drafts;
      });
      setCalendarTimeDrafts((previous) => {
        const drafts = { ...previous };
        delete drafts[calendarDay];
        return drafts;
      });
      trackSafe('calendar_saved', { count: events.filter((event) => !isSystemCalendarEvent(event)).length });
      setCalendarStage('setup');
      setEventEditorOpen(false);
      if (step.kind === 'session' && (step.key === 'reflection_baseline' || step.key === 'reflection_active')) {
        updateSessionDraft(step.key, step.key === 'reflection_baseline' ? { day: calendarDay }
          : { day: calendarDay, phase: 'during', eventReflections: {}, messages: [] });
        setCalendarEditorOpen(false);
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSavedCalendar = async () => {
    if (!study || !editingSavedCalendar || busy || eventEditorOpen ||
      (!editingBaseline && !(authUser?.isAdmin && step.kind === 'calendar'))) return;
    const timing = calendarTimes;
    if (!CALENDAR_CLOCK.test(timing.wakeTime) || !CALENDAR_CLOCK.test(timing.bedTime)) {
      setEventError('Enter both your wake-up time and bedtime.');
      return;
    }
    const events = withWakeAndSleepEvents(calendarDraft, calendarDay, timing)
      .map((event) => ({ ...event, dateKey: calendarDay }));
    if (events.length < 2 || events.length > MAX_EVENTS_PER_DATE) {
      setEventError(`Keep between 2 and ${MAX_EVENTS_PER_DATE} events on this date.`);
      return;
    }
    const clockMinutes = (time: string) => {
      const [hour, minute] = time.split(':').map(Number);
      return hour * 60 + minute;
    };
    const wakeMinute = clockMinutes(timing.wakeTime);
    const bedMinute = clockMinutes(timing.bedTime);
    const lastMinute = bedMinute <= wakeMinute ? bedMinute + 1440 : bedMinute;
    const eventMinute = (iso: string) => dayOffsetFromEvent(calendarDay, iso) * 1440 + clockMinutes(inputTime(iso));
    if (events.some((event) => !isSystemCalendarEvent(event) &&
      (eventMinute(event.start) < wakeMinute - 60 || eventMinute(event.end) > lastMinute + 60))) {
      setEventError('One or more events fall outside the hours shown. Adjust the wake-up or bedtime, or edit those events.');
      return;
    }
    const remainingIds = new Set(events.map((event) => event.id));
    const localActive = asRecord(sessionDrafts.reflection_active);
    if (localActive.day === calendarDay &&
      Object.keys(asRecord(localActive.eventReflections)).some((id) => !remainingIds.has(id))) {
      setEventError('An event rated in your reflection cannot be removed. Keep it or clear its ratings first.');
      return;
    }
    setBusy(true);
    setError('');
    setEventError('');
    try {
      const next = step.kind === 'calendar'
        ? await saveCalendarDate(calendarDay, events, timing)
        : await updateReflectionCalendarDate(calendarDay, events, timing);
      setStudy(next);
      if (step.kind === 'calendar') {
        setCalendarDrafts((previous) => ({ ...previous, [calendarDay]: events }));
        setCalendarTimeDrafts((previous) => ({ ...previous, [calendarDay]: timing }));
        setEventEditorOpen(false);
        setCalendarEditSaved(true);
        return;
      }
      closeSavedCalendarEditor();
      const savedResponse = asRecord(study.sessions.reflection_baseline?.data);
      const draftResponse = asRecord(sessionDrafts.reflection_baseline);
      const savedAnswers = baselineEventDrafts(savedResponse.eventReflections);
      const draftAnswers = baselineEventDrafts(draftResponse.eventReflections);
      const responsesChanged = Array.isArray(savedResponse.eventReflections) &&
        events.some((event) => savedAnswers[event.id]?.skipped !== draftAnswers[event.id]?.skipped ||
          (!savedAnswers[event.id]?.skipped &&
            savedAnswers[event.id]?.reflection.trim() !== draftAnswers[event.id]?.reflection.trim()));
      const legacyTextChanged = typeof savedResponse.reflection === 'string' &&
        typeof draftResponse.legacyReflection === 'string' &&
        draftResponse.legacyReflection.trim() !== savedResponse.reflection;
      const dayChanged = typeof draftResponse.day === 'string' && draftResponse.day !== savedResponse.day;
      if (responsesChanged || legacyTextChanged || dayChanged) {
        setCalendarEditSaved(true);
      } else {
        setBaselineEditSaved(true);
        setViewOverride({ step: { kind: 'session', key: 'reflection_baseline', index: sessionOrder.indexOf('reflection_baseline') },
          review: !authUser?.isAdmin, editing: authUser?.isAdmin, testSessionEdit: authUser?.isAdmin });
      }
      trackSafe('calendar_saved', { count: events.filter((event) => !isSystemCalendarEvent(event)).length });
    } catch (cause) {
      setEventError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const addEvent = () => {
    const title = eventTitle.trim();
    const start = calendarLocalDateTime(calendarDay, eventStart, eventStartDayOffset);
    const end = calendarLocalDateTime(calendarDay, eventEnd, eventEndDayOffset);
    if (!title) { setEventError('Give this event a name.'); return; }
    if (editingEventId?.startsWith(SYSTEM_WAKE_PREFIX) || editingEventId?.startsWith(SYSTEM_SLEEP_PREFIX)) return;
    if (!editingEventId && calendarDraft.length >= MAX_EVENTS_PER_DATE) {
      setEventError(`You can add up to ${MAX_EVENTS_PER_DATE} events for one date.`);
      return;
    }
    if (Number.isNaN(start.valueOf()) || Number.isNaN(end.valueOf()) || end <= start) {
      setEventError('Choose an end time after the start time.'); return;
    }
    const clockMinutes = (value: string) => {
      const [hour, minute] = value.split(':').map(Number);
      return hour * 60 + minute;
    };
    const wakeMinute = clockMinutes(calendarTimes.wakeTime);
    const bedMinute = clockMinutes(calendarTimes.bedTime);
    const lastMinute = bedMinute <= wakeMinute ? bedMinute + 1440 : bedMinute;
    const startMinute = eventStartDayOffset * 1440 + clockMinutes(eventStart);
    const endMinute = eventEndDayOffset * 1440 + clockMinutes(eventEnd);
    if (startMinute < wakeMinute - 60 || endMinute > lastMinute + 60) {
      setEventError('Keep this activity within the hours shown in your day plan.'); return;
    }
    const event: CalendarEvent = {
      id: editingEventId ?? (globalThis.crypto?.randomUUID?.() ?? `event-${Date.now()}-${Math.random()}`),
      title, start: start.toISOString(), end: end.toISOString(), notes: eventNotes.trim(), dateKey: calendarDay,
    };
    setCalendarDraft((previous) => (editingEventId ? previous.map((item) => item.id === editingEventId ? event : item) : [...previous, event]).sort((a, b) => a.start.localeCompare(b.start)));
    setEventTitle(''); setEventNotes(''); setEventError(''); setEditingEventId(null); setEventEditorOpen(false);
  };

  const editEvent = (event: CalendarEvent) => {
    if (isSystemCalendarEvent(event)) return;
    setEditingEventId(event.id);
    setEventEditorOpen(true);
    setEventTitle(event.title);
    setEventStart(inputTime(event.start));
    setEventEnd(inputTime(event.end));
    setEventStartDayOffset(dayOffsetFromEvent(calendarDay, event.start));
    setEventEndDayOffset(dayOffsetFromEvent(calendarDay, event.end));
    setEventNotes(event.notes ?? '');
    setEventError('');
    requestAnimationFrame(() => eventTitleRef.current?.focus());
  };

  const selectEventRange = (start: string, end: string, startDayOffset: number, endDayOffset: number) => {
    if (busy || calendarDraft.length >= MAX_EVENTS_PER_DATE) return;
    if (editingSavedCalendar &&
      asRecord(study?.sessions.reflection_baseline?.data).day === calendarDay &&
      Array.isArray(asRecord(study?.sessions.reflection_baseline?.data).eventReflections)) return;
    setEditingEventId(null);
    setEventEditorOpen(true);
    setEventTitle('');
    setEventNotes('');
    setEventStart(start);
    setEventEnd(end);
    setEventStartDayOffset(startDayOffset);
    setEventEndDayOffset(endDayOffset);
    setEventError('');
    requestAnimationFrame(() => eventTitleRef.current?.focus());
  };

  const handleSurvey = (key: SessionKey, answers: SurveyAnswers) => {
    setSurveyDrafts((previous) => ({ ...previous, [key]: answers }));
    void commit(() => saveSurvey(key, answers), () => trackSafe('survey_submitted', { sessionKey: key }));
  };

  const completeSession = (key: SessionKey, data: unknown) => {
    if (editingBaseline && key === 'reflection_baseline') {
      const next = data as BaselineReflectionData | LegacyBaselineReflectionData;
      const previousDay = asRecord(study?.sessions.reflection_baseline?.data).day;
      void (async () => {
        setError('');
        setBusy(true);
        try {
          const saved = await updateBaselineReflection(next);
          setStudy(saved);
          setSessionDrafts((previous) => {
            const drafts = { ...previous };
            if (authUser?.isAdmin) drafts.reflection_baseline = draftFromSavedTestSession('reflection_baseline', next);
            else delete drafts.reflection_baseline;
            return drafts;
          });
          if (next.day !== previousDay) setSessionDrafts((previous) => ({ ...previous, reflection_active: {} }));
          setBaselineEditSaved(true);
          setViewOverride({ step: { kind: 'session', key: 'reflection_baseline', index: sessionOrder.indexOf('reflection_baseline') },
            review: !authUser?.isAdmin, editing: authUser?.isAdmin, testSessionEdit: authUser?.isAdmin });
        } catch (cause) {
          setError(errorText(cause));
        } finally {
          setBusy(false);
        }
      })();
      return;
    }
    void commit(() => saveSession(key, data), () => {
      if (testSessionEdit || key === 'reflection_active' || key === 'reflection_baseline' || key === 'challenge_active' || key === 'challenge_baseline') setSessionDrafts((previous) => {
        const next = { ...previous };
        if (testSessionEdit) next[key] = draftFromSavedTestSession(key, data);
        else delete next[key];
        return next;
      });
      const outcome = data && typeof data === 'object' && 'outcome' in data ? (data as { outcome: unknown }).outcome : undefined;
      const validOutcome = outcome === 'done' || outcome === 'partly' || outcome === 'not_today' ? outcome : undefined;
      trackSafe('activity_completed', { sessionKey: key, ...(validOutcome ? { outcome: validOutcome } : {}) });
      if (testSessionEdit) {
        setViewOverride({
          step: study?.sessions[key]?.surveySubmittedAt
            ? { kind: 'session', key, index: sessionOrder.indexOf(key) }
            : { kind: 'survey', key, index: sessionOrder.indexOf(key) },
          review: false, testSessionEdit: true,
        });
      }
    });
  };

  const sessionOrder = study?.protocol?.sessionOrder ?? SESSION_ORDER;
  const handleResetTestSession = async (key: SessionKey) => {
    if (authUser?.uid !== 'study-admin-eudia-test' || busy || audioBusy) return;
    setError('');
    setBusy(true);
    try {
      const saved = await resetTestSession(key);
      setStudy(saved);
      setSessionDrafts((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      setSurveyDrafts((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      setComparativeDraft(emptyComparativeDraft());
      resetEpochRef.current += 1;
      setResetNonce(resetEpochRef.current);
      setResetConfirmKey(null);
      setBaselineEditSaved(false);
      setCalendarEditSaved(false);
      setEditingSavedCalendar(false);
      setCalendarEditorOpen(false);
      setViewOverride({ step: { kind: 'session', key, index: sessionOrder.indexOf(key) }, review: false, testSessionEdit: true });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const startEditingBaseline = () => {
    if (!study?.sessions.reflection_baseline?.completedAt || study.sessions.reflection_baseline.skippedAt ||
      (study.comparativeFeedback?.submittedAt && !authUser?.isAdmin)) return;
    setBaselineEditSaved(false);
    setCalendarEditSaved(false);
    setEditingSavedCalendar(false);
    setCalendarEditorOpen(false);
    const saved = asRecord(study.sessions.reflection_baseline.data);
    setSessionDrafts((previous) => ({ ...previous, reflection_baseline: {
      day: typeof saved.day === 'string' ? saved.day : selectedReflectionDate(study, 'reflection_baseline', {}),
      eventReflections: baselineEventDrafts(saved.eventReflections),
      ...(typeof saved.reflection === 'string' ? { legacyReflection: saved.reflection } : {}),
    } }));
    setViewOverride({ step: { kind: 'session', key: 'reflection_baseline', index: sessionOrder.indexOf('reflection_baseline') }, review: false, editing: true });
  };
  const navigateToStep = (target: MainStep) => {
    if (!study) return;
    setBaselineEditSaved(false);
    const review = isSavedReview(study, target);
    if (target.kind === 'details' && !review) {
      setDemographics(study.participant?.demographics ?? { birthDate: '', gender: '', country: '', education: '' });
    }
    if (target.kind === 'onboarding' && !review) {
      if (study.onboarding && !onboarding.essay.trim()) {
        setOnboarding({
          essay: study.onboarding.bestPossibleSelf.writeup,
          domains: study.onboarding.bestPossibleSelf.domains,
          imageryEndsAt: null,
          currentSelf: study.onboarding.currentSelf
            ? { essay: study.onboarding.currentSelf.writeup, domains: study.onboarding.currentSelf.domains }
            : emptyCurrentSelf(),
          quadrantGap: draftGapFromSaved(study.onboarding.quadrantGap),
        });
      }
      setOnboardingStage(study.onboardingDraft?.stage ??
        (study.onboarding?.quadrantGap?.actions?.userInput?.length ? 'quadrant_gap' : 'quadrant_actions'));
    }
    setViewOverride({ step: target, review });
  };
  const openAdminStep = (target: MainStep, preview: AdminPathView = {}) => {
    if (!authUser?.isAdmin || !study || busy || audioBusy) return;
    setError('');
    setBaselineEditSaved(false);
    setCalendarEditSaved(false);
    setEditingSavedCalendar(false);
    setCalendarEditorOpen(false);
    if (target.kind === 'session') {
      const saved = study.sessions[target.key];
      if (saved?.completedAt) setSessionDrafts((previous) => ({
        ...previous,
        [target.key]: draftFromSavedTestSession(target.key, saved.data),
      }));
      setViewOverride({ step: target, review: false, testSessionEdit: true,
        editing: target.key === 'reflection_baseline' && !!saved?.completedAt && !saved.skippedAt });
      return;
    }
    if (target.kind === 'survey') {
      const saved = study.surveys?.postIntervention?.[target.key]?.answers ?? study.sessions[target.key]?.survey;
      if (saved) setSurveyDrafts((previous) => ({ ...previous, [target.key]: saved }));
    }
    if (target.kind === 'comparative') {
      const saved = study.comparativeFeedback ?? study.surveys?.comparative?.answers;
      if (saved) setComparativeDraft({
        preferredExercise: saved.preferredExercise ?? '',
        preferredConditionByExercise: {
          reflection: saved.preferredConditionByExercise?.reflection ?? '',
          philosophy: saved.preferredConditionByExercise?.philosophy ?? '',
          challenge: saved.preferredConditionByExercise?.challenge ?? '',
        },
        comment: saved.comment ?? '',
      });
    }
    if (target.kind === 'onboarding') {
      const saved = study.onboarding;
      if (saved) setOnboarding((previous) => ({
        ...previous,
        essay: saved.bestPossibleSelf.writeup,
        domains: saved.bestPossibleSelf.domains,
        currentSelf: {
          essay: saved.currentSelf?.writeup ?? '',
          domains: saved.currentSelf?.domains ?? emptyDomains(),
        },
        quadrantGap: draftGapFromSaved(saved.quadrantGap),
      }));
      setOnboardingStage(preview.onboardingStage ?? 'essay');
    }
    if (target.kind === 'details') {
      setDemographics(study.participant?.demographics ?? { birthDate: '', gender: '', country: '', education: '' });
    }
    if (target.kind === 'calendar') {
      const dates = calendarDates(study);
      const selectedDay = dates[targetDay] ? targetDay : availableCalendarDates(study)[0];
      const saved = selectedDay ? dates[selectedDay] : undefined;
      if (selectedDay) setTargetDay(selectedDay);
      if (saved) {
        const wake = saved.events.find((event) => event.id.startsWith(SYSTEM_WAKE_PREFIX));
        const sleep = saved.events.find((event) => event.id.startsWith(SYSTEM_SLEEP_PREFIX));
        const times = {
          wakeTime: saved.wakeTime || (wake ? inputTime(wake.start) : ''),
          bedTime: saved.bedTime || (sleep ? inputTime(sleep.start) : ''),
        };
        setCalendarDrafts((previous) => ({ ...previous, [selectedDay]: saved.events.map((event) => ({ ...event })) }));
        setCalendarTimeDrafts((previous) => ({ ...previous, [selectedDay]: times }));
        setEditingSavedCalendar(true);
        setCalendarStage(CALENDAR_CLOCK.test(times.wakeTime) && CALENDAR_CLOCK.test(times.bedTime) ? 'plan' : 'setup');
      } else {
        setEditingSavedCalendar(false);
        setCalendarStage(preview.calendarStage ?? 'setup');
      }
    }
    setViewOverride({ step: target, review: false, testSessionEdit: true });
  };
  const goBack = () => {
    if (busy || audioBusy || !study) return;
    if (editingBaseline) {
      if (editingSavedCalendar) closeSavedCalendarEditor();
      setCalendarEditSaved(false);
      setBaselineEditSaved(false);
      setViewOverride(authUser?.isAdmin ? null : { step, review: true });
      return;
    }
    if (step.kind === 'onboarding' && isReview) {
      if (!authUser?.isAdmin) navigateToStep({ kind: 'details' });
      return;
    }
    if (step.kind === 'details' && viewOverride) {
      if (authUser?.isAdmin) openAdminStep({ kind: 'onboarding' }, { onboardingStage: 'essay' });
      else { navigateToStep({ kind: 'onboarding' }); setOnboardingStage('intro'); }
      return;
    }
    const previous = previousStep(step, sessionOrder);
    if (previous) authUser?.isAdmin ? openAdminStep(previous) : navigateToStep(previous);
  };

  const currentGroup = step.kind === 'session' || step.kind === 'survey' ? Math.floor(step.index / 2) : -1;
  const exerciseOrder = study?.protocol?.exerciseOrder ?? (['reflection', 'philosophy', 'challenge'] as ExerciseKind[]);
  const completedSessions = study ? sessionOrder.filter((key) => sessionCompleteForProgress(key, study.sessions[key])).length : 0;
  const progress = progressStep.kind === 'complete' ? 100 : progressStep.kind === 'comparative' ? 96 : progressStep.kind === 'details' ? 1 : progressStep.kind === 'onboarding' ? 4 : progressStep.kind === 'calendar' ? 15 : 20 + (completedSessions / 6) * 75;
  const progressTitle = testSessionEdit ? 'Editing admin responses' : isReview ? 'Reviewing saved responses' : step.kind === 'details' ? 'Participant details' : step.kind === 'onboarding' ? 'Getting to know you' : step.kind === 'calendar' ? 'Calendar date' : step.kind === 'comparative' ? 'Final comparison' : step.kind === 'complete' ? 'All complete' : `Exercise ${sessionVersion(step.key, sessionOrder).exerciseNumber} · Version ${sessionVersion(step.key, sessionOrder).versionNumber} of 2`;
  const launchError = authUser?.isAdmin ? '' : launch && 'error' in launch && typeof launch.error === 'string' ? launch.error : '';
  const storedLaunch = study?.launchContext;
  const paidRun = storedLaunch?.source === 'prolific' && /^[a-f0-9]{24}$/i.test(storedLaunch.prolificPid ?? '');
  const prolificParticipant = paidRun && !launchError;
  const completionUrl = safeProlificCompletionUrl(import.meta.env.VITE_PROLIFIC_COMPLETION_URL);
  const adminAvailable = storedLaunch?.source !== 'prolific';
  const adminCanSkip = adminAvailable && authUser?.isAdmin === true && !viewOverride && step.kind !== 'complete';

  useEffect(() => {
    if (!adminOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!adminMenuRef.current?.contains(event.target as Node)) setAdminOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setAdminOpen(false);
      adminButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [adminOpen]);

  const handleAdminSignOut = async () => {
    if (adminAuthBusy || busy) return;
    setAdminAuthBusy(true);
    setAdminError('');
    try {
      await signOutStudy();
      setAuthUser(null);
      setStudy(null);
      setAdminOpen(false);
      await reload();
    } catch (cause) {
      setAdminError(errorText(cause));
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handleAdminSkip = async () => {
    if (!adminCanSkip || !study || busy || audioBusy || adminSkipInFlight.current ||
      step.kind === 'details') return;
    adminSkipInFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const stripSynthetic = (value: string | undefined, synthetic: string) => {
        const text = value?.trim() ?? '';
        return text === synthetic || text.startsWith('Preview admin skip:') ? '' : text;
      };
      const firstReal = (synthetic: string, ...values: Array<string | undefined>) =>
        values.map((value) => stripSynthetic(value, synthetic)).find(Boolean) ?? '';
      const skipOnboarding = step.kind === 'onboarding' ? (() => {
        const draftBps = study.onboardingDraft?.bestPossibleSelf;
        const profileBps = study.onboarding?.bestPossibleSelf;
        const draftCurrent = study.onboardingDraft?.currentSelf;
        const profileCurrent = study.onboarding?.currentSelf;
        const draftGap = study.onboardingDraft?.quadrantGap;
        const profileGap = study.onboarding?.quadrantGap;
        const current = onboarding.currentSelf ?? emptyCurrentSelf();
        const gap = onboarding.quadrantGap ?? emptyQuadrantGap();
        const localGap = canonicalGapFromDraft(gap);
        const alignment = Object.fromEntries(DOMAINS.flatMap((domain) => {
          const local = localGap.alignment[domain];
          const saved = draftGap?.alignment?.[domain] ?? profileGap?.alignment?.[domain];
          const localRating = local.gapRating.userInput;
          const savedRating = saved?.gapRating.userInput;
          const rating = localRating >= 1 && localRating <= 5 ? localRating : savedRating;
          const localText = local.gapExisting.userInput;
          const text = localText.trim() ? localText : saved?.gapExisting.userInput;
          const modelRating = local.gapRating.modelPredict ?? saved?.gapRating.modelPredict;
          const modelGap = local.gapExisting.modelPredict ?? saved?.gapExisting.modelPredict;
          if (rating === undefined && !text?.trim() && modelRating === undefined && !modelGap?.trim()) return [];
          return [[domain, {
            gapRating: {
              ...(rating !== undefined ? { userInput: rating } : {}),
              ...(modelRating !== undefined ? { modelPredict: modelRating } : {}),
            },
            gapExisting: {
              ...(text !== undefined ? { userInput: text } : {}),
              ...(modelGap !== undefined ? { modelPredict: modelGap } : {}),
            },
          }]];
        }));
        return {
          bestPossibleSelf: {
            writeup: firstReal('Preview admin skip: synthetic Best Possible Self response for interface testing.',
              onboarding.essay, draftBps?.writeup, profileBps?.writeup),
            domains: Object.fromEntries(DOMAINS.map((domain) => [domain,
              firstReal(`Synthetic preview summary for ${domain}.`, onboarding.domains[domain],
                draftBps?.domains?.[domain], profileBps?.domains?.[domain]),
            ])) as DomainSummaries,
          },
          currentSelf: {
            writeup: firstReal('Synthetic current self response for preview testing.',
              current.essay, draftCurrent?.writeup, profileCurrent?.writeup),
            domains: Object.fromEntries(DOMAINS.map((domain) => [domain,
              firstReal(`Synthetic current situation for ${domain}.`, current.domains[domain],
                draftCurrent?.domains?.[domain], profileCurrent?.domains?.[domain]),
            ])) as DomainSummaries,
          },
          quadrantGap: {
            alignment,
            importanceOrder: gap.importanceOrder ?? draftGap?.importanceOrder ?? profileGap?.importanceOrder,
            actions: gap.actions?.userInput?.some((item) => item.text.trim())
              ? gap.actions : draftGap?.actions ?? profileGap?.actions,
          },
        };
      })() : undefined;
      const next = await adminSkipStep({
        step: step.kind,
        ...(('key' in step) ? { key: step.key } : {}),
        ...(skipOnboarding ? { onboarding: skipOnboarding } : {}),
      });
      setStudy(next);
      if (step.kind === 'calendar') {
        setCalendarStage('setup');
        setEventEditorOpen(false);
      }
      trackSafe('admin_skip', {
        screen: step.kind,
        ...(('key' in step) ? { sessionKey: step.key } : {}),
      });
      setViewOverride(null);
      setAdminOpen(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
      adminSkipInFlight.current = false;
    }
  };

  const handleCompletionClick = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!completionUrl || redirecting) { event.preventDefault(); return; }
    event.preventDefault();
    setRedirecting(true);
    await Promise.race([
      trackEvent('completion_redirect').catch(() => {}),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
    ]);
    window.location.assign(completionUrl);
  };

  if (loading) {
    return <div className="app-shell loading-wrap"><div className="card loading-card"><div className="spinner" aria-label="Loading" /><strong>Opening your Eudia study…</strong></div></div>;
  }
  if (loadError) {
    return <div className="app-shell loading-wrap"><div className="card loading-card"><h2>We couldn’t open your study.</h2><p className="body-copy">{loadError}</p>{adminError && <p className="field-error" role="alert">{adminError}</p>}<button className="btn" onClick={() => void reload()}>Try again</button>{authUser && <button className="btn ghost" disabled={adminAuthBusy} onClick={() => void handleAdminSignOut()}>{adminAuthBusy ? 'Signing out…' : 'Sign out'}</button>}</div></div>;
  }
  if (!authUser) {
    return <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#main" aria-label="Eudia study home"><span className="brand-mark"><img src={avatarUrl} alt="" /></span><span>eudia</span></a>
        <div className="topbar-participant">
          <button type="button" className="admin-trigger" aria-pressed={authMode === 'participant'} onClick={() => {
            setAuthMode('participant');
            window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.auth-gate-form input')?.focus());
          }}>Log in</button>
          <button type="button" className="admin-trigger" aria-pressed={authMode === 'admin'} onClick={() => {
            setAuthMode('admin');
            window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.auth-gate-form input')?.focus());
          }}>Admin</button>
        </div>
      </header>
      <main id="main"><AuthGate mode={authMode} onModeChange={setAuthMode} onAuthenticated={async () => { await reload(); }} /></main>
    </div>;
  }
  if (!study) {
    return <div className="app-shell loading-wrap"><div className="card loading-card"><h2>We couldn’t open your study.</h2><button className="btn" onClick={() => void reload()}>Try again</button></div></div>;
  }

  const pathButton = (label: string, description: string, target: MainStep,
    preview: AdminPathView = {}) => {
    const active = step.kind === target.kind &&
      (!('key' in target) || ('key' in step && step.key === target.key)) &&
      (target.kind !== 'onboarding' || visibleOnboardingStage === preview.onboardingStage) &&
      (target.kind !== 'calendar' || visibleCalendarStage === preview.calendarStage);
    return <button type="button" key={description} className={`path-chip${active ? ' active' : ''}`}
      aria-label={description} aria-current={active ? 'step' : undefined}
      disabled={busy || audioBusy} onClick={() => openAdminStep(target, preview)}>{label}</button>;
  };
  const renderAdminPath = () => <ul className="side-list admin-path-list">
    <li className={step.kind === 'details' || step.kind === 'onboarding' || step.kind === 'calendar' ? 'current' : 'done'}>
      <span className="side-dot">{availableCalendarDates(study).length || study.calendarSkippedAt ? '✓' : '1'}</span>
      <span className="side-item-copy"><strong>Onboarding</strong><span className="path-chips">
        {ADMIN_ONBOARDING_STAGES.map(({ stage, label }) =>
          pathButton(label, `Onboarding: ${label}`, { kind: 'onboarding' }, { onboardingStage: stage }))}
        {pathButton('Calendar', 'Onboarding: Calendar', { kind: 'calendar' }, { calendarStage: 'plan' })}
      </span></span>
    </li>
    {exerciseOrder.map((exercise, index) => {
      const keys = sessionsForExercise(exercise, sessionOrder);
      const done = !!study.sessions[keys[keys.length - 1]]?.surveySubmittedAt;
      return <li key={exercise} className={done ? 'done' : currentGroup === index ? 'current' : ''}>
        <span className="side-dot">{done ? '✓' : index + 2}</span>
        <span className="side-item-copy"><strong>Eudaimonic Exercise {index + 1}</strong><span className="path-chips">
          {keys.map((key, versionIndex) => {
            const session = { kind: 'session', key, index: sessionOrder.indexOf(key) } as const;
            return pathButton(`V${versionIndex + 1}`, `Exercise ${index + 1} version ${versionIndex + 1}: ${SESSION_LABELS[key]}`, session);
          })}
        </span></span>
      </li>;
    })}
    <li className={step.kind === 'complete' ? 'done' : step.kind === 'comparative' ? 'current' : ''}>
      <span className="side-dot">{step.kind === 'complete' ? '✓' : '5'}</span>
      <span className="side-item-copy"><strong>Comparative feedback</strong><span className="path-chips">
        {pathButton('Compare versions', 'Comparative feedback', { kind: 'comparative' })}
      </span></span>
    </li>
  </ul>;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#main" aria-label="Eudia study home"><span className="brand-mark"><img src={avatarUrl} alt="" /></span><span>eudia</span></a>
        <div className="topbar-participant">
          <div className="admin-menu" ref={adminMenuRef}>
            <button ref={adminButtonRef} type="button" className="admin-trigger" aria-expanded={adminOpen} aria-controls="account-controls" onClick={() => setAdminOpen((open) => !open)}>{authUser.isAdmin ? authUser.displayName || 'Admin' : 'Account'}</button>
            <div id="account-controls" className="admin-popover" role="region" aria-label="Account controls" hidden={!adminOpen}>
              <strong>{authUser.isAdmin ? authUser.displayName || 'Admin account' : 'Study account'}</strong>
              {authUser.isAdmin && <button type="button" className="admin-skip-button" disabled={busy || audioBusy || adminAuthBusy} onClick={() => { setAdminOpen(false); openAdminStep({ kind: 'details' }); }}>Edit participant details</button>}
              {adminCanSkip && <><p>Skip this phase and leave unanswered fields empty.</p><button type="button" className="admin-skip-button" disabled={busy || audioBusy || adminAuthBusy} onClick={() => void handleAdminSkip()}>{busy ? 'Skipping…' : 'Skip this phase'}</button></>}
              <button type="button" className="admin-signout-button" disabled={busy || adminAuthBusy} onClick={() => void handleAdminSignOut()}>{adminAuthBusy ? 'Signing out…' : 'Sign out'}</button>
              {adminError && <span className="admin-auth-error" role="alert">{adminError}</span>}
            </div>
          </div>
        </div>
      </header>
      <div className="page-wrap">
        {launchError && <div className="inline-error launch-warning" role="alert">{launchError}. Reopen the study from Prolific or contact the study team. Completion return is unavailable from this link.</div>}
        <div className="progress-panel" aria-label="Study progress">
          <div className="progress-copy"><span className="progress-kicker">Your journey</span><strong>{progressTitle}</strong></div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
          <span className="progress-count">{completedSessions} / 6 done</span>
        </div>
        {authUser.isAdmin && <details className="card side-card admin-mobile-path"><summary>Jump to a screen</summary>{renderAdminPath()}</details>}
        <div className="content-layout">
          <main id="main" className="content-main" tabIndex={-1}>
            <div className="card main-card">
              {error && <div className="inline-error" role="alert">{error}</div>}
              {testSessionEdit && step.kind === 'session' && (step.key === 'reflection_baseline' || step.key === 'reflection_active') && !availableCalendarDates(study).length &&
                <div className="panel tint"><p className="body-copy">Save a calendar date before completing this reflection.</p><button type="button" className="btn secondary small" onClick={() => openAdminStep({ kind: 'calendar' }, { calendarStage: 'setup' })}>Open calendar</button></div>}
              {testSessionEdit && step.kind === 'survey' && !study.sessions[step.key]?.completedAt &&
                <div className="panel tint"><p className="body-copy">Save this version’s activity before submitting its survey.</p><button type="button" className="btn secondary small" onClick={() => openAdminStep({ kind: 'session', key: step.key, index: step.index })}>Open Version {sessionVersion(step.key, sessionOrder).versionNumber}</button></div>}
              {authUser.uid === 'study-admin-eudia-test' && (step.kind === 'session' || step.kind === 'survey') && <div className="test-reset-control">
                {resetConfirmKey === step.key ? <div className="test-reset-confirm" role="group" aria-label={`Reset ${sessionVersionLabel(step.key, sessionOrder)}`}>
                  <p>Reset {sessionVersionLabel(step.key, sessionOrder)}? This clears its activity, version survey, and any final comparison. Your onboarding, calendar, and the other five versions stay saved.</p>
                  <div className="test-reset-actions">
                    <button type="button" className="btn secondary small" disabled={busy} onClick={() => setResetConfirmKey(null)}>Cancel</button>
                    <button type="button" className="btn small test-reset-danger" disabled={busy} onClick={() => void handleResetTestSession(step.key)}>{busy ? 'Resetting…' : 'Reset this version'}</button>
                  </div>
                </div> : <>
                  {step.kind === 'session' && step.key === 'reflection_baseline' && !isReview && <div className="reflection-calendar-toolbar">{renderReflectionDateSelector()}{renderReflectionAddDateButton(true)}</div>}
                  <button type="button" className="btn secondary small test-reset-trigger" disabled={busy || audioBusy} onClick={() => setResetConfirmKey(step.key)}>Reset Version {sessionVersion(step.key, sessionOrder).versionNumber}</button>
                </>}
              </div>}
              {isReview && <SavedStepReview step={step} state={study} onEditBaseline={study.comparativeFeedback?.submittedAt || study.sessions.reflection_baseline?.skippedAt ? undefined : startEditingBaseline} baselineEditSaved={baselineEditSaved} />}
              <fieldset className="admin-preview-fields">
              {!isReview && step.kind === 'details' && renderDetails()}
              {!isReview && step.kind === 'onboarding' && renderOnboarding()}
              {!isReview && step.kind === 'calendar' && renderCalendar(false, authUser.isAdmin && editingSavedCalendar)}
              {!isReview && step.kind === 'session' && (<>
                <p className="eyebrow">{sessionVersionLabel(step.key, sessionOrder)}</p>
                {authUser.isAdmin && study.sessions[step.key]?.completedAt && <button type="button" className="btn ghost small version-review-button" onClick={() => openAdminStep({ kind: 'survey', key: step.key, index: step.index })}>{study.sessions[step.key]?.surveySubmittedAt ? 'Edit this version’s survey' : 'Open this version’s survey'}</button>}
                {step.key === 'reflection_active' && study.sessions.reflection_baseline?.completedAt && <button type="button" className="btn ghost small version-review-button" onClick={() => authUser.isAdmin ? openAdminStep({ kind: 'session', key: 'reflection_baseline', index: sessionOrder.indexOf('reflection_baseline') }) : navigateToStep({ kind: 'session', key: 'reflection_baseline', index: sessionOrder.indexOf('reflection_baseline') })}>Review or edit Version {sessionVersion('reflection_baseline', sessionOrder).versionNumber}</button>}
                <SessionContent key={`${step.key}:${testSessionEdit ? 'admin-edit' : 'live'}:${resetNonce}`} sessionKey={step.key} state={study} draft={sessionDrafts[step.key] ?? {}} update={(patch) => { if (resetEpochRef.current === resetNonce) updateSessionDraft(step.key, patch); }} busy={busy} preview={false} editingBaseline={editingBaseline} editingCalendar={editingSavedCalendar && calendarEditorOpen} reflectionRecovery={step.key === 'reflection_active' ? renderActiveCalendarRecovery() : undefined} calendarControls={step.key === 'reflection_baseline' ? renderReflectionCalendarPicker() : undefined} onConfirmReflection={async (checkpoint) => { setBusy(true); try { setStudy(await saveReflectionActiveDraft(checkpoint)); } finally { setBusy(false); } }} onComplete={(data) => completeSession(step.key, data)} />
              </>)}
              {!isReview && step.kind === 'survey' && <SurveyScreen key={`${step.key}:live`} sessionKey={step.key} sessionOrder={sessionOrder} initial={surveyDrafts[step.key] ?? {}} busy={busy} onChange={(answers) => setSurveyDrafts((previous) => ({ ...previous, [step.key]: answers }))} onSubmit={(answers) => handleSurvey(step.key, answers)} />}
              {!isReview && step.kind === 'comparative' && <ComparativeFeedbackScreen order={exerciseOrder} sessionOrder={sessionOrder} draft={comparativeDraft} busy={busy} onChange={setComparativeDraft} onSubmit={(data) => void commit(() => saveComparativeFeedback(data), () => trackSafe('comparative_feedback_submitted'))} />}
              {!isReview && step.kind === 'complete' && <><div className="complete-mark"><IconCheck /></div><p className="eyebrow">Journey complete</p><h1>Thank you for exploring with Eudia.</h1><p className="lead">You completed all six experiences and the study feedback. Your responses have been saved.</p>{launchError ? <div className="panel tint"><p className="body-copy">Completion return is blocked because this link is invalid. Reopen the study from Prolific or contact the study team.</p></div> : prolificParticipant ? completionUrl ? <a className="btn completion-link" href={completionUrl} onClick={(event) => void handleCompletionClick(event)} aria-disabled={redirecting}>{redirecting ? 'Returning to Prolific…' : 'Return to Prolific'}</a> : <div className="panel tint"><p className="body-copy">Prolific completion link is not configured yet. Keep this page open and contact the study team for completion instructions.</p></div> : <div className="panel tint"><p className="body-copy">Preview complete. This run is not linked to a Prolific submission.</p></div>}</>}
              </fieldset>
              {!testSessionEdit && (isReview || step.kind === 'session' || step.kind === 'survey' || step.kind === 'comparative' || step.kind === 'complete') && <div className="actions back-actions">
                {step.kind !== 'details' && !(isReview && step.kind === 'onboarding' && authUser?.isAdmin) && <button type="button" className="btn ghost" disabled={busy || audioBusy} onClick={goBack}>{editingBaseline ? 'Cancel editing' : 'Back'}</button>}
                {(isReview || editingBaseline) && <button type="button" className="btn secondary" onClick={() => { if (editingSavedCalendar) closeSavedCalendarEditor(); setCalendarEditSaved(false); setBaselineEditSaved(false); setViewOverride(null); }}>Return to current step</button>}
              </div>}
            </div>
          </main>
          <aside className="content-side" aria-label="Study overview">
            <div className="card side-card"><p className="side-title">Your path</p>{authUser.isAdmin ? renderAdminPath() : <ul className="side-list">
              <li className={step.kind === 'details' || step.kind === 'onboarding' || step.kind === 'calendar' ? 'current' : 'done'}><span className="side-dot">{availableCalendarDates(study).length || study.calendarSkippedAt ? '✓' : '1'}</span><span className="side-item-copy"><strong>Onboarding</strong></span></li>
              {exerciseOrder.map((exercise, index) => {
                const done = !!study.sessions[sessionOrder[index * 2 + 1]]?.surveySubmittedAt;
                return <li key={exercise} className={done ? 'done' : currentGroup === index ? 'current' : ''}><span className="side-dot">{done ? '✓' : index + 2}</span><span className="side-item-copy"><strong>Eudaimonic Exercise {index + 1}</strong></span></li>;
              })}
              <li className={step.kind === 'complete' ? 'done' : step.kind === 'comparative' ? 'current' : ''}><span className="side-dot">{step.kind === 'complete' ? '✓' : '5'}</span><span className="side-item-copy"><strong>Comparative feedback</strong></span></li>
            </ul>}</div>
            <div className="card side-card eudia-side"><img src={avatarUrl} alt="" /><p>Take your time. Log in again to continue your saved progress.</p></div>
          </aside>
        </div>
      </div>
    </div>
  );

  function renderDetails() {
    const oldestBirthDate = dateYearsAgo(120);
    const latestBirthDate = dateYearsAgo(18);
    const validBirthDate = /^\d{4}-\d{2}-\d{2}$/.test(demographics.birthDate) && demographics.birthDate >= oldestBirthDate && demographics.birthDate <= latestBirthDate;
    const complete = validBirthDate && !!demographics.gender && !!demographics.country && !!demographics.education;
    const submit = (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!complete) return;
      void commit(() => saveDemographics(demographics));
    };
    return <form className="participant-details" onSubmit={submit}>
      <p className="eyebrow">Before we begin</p>
      <h1>A few details about you</h1>
      <p className="lead">These brief questions help us describe who took part in the study. You can choose “Prefer not to say.”</p>
      <label className="field"><span className="field-label">Birth date</span><input className="text-input" type="date" value={demographics.birthDate} min={oldestBirthDate} max={latestBirthDate} autoComplete="bday" onChange={(event) => setDemographics((previous) => ({ ...previous, birthDate: event.target.value }))} required /></label>
      <label className="field"><span className="field-label">Gender</span><select className="select-input" value={demographics.gender} onChange={(event) => setDemographics((previous) => ({ ...previous, gender: event.target.value }))} required>
        <option value="">Select an option</option><option value="woman">Woman</option><option value="man">Man</option><option value="nonbinary">Nonbinary</option><option value="another_identity">Another identity</option><option value="prefer_not_to_say">Prefer not to say</option>
      </select></label>
      <label className="field"><span className="field-label">Country</span><select className="select-input" value={demographics.country} onChange={(event) => setDemographics((previous) => ({ ...previous, country: event.target.value }))} required>
        <option value="">Select a country</option><option value="prefer_not_to_say">Prefer not to say</option>
        {COUNTRY_OPTIONS.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
      </select></label>
      <label className="field"><span className="field-label">Highest level of education</span><select className="select-input" value={demographics.education} onChange={(event) => setDemographics((previous) => ({ ...previous, education: event.target.value }))} required>
        <option value="">Select an option</option><option value="high_school_or_less">High school or less</option><option value="some_college">Some college</option><option value="bachelors">Bachelor’s degree</option><option value="masters">Master’s degree</option><option value="doctorate">Doctorate</option><option value="other">Other</option><option value="prefer_not_to_say">Prefer not to say</option>
      </select></label>
      <div className="actions"><button className="btn" type="submit" disabled={!complete || busy}>{busy ? 'Saving…' : 'Continue to onboarding'}</button>{(viewOverride || authUser?.uid !== 'demo') && <button className="btn ghost" type="button" disabled={busy} onClick={viewOverride ? goBack : () => void handleAdminSignOut()}>Back</button>}</div>
    </form>;
  }

  function renderOnboarding() {
    const screenOnboarding = onboarding;
    const remaining = screenOnboarding.imageryEndsAt ? Math.max(0, Math.min(60, Math.ceil((screenOnboarding.imageryEndsAt - now) / 1000))) : 60;
    switch (visibleOnboardingStage) {
      case 'intro': return <>
        <p className="eyebrow">Welcome to Eudia</p>
        <h1>Imagine the life you want to grow into.</h1>
        <p className="lead">We’ll imagine your best possible self, explore where you are today, then recall a day you choose before trying a few short experiences.</p>
        <div className="hero-illustration"><img src={avatarUrl} alt="Eudia, your reflection companion" /></div>
        <EudiaMessage><p>Hii, I’m Eudia. Let’s start with the person you hope to become. There are no perfect answers here.</p></EudiaMessage>
        <div className="actions"><button className="btn" disabled={busy} onClick={() => void advanceOnboarding('imagery')}>{busy ? 'Saving…' : 'Begin'}</button>{!authUser?.isAdmin && study?.participant?.demographics && <button className="btn ghost" type="button" disabled={busy} onClick={() => navigateToStep({ kind: 'details' })}>Back</button>}</div>
      </>;
      case 'imagery': return <>
        <p className="eyebrow">Best possible self · imagine</p>
        <h2>Give your future self a moment.</h2>
        <p className="lead">Picture a life that has gone as well as it reasonably could. Think about work and learning, enjoyment, relationships, growth, and well-being.</p>
        <div className="timer-card">
          <div className="timer-ring" style={{ '--timer-progress': `${((60 - remaining) / 60) * 100}%` } as React.CSSProperties}><div className="timer-ring-inner">{minutesAndSeconds(remaining)}</div></div>
          <div className="timer-copy"><strong>{screenOnboarding.imageryEndsAt ? remaining ? 'Imagine the details' : 'Ready when you are' : 'One quiet minute'}</strong><p>What are you doing? Who is around you? What feels meaningful?</p></div>
        </div>
        <div className="actions">
          {!screenOnboarding.imageryEndsAt ? <button className="btn" disabled={busy} onClick={() => { const started = Date.now(); setNow(started); setOnboarding((previous) => ({ ...previous, imageryEndsAt: started + 60000 })); }}>Start one-minute reflection</button> : <button className="btn" disabled={remaining > 0 || busy} onClick={() => void advanceOnboarding('essay')}>{busy ? 'Saving…' : 'Write about your future self'}</button>}
          <button className="btn ghost" disabled={busy} onClick={() => setOnboardingStage('intro')}>Back</button>
        </div>
      </>;
      case 'essay': return <>
        <p className="eyebrow">Best possible self · write</p>
        <h2>Put that future into your own words.</h2>
        <p className="lead">Imagine life a few years from now. Describe what matters in your work, leisure, relationships, and growth.</p>
        <label className="field"><span className="field-label">Your best possible self</span><span className="field-hint">Write as much as you need. Details help Eudia understand your direction.</span><textarea className="textarea lined" value={screenOnboarding.essay} onChange={(event) => setOnboarding((previous) => invalidateActionDraft({ ...previous, essay: event.target.value }))} placeholder="In the life I’m building, I…" /></label>
        <BpsAudioRecorder onBusyChange={setAudioBusy} onTranscript={(text) => setOnboarding((previous) => invalidateActionDraft({ ...previous, essay: previous.essay.trim() ? `${previous.essay.trimEnd()}\n\n${text}` : text }))} />
        <div className="actions"><button className="btn" disabled={!screenOnboarding.essay.trim() || busy || audioBusy} onClick={() => void handleCategorize()}>{busy ? 'Saving and organizing…' : 'Save and continue'}</button><button className="btn ghost" disabled={audioBusy} onClick={() => setOnboardingStage('imagery')}>Back</button></div>
      </>;
      case 'domains': return <>
        <p className="eyebrow">Best possible self · review</p>
        <h2>Shape your future across four areas.</h2>
        <p className="lead">Eudia grouped your writing. Edit each area until it sounds like you. Add anything that belongs.</p>
        <div className="domain-grid">{DOMAINS.map((domain, index) => <div className="domain-card" key={domain}><span className="domain-number">{index + 1}</span><label className="field"><span className="field-label">{domain}</span><textarea className="textarea" value={screenOnboarding.domains[domain]} onChange={(event) => setOnboarding((previous) => invalidateActionDraft({ ...previous, domains: { ...previous.domains, [domain]: event.target.value } }))} placeholder={`What does your best possible self look like in ${domain.toLowerCase()}?`} /></label></div>)}</div>
        <div className="actions"><button className="btn" disabled={busy || DOMAINS.some((domain) => !screenOnboarding.domains[domain].trim())} onClick={() => void handleContinueFromBpsDomains()}>{busy ? 'Saving…' : 'Save and continue to your current self'}</button><button className="btn ghost" disabled={busy} onClick={() => setOnboardingStage('essay')}>Back</button></div>
      </>;
      case 'current_self': return <CurrentSelfWriteScreen value={screenOnboarding.currentSelf ?? emptyCurrentSelf()} onChange={(value) => setOnboarding((previous) => invalidateActionDraft({ ...previous, currentSelf: value }))} busy={busy} onBack={() => setOnboardingStage('domains')} onNext={() => void handleCategorizeCurrentSelf()} />;
      case 'current_self_domains': return <CurrentSelfDomainsScreen value={screenOnboarding.currentSelf ?? emptyCurrentSelf()} onChange={(value) => setOnboarding((previous) => invalidateActionDraft({ ...previous, currentSelf: value }))} busy={busy} onBack={() => setOnboardingStage('current_self')} onNext={() => void handleContinueFromCurrentSelfDomains()} />;
      case 'quadrant_gap': return <QuadrantGapScreen value={screenOnboarding.quadrantGap ?? emptyQuadrantGap()} onChange={(value) => setOnboarding((previous) => ({ ...previous, quadrantGap: value }))} busy={busy} suggesting={gapSuggesting} suggestionError={gapSuggestionError} onRefreshSuggestions={refreshGapSuggestions} onBack={() => setOnboardingStage('current_self_domains')} onNext={handleContinueToActions} />;
      case 'quadrant_actions': return <OnboardingActionsScreen value={screenOnboarding.quadrantGap?.actions ?? { modelPredict: [], userInput: [] }} onChange={(actions) => setOnboarding((previous) => ({ ...previous, quadrantGap: { ...(previous.quadrantGap ?? emptyQuadrantGap()), actions } }))} busy={busy} suggesting={actionsSuggesting} suggestionError={actionsSuggestionError} onRetry={retryActionSuggestions} onBack={() => setOnboardingStage('quadrant_gap')} onNext={handleSaveOnboarding} />;
    }
  }

  function renderReflectionAddDateButton(compact = false) {
    if (!study || step.kind !== 'session' || step.key !== 'reflection_baseline') return null;
    const dates = availableCalendarDates(study);
    const dateLocked = editingBaseline && !!study.sessions.reflection_active?.completedAt && !authUser?.isAdmin;
    if (dateLocked || editingSavedCalendar) return null;
    const label = calendarEditorOpen ? 'Close calendar editor'
      : study.calendarSetupDraft ? 'Continue remembering your day' : 'Add another calendar date';
    return <button className="btn secondary small" type="button"
      disabled={busy || (dates.length >= MAX_CALENDAR_DATES && !calendarEditorOpen && !study.calendarSetupDraft)}
      aria-label={label} aria-expanded={calendarEditorOpen} aria-controls="inline-calendar-editor" onClick={() => {
        if (!calendarEditorOpen) {
          const pending = study.calendarSetupDraft;
          changeCalendarDay(pending?.dateKey ??
            (calendarDrafts[targetDay]?.length && !calendarDates(study)[targetDay]?.events.length ? targetDay : firstUnsavedCalendarDate(study)));
          setCalendarStage(pending ? 'plan' : 'setup');
        }
        setCalendarEditorOpen((open) => !open);
      }}>{compact ? calendarEditorOpen ? 'Close calendar' : study.calendarSetupDraft ? 'Continue calendar' : 'Add date' : label}</button>;
  }

  function renderReflectionDateSelector() {
    if (!study || step.kind !== 'session' || (step.key !== 'reflection_baseline' && step.key !== 'reflection_active')) return null;
    const dates = availableCalendarDates(study);
    if (!dates.length) return <p className="body-copy">Add a calendar date to do this reflection.</p>;
    const selectedDay = selectedReflectionDate(study, step.key, sessionDrafts[step.key] ?? {});
    const dateLocked = editingBaseline && !!study.sessions.reflection_active?.completedAt && !authUser?.isAdmin;
    return <label className="field reflection-date-selector"><span className="field-label">Calendar date for this reflection</span>
      <select className="select-input" value={selectedDay} disabled={busy || dateLocked} onChange={(event) => {
        updateSessionDraft(step.key, step.key === 'reflection_baseline' ? { day: event.target.value }
          : { day: event.target.value, selectedIds: [], eventReflections: {} });
        if (editingSavedCalendar) closeSavedCalendarEditor();
        else setCalendarEditorOpen(false);
        setCalendarEditSaved(false);
      }}>
        {dates.map((day) => <option key={day} value={day}>{dayLabel(day)} · {calendarDates(study)[day].events.length} event{calendarDates(study)[day].events.length === 1 ? '' : 's'}</option>)}
      </select>
    </label>;
  }

  function renderReflectionCalendarPicker() {
    if (!study || step.kind !== 'session' || (step.key !== 'reflection_baseline' && step.key !== 'reflection_active')) return null;
    const dates = availableCalendarDates(study);
    const selectedDay = selectedReflectionDate(study, step.key, sessionDrafts[step.key] ?? {});
    const savedBaselineDay = asRecord(study.sessions.reflection_baseline?.data).day;
    const canEditSelectedCalendar = editingBaseline && selectedDay === savedBaselineDay && !!calendarDates(study)[selectedDay];
    const testAccount = authUser?.uid === 'study-admin-eudia-test';
    if (testAccount && !calendarEditSaved && !canEditSelectedCalendar && !calendarEditorOpen && dates.length < MAX_CALENDAR_DATES) return <div id="inline-calendar-editor" hidden />;
    return <div className="reflection-calendar-panel">
      {!testAccount && <div className="reflection-calendar-toolbar">{renderReflectionDateSelector()}{renderReflectionAddDateButton()}</div>}
      {calendarEditSaved && <p className="field-success" role="status">Calendar changes saved. Save any reflection edits below.</p>}
      {canEditSelectedCalendar && <button className="btn secondary small" type="button" disabled={busy} aria-expanded={editingSavedCalendar && calendarEditorOpen} aria-controls="inline-calendar-editor" onClick={() => {
        if (editingSavedCalendar && calendarEditorOpen) closeSavedCalendarEditor();
        else openSavedCalendarEditor();
      }}>{editingSavedCalendar && calendarEditorOpen ? 'Cancel calendar changes' : 'Edit this calendar'}</button>}
      {dates.length >= MAX_CALENDAR_DATES && !calendarEditorOpen && <p className="calendar-limit-note">You’ve saved {MAX_CALENDAR_DATES} dates. Choose one of them to continue.</p>}
      <div id="inline-calendar-editor" className="inline-calendar-editor" hidden={!calendarEditorOpen}>{calendarEditorOpen && renderCalendar(true, editingSavedCalendar)}</div>
    </div>;
  }

  function renderActiveCalendarRecovery() {
    if (!study || step.kind !== 'session' || step.key !== 'reflection_active') return null;
    const selectedDay = selectedReflectionDate(study, step.key, sessionDrafts.reflection_active ?? {});
    if ((calendarDates(study)[selectedDay]?.events.length ?? 0) >= 3) return null;
    const alternatives = availableCalendarDates(study).filter((day) => calendarDates(study)[day].events.length >= 3);
    const canAdd = availableCalendarDates(study).length < MAX_CALENDAR_DATES || !!study.calendarSetupDraft;
    return <div className="affect-recovery-controls">
      {alternatives.map((day) => <button type="button" className="btn secondary small" key={day} disabled={busy} onClick={() => {
        void (async () => {
          setBusy(true);
          setError('');
          try {
            const checkpoint = { day, phase: 'during' as const, eventReflections: {} };
            setStudy(await saveReflectionActiveDraft(checkpoint));
            updateSessionDraft('reflection_active', { ...checkpoint, messages: [] });
          } catch (cause) { setError(errorText(cause)); }
          finally { setBusy(false); }
        })();
      }}>Use {dayLabel(day)}</button>)}
      {canAdd && <button type="button" className="btn secondary small" disabled={busy} aria-expanded={calendarEditorOpen} aria-controls="active-calendar-editor" onClick={() => {
        if (!calendarEditorOpen) {
          const pending = study.calendarSetupDraft;
          changeCalendarDay(pending?.dateKey ?? firstUnsavedCalendarDate(study));
          setCalendarStage(pending ? 'plan' : 'setup');
        }
        setCalendarEditorOpen((open) => !open);
      }}>{calendarEditorOpen ? 'Close calendar editor' : 'Add another calendar date'}</button>}
      {calendarEditorOpen && <div id="active-calendar-editor" className="inline-calendar-editor">{renderCalendar(true)}</div>}
    </div>;
  }

  function renderCalendar(inline = false, savedEdit = false) {
    const savedDate = study ? calendarDates(study)[calendarDay] : undefined;
    const savedDates = study ? availableCalendarDates(study) : [];
    const savedDatePicker = savedEdit && step.kind === 'calendar' && savedDates.length > 1
      ? <label className="field calendar-date-field"><span className="field-label">Saved date</span><select className="text-input" value={calendarDay} onChange={(event) => {
        const selected = event.target.value;
        const day = study ? calendarDates(study)[selected] : undefined;
        setTargetDay(selected);
        setCalendarStage(day?.wakeTime && day?.bedTime ? 'plan' : 'setup');
        setEventEditorOpen(false);
      }}>{savedDates.map((date) => <option key={date} value={date}>{dayLabel(date)}</option>)}</select></label> : null;
    const addDateButton = savedEdit && step.kind === 'calendar' && study && savedDates.length < MAX_CALENDAR_DATES
      ? <button type="button" className="btn ghost small" disabled={busy} onClick={() => {
        setTargetDay(firstUnsavedCalendarDate(study));
        setEditingSavedCalendar(false);
        setCalendarStage('setup');
        setCalendarEditSaved(false);
        setEventEditorOpen(false);
      }}>Add another date</button> : null;
    const chooseNewDate = inline && !savedEdit && !!savedDate?.events.length;
    const planning = visibleCalendarStage === 'plan' && !chooseNewDate &&
      CALENDAR_CLOCK.test(calendarTimes.wakeTime) && CALENDAR_CLOCK.test(calendarTimes.bedTime);
    if (!planning) return <>
      {savedEdit ? <h3>Edit your calendar</h3> : inline ? <h3>Add a calendar date</h3> : <><p className="eyebrow">Onboarding · calendar</p><h2>Choose your day to reflect on.</h2></>}
      {savedDatePicker}
      {addDateButton}
      {savedEdit ? <p className="body-copy">{dayLabel(calendarDay)}</p> : <label className="field calendar-date-field"><span className="field-label">Exact date</span><input className="text-input" type="date" value={calendarDay} max={todayDateKey()} onInput={(event) => changeCalendarDay(event.currentTarget.value)} onChange={(event) => changeCalendarDay(event.target.value)} /></label>}
      {chooseNewDate ? <p className="body-copy">This date is already saved. Choose another date here.</p> : <>
        <div className="calendar-sleep-times two-cols">
          <label className="field"><span className="field-label">When did you wake up?</span><input className="text-input" type="time" value={calendarTimes.wakeTime} onChange={(event) => { savedEdit ? updateSavedCalendarTime('wakeTime', event.target.value) : setCalendarTime('wakeTime', event.target.value); setEventError(''); }} /></label>
          <label className="field"><span className="field-label">When did you go to bed?</span><input className="text-input" type="time" value={calendarTimes.bedTime} onChange={(event) => { savedEdit ? updateSavedCalendarTime('bedTime', event.target.value) : setCalendarTime('bedTime', event.target.value); setEventError(''); }} /></label>
        </div>
        <p className="calendar-time-hint">For a bedtime after midnight, enter the time on the clock.</p>
        {eventError && <p className="field-error" role="alert">{eventError}</p>}
      </>}
      <div className="actions">
        {!chooseNewDate && <button className="btn" disabled={busy || !calendarDay || !calendarTimes.wakeTime || !calendarTimes.bedTime} onClick={() => {
          if (savedEdit) {
            setCalendarDraft((previous) => withWakeAndSleepEvents(previous, calendarDay, calendarTimes));
            setCalendarStage('plan');
          } else void continueCalendarSetup();
        }}>{busy ? 'Saving…' : 'Continue to remember your day'}</button>}
        <button type="button" className="btn ghost" disabled={busy} onClick={() => savedEdit ? closeSavedCalendarEditor() : inline ? setCalendarEditorOpen(false) : goBack()}>Back</button>
      </div>
    </>;
    const manualCount = calendarDraft.filter((event) => !isSystemCalendarEvent(event)).length;
    const lockedBaselineEvents = savedEdit &&
      asRecord(study?.sessions.reflection_baseline?.data).day === calendarDay &&
      Array.isArray(asRecord(study?.sessions.reflection_baseline?.data).eventReflections);
    const protectedIds = study ? referencedCalendarEventIds(study, calendarDay) : new Set<string>();
    const localActive = asRecord(sessionDrafts.reflection_active);
    if (localActive.day === calendarDay) {
      for (const eventId of Object.keys(asRecord(localActive.eventReflections))) protectedIds.add(eventId);
    }
    return <>
      {savedEdit && <><h3>Edit your calendar</h3>{savedDatePicker}{addDateButton}<p className="body-copy">{dayLabel(calendarDay)}</p>
        <div className="calendar-sleep-times two-cols">
          <label className="field"><span className="field-label">Wake-up time</span><input className="text-input" type="time" value={calendarTimes.wakeTime} onChange={(event) => updateSavedCalendarTime('wakeTime', event.target.value)} /></label>
          <label className="field"><span className="field-label">Bedtime</span><input className="text-input" type="time" value={calendarTimes.bedTime} onChange={(event) => updateSavedCalendarTime('bedTime', event.target.value)} /></label>
        </div>{lockedBaselineEvents && <p className="field-hint">You can correct an event’s name, time, or notes. Events already used in your saved reflection cannot be added or removed.</p>}{calendarEditSaved && step.kind === 'calendar' && <p className="field-hint" role="status">Calendar changes saved.</p>}{eventError && !eventEditorOpen && <p className="field-error" role="alert">{eventError}</p>}</>}
      <CalendarDayGrid dateKey={calendarDay} events={calendarDraft} wakeTime={calendarTimes.wakeTime}
        bedTime={calendarTimes.bedTime} disabled={busy || (!savedEdit && calendarDraft.length >= MAX_EVENTS_PER_DATE)}
        onSelectRange={selectEventRange} onEdit={editEvent} />
      {calendarDraft.length > MAX_EVENTS_PER_DATE && <p className="calendar-limit-note" role="alert">Remove {calendarDraft.length - MAX_EVENTS_PER_DATE} event{calendarDraft.length - MAX_EVENTS_PER_DATE === 1 ? '' : 's'} before saving this date.</p>}
      {eventEditorOpen && <div className="panel" id="event-editor"><h3>{editingEventId ? 'Edit event' : 'Event details'}</h3>
        <p className="body-copy" style={{ marginTop: 0 }}>{manualCount} of {MAX_EVENTS_PER_DATE - 2} activities added.</p>
        <label className="field"><span className="field-label">What happened?</span><input ref={eventTitleRef} className="text-input" value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="For example, lunch with a friend" /></label>
        <div className="two-cols">
          <label className="field"><span className="field-label">Start</span><input className="text-input" type="time" value={eventStart} onChange={(event) => setEventStart(event.target.value)} />{eventStartDayOffset !== 0 && <span className="field-hint">{eventStartDayOffset > 0 ? 'Next day' : 'Previous day'}</span>}</label>
          <label className="field"><span className="field-label">End</span><input className="text-input" type="time" value={eventEnd} onChange={(event) => setEventEnd(event.target.value)} />{eventEndDayOffset !== 0 && <span className="field-hint">{eventEndDayOffset > 0 ? 'Next day' : 'Previous day'}</span>}</label>
        </div>
        <label className="field"><span className="field-label">Notes <span className="muted small">Optional</span></span><input className="text-input" value={eventNotes} onChange={(event) => setEventNotes(event.target.value)} placeholder="Anything you want to remember" /></label>
        {eventError && <p className="field-error" role="alert">{eventError}</p>}
        <button className="btn secondary small" disabled={!editingEventId && (lockedBaselineEvents || calendarDraft.length >= MAX_EVENTS_PER_DATE)} onClick={addEvent}>{editingEventId ? 'Save changes' : 'Add event'}</button>
        {editingEventId && <button className="btn ghost small" disabled={lockedBaselineEvents || (savedEdit && protectedIds.has(editingEventId))} onClick={() => { setCalendarDraft((previous) => previous.filter((item) => item.id !== editingEventId)); setEditingEventId(null); setEventEditorOpen(false); setEventTitle(''); setEventNotes(''); }}>Remove event</button>}
        {editingEventId && savedEdit && protectedIds.has(editingEventId) && <p className="field-hint">This event is used by a saved reflection, so it cannot be removed. You can still correct its details.</p>}
        <button className="btn ghost small" onClick={() => { setEditingEventId(null); setEventEditorOpen(false); setEventTitle(''); setEventNotes(''); }}>Cancel</button>
      </div>}
      {!savedEdit && !eventEditorOpen && eventError && <p className="field-error" role="alert">{eventError}</p>}
      <div className="actions"><button className="btn" disabled={calendarDraft.length < 2 || calendarDraft.length > MAX_EVENTS_PER_DATE || busy || eventEditorOpen} onClick={() => void (savedEdit ? handleUpdateSavedCalendar() : handleSaveCalendar())}>{busy ? 'Saving…' : savedEdit ? 'Save calendar changes' : inline ? 'Save date and use it' : 'Save date and continue'}</button><button type="button" className="btn ghost" disabled={busy} onClick={() => {
        if (savedEdit) closeSavedCalendarEditor();
        else { setEventEditorOpen(false); setEventError(''); setCalendarStage('setup'); }
      }}>{savedEdit ? 'Cancel calendar changes' : 'Back to date and times'}</button></div>
    </>;
  }
}

function ReflectionBaseline({ state, draft, update, busy, editing, editingCalendar, calendarControls, onComplete }: {
  state: StudyState; draft: Record<string, unknown>; update: (patch: Record<string, unknown>) => void;
  busy: boolean; editing?: boolean; editingCalendar?: boolean; calendarControls?: React.ReactNode; onComplete: (data: unknown) => void;
}) {
  const timelineRef = useRef<HTMLDivElement>(null);
  const dayKey = selectedReflectionDate(state, 'reflection_baseline', draft);
  useEffect(() => { if (timelineRef.current) timelineRef.current.scrollTop = 0; }, [dayKey]);
  const calendar = calendarDates(state)[dayKey];
  const orderedEvents = [...(calendar?.events ?? [])].sort((a, b) =>
    a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const answers = baselineEventDrafts(draft.eventReflections);
  const completed = calendar?.events.filter((event) => {
    const answer = answers[event.id];
    return answer?.skipped || !!answer?.reflection.trim();
  }).length ?? 0;
  const reflectedCount = calendar?.events.filter((event) => !!answers[event.id]?.reflection.trim() && !answers[event.id]?.skipped).length ?? 0;
  const eventCount = calendar?.events.length ?? 0;
  const ready = eventCount > 0 && completed === eventCount;
  const day = reflectionDay(dayKey);
  const savedBaseline = asRecord(state.sessions.reflection_baseline?.data);
  const legacyMode = editing === true && typeof savedBaseline.reflection === 'string' &&
    !Array.isArray(savedBaseline.eventReflections) && typeof draft.legacyReflection === 'string';
  const legacyReflection = typeof draft.legacyReflection === 'string' ? draft.legacyReflection : '';
  const updateAnswer = (eventId: string, patch: Partial<BaselineEventDraft>) => {
    update({ eventReflections: { ...answers, [eventId]: {
      reflection: answers[eventId]?.reflection ?? '',
      skipped: answers[eventId]?.skipped ?? false,
      ...patch,
    } } });
  };
  return <>
    <h2>Look back and reflect.</h2>
    {legacyMode && <p className="lead">Look over your calendar, then reflect on the day as a whole.</p>}
    {calendarControls}
    {legacyMode && calendar && !editingCalendar && <CalendarDayGrid dateKey={day.key} events={calendar.events} wakeTime={calendar.wakeTime} bedTime={calendar.bedTime} readOnly heading="Your calendar" onSelectRange={() => {}} onEdit={() => {}} />}
    {legacyMode ? <>
      <label className="field"><span className="field-label">Reflect on your day overall</span><textarea className="textarea lined" maxLength={12000} value={legacyReflection} onChange={(event) => update({ legacyReflection: event.target.value })} placeholder="Looking back on the day, I remember…" /></label>
      {editingCalendar && <p className="field-hint">Save or cancel your calendar changes before saving the reflection text.</p>}
      <div className="actions"><button className="btn" disabled={!calendar || !legacyReflection.trim() || busy || editingCalendar} onClick={() => onComplete({ day: day.key, reflection: legacyReflection.trim() })}>{busy ? 'Saving…' : editing ? 'Save reflection changes' : 'Finish reflection'}</button></div>
    </> : <>
    {calendar && <section className="baseline-event-reflections" aria-label="Calendar event reflections">
      <div className="baseline-event-progress"><div><h3>Reflect on each event</h3><p>You can write a few words or choose Skip for any event.</p></div><strong role="status" aria-live="polite">{completed} of {eventCount} complete</strong></div>
      <div className="baseline-reflection-calendar">
        <div className="calendar-grid-heading"><h2>Your calendar</h2><div className="calendar-scroll-controls">
          <button type="button" className="btn ghost small" onClick={() => timelineRef.current?.scrollBy({ top: -400, behavior: 'smooth' })}>Earlier</button>
          <button type="button" className="btn ghost small" onClick={() => timelineRef.current?.scrollBy({ top: 400, behavior: 'smooth' })}>Later</button>
          <span className="reflection-min-counter" role="status" aria-live="polite" aria-label={`${Math.min(reflectedCount, 3)} of 3 written event reflections`}>{Math.min(reflectedCount, 3)} / 3 reflected</span>
        </div></div>
        <div className="baseline-reflection-scroll" ref={timelineRef} role="region" tabIndex={0}
          aria-label={`Calendar and reflections for ${dayLabel(day.key)}`}>
      {orderedEvents.map((event) => {
        const answer = answers[event.id];
        const skipped = answer?.skipped === true;
        const done = skipped || !!answer?.reflection.trim();
        return <div key={event.id} className="baseline-reflection-row">
          <span className="baseline-reflection-time" aria-hidden="true">{clockTime(event.start)}</span>
          <div className={`baseline-calendar-event${isSystemCalendarEvent(event) ? ' is-fixed' : ''}`}>
            <strong>{event.title}</strong><span>{calendarEventTimeRange(event)}</span>
          </div>
          <div className={`panel baseline-event-card${done ? ' is-complete' : ''}${skipped ? ' is-skipped' : ''}`}>
            <div className="baseline-event-header"><h3>Reflection</h3><span className="baseline-event-status">{skipped ? 'Skipped' : done ? 'Reflected' : 'To do'}</span></div>
            {skipped ? <p className="baseline-event-skipped">You skipped this event.</p> : <label className="field"><span className="field-label">Your reflection on {event.title}</span><textarea className="textarea" maxLength={2000} value={answer?.reflection ?? ''} onChange={(input) => updateAnswer(event.id, { reflection: input.target.value })} placeholder="What do you remember about this event?" /></label>}
            <button type="button" className="btn ghost small" disabled={busy || editingCalendar} aria-label={skipped ? `Write a reflection for ${event.title}` : `Skip ${event.title}`} onClick={() => updateAnswer(event.id, skipped ? { skipped: false } : { skipped: true, reflection: '' })}>{skipped ? 'Write a reflection instead' : 'Skip this event'}</button>
          </div>
        </div>;
      })}
        </div>
      </div>
    </section>}
    {editingCalendar && <p className="field-hint">Save or cancel your calendar changes before saving the event reflections.</p>}
    <div className="actions"><button className="btn" disabled={!calendar || !ready || busy || editingCalendar} onClick={() => { if (calendar) onComplete(baselineResponsesForEvents(day.key, calendar.events, draft.eventReflections)); }}>{busy ? 'Saving…' : editing ? 'Save reflection changes' : 'Finish reflection'}</button></div>
    </>}
  </>;
}

function ReflectionActive({ state, draft, update, busy, recoveryControl, onConfirm, onComplete }: {
  state: StudyState; draft: Record<string, unknown>; update: (patch: Record<string, unknown>) => void;
  busy: boolean; recoveryControl?: React.ReactNode;
  onConfirm: (checkpoint: AffectCheckpoint) => Promise<unknown>; onComplete: (data: unknown) => void;
}) {
  const dayKey = selectedReflectionDate(state, 'reflection_active', draft);
  const events = calendarDates(state)[dayKey]?.events ?? [];
  const day = reflectionDay(dayKey);
  return <AffectReflection dateKey={day.key} dayText={day.text} events={events}
    draft={draft} update={update} busy={busy} recoveryControl={recoveryControl}
    onConfirm={onConfirm} onComplete={onComplete} />;
}

function PhilosophyBaseline({ draft, update, busy, onComplete }: {
  draft: Record<string, unknown>; update: (patch: Record<string, unknown>) => void;
  busy: boolean; onComplete: (data: unknown) => void;
}) {
  const answers = Array.isArray(draft.answers) ? draft.answers.map((answer) => typeof answer === 'string' ? answer : '') : ['', '', ''];
  const setAnswer = (index: number, value: string) => {
    const next = [...answers]; next[index] = value; update({ answers: next });
  };
  return <>
    <h2>Three questions to think with.</h2>
    <p className="lead">Take a few minutes with each question. There are no right answers.</p>
    {FIXED_PHILOSOPHY_QUESTIONS.map((question, index) => <div className="panel" key={question}><p className="prompt-meta">QUESTION {index + 1} OF 3</p><p className="prompt-title">{question}</p><label className="field" style={{ marginBottom: 0 }}><span className="field-label">Your thoughts</span><textarea className="textarea" value={answers[index] ?? ''} onChange={(event) => setAnswer(index, event.target.value)} placeholder="I think…" /></label></div>)}
    <div className="actions"><button className="btn" disabled={busy || answers.slice(0, 3).some((answer) => !answer.trim())} onClick={() => onComplete({ questions: FIXED_PHILOSOPHY_QUESTIONS, answers: answers.slice(0, 3).map((answer) => answer.trim()) })}>{busy ? 'Saving…' : 'Finish questions'}</button></div>
  </>;
}

function acceptedPhilosopherOptions(raw: unknown): PhilosopherOption[] {
  if (!Array.isArray(raw) || raw.length !== 4) return [];
  const catalog = getPhilosophers();
  const options = raw.map((value) => {
    const item = asRecord(value);
    const known = catalog.find((person) => person.id === item.id);
    if (!known) return null;
    return {
      ...known,
      ...(typeof item.summary === 'string' ? { summary: item.summary } : {}),
      ...(typeof item.education === 'string' ? { education: item.education } : {}),
      ...(typeof item.reason === 'string' ? { reason: item.reason } : {}),
    };
  });
  if (options.some((item) => !item) || new Set(options.map((item) => item?.id)).size !== 4) return [];
  return options as PhilosopherOption[];
}

function normalizePhilosopherRecommendation(
  raw: unknown, profile: ParticipantProfile, baselineAnswers: readonly string[], selectedId: string,
): PhilosopherRecommendation {
  const source = asRecord(raw);
  const options = acceptedPhilosopherOptions(source.options);
  const choices = options.length ? [...options] : contextualPhilosopherChoices(profile, baselineAnswers, selectedId);
  const selected = getPhilosophers().find((person) => person.id === selectedId);
  if (selected && !choices.some((person) => person.id === selectedId)) choices[3] = selected;
  const suggested = choices.find((person) => person.id === source.id) ?? choices[0];
  return {
    ...suggested,
    selectionVersion: 2,
    reason: typeof source.reason === 'string' && source.reason.trim()
      ? source.reason.trim() : 'This perspective may connect with the direction you described.',
    options: choices,
  };
}

function restoredPhilosopherRecommendation(
  draft: Record<string, unknown>, profile: ParticipantProfile, baselineAnswers: readonly string[], selectedId: string,
): PhilosopherRecommendation | null {
  const prior = asRecord(draft.recommendation);
  if (prior.selectionVersion === 2 && acceptedPhilosopherOptions(prior.options).length === 4) {
    return normalizePhilosopherRecommendation(prior, profile, baselineAnswers, selectedId);
  }
  const ids = draft.recommendationOptions;
  if (!Array.isArray(ids)) return null;
  const options = acceptedPhilosopherOptions(ids.map((id) => ({ id })));
  if (options.length !== 4) return null;
  return normalizePhilosopherRecommendation({
    id: draft.recommendationId, reason: draft.recommendationReason, options,
  }, profile, baselineAnswers, selectedId);
}

const PHILOSOPHER_EVERYDAY_EXAMPLES: Record<string, string> = {
  aristotle: 'If courage matters to you, try one honest conversation today and notice how repeated choices can shape a habit.',
  epictetus: 'When a plan changes, separate the outcome you cannot guarantee from the response you can still choose.',
  confucius: 'In a busy week, listening closely or keeping one small promise can express care for a relationship.',
  simone_de_beauvoir: 'When expectations pull in different directions, consider both your own freedom and the people affected by your choice.',
  bell_hooks: 'Care can mean a concrete act: listening honestly, honoring a boundary, or offering support that someone can use.',
  john_dewey: 'If you feel stuck, try one small step, observe what happens, and revise your approach from that experience.',
  hannah_arendt: 'A new project can begin with one invitation, conversation, or action that brings other people into the process.',
  martha_nussbaum: 'A goal may need time, health, help, or access. Notice which real support would make it possible.',
  soren_kierkegaard: 'A commitment might begin with one choice that reflects your values, even when you cannot predict the outcome.',
  laozi: 'In a tense moment, a simpler step or a pause may work better than pushing harder against everything.',
  john_stuart_mill: 'Trying a path of your own can make room for growth while still considering its effects on other people.',
  iris_murdoch: 'Before responding to someone, pause to notice what you may have missed about their situation or intentions.',
};

function philosophyEducationDigest(philosopherId: string, education: string): { core: string; practice: string; question: string } {
  const [idea = '', application = ''] = education.split(/\n\n+/);
  const sentences = (text: string) => text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  const core = sentences(idea).slice(0, 3).join(' ');
  const questions = sentences(application).filter((sentence) => sentence.endsWith('?'));
  const question = questions[questions.length - 1]
    ?? 'What might this perspective help you notice in your own situation?';
  const practice = PHILOSOPHER_EVERYDAY_EXAMPLES[philosopherId]
    ?? 'Consider what this idea looks like in a choice you face today.';
  return { core, practice, question };
}

function PhilosophyActive({ profile, baselineAnswers, draft, update, busy, preview = false, onComplete }: {
  profile: ParticipantProfile; baselineAnswers: string[]; draft: Record<string, unknown>;
  update: (patch: Record<string, unknown>) => void;
  busy: boolean; preview?: boolean; onComplete: (data: unknown) => void;
}) {
  const maxConversationTurns = 12;
  const selectedId = typeof draft.philosopherId === 'string' ? draft.philosopherId : '';
  const phase = typeof draft.phase === 'string' ? draft.phase : 'choose';
  const [recommendation, setRecommendation] = useState<PhilosopherRecommendation | null>(() =>
    restoredPhilosopherRecommendation(draft, profile, baselineAnswers, selectedId)
    ?? (preview || phase !== 'choose'
      ? normalizePhilosopherRecommendation(null, profile, baselineAnswers, selectedId) : null));
  const [needsFreshRecommendation, setNeedsFreshRecommendation] = useState(() =>
    !preview && !restoredPhilosopherRecommendation(draft, profile, baselineAnswers, selectedId));
  const [recommending, setRecommending] = useState(!preview && !recommendation && phase === 'choose');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [localError, setLocalError] = useState('');
  const chatEnd = useRef<HTMLDivElement>(null);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const input = typeof draft.input === 'string' ? draft.input : '';
  const messages = Array.isArray(draft.messages) ? draft.messages.filter((message): message is ChatMessage => !!message && typeof message === 'object' && (message as ChatMessage).role !== undefined && typeof (message as ChatMessage).content === 'string') : [];
  const options = recommendation?.options ?? [];
  const selectedOption = options.find((person) => person.id === selectedId);
  const selected = selectedOption
    ?? getPhilosophers().find((person) => person.id === selectedId);
  const userTurns = messages.filter((message) => message.role === 'user').length;
  const awaitingAssistant = messages[messages.length - 1]?.role === 'user';
  const completedTurns = userTurns - (awaitingAssistant ? 1 : 0);
  const contextKey = [profile.bestPossibleSelf.writeup, ...Object.values(profile.bestPossibleSelf.domains),
    profile.currentSelf?.writeup ?? '', ...baselineAnswers].join('|');

  useEffect(() => {
    if (preview || !needsFreshRecommendation) return;
    let cancelled = false;
    const startedAt = performance.now();
    void recommendPhilosopher(profile, baselineAnswers).then((result) => {
      if (cancelled) return;
      const personalized = normalizePhilosopherRecommendation(result, profile, baselineAnswers, selectedIdRef.current);
      setRecommendation(personalized);
      update({ recommendation: personalized });
      trackAi('recommend_philosopher', 'success', startedAt);
    }).catch((cause) => {
      if (cancelled) return;
      trackAi('recommend_philosopher', 'error', startedAt);
      const fallback = normalizePhilosopherRecommendation(null, profile, baselineAnswers, selectedIdRef.current);
      setRecommendation(fallback);
      update({ recommendation: fallback });
      setLocalError(`Personalized suggestions are unavailable right now. You can still choose a perspective below. ${errorText(cause)}`);
    }).finally(() => {
      if (!cancelled) {
        setRecommending(false);
        setNeedsFreshRecommendation(false);
      }
    });
    return () => { cancelled = true; };
  }, [preview, needsFreshRecommendation, contextKey]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [messages.length, streamingText]);

  const beginChat = async () => {
    if (!selected) return;
    setSending(true); setStreamingText(''); setLocalError('');
    update({ phase: 'chat', messages: [] });
    const startedAt = performance.now();
    try {
      const result = await runPhilosophy({ philosopher: selected.id, messages: [], profile },
        (delta) => setStreamingText((current) => current + delta));
      trackAi('philosophy_turn', 'success', startedAt);
      update({ messages: [{ role: 'assistant', content: result.reply }] });
    } catch (cause) { trackAi('philosophy_turn', 'error', startedAt); setLocalError(errorText(cause)); }
    finally { setSending(false); setStreamingText(''); }
  };
  const sendTurn = async (retryPending = false) => {
    if (!selected || sending || (retryPending && !awaitingAssistant) ||
      (!retryPending && (!input.trim() || awaitingAssistant || userTurns >= maxConversationTurns))) return;
    const next: ChatMessage[] = retryPending ? messages : [...messages, { role: 'user', content: input.trim() }];
    if (!retryPending) update({ messages: next, input: '' });
    setSending(true); setStreamingText(''); setLocalError('');
    const startedAt = performance.now();
    try {
      const result = await runPhilosophy({ philosopher: selected.id, messages: next, profile },
        (delta) => setStreamingText((current) => current + delta));
      trackAi('philosophy_turn', 'success', startedAt);
      update({ messages: [...next, { role: 'assistant', content: result.reply }] });
    } catch (cause) {
      trackAi('philosophy_turn', 'error', startedAt);
      if (!retryPending) update({ messages, input });
      setLocalError(errorText(cause));
    }
    finally { setSending(false); setStreamingText(''); }
  };
  const education = selected?.education ?? '';
  const digest = philosophyEducationDigest(selected?.id ?? '', education);
  const introduction = selected ? PHILOSOPHER_INTRODUCTIONS[selected.id] : undefined;
  const portrait = selected ? PHILOSOPHER_PORTRAITS[selected.id] : undefined;
  const chosenForSuggestion = selectedId === recommendation?.id;
  const whyThisPerson = (chosenForSuggestion ? recommendation?.reason : selectedOption?.reason)
    || 'You chose this perspective. Its central idea offers another way to explore the direction and situation you described.';
  return <>
    <h2>{phase === 'choose' ? 'Choose a perspective for your story.' : phase === 'education' ? `Meet ${selected?.name ?? 'your philosopher'}.` : phase === 'reason' ? `Why ${selected?.name ?? 'this perspective'}?` : `A conversation with ${selected?.name ?? 'your philosopher'}.`}</h2>
    {localError && <div className="inline-error" role="alert">{localError}</div>}
    {phase === 'choose' && <>
      <p className="lead">These four perspectives were chosen from what you shared. Pick the one you want to explore.</p>
      {recommending && <p className="body-copy" role="status">Eudia is finding four perspectives that fit your writing…</p>}
      {options.length === 4 && <div className="philosopher-grid">{options.map((person) => <button type="button" key={person.id} className={`philosopher-option ${selectedId === person.id ? 'selected' : ''}`} aria-pressed={selectedId === person.id} onClick={() => update({ philosopherId: person.id })}><strong>{person.name}{recommendation?.id === person.id && <span className="recommended-tag">Suggested</span>}</strong><span>{person.summary ?? ''}</span>{person.reason && <span className="philosopher-option-reason">{person.reason}</span>}</button>)}</div>}
      <div className="actions"><button className="btn" disabled={!options.some((person) => person.id === selectedId)} onClick={() => update({ phase: 'education' })}>Learn about {selected?.name ?? 'this philosopher'}</button></div>
    </>}
    {phase === 'education' && selected && <>
      <p className="lead">Meet the thinker behind the perspective you’ll explore.</p>
      <div className="philosopher-intro">
        {portrait && <figure className="philosopher-portrait"><img src={portrait.src} alt={portrait.alt} /><figcaption>Image: <a href={portrait.sourceUrl} target="_blank" rel="noopener noreferrer">{portrait.credit}</a> · <a href={portrait.licenseUrl ?? portrait.sourceUrl} target="_blank" rel="noopener noreferrer">{portrait.license}</a></figcaption></figure>}
        <div className="philosopher-bio"><p className="prompt-meta">ABOUT {selected.name.toUpperCase()}</p><p>{introduction?.bio ?? selected.summary}</p>{introduction?.bioSourceUrl && <a className="philosopher-source" href={introduction.bioSourceUrl} target="_blank" rel="noopener noreferrer">Learn more about {selected.name}</a>}</div>
      </div>
      <div className="education-card philosophy-learning-card"><div><p className="prompt-meta">GENERAL IDEA</p><p>{digest.core}</p></div>{introduction && <div className="philosopher-quote"><p className="prompt-meta">A WELL-KNOWN QUOTE</p><blockquote>“{introduction.quote}”</blockquote><a className="philosopher-source" href={introduction.quoteSourceUrl} target="_blank" rel="noopener noreferrer">{introduction.quoteAttribution}</a></div>}<div><p className="prompt-meta">IN EVERYDAY LIFE</p><p>{digest.practice}</p></div><div><p className="prompt-meta">A QUESTION TO CONSIDER</p><p>{digest.question}</p></div></div>
      <div className="actions"><button className="btn" onClick={() => update({ phase: 'reason' })}>Why this philosopher?</button><button className="btn ghost" onClick={() => update({ phase: 'choose' })}>Back to choices</button></div>
    </>}
    {phase === 'reason' && selected && <>
      <p className="lead">Here is how this philosopher’s idea connects with what you shared.</p>
      <div className="panel tint"><p className="prompt-meta">{chosenForSuggestion ? 'WHY EUDIA SUGGESTED THIS PERSON' : 'WHY THIS PERSPECTIVE COULD FIT'}</p><h3>{selected.name}</h3><p className="body-copy">{whyThisPerson}</p></div>
      <div className="actions"><button className="btn" disabled={sending} onClick={() => void beginChat()}>{sending ? 'Beginning…' : 'Start conversation'}</button><button className="btn ghost" disabled={sending} onClick={() => update({ phase: 'education' })}>Back to introduction</button></div>
    </>}
    {phase === 'chat' && selected && <>
      <div className="panel tint"><p className="prompt-meta">YOUR CONVERSATION</p><h3>{selected.name}</h3><p className="body-copy">AI portrayal of {selected.name}’s ideas, not the historical person. Explore at least three exchanges; then you can finish or keep talking.</p></div>
      <div className="chat-stream philosopher-chat-stream" aria-live="polite">{messages.map((message, index) => <div className={`philosopher-chat-turn ${message.role}`} key={`${index}-${message.role}`}>{message.role === 'assistant' && portrait && <img className="philosopher-chat-avatar" src={portrait.src} alt="" aria-hidden="true" />}<div className={`chat-line ${message.role}`}><span className="chat-speaker">{message.role === 'assistant' ? selected.name : 'You'}</span><span>{message.content}</span></div></div>)}{sending && <div className="philosopher-chat-turn assistant">{portrait && <img className="philosopher-chat-avatar" src={portrait.src} alt="" aria-hidden="true" />}<div className="chat-line assistant" aria-live="off"><span className="chat-speaker">{selected.name}</span><span>{streamingText || 'Thinking…'}</span></div></div>}<div ref={chatEnd} /></div>
      {!sending && messages.length === 0 && <div className="actions"><button className="btn ghost" onClick={() => void beginChat()}>Start conversation</button></div>}
      {awaitingAssistant && <div className="actions"><button className="btn ghost" disabled={sending} onClick={() => void sendTurn(true)}>{sending ? 'Thinking…' : `Get ${selected.name}’s reply`}</button></div>}
      {!awaitingAssistant && userTurns < maxConversationTurns && <div className="chat-compose"><label className="field" style={{ flex: 1, margin: 0 }}><span className="field-label">Your reply{userTurns < 3 ? ` · ${userTurns + 1} of at least 3` : ''}</span><textarea className="textarea" value={input} onChange={(event) => update({ input: event.target.value })} placeholder="What comes to mind?" /></label><button className="btn" disabled={!input.trim() || sending} onClick={() => void sendTurn()}>Send</button></div>}
      {!awaitingAssistant && userTurns >= maxConversationTurns && <p className="body-copy">You’ve reached the end of this conversation.</p>}
      {completedTurns >= 3 && <div className="actions"><button className="btn" disabled={busy || sending || awaitingAssistant} onClick={() => onComplete({ philosopher: selected.id, philosopherName: selected.name, education, recommendation: recommendation?.id, ...(options.length === 4 ? { recommendationOptions: options.map((person) => person.id) } : {}), ...(recommendation?.reason ? { recommendationReason: recommendation.reason } : {}), messages })}>{busy ? 'Saving…' : 'Finish conversation'}</button></div>}
    </>}
  </>;
}

function ActionWindow({ action, startedAt, onReturn }: { action: string; startedAt: number; onReturn: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  const remaining = Math.max(0, 300 - Math.floor((now - startedAt) / 1000));
  return <>
    <div className="challenge-card"><p className="prompt-meta">YOUR FIVE-MINUTE ACTION</p><h3>{action}</h3></div>
    <div className="timer-card"><div className="timer-ring" style={{ '--timer-progress': `${((300 - remaining) / 300) * 100}%` } as React.CSSProperties}><div className="timer-ring-inner">{minutesAndSeconds(remaining)}</div></div><div className="timer-copy"><strong>{remaining > 0 ? 'Take this time for your action' : 'Five minutes are up'}</strong><p>You can leave this tab open while you try it. Come back when you’re ready.</p></div></div>
    <div className="actions"><button className="btn" onClick={onReturn}>I’m back</button></div>
  </>;
}

function ChallengeBaseline({ draft, update, busy, onComplete }: {
  draft: Record<string, unknown>; update: (patch: Record<string, unknown>) => void;
  busy: boolean; onComplete: (data: unknown) => void;
}) {
  const goal = typeof draft.goal === 'string' ? draft.goal : '';
  const situation = typeof draft.situation === 'string' ? draft.situation : '';
  const action = typeof draft.action === 'string' ? draft.action : '';
  const phase = typeof draft.phase === 'string' ? draft.phase : 'prepare';
  const startedAt = typeof draft.startedAt === 'number' ? draft.startedAt : 0;
  const returnedAt = typeof draft.returnedAt === 'number' ? draft.returnedAt : 0;
  return <>
    <h2>Choose one small step.</h2>
    <p className="lead">A familiar reaction may pull you one way. Pause and choose a step toward what matters to you. A few words for each answer are enough.</p>
    {phase === 'prepare' && <>
      <label className="field"><span className="field-label">What is happening right now?</span><input className="text-input" value={situation} onChange={(event) => update({ situation: event.target.value })} placeholder="A situation I am facing…" /></label>
      <label className="field"><span className="field-label">What matters to you in this situation?</span><input className="text-input" value={goal} onChange={(event) => update({ goal: event.target.value })} placeholder="For example, being kind or making progress…" /></label>
      <label className="field"><span className="field-label">What small step could you take now?</span><span className="field-hint">Choose something you can try in five minutes.</span><input className="text-input" value={action} onChange={(event) => update({ action: event.target.value })} placeholder="In the next five minutes, I will…" /></label>
      <div className="actions"><button className="btn" disabled={!goal.trim() || !situation.trim() || !action.trim()} onClick={() => { update({ phase: 'doing', startedAt: Date.now() }); trackSafe('challenge_started', { sessionKey: 'challenge_baseline' }); }}>Start five minutes</button></div>
    </>}
    {phase === 'doing' && <ActionWindow action={action} startedAt={startedAt} onReturn={() => { const returned = Date.now(); update({ phase: 'checkin', returnedAt: returned }); trackSafe('challenge_returned', { sessionKey: 'challenge_baseline', elapsedSeconds: trackedElapsedSeconds(startedAt, returned) }); }} />}
    {phase === 'checkin' && <>
      <div className="panel tint"><h3>Did you do your five-minute action?</h3><p className="body-copy">Choose the answer that fits. Your activity will save when you choose.</p></div>
      <div className="outcome-options" role="group" aria-label="Action outcome">
        {([['done', 'I did it'], ['not_today', 'I did not do it']] as const).map(([value, label]) =>
          <button className="chip" type="button" disabled={busy} key={value} onClick={() =>
            onComplete({ goal: goal.trim(), situation: situation.trim(), action: action.trim(),
              startedAt: new Date(startedAt).toISOString(), returnedAt: new Date(returnedAt || Date.now()).toISOString(), outcome: value })}>{label}</button>)}
      </div>
    </>}
  </>;
}

function ChallengeActive({ draft, update, busy, onComplete }: {
  draft: Record<string, unknown>; update: (patch: Record<string, unknown>) => void;
  busy: boolean; onComplete: (data: unknown) => void;
}) {
  const proposal = draft.proposal && typeof draft.proposal === 'object' ? draft.proposal as GeneratedChallenge : null;
  const requestedPhase = typeof draft.phase === 'string' ? draft.phase : 'prepare';
  const phase = requestedPhase !== 'prepare' && !proposal ? 'prepare' : requestedPhase;
  const action = typeof draft.action === 'string' ? draft.action : proposal?.action ?? '';
  const outcome = draft.outcome === 'done' || draft.outcome === 'partly' || draft.outcome === 'not_today'
    ? draft.outcome : undefined;
  const startedAt = typeof draft.startedAt === 'number' ? draft.startedAt : 0;
  const returnedAt = typeof draft.returnedAt === 'number' ? draft.returnedAt : 0;
  const messages: ChatMessage[] = Array.isArray(draft.messages) ? draft.messages.filter((message): message is ChatMessage =>
    !!message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string') : [];
  const chatInput = typeof draft.chatInput === 'string' ? draft.chatInput : '';
  const chatUnavailable = draft.chatUnavailable === true;
  const userTurns = messages.filter((message) => message.role === 'user').length;
  const waitingForEudia = messages.at(-1)?.role === 'user';
  const conversationComplete = userTurns >= 1 && messages.at(-1)?.role === 'assistant';
  const [generating, setGenerating] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { if (phase === 'chat') chatEnd.current?.scrollIntoView({ block: 'nearest' }); }, [phase, messages.length, chatBusy]);
  const requestChallenge = async () => {
    setGenerating(true); setLocalError('');
    const requestStarted = performance.now();
    try {
      const generated = await generateChallenge();
      trackAi('generate_challenge', 'success', requestStarted);
      update({ proposal: generated, action: generated.action, phase: 'proposal',
        outcome: '', startedAt: 0, returnedAt: 0, messages: [], chatInput: '', chatUnavailable: false });
    } catch (cause) {
      trackAi('generate_challenge', 'error', requestStarted);
      const saved = (await getStudy().catch(() => null))?.challengeActiveDraft;
      if (saved?.phase === 'proposal' && (!proposal || JSON.stringify(saved.proposal) !== JSON.stringify(proposal))) {
        update({ proposal: saved.proposal, action: saved.proposal.action, phase: 'proposal',
          outcome: '', startedAt: 0, returnedAt: 0, messages: [], chatInput: '', chatUnavailable: false });
        setLocalError('Eudia’s saved challenge has been restored.');
      } else setLocalError(errorText(cause));
    }
    finally { setGenerating(false); }
  };
  const requestEudia = async (pending: ChatMessage[], selectedOutcome: 'done' | 'partly' | 'not_today') => {
    if (!proposal || !action.trim() || !startedAt || !returnedAt || chatBusy || busy) return;
    setChatBusy(true); setLocalError('');
    const started = performance.now();
    const startedIso = new Date(startedAt).toISOString();
    const returnedIso = new Date(returnedAt).toISOString();
    try {
      const result = await runChallengeTurn({ proposal, action: action.trim(), outcome: selectedOutcome,
        startedAt: startedIso, returnedAt: returnedIso, messages: pending });
      trackAi('challenge_turn', 'success', started);
      update({ phase: 'chat', outcome: selectedOutcome, messages: result.messages,
        chatInput: '', chatUnavailable: false });
    } catch (cause) {
      trackAi('challenge_turn', 'error', started);
      const fresh = await getStudy().catch(() => null);
      const saved = fresh?.challengeActiveDraft;
      const sameChallenge = saved?.phase === 'chat'
        && saved.proposal.title === proposal.title
        && saved.proposal.action === proposal.action
        && saved.proposal.why === proposal.why
        && saved.proposal.durationMinutes === proposal.durationMinutes
        && saved.action === action.trim()
        && saved.outcome === selectedOutcome
        && saved.startedAt === startedIso
        && saved.returnedAt === returnedIso;
      const canonicalMessages = sameChallenge ? saved.messages ?? pending : pending;
      if (sameChallenge && canonicalMessages.length > pending.length
        && canonicalMessages.at(-1)?.role === 'assistant') {
        // The server saved the reply even if the response was lost in transit.
        update({ phase: 'chat', outcome: selectedOutcome, messages: canonicalMessages,
          chatInput: '', chatUnavailable: false });
      } else {
        update({ phase: 'chat', outcome: selectedOutcome, messages: canonicalMessages,
          chatInput: '', chatUnavailable: sameChallenge && !!saved.chatUnavailableAt });
        setLocalError(sameChallenge || !fresh ? errorText(cause)
          : 'This challenge changed in another tab. Reload to continue your latest challenge.');
      }
    } finally { setChatBusy(false); }
  };
  const finishChat = (chatStatus: 'completed' | 'unavailable') => {
    if (!proposal || !outcome || !startedAt || !returnedAt || busy || chatBusy) return;
    if (chatStatus === 'completed' && !conversationComplete) return;
    if (chatStatus === 'unavailable' && !chatUnavailable) return;
    onComplete({ proposal, action: action.trim(), startedAt: new Date(startedAt).toISOString(),
      returnedAt: new Date(returnedAt).toISOString(), outcome, messages, chatStatus });
  };
  return <>
    <h2>Make one meaningful move now.</h2>
    <p className="lead">Eudia will use what you shared during onboarding to suggest a challenge you can try in the next five minutes.</p>
    {localError && <div className="inline-error" role="alert">{localError}</div>}
    {phase === 'prepare' && <>
      <div className="actions"><button className="btn" disabled={busy || generating} onClick={() => void requestChallenge()}>{generating ? 'Creating your challenge…' : 'Ask Eudia for a challenge'}</button></div>
    </>}
    {phase === 'proposal' && proposal && <>
      <div className="challenge-card"><p className="prompt-meta">EUDIA’S CHALLENGE FOR YOU</p><h3>{proposal.title}</h3><p>{proposal.action}</p><div className="callout"><span className="callout-icon">✦</span><span>{proposal.why}</span></div></div>
      <label className="field"><span className="field-label">Make it fit your moment</span><span className="field-hint">You can adjust the action before you begin.</span><textarea className="textarea" maxLength={500} value={action} onChange={(event) => update({ action: event.target.value })} /></label>
      <div className="actions"><button className="btn" disabled={!action.trim() || busy || generating} onClick={() => { update({ phase: 'doing', startedAt: Date.now() }); trackSafe('challenge_started', { sessionKey: 'challenge_active' }); }}>Start five minutes</button><button className="btn secondary" disabled={busy || generating} onClick={() => void requestChallenge()}>Try another idea</button></div>
    </>}
    {phase === 'doing' && <ActionWindow action={action} startedAt={startedAt} onReturn={() => { const returned = Date.now(); update({ phase: 'checkin', returnedAt: returned }); trackSafe('challenge_returned', { sessionKey: 'challenge_active', elapsedSeconds: trackedElapsedSeconds(startedAt, returned) }); }} />}
    {phase === 'checkin' && <>
      <div className="panel tint"><h3>How did it go?</h3><p className="body-copy">Choose what happened. Eudia will help you reflect or find a new plan.</p></div>
      <div className="outcome-options" role="group" aria-label="Action outcome">
        {([['done', 'I did it'], ['partly', 'I did some of it'], ['not_today', 'It did not happen']] as const).map(([value, label]) =>
          <button className="chip" type="button" disabled={busy || chatBusy} key={value} onClick={() => {
            update({ phase: 'chat', outcome: value, messages: [], chatUnavailable: false });
            void requestEudia([], value);
          }}>{label}</button>)}
      </div>
    </>}
    {phase === 'chat' && proposal && outcome && <>
      <div className="panel tint"><p className="prompt-meta">REFLECT WITH EUDIA</p><h3>{action}</h3><p className="body-copy">Talk about what happened and, if useful, shape a next step. Reply at least once, then finish when you are ready.</p></div>
      <div className="chat-stream" role="log" aria-label="Challenge conversation with Eudia" aria-live="polite">
        {messages.map((message, index) => <div className={`chat-line ${message.role}`} key={`${index}-${message.role}`}><span className="chat-speaker">{message.role === 'assistant' ? 'Eudia' : 'You'}</span><span>{message.content}</span></div>)}
        {chatBusy && <div className="chat-line assistant"><span className="chat-speaker">Eudia</span><span>Thinking…</span></div>}
        <div ref={chatEnd} />
      </div>
      {chatUnavailable && <p className="inline-error" role="alert">Eudia could not reply. You can retry or finish without the conversation.</p>}
      {(messages.length === 0 || waitingForEudia) && !chatBusy && <div className="actions"><button type="button" className="btn secondary" disabled={busy} onClick={() => void requestEudia(messages, outcome)}>{messages.length ? 'Retry Eudia’s reply' : 'Start conversation'}</button></div>}
      {messages.at(-1)?.role === 'assistant' && userTurns < 6 && !chatBusy && <div className="chat-compose"><label className="field" style={{ flex: 1, margin: 0 }}><span className="field-label">Your reply</span><textarea className="textarea" maxLength={1000} value={chatInput} onChange={(event) => update({ chatInput: event.target.value })} placeholder={outcome === 'not_today' ? 'What got in the way? What might fit better?' : 'What did you notice?'} /></label><button type="button" className="btn" disabled={busy || !chatInput.trim()} onClick={() => void requestEudia([...messages, { role: 'user', content: chatInput.trim() }], outcome)}>Send</button></div>}
      <div className="actions">
        {conversationComplete && <button type="button" className="btn" disabled={busy || chatBusy} onClick={() => finishChat('completed')}>{busy ? 'Saving…' : 'Finish conversation'}</button>}
        {chatUnavailable && <button type="button" className="btn secondary" disabled={busy || chatBusy} onClick={() => finishChat('unavailable')}>Finish without Eudia</button>}
      </div>
    </>}
  </>;
}
