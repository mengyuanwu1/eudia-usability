import * as admin from 'firebase-admin';
import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { CallableRequest, HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  COMPARATIVE_INSTRUMENT, parseComparativeAnswers, type ComparativeAnswers, type ComparativeAnswersV2,
} from './comparativeFeedback';
import { isOlderExitSurvey, validateExitSurvey, type SurveyAnswers } from './exitSurvey';
import {
  EXERCISES, PROTOCOL, SESSION_ORDER,
  buildProtocol, protocolForStorage, sessionCompleteForProgress, summarizeSession,
  type Intervention, type SessionAnalysis, type SessionKey, type StudyProtocol,
} from './studyAnalysis';
import {
  isCalendarDateKey, MAX_CALENDAR_DAYS, MAX_EVENTS_PER_DAY,
  reflectionReferencedEventIds, reflectionUsesDate, sameEventIdSet,
} from './studyCalendar';
import { COUNTRY_CODES } from './countryCodes';
import { isEditableAdminRun, isStudyAdmin, uidOrThrow } from './studyAuth';
import {
  completedReflectionChat, parseReflectionChatMessages, reflectionChatEvents,
  reflectionChatPrefix, type ReflectionChatMessage,
} from './studyReflectionChat';
import { TAKEAWAY_LIMIT, type ReflectionComparison } from './reflectionEvidence';
import { validatePhilosophyResponse } from './studyPhilosophy';
import { canonicalProlificPid } from './studyParticipantLogin';
import { cleanText, parseQuadrantActions, plainRecord, type QuadrantActions } from './studyInputs';
import {
  isChallengeSaveRetry, parseStoredChallengeDraft,
  validateChallengeFinalResponse, type ChallengeDraft,
} from './studyChallenge';
export { parseQuadrantActions } from './studyInputs';

const REGION = 'us-central1';
const RUN_ID = PROTOCOL.id;
const DOMAINS = [
  'Work & Learning',
  'Leisure & Enjoyment',
  'Relationships',
  'Growth & Well-being',
] as const;
const EVENT_NAMES = [
  'study_screen_view', 'activity_started', 'activity_completed',
  'survey_submitted', 'calendar_saved', 'ai_request',
  'challenge_started', 'challenge_returned',
  'onboarding_saved', 'completion_redirect',
  'study_resumed', 'visibility_changed', 'comparative_feedback_submitted',
  'admin_skip',
] as const;
type StudyEventName = (typeof EVENT_NAMES)[number];
const SCREEN_NAMES = [
  'signin', 'details', 'onboarding', 'onboarding_intro', 'onboarding_imagery',
  'onboarding_essay', 'onboarding_domains', 'onboarding_current_self',
  'onboarding_current_self_domains',
  'onboarding_quadrant_gap', 'onboarding_quadrant_actions', 'calendar', 'session',
  'survey', 'comparative', 'complete',
] as const;
const AI_OPERATIONS = [
  'categorize_bps', 'categorize_current_self', 'recommend_philosopher', 'philosophy_turn',
  'reflection_turn',
  'generate_challenge', 'challenge_discovery', 'challenge_turn', 'transcribe_bps',
  'suggest_quadrant_gap', 'suggest_aligned_actions',
] as const;
const OUTCOMES = ['success', 'error', 'done', 'partly', 'not_today'] as const;
const VISIBILITY_STATES = ['visible', 'hidden'] as const;

type DomainSummaries = Record<(typeof DOMAINS)[number], string>;
type Domain = (typeof DOMAINS)[number];
type GapInsights = Record<Domain, { gap: string; actionDirection?: string }>;
type EditedGaps = Partial<Record<Domain, string>>;
type AlignmentSection = {
  gapRating: { userInput?: number; modelPredict?: number };
  gapExisting: { userInput?: string; modelPredict?: string };
};
type AlignmentMap = Record<Domain, AlignmentSection>;

interface SelfReflection {
  writeup: string;
  domains: DomainSummaries;
}

interface Profile {
  bestPossibleSelf: SelfReflection;
  calendarByDate?: Record<string, CalendarDay>;
  currentSelf?: SelfReflection;
  quadrantGap?: {
    alignment: AlignmentMap;
    importanceOrder?: Domain[];
    actions?: QuadrantActions;
  };
}

interface BestPossibleSelfDraft {
  writeup: string;
  domains?: DomainSummaries;
  updatedAt: string;
}

const ONBOARDING_STAGES = [
  'intro', 'imagery', 'essay', 'domains', 'current_self',
  'current_self_domains', 'quadrant_gap', 'quadrant_actions',
] as const;
type OnboardingStage = (typeof ONBOARDING_STAGES)[number];

interface CurrentSelfProgress {
  writeup?: string;
  domains?: DomainSummaries;
  updatedAt: string;
}

interface QuadrantGapProgress {
  alignment?: AlignmentMap;
  importanceOrder?: Domain[];
  actions?: QuadrantActions;
  updatedAt: string;
}

interface OnboardingDraft {
  stage?: OnboardingStage;
  bestPossibleSelf?: BestPossibleSelfDraft;
  currentSelf?: CurrentSelfProgress;
  quadrantGap?: QuadrantGapProgress;
  updatedAt?: string;
}

interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  notes?: string;
  dateKey?: string;
}

interface CalendarDay {
  events: CalendarEvent[];
  savedAt: string;
  editedAt?: string;
  wakeTime?: string;
  bedTime?: string;
}

interface Demographics {
  birthDate: string;
  gender: string;
  country: string;
  education: string;
}

interface Participant {
  source: 'prolific' | 'preview';
  prolificPid?: string;
  demographics?: Demographics;
}

interface SubmittedSurvey<T> {
  answers: T;
  submittedAt: string;
  skippedAt?: string;
}

interface StudySurveys {
  postIntervention: Partial<Record<SessionKey, SubmittedSurvey<SurveyAnswers>>>;
  comparative?: SubmittedSurvey<ComparativeFeedbackInput>;
}

type ComparativeFeedbackInput = ComparativeAnswers | ComparativeAnswersV2 | {
  instrument?: never;
  preferredExercise?: Intervention;
  preferredConditionByExercise?: Record<Intervention, 'baseline' | 'active' | 'same'>;
  comment?: string;
};

type ComparativeFeedback = ComparativeFeedbackInput & {
  submittedAt: string;
  skippedAt?: string;
};

interface Session {
  data: unknown;
  completedAt: string;
  editedAt?: string;
  skippedAt?: string;
  survey?: SurveyAnswers;
  surveySubmittedAt?: string;
}

interface CalendarSetupDraft {
  dateKey: string;
  wakeTime: string;
  bedTime: string;
  savedAt: string;
}

type ReflectionActivePhase = 'during' | 'alignment' | 'now' | 'chat';

interface ReflectionActiveDraft {
  day: string;
  phase: ReflectionActivePhase;
  selectedEventIds?: string[];
  affectSkipped?: true;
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
  messages?: ReflectionChatMessage[];
  comparison?: ReflectionComparison;
  suggestedTakeaway?: string;
  updatedAt: string;
}

interface StudyState {
  protocol: StudyProtocol;
  participant?: Participant;
  startedAt?: string;
  completedAt?: string;
  onboarding?: Profile;
  onboardingSavedAt?: string;
  calendarSkippedAt?: string;
  calendarSetupDraft?: CalendarSetupDraft;
  reflectionActiveDraft?: ReflectionActiveDraft;
  challengeActiveDraft?: ChallengeDraft;
  onboardingDraft?: OnboardingDraft;
  calendarEvents: CalendarEvent[];
  calendarByDate: Record<string, CalendarDay>;
  sessions: Partial<Record<SessionKey, Session>>;
  surveys: StudySurveys;
  comparativeFeedback?: ComparativeFeedback;
  launchContext?: StoredLaunchContext;
}

interface StoredLaunchContext {
  prolificPid?: string;
  source: 'prolific';
  verified: false;
  capturedAt: string;
}

function requirePreviewAdmin(request: CallableRequest<unknown>, state: StudyState): void {
  if (!isStudyAdmin(request) || state.launchContext) {
    throw new HttpsError('permission-denied', 'Admin skip is available only to preview admins.');
  }
}

function rejectAdminPaidRun(request: CallableRequest<unknown>, state: StudyState): void {
  if (isStudyAdmin(request) && state.launchContext) {
    throw new HttpsError('permission-denied', 'Admin accounts can use preview runs only.');
  }
}

function runRef(uid: string): admin.firestore.DocumentReference {
  return admin.firestore().collection('users').doc(uid);
}

function analysisMetadata(data: admin.firestore.DocumentData | undefined): {
  id: string;
  patch: Record<string, unknown>;
} {
  const existing = data?.['analysisRunId'];
  if (existing !== undefined &&
    (typeof existing !== 'string' || !/^[a-f0-9]{32}$/.test(existing))) {
    throw new HttpsError('internal', 'Invalid study run identifier.');
  }
  const id = existing ?? randomBytes(16).toString('hex');
  const patch: Record<string, unknown> = {};
  if (!existing) patch['analysisRunId'] = id;
  if (Number(data?.['schemaVersion'] ?? 0) < 5) {
    patch['schemaVersion'] = 5;
  }
  if (data?.['protocol'] === undefined) patch['protocol'] = protocolForStorage(PROTOCOL);
  return { id, patch };
}

function emptyState(): StudyState {
  return {
    protocol: PROTOCOL,
    calendarEvents: [], calendarByDate: {}, sessions: {},
    surveys: { postIntervention: {} },
  };
}

export function protocolFrom(data: admin.firestore.DocumentData | undefined): StudyProtocol {
  const raw = asRecord(data?.['protocol']);
  if (!Object.keys(raw).length) return PROTOCOL;
  const strategy = raw['assignmentStrategy'];
  const exercises = raw['exerciseOrder'];
  if (raw['id'] !== RUN_ID || raw['version'] !== 1 ||
    !['randomized', 'fixed_admin', 'legacy_fixed'].includes(String(strategy)) ||
    !Array.isArray(exercises)) {
    throw new HttpsError('internal', 'Invalid stored study protocol.');
  }
  let protocol: StudyProtocol;
  try {
    protocol = buildProtocol(exercises as Intervention[],
      strategy as StudyProtocol['assignmentStrategy']);
  } catch {
    throw new HttpsError('internal', 'Invalid stored study protocol.');
  }
  // Older runs included both derived arrays. Accept them for compatibility,
  // but reject inconsistent values rather than silently changing their order.
  if ((raw['sessionOrder'] !== undefined &&
      JSON.stringify(raw['sessionOrder']) !== JSON.stringify(protocol.sessionOrder)) ||
    (raw['conditionOrder'] !== undefined &&
      JSON.stringify(raw['conditionOrder']) !== JSON.stringify(protocol.conditionOrder))) {
    throw new HttpsError('internal', 'Invalid stored study protocol.');
  }
  return protocol;
}

function timestampIso(value: unknown): string {
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value &&
    typeof value.toDate === 'function') {
    return (value.toDate() as Date).toISOString();
  }
  return '';
}

function storedDomains(value: unknown): DomainSummaries {
  const raw = asRecord(value);
  return Object.fromEntries(DOMAINS.map((domain) => [
    domain, typeof raw[domain] === 'string' ? raw[domain] : '',
  ])) as DomainSummaries;
}

function parseSuggestedAlignment(value: unknown): Record<Domain, number> {
  if (!plainRecord(value)) {
    throw new HttpsError('invalid-argument', 'Suggested alignment must be an object.');
  }
  const alignment = {} as Record<Domain, number>;
  for (const domain of DOMAINS) {
    const rating = value[domain];
    if (typeof rating !== 'number' || !Number.isInteger(rating) ||
      rating < 1 || rating > 5) {
      throw new HttpsError('invalid-argument', `${domain} suggested alignment must be 1–5.`);
    }
    alignment[domain] = rating;
  }
  return alignment;
}

export function parseGapInsights(value: unknown): GapInsights {
  if (!plainRecord(value) || Object.keys(value).length !== DOMAINS.length) {
    throw new HttpsError('invalid-argument', 'Values map insights need all four areas.');
  }
  const insights = {} as GapInsights;
  for (const domain of DOMAINS) {
    if (!plainRecord(value[domain])) {
      throw new HttpsError('invalid-argument', `${domain} insight must be an object.`);
    }
    const detail = value[domain];
    const gap = cleanText(detail['gap'], 500, `${domain} gap`);
    insights[domain] = {
      gap,
      ...(detail['actionDirection'] !== undefined ? {
        actionDirection: cleanText(detail['actionDirection'], 500,
          `${domain} action direction`),
      } : {}),
    };
  }
  return insights;
}

export function parseEditedGaps(value: unknown): EditedGaps {
  if (!plainRecord(value)) {
    throw new HttpsError('invalid-argument', 'Edited gaps must be an object.');
  }
  const editedGaps: EditedGaps = {};
  for (const [domain, gap] of Object.entries(value)) {
    if (!DOMAINS.includes(domain as Domain)) {
      throw new HttpsError('invalid-argument', 'Edited gaps contain an unknown area.');
    }
    editedGaps[domain as Domain] = cleanText(gap, 500, `${domain} edited gap`);
  }
  return editedGaps;
}

export function parseImportanceOrder(value: unknown): Domain[] {
  if (!Array.isArray(value) || value.length !== DOMAINS.length ||
    new Set(value).size !== DOMAINS.length ||
    DOMAINS.some((domain) => !value.includes(domain))) {
    throw new HttpsError('invalid-argument', 'Importance order must include each area once.');
  }
  return value as Domain[];
}

function storedImportanceOrder(value: unknown): Domain[] | undefined {
  if (value === undefined) return undefined;
  try { return parseImportanceOrder(value); } catch { return undefined; }
}

function rating(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    throw new HttpsError('invalid-argument', `${name} must be 1–5.`);
  }
  return value;
}

/** Convert older flat values-map fields at the boundary, never writing them again. */
export function parseValuesAlignment(
  gapValue: unknown, requireComplete = false,
): AlignmentMap {
  if (!plainRecord(gapValue)) {
    throw new HttpsError('invalid-argument', 'Values map must be an object.');
  }
  const gap = gapValue;
  const rawAlignment = gap['alignment'];
  if (!plainRecord(rawAlignment)) {
    throw new HttpsError('invalid-argument', 'Values map alignment must be an object.');
  }
  for (const domain of Object.keys(rawAlignment)) {
    if (!DOMAINS.includes(domain as Domain)) {
      throw new HttpsError('invalid-argument', 'Values map contains an unknown area.');
    }
  }
  const hasFlatScores = DOMAINS.some((domain) => typeof rawAlignment[domain] === 'number');
  const hasSections = DOMAINS.some((domain) => plainRecord(rawAlignment[domain]));
  if (hasFlatScores && hasSections) {
    throw new HttpsError('invalid-argument', 'Values map cannot mix rating formats.');
  }
  const legacy = hasFlatScores || (!hasSections &&
    ['suggestedAlignment', 'insights', 'editedGaps'].some((key) => gap[key] !== undefined));
  const sections = {} as AlignmentMap;
  if (legacy) {
    const suggested = gap['suggestedAlignment'] === undefined ? undefined
      : parseSuggestedAlignment(gap['suggestedAlignment']);
    const insights = gap['insights'] === undefined ? undefined
      : parseGapInsights(gap['insights']);
    const edits = gap['editedGaps'] === undefined ? undefined
      : parseEditedGaps(gap['editedGaps']);
    for (const domain of DOMAINS) {
      const input = rawAlignment[domain] === undefined ? undefined
        : rating(rawAlignment[domain], `${domain} alignment`);
      const predicted = suggested?.[domain];
      const modelGap = insights?.[domain]?.gap;
      const userGap = edits && Object.hasOwn(edits, domain) ? edits[domain] : modelGap;
      if (input !== undefined || predicted !== undefined || userGap !== undefined) {
        sections[domain] = {
          gapRating: {
            ...(input !== undefined ? { userInput: input } : {}),
            ...(predicted !== undefined ? { modelPredict: predicted } : {}),
          },
          gapExisting: {
            ...(userGap !== undefined ? { userInput: userGap } : {}),
            ...(modelGap !== undefined ? { modelPredict: modelGap } : {}),
          },
        };
      }
    }
  } else {
    for (const domain of DOMAINS) {
      if (rawAlignment[domain] === undefined) continue;
      if (!plainRecord(rawAlignment[domain])) {
        throw new HttpsError('invalid-argument', `${domain} section must be an object.`);
      }
      const section = rawAlignment[domain];
      if (!plainRecord(section['gapRating']) || !plainRecord(section['gapExisting'])) {
        throw new HttpsError('invalid-argument', `${domain} needs rating and gap fields.`);
      }
      const rawRating = section['gapRating'];
      const rawGap = section['gapExisting'];
      const userInput = rawRating['userInput'] === undefined ? undefined
        : rating(rawRating['userInput'], `${domain} user rating`);
      const modelPredict = rawRating['modelPredict'] === undefined ? undefined
        : rating(rawRating['modelPredict'], `${domain} model rating`);
      const gapInput = rawGap['userInput'] === undefined ? undefined
        : cleanText(rawGap['userInput'], 500, `${domain} user gap`);
      const gapPredict = rawGap['modelPredict'] === undefined ? undefined
        : cleanText(rawGap['modelPredict'], 500, `${domain} model gap`);
      sections[domain] = {
        gapRating: {
          ...(userInput !== undefined ? { userInput } : {}),
          ...(modelPredict !== undefined ? { modelPredict } : {}),
        },
        gapExisting: {
          ...(gapInput !== undefined ? { userInput: gapInput } : {}),
          ...(gapPredict !== undefined ? { modelPredict: gapPredict } : {}),
        },
      };
    }
  }
  if (requireComplete && DOMAINS.some((domain) => !sections[domain]?.gapRating.userInput ||
    !sections[domain]?.gapExisting.userInput?.trim())) {
    throw new HttpsError('invalid-argument',
      'Rate and describe the current gap in all four life areas.');
  }
  return sections;
}

function storedValuesAlignment(gap: Record<string, unknown>): AlignmentMap {
  try { return parseValuesAlignment(gap); } catch { return {} as AlignmentMap; }
}

function storedQuadrantActions(value: unknown): QuadrantActions | undefined {
  if (value === undefined) return undefined;
  try { return parseQuadrantActions(value); } catch { return undefined; }
}

export function normalizeStoredProfile(value: unknown): Profile | undefined {
  if (!plainRecord(value)) return undefined;
  const raw = value;
  const best = asRecord(raw['bestPossibleSelf']);
  const current = asRecord(raw['currentSelf']);
  const gap = asRecord(raw['quadrantGap']);
  const alignment = gap['largestGap'] === 'Synthetic preview values gap.'
    ? {} as AlignmentMap : storedValuesAlignment(gap);
  const importanceOrder = storedImportanceOrder(gap['importanceOrder']);
  const actions = storedQuadrantActions(gap['actions']);
  const writeup = best['writeup'] ?? best['essay'] ?? raw['essay'];
  const currentWriteup = current['writeup'] ?? current['essay'];
  return {
    bestPossibleSelf: {
      writeup: typeof writeup === 'string' ? writeup : '',
      domains: storedDomains(best['domains'] ?? raw['domains']),
    },
    ...(raw['currentSelf'] !== undefined ? { currentSelf: {
      writeup: typeof currentWriteup === 'string' ? currentWriteup : '',
      domains: storedDomains(current['domains']),
    } } : {}),
    ...(raw['quadrantGap'] !== undefined ? { quadrantGap: {
      alignment,
      ...(importanceOrder ? { importanceOrder } : {}),
      ...(actions ? { actions } : {}),
    } } : {}),
    ...(raw['calendarByDate'] !== undefined ? {
      calendarByDate: asRecord(raw['calendarByDate']) as Record<string, CalendarDay>,
    } : {}),
  };
}

export function normalizeStoredOnboardingDraft(value: unknown): OnboardingDraft | undefined {
  if (!plainRecord(value)) return undefined;
  const raw = value;
  const best = asRecord(raw['bestPossibleSelf']);
  const current = asRecord(raw['currentSelf']);
  const gap = asRecord(raw['quadrantGap']);
  const alignment = gap['largestGap'] === 'Synthetic preview values gap.'
    ? {} as AlignmentMap : storedValuesAlignment(gap);
  const importanceOrder = storedImportanceOrder(gap['importanceOrder']);
  const actions = storedQuadrantActions(gap['actions']);
  const bestWriteup = best['writeup'] ?? best['essay'];
  const currentWriteup = current['writeup'] ?? current['essay'];
  return {
    ...(ONBOARDING_STAGES.includes(raw['stage'] as OnboardingStage)
      ? { stage: raw['stage'] as OnboardingStage } : {}),
    ...(raw['bestPossibleSelf'] !== undefined ? { bestPossibleSelf: {
      writeup: typeof bestWriteup === 'string' ? bestWriteup : '',
      ...(best['domains'] !== undefined ? { domains: storedDomains(best['domains']) } : {}),
      updatedAt: typeof best['updatedAt'] === 'string' ? best['updatedAt'] : '',
    } } : {}),
    ...(raw['currentSelf'] !== undefined ? { currentSelf: {
      ...(currentWriteup !== undefined ? {
        writeup: typeof currentWriteup === 'string' ? currentWriteup : '',
      } : {}),
      ...(current['domains'] !== undefined ? { domains: storedDomains(current['domains']) } : {}),
      updatedAt: typeof current['updatedAt'] === 'string' ? current['updatedAt'] : '',
    } } : {}),
    ...(raw['quadrantGap'] !== undefined ? { quadrantGap: {
      ...(gap['alignment'] !== undefined ? { alignment } : {}),
      ...(importanceOrder ? { importanceOrder } : {}),
      ...(actions ? { actions } : {}),
      updatedAt: typeof gap['updatedAt'] === 'string' ? gap['updatedAt'] : '',
    } as QuadrantGapProgress } : {}),
    ...(typeof raw['updatedAt'] === 'string' ? { updatedAt: raw['updatedAt'] } : {}),
  };
}

function stateFrom(data: admin.firestore.DocumentData | undefined): StudyState {
  if (!data) return emptyState();
  const onboarding = normalizeStoredProfile(data['onboarding']);
  const onboardingDraft = normalizeStoredOnboardingDraft(data['onboardingDraft']);
  const canonicalSurveys = asRecord(data['surveys']);
  const postIntervention = asRecord(canonicalSurveys['postIntervention']);
  const rawSessions = asRecord(data['sessions']);
  const sessions = { ...rawSessions } as StudyState['sessions'];
  const normalizedPost = {} as StudySurveys['postIntervention'];
  for (const key of SESSION_ORDER) {
    const session = sessions[key];
    const storedSurvey = asRecord(postIntervention[key]);
    const canonical = storedSurvey['answers'] &&
      typeof storedSurvey['submittedAt'] === 'string'
      ? { answers: storedSurvey['answers'] as SurveyAnswers,
        submittedAt: storedSurvey['submittedAt'],
        ...(typeof storedSurvey['skippedAt'] === 'string'
          ? { skippedAt: storedSurvey['skippedAt'] } : {}) } : undefined;
    const legacy = session?.survey && session.surveySubmittedAt
      ? { answers: session.survey, submittedAt: session.surveySubmittedAt } : undefined;
    const survey = canonical ?? legacy;
    if (survey) normalizedPost[key] = survey;
    if (session && survey) {
      sessions[key] = {
        ...session,
        survey: survey.answers,
        surveySubmittedAt: survey.submittedAt,
      };
    }
  }
  const canonicalComparative = asRecord(canonicalSurveys['comparative']);
  let comparativeSurvey = canonicalComparative['answers'] &&
    typeof canonicalComparative['submittedAt'] === 'string'
    ? { answers: canonicalComparative['answers'] as ComparativeFeedbackInput,
      submittedAt: canonicalComparative['submittedAt'],
      ...(typeof canonicalComparative['skippedAt'] === 'string'
        ? { skippedAt: canonicalComparative['skippedAt'] } : {}) } : undefined;
  const legacyComparative = data['comparativeFeedback'] as ComparativeFeedback | undefined;
  if (!comparativeSurvey && legacyComparative) {
    const { submittedAt, skippedAt, ...answers } = legacyComparative;
    comparativeSurvey = { answers, submittedAt, ...(skippedAt ? { skippedAt } : {}) };
  }
  const comparativeFeedback = comparativeSurvey
    ? { ...comparativeSurvey.answers, submittedAt: comparativeSurvey.submittedAt,
      ...(comparativeSurvey.skippedAt ? { skippedAt: comparativeSurvey.skippedAt } : {}) }
    : undefined;
  const rawParticipant = asRecord(data['participant']);
  const participant: Participant | undefined =
    rawParticipant['source'] === 'prolific' || rawParticipant['source'] === 'preview'
      ? rawParticipant as unknown as Participant : undefined;
  const startedAt = timestampIso(data['startedAt']) || timestampIso(data['createdAt']);
  const completedAt = timestampIso(data['completedAt']) ||
    legacyComparative?.submittedAt;
  const onboardingSavedAt = timestampIso(data['onboardingSavedAt']);
  const calendarSkippedAt = timestampIso(data['calendarSkippedAt']);
  const calendarSetupDraft = normalizeStoredCalendarSetupDraft(data['calendarSetupDraft']);
  const calendarByDate = asRecord(asRecord(onboarding)['calendarByDate']) as Record<string, CalendarDay>;
  const activeDraftDay = asRecord(data['reflectionActiveDraft'])['day'];
  const activeDraftEvents = typeof activeDraftDay === 'string'
    ? calendarByDate[activeDraftDay]?.events ??
      (Object.keys(calendarByDate).length === 0 && Array.isArray(data['calendarEvents'])
        ? data['calendarEvents'] as CalendarEvent[] : []) : [];
  const reflectionActiveDraft = normalizeStoredReflectionActiveDraft(
    data['reflectionActiveDraft'], activeDraftEvents,
  );
  const challengeActiveDraft = parseStoredChallengeDraft(data['challengeActiveDraft']);
  const prolificPid = participant?.prolificPid;
  const launchContext = participant?.source === 'prolific' &&
    typeof prolificPid === 'string'
    ? {
      source: 'prolific' as const,
      prolificPid,
      verified: false as const,
      capturedAt: startedAt || new Date().toISOString(),
    }
    : data['launchContext'] as StoredLaunchContext | undefined;
  return {
    protocol: protocolFrom(data),
    participant,
    ...(startedAt ? { startedAt } : {}),
    ...(completedAt ? { completedAt } : {}),
    onboarding,
    ...(onboardingSavedAt ? { onboardingSavedAt } : {}),
    ...(calendarSkippedAt ? { calendarSkippedAt } : {}),
    ...(calendarSetupDraft ? { calendarSetupDraft } : {}),
    ...(reflectionActiveDraft ? { reflectionActiveDraft } : {}),
    ...(challengeActiveDraft ? { challengeActiveDraft } : {}),
    ...(onboardingDraft ? { onboardingDraft } : {}),
    calendarEvents: Array.isArray(data['calendarEvents'])
      ? data['calendarEvents'] as CalendarEvent[] : [],
    calendarByDate,
    sessions,
    surveys: {
      postIntervention: normalizedPost,
      ...(comparativeSurvey ? { comparative: comparativeSurvey } : {}),
    },
    comparativeFeedback,
    launchContext,
  };
}

async function stateFromSnapshot(
  _tx: admin.firestore.Transaction,
  _uid: string,
  snap: admin.firestore.DocumentSnapshot,
): Promise<StudyState> {
  return stateFrom(snap.data());
}

function parseLaunchContext(value: unknown): StoredLaunchContext | null {
  const raw = asRecord(value);
  if (raw['source'] !== 'prolific') return null;
  const prolificPid = canonicalProlificPid(raw['prolificPid']);
  if (!prolificPid) {
    throw new HttpsError('invalid-argument', 'A valid Prolific participant ID is required.');
  }
  return {
    prolificPid,
    source: 'prolific',
    verified: false,
    capturedAt: new Date().toISOString(),
  };
}

function parseEventName(value: unknown): StudyEventName {
  if (typeof value !== 'string' || !EVENT_NAMES.includes(value as StudyEventName)) {
    throw new HttpsError('invalid-argument', 'Unknown study event.');
  }
  return value as StudyEventName;
}

function parseEventMetadata(name: StudyEventName, value: unknown): Record<string, string | number> {
  const raw = asRecord(value);
  const allowedKeys = new Set([
    'screen', 'sessionKey', 'count', 'operation', 'outcome',
    'latencyMs', 'elapsedSeconds', 'visibility',
  ]);
  if (Object.keys(raw).some((key) => !allowedKeys.has(key))) {
    throw new HttpsError('invalid-argument', 'Event metadata contains an unsupported field.');
  }
  if (name === 'admin_skip' && Object.keys(raw).some((key) =>
    key !== 'screen' && key !== 'sessionKey')) {
    throw new HttpsError('invalid-argument', 'Admin skip records only screen or session key.');
  }
  const parsed: Record<string, string | number> = {};
  const enumField = (key: string, allowed: readonly string[]) => {
    if (raw[key] === undefined) return;
    if (typeof raw[key] !== 'string' || !allowed.includes(raw[key])) {
      throw new HttpsError('invalid-argument', `Invalid ${key} event metadata.`);
    }
    parsed[key] = raw[key];
  };
  const intField = (key: string, maximum: number) => {
    if (raw[key] === undefined) return;
    if (typeof raw[key] !== 'number' || !Number.isInteger(raw[key]) || raw[key] < 0 || raw[key] > maximum) {
      throw new HttpsError('invalid-argument', `Invalid ${key} event metadata.`);
    }
    parsed[key] = raw[key];
  };
  enumField('screen', SCREEN_NAMES);
  enumField('sessionKey', SESSION_ORDER);
  enumField('operation', AI_OPERATIONS);
  enumField('outcome', OUTCOMES);
  enumField('visibility', VISIBILITY_STATES);
  intField('count', 50);
  intField('latencyMs', 120000);
  intField('elapsedSeconds', 3600);
  if (name === 'study_screen_view' && !parsed['screen']) {
    throw new HttpsError('invalid-argument', 'Screen is required.');
  }
  if (['activity_started', 'activity_completed', 'survey_submitted',
    'challenge_started', 'challenge_returned'].includes(name) && !parsed['sessionKey']) {
    throw new HttpsError('invalid-argument', 'Session key is required.');
  }
  if (name === 'calendar_saved' && parsed['count'] === undefined) {
    throw new HttpsError('invalid-argument', 'Event count is required.');
  }
  if (name === 'ai_request' && (!parsed['operation'] || !parsed['outcome'])) {
    throw new HttpsError('invalid-argument', 'AI operation and outcome are required.');
  }
  if (name === 'visibility_changed' && !parsed['visibility']) {
    throw new HttpsError('invalid-argument', 'Visibility state is required.');
  }
  if (name === 'admin_skip' && !parsed['screen'] && !parsed['sessionKey']) {
    throw new HttpsError('invalid-argument', 'Admin skip target is required.');
  }
  return parsed;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function mergedForSize(base: unknown, patch: unknown): unknown {
  if (!plainRecord(base) || !plainRecord(patch)) return patch;
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    next[key] = mergedForSize(base[key], value);
  }
  return next;
}

export function ensureDocumentCapacity(
  current: admin.firestore.DocumentData | undefined,
  patch: Record<string, unknown>,
): void {
  let bytes: number;
  try {
    bytes = Buffer.byteLength(JSON.stringify(mergedForSize(current ?? {}, patch)), 'utf8');
  } catch {
    throw new HttpsError('invalid-argument', 'Study response could not be saved.');
  }
  if (bytes > 800 * 1024) {
    throw new HttpsError('resource-exhausted',
      'Study record is full. Shorten a response or use fewer calendar notes.');
  }
}

export function parseBestPossibleSelfDraft(value: unknown): Omit<BestPossibleSelfDraft, 'updatedAt'> {
  const raw = asRecord(value);
  const best = raw['bestPossibleSelf'] === undefined ? raw : asRecord(raw['bestPossibleSelf']);
  const writeup = cleanText(best['writeup'] ?? best['essay'], 12000, 'Best Possible Self');
  if (!writeup) {
    throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  let domains: DomainSummaries | undefined;
  if (best['domains'] !== undefined) {
    if (!plainRecord(best['domains'])) {
      throw new HttpsError('invalid-argument', 'Best Possible Self domains must be an object.');
    }
    const rawDomains = best['domains'];
    domains = Object.fromEntries(DOMAINS.map((domain) => [
      domain, cleanText(rawDomains[domain] ?? '', 3000, domain),
    ])) as DomainSummaries;
  }
  return { writeup, ...(domains ? { domains } : {}) };
}

interface OnboardingProgressInput {
  stage: OnboardingStage;
  bestPossibleSelf?: { writeup?: string; domains?: DomainSummaries };
  currentSelf?: Omit<CurrentSelfProgress, 'updatedAt'>;
  quadrantGap?: Omit<QuadrantGapProgress, 'updatedAt'>;
}

function parseProgressDomains(value: unknown, name: string): DomainSummaries {
  if (!plainRecord(value)) {
    throw new HttpsError('invalid-argument', `${name} domains must be an object.`);
  }
  const domains = Object.fromEntries(DOMAINS.map((domain) => [
    domain, cleanText(value[domain] ?? '', 3000, `${name} ${domain}`),
  ])) as DomainSummaries;
  return domains;
}

export function parseOnboardingProgress(value: unknown): OnboardingProgressInput {
  const raw = asRecord(value);
  const stage = raw['stage'];
  if (!ONBOARDING_STAGES.includes(stage as OnboardingStage)) {
    throw new HttpsError('invalid-argument', 'Choose a valid onboarding stage.');
  }
  const best = raw['bestPossibleSelf'] === undefined ? raw : asRecord(raw['bestPossibleSelf']);
  const bestWriteupValue = best['writeup'] ?? best['essay'];
  const bestWriteup = bestWriteupValue === undefined
    ? undefined : cleanText(bestWriteupValue, 12000, 'Best Possible Self');
  const bestDomains = best['domains'] === undefined
    ? undefined : parseProgressDomains(best['domains'], 'Best Possible Self');
  const bestPossibleSelf = bestWriteup !== undefined || bestDomains !== undefined
    ? { ...(bestWriteup !== undefined ? { writeup: bestWriteup } : {}),
      ...(bestDomains ? { domains: bestDomains } : {}) } : undefined;
  let currentSelf: OnboardingProgressInput['currentSelf'];
  if (raw['currentSelf'] !== undefined) {
    if (!plainRecord(raw['currentSelf'])) {
      throw new HttpsError('invalid-argument', 'Current Realistic Self must be an object.');
    }
    const current = raw['currentSelf'];
    const currentWriteupValue = current['writeup'] ?? current['essay'];
    const currentWriteup = currentWriteupValue === undefined
      ? undefined : cleanText(currentWriteupValue, 12000, 'Current Realistic Self');
    const currentDomains = current['domains'] === undefined
      ? undefined : parseProgressDomains(current['domains'], 'Current Realistic Self');
    if (currentWriteup !== undefined || currentDomains) {
      currentSelf = {
        ...(currentWriteup !== undefined ? { writeup: currentWriteup } : {}),
        ...(currentDomains ? { domains: currentDomains } : {}),
      };
    }
  }
  let quadrantGap: OnboardingProgressInput['quadrantGap'];
  if (raw['quadrantGap'] !== undefined) {
    if (!plainRecord(raw['quadrantGap'])) {
      throw new HttpsError('invalid-argument', 'Values map must be an object.');
    }
    const gap = raw['quadrantGap'];
    const hasLegacyAlignmentFields = ['suggestedAlignment', 'insights', 'editedGaps']
      .some((key) => gap[key] !== undefined);
    const alignment = gap['alignment'] === undefined && !hasLegacyAlignmentFields
      ? undefined : parseValuesAlignment({ ...gap, alignment: gap['alignment'] ?? {} });
    const importanceOrder = gap['importanceOrder'] === undefined
      ? undefined : parseImportanceOrder(gap['importanceOrder']);
    const actions = gap['actions'] === undefined
      ? undefined : parseQuadrantActions(gap['actions']);
    if (alignment || importanceOrder || actions) {
      quadrantGap = {
        ...(alignment ? { alignment } : {}),
        ...(importanceOrder ? { importanceOrder } : {}),
        ...(actions ? { actions } : {}),
      };
    }
  }
  return {
    stage: stage as OnboardingStage,
    ...(bestPossibleSelf ? { bestPossibleSelf } : {}),
    ...(currentSelf ? { currentSelf } : {}),
    ...(quadrantGap ? { quadrantGap } : {}),
  };
}

export function mergeOnboardingProgress(
  state: Pick<StudyState, 'onboarding' | 'onboardingDraft'>,
  input: OnboardingProgressInput,
  updatedAt: string,
): OnboardingDraft {
  const previous = state.onboardingDraft ?? {};
  const hasBestPossibleSelf = input.bestPossibleSelf !== undefined;
  const writeup = input.bestPossibleSelf?.writeup ?? previous.bestPossibleSelf?.writeup ??
    state.onboarding?.bestPossibleSelf.writeup;
  if (hasBestPossibleSelf && !writeup) {
    throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  const bestPossibleSelf = hasBestPossibleSelf ? {
    writeup: writeup!,
    ...(input.bestPossibleSelf?.domains ?? previous.bestPossibleSelf?.domains ??
      state.onboarding?.bestPossibleSelf.domains
      ? { domains: input.bestPossibleSelf?.domains ?? previous.bestPossibleSelf?.domains ??
          state.onboarding?.bestPossibleSelf.domains }
      : {}),
    updatedAt,
  } as BestPossibleSelfDraft : previous.bestPossibleSelf;
  const currentSelf: CurrentSelfProgress | undefined = input.currentSelf ? {
    ...previous.currentSelf,
    ...input.currentSelf,
    updatedAt,
  } : previous.currentSelf;
  const quadrantGap: QuadrantGapProgress | undefined = input.quadrantGap ? {
    ...previous.quadrantGap,
    ...input.quadrantGap,
    ...(input.quadrantGap.actions ? { actions:
      input.quadrantGap.actions.modelPredict?.length === 0 ||
      input.quadrantGap.actions.userInput?.length === 0
        ? input.quadrantGap.actions
        : { ...previous.quadrantGap?.actions, ...input.quadrantGap.actions },
    } : {}),
    updatedAt,
  } : previous.quadrantGap;
  return {
    ...previous,
    stage: input.stage,
    ...(bestPossibleSelf ? { bestPossibleSelf } : {}),
    ...(currentSelf ? { currentSelf } : {}),
    ...(quadrantGap ? { quadrantGap } : {}),
    updatedAt,
  };
}

export function validateOnboardingProgressStage(
  state: Pick<StudyState, 'onboarding'>,
  draft: OnboardingDraft,
): void {
  const stage = draft.stage;
  const writeup = draft.bestPossibleSelf?.writeup ??
    state.onboarding?.bestPossibleSelf.writeup ?? '';
  const domains = draft.bestPossibleSelf?.domains ??
    state.onboarding?.bestPossibleSelf.domains;
  const currentWriteup = draft.currentSelf?.writeup ??
    state.onboarding?.currentSelf?.writeup ?? '';
  const currentDomains = draft.currentSelf?.domains ?? state.onboarding?.currentSelf?.domains;
  const alignment = draft.quadrantGap?.alignment ?? state.onboarding?.quadrantGap?.alignment;
  if (stage === 'domains' || stage === 'current_self' ||
    stage === 'current_self_domains' || stage === 'quadrant_gap' ||
    stage === 'quadrant_actions') {
    if (!writeup) throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  if (stage === 'current_self' || stage === 'current_self_domains' ||
    stage === 'quadrant_gap' || stage === 'quadrant_actions') {
    if (!domains || DOMAINS.some((domain) => !domains[domain]?.trim())) {
      throw new HttpsError('invalid-argument', 'Complete the four Best Possible Self areas first.');
    }
  }
  if (stage === 'current_self_domains' || stage === 'quadrant_gap' ||
    stage === 'quadrant_actions') {
    if (!currentWriteup) {
      throw new HttpsError('invalid-argument', 'Write your Current Realistic Self first.');
    }
  }
  if ((stage === 'quadrant_gap' || stage === 'quadrant_actions') &&
    (!currentDomains || DOMAINS.some((domain) => !currentDomains[domain]?.trim()))) {
    throw new HttpsError('invalid-argument', 'Complete the four Current Realistic Self areas first.');
  }
  if (stage === 'quadrant_actions' &&
    DOMAINS.some((domain) => !alignment?.[domain]?.gapRating.userInput ||
      !alignment?.[domain]?.gapExisting.userInput?.trim())) {
    throw new HttpsError('invalid-argument',
      'Rate and describe the current gap in all four life areas.');
  }
}

function completeDomainMap(domains: DomainSummaries | undefined): domains is DomainSummaries {
  return !!domains && DOMAINS.every((domain) => !!domains[domain]?.trim());
}

/** Mirror a Current Self checkpoint into the analysis-facing onboarding map.
 * The draft still tracks which onboarding screen is next; only onboardingSavedAt
 * means the full onboarding has been submitted. */
export function materializeOnboardingProgress(
  state: Pick<StudyState, 'onboarding' | 'calendarByDate'>,
  input: OnboardingProgressInput,
  draft: OnboardingDraft,
): Profile | undefined {
  let onboarding = state.onboarding;
  let changed = false;
  if (!onboarding && draft.currentSelf?.writeup) {
    const best = draft.bestPossibleSelf;
    if (!best?.writeup || !completeDomainMap(best.domains)) {
      throw new HttpsError('failed-precondition', 'Complete Best Possible Self first.');
    }
    onboarding = {
      bestPossibleSelf: { writeup: best.writeup, domains: best.domains },
      calendarByDate: state.calendarByDate,
    };
    changed = true;
  }
  if (!onboarding) return undefined;
  const next: Profile = { ...onboarding };
  if (input.bestPossibleSelf?.writeup !== undefined ||
    completeDomainMap(input.bestPossibleSelf?.domains)) {
    next.bestPossibleSelf = {
      writeup: input.bestPossibleSelf?.writeup ?? onboarding.bestPossibleSelf.writeup,
      domains: completeDomainMap(input.bestPossibleSelf?.domains)
        ? input.bestPossibleSelf.domains : onboarding.bestPossibleSelf.domains,
    };
    changed = true;
  }
  if (input.currentSelf || (changed && draft.currentSelf?.writeup)) {
    const writeup = input.currentSelf?.writeup ?? draft.currentSelf?.writeup ??
      onboarding.currentSelf?.writeup;
    const savedDomains = onboarding.currentSelf?.domains
      ? Object.fromEntries(DOMAINS.map((domain) => [domain,
        onboarding.currentSelf?.domains[domain] === `Synthetic current situation for ${domain}.`
          ? '' : onboarding.currentSelf?.domains[domain] ?? '',
      ])) as DomainSummaries : undefined;
    const domains = Object.fromEntries(DOMAINS.map((domain) => [domain,
      input.currentSelf?.domains?.[domain] ?? draft.currentSelf?.domains?.[domain] ??
        savedDomains?.[domain] ?? '',
    ])) as DomainSummaries;
    if (writeup?.trim()) {
      next.currentSelf = { writeup, domains };
      changed = true;
    }
  }
  if (input.quadrantGap) {
    const alignment = draft.quadrantGap?.alignment ?? input.quadrantGap.alignment ??
      onboarding.quadrantGap?.alignment;
    const importanceOrder = draft.quadrantGap?.importanceOrder ?? input.quadrantGap.importanceOrder ??
      onboarding.quadrantGap?.importanceOrder;
    const actions = draft.quadrantGap?.actions ?? input.quadrantGap.actions ??
      onboarding.quadrantGap?.actions;
    if (alignment && DOMAINS.every((domain) => alignment[domain]?.gapRating.userInput)) {
      next.quadrantGap = { alignment,
        ...(importanceOrder ? { importanceOrder } : {}),
        ...(actions ? { actions } : {}),
      };
      changed = true;
    }
  }
  return changed ? { ...next, calendarByDate: state.calendarByDate } : undefined;
}

export function completedOnboarding(
  state: StudyState, data: admin.firestore.DocumentData | undefined,
): boolean {
  if (state.onboardingSavedAt) return true;
  // Schema 2/3 completed profiles predate onboardingSavedAt. New schema 4
  // checkpoints must always wait for the final onboarding submission.
  return Number(data?.['schemaVersion'] ?? 0) < 4 &&
    !!state.onboarding && !state.onboardingDraft;
}

export function parseDemographics(value: unknown): Demographics {
  const raw = asRecord(value);
  const selected = (field: 'gender' | 'education',
    choices: readonly string[]): string => {
    const answer = cleanText(raw[field], 80, field);
    if (!choices.includes(answer)) {
      throw new HttpsError('invalid-argument', `Choose a valid ${field} response.`);
    }
    return answer;
  };
  const birthDate = cleanText(raw['birthDate'], 10, 'birthDate');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  const parsedDate = match ? new Date(`${birthDate}T00:00:00Z`) : null;
  if (!parsedDate || !Number.isFinite(parsedDate.valueOf()) ||
    parsedDate.toISOString().slice(0, 10) !== birthDate) {
    throw new HttpsError('invalid-argument', 'Enter a valid birth date.');
  }
  const today = new Date();
  const years = today.getUTCFullYear() - parsedDate.getUTCFullYear() -
    (today.getUTCMonth() < parsedDate.getUTCMonth() ||
      (today.getUTCMonth() === parsedDate.getUTCMonth() &&
        today.getUTCDate() < parsedDate.getUTCDate()) ? 1 : 0);
  if (years < 18 || years > 120) {
    throw new HttpsError('invalid-argument', 'Enter a birth date for an adult participant.');
  }
  const country = cleanText(raw['country'], 20, 'country');
  if (country !== 'prefer_not_to_say' && !COUNTRY_CODES.has(country)) {
    throw new HttpsError('invalid-argument', 'Choose a valid country.');
  }
  return {
    birthDate,
    gender: selected('gender', [
      'woman', 'man', 'nonbinary', 'another_identity', 'prefer_not_to_say',
    ]),
    country,
    education: selected('education', [
      'high_school_or_less', 'some_college', 'bachelors', 'masters',
      'doctorate', 'other', 'prefer_not_to_say',
    ]),
  };
}

export function parseOnboardingProfile(value: unknown, previousActions?: QuadrantActions): Profile {
  const raw = asRecord(value);
  if (raw['adminSkipped'] === true) {
    throw new HttpsError('failed-precondition', 'Refresh the study to use the current admin skip.');
  }
  const rawBest = asRecord(raw['bestPossibleSelf']);
  const writeup = cleanText(rawBest['writeup'] ?? rawBest['essay'] ?? raw['essay'],
    12000, 'Best Possible Self');
  if (!writeup) {
    throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  const rawDomains = asRecord(rawBest['domains'] ?? raw['domains']);
  const domains = Object.fromEntries(DOMAINS.map((domain) => [
    domain, cleanText(rawDomains[domain] ?? '', 3000, domain),
  ])) as DomainSummaries;
  let currentSelf: Profile['currentSelf'];
  if (raw['currentSelf'] !== undefined) {
    const current = asRecord(raw['currentSelf']);
    const currentWriteup = cleanText(current['writeup'] ?? current['essay'],
      12000, 'Current Realistic Self');
    if (!currentWriteup) {
      throw new HttpsError('invalid-argument', 'Write your Current Realistic Self first.');
    }
    const currentDomains = asRecord(current['domains']);
    const parsedCurrentDomains = {} as DomainSummaries;
    for (const domain of DOMAINS) {
      const note = cleanText(currentDomains[domain] ?? '', 3000, `Current ${domain}`);
      if (!note) {
        throw new HttpsError('invalid-argument', `Describe your current ${domain} domain.`);
      }
      parsedCurrentDomains[domain] = note;
    }
    currentSelf = {
      writeup: currentWriteup,
      domains: parsedCurrentDomains,
    };
  }
  let quadrantGap: Profile['quadrantGap'];
  if (raw['quadrantGap'] !== undefined) {
    const gap = asRecord(raw['quadrantGap']);
    const alignment = parseValuesAlignment(gap, true);
    const importanceOrder = gap['importanceOrder'] === undefined
      ? undefined : parseImportanceOrder(gap['importanceOrder']);
    // Discovery-based challenges need no ranking. Keep saved rankings for older study runs.
    const actions = gap['actions'] === undefined ? previousActions : parseQuadrantActions(gap['actions'], true);
    quadrantGap = { alignment,
      ...(importanceOrder ? { importanceOrder } : {}),
      ...(actions ? { actions } : {}),
    };
  }
  return { bestPossibleSelf: { writeup, domains },
    ...(currentSelf ? { currentSelf } : {}),
    ...(quadrantGap ? { quadrantGap } : {}) };
}

export function parseCalendarEvents(value: unknown, selectedDateKey?: string): CalendarEvent[] {
  const maximum = selectedDateKey ? MAX_EVENTS_PER_DAY : 50;
  if (!Array.isArray(value) || value.length > maximum) {
    throw new HttpsError('invalid-argument', `Calendar must contain at most ${maximum} events.`);
  }
  const ids = new Set<string>();
  return value.map((item, index) => {
    const raw = asRecord(item);
    const id = cleanText(raw['id'], 120, `Event ${index + 1} ID`);
    const title = cleanText(raw['title'], 200, `Event ${index + 1} title`);
    const start = cleanText(raw['start'], 50, `Event ${index + 1} start`);
    const end = cleanText(raw['end'], 50, `Event ${index + 1} end`);
    const notes = cleanText(raw['notes'] ?? '', 1000, `Event ${index + 1} notes`);
    const dateKey = raw['dateKey'];
    if (selectedDateKey && dateKey !== selectedDateKey) {
      throw new HttpsError('invalid-argument',
        `Event ${index + 1} must belong to ${selectedDateKey}.`);
    }
    if (dateKey !== undefined && !isCalendarDateKey(dateKey)) {
      throw new HttpsError('invalid-argument', `Event ${index + 1} has invalid local date.`);
    }
    if (raw['adminSkipped'] !== undefined || id.startsWith('preview-admin-')) {
      throw new HttpsError('invalid-argument', 'Use the admin skip control to skip this calendar step.');
    }
    if (!id || !title || !start || !end || ids.has(id)) {
      throw new HttpsError('invalid-argument', `Event ${index + 1} is incomplete or repeated.`);
    }
    ids.add(id);
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new HttpsError('invalid-argument', `Event ${index + 1} has invalid times.`);
    }
    return { id, title, start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(), ...(notes ? { notes } : {}),
      ...(dateKey ? { dateKey } : {}) };
  });
}

/** Local clock times remain attached to the selected calendar date. A bedtime
 * at or earlier than the wake time is understood as after midnight. */
export function parseCalendarTiming(value: unknown): { wakeTime: string; bedTime: string } | undefined {
  const raw = asRecord(value);
  const hasWake = raw['wakeTime'] !== undefined;
  const hasBed = raw['bedTime'] !== undefined;
  if (!hasWake && !hasBed) return undefined;
  if (hasWake !== hasBed) {
    throw new HttpsError('invalid-argument', 'Enter both wake and bed times.');
  }
  const wakeTime = cleanText(raw['wakeTime'], 5, 'Wake time');
  const bedTime = cleanText(raw['bedTime'], 5, 'Bed time');
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!clock.test(wakeTime) || !clock.test(bedTime)) {
    throw new HttpsError('invalid-argument', 'Enter valid local wake and bed times.');
  }
  return { wakeTime, bedTime };
}

export function parseCalendarSetup(value: unknown): {
  dateKey: string; wakeTime: string; bedTime: string;
} {
  const raw = asRecord(value);
  const dateKey = raw['dateKey'];
  if (!isCalendarDateKey(dateKey)) {
    throw new HttpsError('invalid-argument', 'Choose a valid calendar date.');
  }
  const timing = parseCalendarTiming(raw);
  if (!timing) {
    throw new HttpsError('invalid-argument', 'Enter both wake and bed times.');
  }
  return { dateKey, ...timing };
}

export function normalizeStoredCalendarSetupDraft(value: unknown): CalendarSetupDraft | undefined {
  try {
    const draft = parseCalendarSetup(value);
    const savedAt = timestampIso(asRecord(value)['savedAt']);
    return savedAt ? { ...draft, savedAt } : undefined;
  } catch {
    return undefined;
  }
}

function parseSessionKey(value: unknown): SessionKey {
  if (typeof value !== 'string' || !SESSION_ORDER.includes(value as SessionKey)) {
    throw new HttpsError('invalid-argument', 'Unknown study session.');
  }
  return value as SessionKey;
}

function parseSessionData(value: unknown, maxLength = 80000): unknown {
  if (value === undefined || value === null) {
    throw new HttpsError('invalid-argument', 'Session response is missing.');
  }
  let encoded: string;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new HttpsError('invalid-argument', 'Session response is invalid.');
  }
  if (!encoded || encoded.length > maxLength) {
    throw new HttpsError('invalid-argument', 'Session response is too long.');
  }
  return JSON.parse(encoded) as unknown;
}

const REFLECTION_RATING_FIELDS = [
  'affectDuring', 'arousalDuring', 'meaningRating', 'alignment', 'affectNow', 'arousalNow',
] as const;
type ReflectionRatingField = (typeof REFLECTION_RATING_FIELDS)[number];
const REFLECTION_AFFECT_FIELDS = [
  'affectDuring', 'arousalDuring', 'affectNow', 'arousalNow',
] as const;

function hasRatings(value: Record<string, unknown>, fields: readonly ReflectionRatingField[]): boolean {
  return fields.every((field) => Number.isInteger(value[field]) &&
    (value[field] as number) >= 1 && (value[field] as number) <= 5);
}

function hasMeaningRating(value: Record<string, unknown>): boolean {
  return hasRatings(value, ['meaningRating']) || hasRatings(value, ['alignment']);
}

// Old tabs tracked skips while answering. New tabs declare their selection up
// front, so all chosen events must be answered even if more than three are chosen.
function reflectionSelection(value: unknown, savedEventIds: ReadonlySet<string>): Set<string> | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 3 || value.length > MAX_EVENTS_PER_DAY ||
      value.some(id => typeof id !== 'string' || !savedEventIds.has(id)) ||
      new Set(value).size !== value.length) {
    throw new HttpsError('invalid-argument', 'Choose at least three different events from your saved calendar.');
  }
  const selected = new Set<string>(value);
  return new Set([...savedEventIds].filter(id => selected.has(id)));
}

export function parseReflectionActiveDraft(
  value: unknown, savedEventIds: ReadonlySet<string>,
): Omit<ReflectionActiveDraft, 'updatedAt'> {
  const raw = asRecord(value);
  if (raw['affectSkipped'] !== undefined && raw['affectSkipped'] !== true) {
    throw new HttpsError('invalid-argument', 'Affect skip choice is invalid.');
  }
  const affectSkipped = raw['affectSkipped'] === true;
  const day = raw['day'];
  if (!isCalendarDateKey(day)) {
    throw new HttpsError('invalid-argument', 'Choose a saved reflection date.');
  }
  const phase = raw['phase'];
  if (phase !== 'during' && phase !== 'alignment' && phase !== 'now' && phase !== 'chat') {
    throw new HttpsError('invalid-argument', 'Choose a valid reflection step.');
  }
  if (affectSkipped && phase === 'now') {
    throw new HttpsError('invalid-argument',
      'Continue to the conversation after rating meaning.');
  }
  if (!plainRecord(raw['eventReflections'])) {
    throw new HttpsError('invalid-argument', 'Reflection ratings must be an object.');
  }
  const entries = Object.entries(raw['eventReflections']);
  const selection = reflectionSelection(raw['selectedEventIds'], savedEventIds);
  if (entries.length > 15) {
    throw new HttpsError('invalid-argument', 'Too many calendar events were rated.');
  }
  const eventReflections: ReflectionActiveDraft['eventReflections'] = {};
  for (const [eventId, value] of entries) {
    if (!savedEventIds.has(eventId) || !plainRecord(value)) {
      throw new HttpsError('invalid-argument', 'Rate events from the saved calendar date.');
    }
    const item: ReflectionActiveDraft['eventReflections'][string] = {};
    if (value['skipped'] !== undefined && value['skipped'] !== true) {
      throw new HttpsError('invalid-argument', 'The event skip choice is invalid.');
    }
    if (value['skipped'] === true) {
      if (REFLECTION_RATING_FIELDS.some((field) => value[field] != null) ||
        value['meaningNote'] != null) {
        throw new HttpsError('invalid-argument',
          'A skipped event cannot also contain ratings or meaning.');
      }
      eventReflections[eventId] = { skipped: true };
      continue;
    }
    for (const field of REFLECTION_RATING_FIELDS) {
      if (value[field] != null) {
        if (affectSkipped && field !== 'alignment' && field !== 'meaningRating') {
          throw new HttpsError('invalid-argument',
            'Remove affect ratings when choosing to skip affect questions.');
        }
        item[field] = rating(value[field], field);
      }
    }
    if (item.meaningRating !== undefined && item.alignment !== undefined) {
      throw new HttpsError('invalid-argument', 'Choose one meaning rating for each event.');
    }
    if (value['meaningNote'] != null) {
      if (item.meaningRating !== undefined) {
        throw new HttpsError('invalid-argument', 'Meaning notes belong to older reflections only.');
      }
      const note = cleanText(value['meaningNote'], 1000, 'Meaning note');
      if (note) item.meaningNote = note;
    }
    eventReflections[eventId] = item;
  }
  if (selection) {
    for (const id of savedEventIds) {
      if (selection.has(id) === (eventReflections[id]?.skipped === true)) {
        throw new HttpsError('invalid-argument', 'Check which events you chose before rating them.');
      }
      // Keep even an unanswered selected event attached to the calendar on resume.
      if (selection.has(id)) eventReflections[id] ??= {};
    }
  }
  const required = selection?.size ?? 3;
  const values = Object.values(eventReflections) as Record<string, unknown>[];
  const duringFields = ['affectDuring', 'arousalDuring'] as const;
  if (!affectSkipped && phase !== 'during' &&
    values.filter((item) => hasRatings(item, duringFields)).length < required) {
    throw new HttpsError('invalid-argument', selection
      ? 'Rate how each selected event felt first.' : 'Rate how at least three events felt first.');
  }
  if ((phase === 'now' || phase === 'chat') && values.filter((item) =>
    hasMeaningRating(item) && (affectSkipped || hasRatings(item, duringFields))).length < required) {
    throw new HttpsError('invalid-argument', selection
      ? 'Rate meaning for each selected event.' : 'Rate meaning for at least three events.');
  }
  if (!affectSkipped && phase === 'chat' && values.filter((item) =>
    hasMeaningRating(item) && hasRatings(item, REFLECTION_AFFECT_FIELDS)).length < required) {
    throw new HttpsError('invalid-argument', selection
      ? 'Finish all ratings for each selected event.' : 'Finish all ratings for at least three events.');
  }
  const messages = parseReflectionChatMessages(raw['messages']);
  if (phase !== 'chat' && messages.length) {
    throw new HttpsError('invalid-argument', 'Finish the ratings before chatting.');
  }
  return { day, phase, ...(affectSkipped ? { affectSkipped: true } : {}),
    ...(selection ? { selectedEventIds: [...selection] } : {}),
    eventReflections, ...(phase === 'chat' ? { messages } : {}) };
}

export function normalizeStoredReflectionActiveDraft(
  value: unknown, dayEvents: readonly CalendarEvent[],
): ReflectionActiveDraft | undefined {
  try {
    const updatedAt = timestampIso(asRecord(value)['updatedAt']);
    if (!updatedAt || !dayEvents.length) return undefined;
    const ids = new Set(dayEvents.map((event) => event.id));
    const parsed = parseReflectionActiveDraft(value, ids);
    // Only the turn function can author these fields. Ignore them on client checkpoints.
    const raw = asRecord(value);
    if (parsed.phase === 'chat' && parsed.messages?.length) {
      if (raw['comparison']) parsed.comparison = raw['comparison'] as ReflectionComparison;
      const text = raw['suggestedTakeaway'];
      if (typeof text === 'string' && text.length <= TAKEAWAY_LIMIT) parsed.suggestedTakeaway = text;
    }
    return { ...parsed, updatedAt };
  } catch {
    return undefined;
  }
}

export function validateActiveReflection(
  value: unknown, savedEventIds: ReadonlySet<string>,
): void {
  const raw = asRecord(value);
  if (raw['affectSkipped'] !== undefined && raw['affectSkipped'] !== true) {
    throw new HttpsError('invalid-argument', 'Affect skip choice is invalid.');
  }
  const affectSkipped = raw['affectSkipped'] === true;
  const selected = raw['events'];
  if (!Array.isArray(selected) || selected.length < 3 || selected.length > 15) {
    throw new HttpsError('invalid-argument', affectSkipped
      ? 'Rate meaning for at least three calendar events.'
      : 'Rate at least three calendar events.');
  }
  const seen = new Set<string>();
  for (const entry of selected) {
    const item = asRecord(entry);
    const eventId = item['eventId'];
    if (typeof eventId !== 'string' || !savedEventIds.has(eventId) || seen.has(eventId)) {
      throw new HttpsError('invalid-argument', 'Rate distinct events from the saved calendar date.');
    }
    seen.add(eventId);
    for (const field of REFLECTION_RATING_FIELDS) {
      if (item[field] != null) rating(item[field], field);
    }
    if (item['meaningRating'] != null && item['alignment'] != null) {
      throw new HttpsError('invalid-argument', 'Choose one meaning rating for each event.');
    }
    if (affectSkipped) {
      if (!hasMeaningRating(item) || REFLECTION_AFFECT_FIELDS.some((field) =>
        item[field] != null)) {
        throw new HttpsError('invalid-argument',
          'Skip affect questions and rate meaning for each chosen event.');
      }
    } else if (!hasMeaningRating(item) || !hasRatings(item, REFLECTION_AFFECT_FIELDS)) {
      throw new HttpsError('invalid-argument', 'Complete all five ratings for each chosen event.');
    }
    if (item['meaningNote'] != null) {
      if (item['meaningRating'] != null) {
        throw new HttpsError('invalid-argument', 'Meaning notes belong to older reflections only.');
      }
      cleanText(item['meaningNote'], 1000, 'Meaning note');
    }
  }
  const skippedEventIds = raw['skippedEventIds'];
  if (skippedEventIds !== undefined) {
    if (!Array.isArray(skippedEventIds) || skippedEventIds.length > 15 ||
      skippedEventIds.some((id) => typeof id !== 'string' ||
        !savedEventIds.has(id) || seen.has(id)) ||
      new Set(skippedEventIds).size !== skippedEventIds.length) {
      throw new HttpsError('invalid-argument',
        'Skipped events must be distinct calendar events that were not rated.');
    }
  }
  const selection = reflectionSelection(raw['selectedEventIds'], savedEventIds);
  if (selection && (!isDeepStrictEqual(selection, seen) ||
    (skippedEventIds?.length ?? 0) + seen.size !== savedEventIds.size)) {
    throw new HttpsError('invalid-argument', 'Submit ratings for each selected event and leave out only the others.');
  }
  const status = raw['chatStatus'];
  const messages = parseReflectionChatMessages(raw['messages']);
  if (status !== 'completed' && status !== 'unavailable') {
    throw new HttpsError('invalid-argument', 'Finish or explicitly bypass the reflection conversation.');
  }
  if (status === 'completed' && !completedReflectionChat(messages)) {
    throw new HttpsError('invalid-argument', 'Exchange at least one message with Eudia.');
  }
  // Older clients can still finish their existing conversations without a takeaway.
  if (raw['takeaway'] !== undefined) {
    const takeaway = asRecord(raw['takeaway']);
    const text = takeaway['text'];
    const confirmed = takeaway['status'] === 'confirmed' && typeof text === 'string' &&
      !!text.trim() && text.length <= TAKEAWAY_LIMIT && Object.keys(takeaway).length === 2;
    const dismissed = takeaway['status'] === 'dismissed' && Object.keys(takeaway).length === 1;
    if (!confirmed && !dismissed) {
      throw new HttpsError('invalid-argument', 'Confirm your takeaway or continue without one.');
    }
  }
}

interface BaselineEventReflection {
  eventId: string;
  skipped: boolean;
  reflection?: string;
}

interface BaselineReflection {
  day: string;
  eventReflections: BaselineEventReflection[];
}

/** A completed baseline explicitly accounts for every event, including wake
 * and sleep. The saved order follows the calendar, independent of client order. */
export function parseBaselineReflection(
  value: unknown, savedEventIds: ReadonlySet<string>,
): BaselineReflection {
  const response = asRecord(value);
  const day = response['day'];
  if (!isCalendarDateKey(day)) {
    throw new HttpsError('invalid-argument', 'Choose a saved reflection date.');
  }
  if (Object.keys(response).some((key) => key !== 'day' && key !== 'eventReflections' && key !== 'selectedEventIds')) {
    throw new HttpsError('invalid-argument', 'Day reflection contains an unsupported field.');
  }
  const selection = reflectionSelection(response['selectedEventIds'], savedEventIds);
  const entries = response['eventReflections'];
  if (!Array.isArray(entries) || entries.length !== savedEventIds.size || !savedEventIds.size) {
    throw new HttpsError('invalid-argument',
      'Reflect on or skip every calendar event before continuing.');
  }
  const byId = new Map<string, BaselineEventReflection>();
  for (const entry of entries) {
    if (!plainRecord(entry) || Object.keys(entry).some((key) =>
      key !== 'eventId' && key !== 'skipped' && key !== 'reflection')) {
      throw new HttpsError('invalid-argument', 'Event reflection has an unsupported field.');
    }
    const eventId = entry['eventId'];
    if (typeof eventId !== 'string' || !savedEventIds.has(eventId) || byId.has(eventId)) {
      throw new HttpsError('invalid-argument',
        'Reflect on distinct events from the saved calendar date.');
    }
    if (typeof entry['skipped'] !== 'boolean') {
      throw new HttpsError('invalid-argument',
        'Choose to reflect on or skip each calendar event.');
    }
    if (selection && selection.has(eventId) === entry['skipped']) {
      throw new HttpsError('invalid-argument', 'Reflect on each event you chose, or change your selection.');
    }
    if (entry['skipped']) {
      if (entry['reflection'] !== undefined &&
        (typeof entry['reflection'] !== 'string' || entry['reflection'].trim())) {
        throw new HttpsError('invalid-argument',
          'A skipped event cannot also have a reflection.');
      }
      byId.set(eventId, { eventId, skipped: true });
    } else {
      const reflection = cleanText(entry['reflection'], 2000, 'Event reflection');
      if (!reflection) {
        throw new HttpsError('invalid-argument',
          'Reflect on or skip every calendar event before continuing.');
      }
      byId.set(eventId, { eventId, skipped: false, reflection });
    }
  }
  // The non-skipped responses already identify the selection in a finished activity.
  return { day, eventReflections: [...savedEventIds].map((id) => byId.get(id)!) };
}

export function validateBaselineReflection(
  value: unknown, savedEventIds: ReadonlySet<string>,
): void {
  parseBaselineReflection(value, savedEventIds);
}

/** A whole-day note belongs to its original date, even when the admin later
 * chooses events on a different day. Only saved notes can be carried forward. */
export function parseBaselineReflectionEdit(
  value: unknown, previous: unknown, savedEventIds: ReadonlySet<string>,
): BaselineReflection | { day: string; reflection: string; reflectionDay?: string; eventReflections?: BaselineEventReflection[] } {
  const response = asRecord(value);
  const old = asRecord(previous);
  if (typeof old['reflection'] !== 'string') return parseBaselineReflection(value, savedEventIds);
  const { reflection: submitted, ...events } = response;
  const day = response['day'];
  if (!isCalendarDateKey(day)) {
    throw new HttpsError('invalid-argument', 'Choose a saved reflection date.');
  }
  const reflection = cleanText(submitted === undefined && Array.isArray(events['eventReflections'])
    ? old['reflection'] : submitted, 12000, 'Day reflection');
  if (!reflection) throw new HttpsError('invalid-argument', 'Reflect on your day before continuing.');
  const original = old['reflectionDay'] ?? old['day'];
  const note = { reflection, ...(isCalendarDateKey(original) && original !== day ? { reflectionDay: original } : {}) };
  // An open, old tab may edit only the note until event responses have been added.
  if (!Array.isArray(old['eventReflections']) && events['eventReflections'] === undefined) {
    if (Object.keys(events).some(key => key !== 'day')) {
      throw new HttpsError('invalid-argument', 'Day reflection contains an unsupported field.');
    }
    return { day, ...note };
  }
  return { ...parseBaselineReflection(events, savedEventIds), ...note };
}

function parseSurvey(key: SessionKey, value: unknown): SurveyAnswers {
  const raw = asRecord(value);
  if ('instrument' in raw) {
    try {
      return validateExitSurvey(key.split('_')[0] as Intervention, raw);
    } catch (error) {
      throw new HttpsError('invalid-argument',
        error instanceof Error ? error.message : 'Invalid exit survey.');
    }
  }
  // Older tabs can still finish the original four-item check-in.
  const legacyFields = ['helpful', 'relevant', 'clarity', 'motivation', 'comment'];
  if (Object.keys(raw).some((field) => !legacyFields.includes(field))) {
    throw new HttpsError('invalid-argument', 'Unknown survey format.');
  }
  const rating = (name: keyof SurveyAnswers): number => {
    const result = raw[name];
    if (typeof result !== 'number' || !Number.isInteger(result) || result < 1 || result > 7) {
      throw new HttpsError('invalid-argument', `${name} must be a 1–7 rating.`);
    }
    return result;
  };
  const comment = cleanText(raw['comment'] ?? '', 1000, 'Comment');
  return {
    helpful: rating('helpful'),
    relevant: rating('relevant'),
    clarity: rating('clarity'),
    motivation: rating('motivation'),
    ...(comment ? { comment } : {}),
  };
}

function parseComparativeFeedback(value: unknown): ComparativeFeedbackInput {
  const raw = asRecord(value);
  if ('instrument' in raw) {
    try {
      return parseComparativeAnswers(raw);
    } catch (error) {
      throw new HttpsError('invalid-argument',
        error instanceof Error ? error.message : 'Invalid comparative feedback.');
    }
  }
  // An older tab may still have the original preference form open.
  const legacyFields = ['preferredExercise', 'preferredConditionByExercise', 'comment'];
  if (Object.keys(raw).some(key => !legacyFields.includes(key))) {
    throw new HttpsError('invalid-argument', 'Unknown comparative survey format.');
  }
  const preferredExercise = raw['preferredExercise'];
  if (typeof preferredExercise !== 'string' ||
    !EXERCISES.includes(preferredExercise as Intervention)) {
    throw new HttpsError('invalid-argument', 'Choose a preferred exercise.');
  }
  const rawConditions = asRecord(raw['preferredConditionByExercise']);
  const preferredConditionByExercise = {} as Record<Intervention, 'baseline' | 'active' | 'same'>;
  for (const exercise of EXERCISES) {
    const choice = rawConditions[exercise];
    if (choice !== 'baseline' && choice !== 'active' && choice !== 'same') {
      throw new HttpsError('invalid-argument', `Compare both ${exercise} activities.`);
    }
    preferredConditionByExercise[exercise] = choice;
  }
  const comment = cleanText(raw['comment'] ?? '', 1000, 'Comparative comment');
  return {
    preferredExercise: preferredExercise as Intervention,
    preferredConditionByExercise,
    ...(comment ? { comment } : {}),
  };
}

type PartialOnboarding = {
  bestPossibleSelf?: { writeup?: string; domains?: DomainSummaries };
  currentSelf?: { writeup?: string; domains?: DomainSummaries };
  quadrantGap?: { alignment?: Partial<AlignmentMap>;
    importanceOrder?: Domain[]; actions?: QuadrantActions };
};

export function parseAdminSkipOnboarding(value: unknown): PartialOnboarding | undefined {
  if (value === undefined) return undefined;
  if (!plainRecord(value)) {
    throw new HttpsError('invalid-argument', 'Onboarding answers must be an object.');
  }
  const result: PartialOnboarding = {};
  for (const field of ['bestPossibleSelf', 'currentSelf'] as const) {
    if (value[field] === undefined) continue;
    if (!plainRecord(value[field])) {
      throw new HttpsError('invalid-argument', `${field} must be an object.`);
    }
    const raw = value[field] as Record<string, unknown>;
    const writeup = raw['writeup'] === undefined ? undefined
      : cleanText(raw['writeup'], 12000, field);
    const domains = raw['domains'] === undefined ? undefined
      : parseProgressDomains(raw['domains'], field);
    result[field] = {
      ...(writeup !== undefined ? { writeup } : {}),
      ...(domains ? { domains } : {}),
    };
  }
  if (value['quadrantGap'] !== undefined) {
    if (!plainRecord(value['quadrantGap'])) {
      throw new HttpsError('invalid-argument', 'Values map must be an object.');
    }
    const gap = value['quadrantGap'] as Record<string, unknown>;
    const hasLegacyAlignmentFields = ['suggestedAlignment', 'insights', 'editedGaps']
      .some((key) => gap[key] !== undefined);
    const alignment = gap['alignment'] === undefined && !hasLegacyAlignmentFields
      ? undefined : parseValuesAlignment({ ...gap, alignment: gap['alignment'] ?? {} });
    const importanceOrder = gap['importanceOrder'] === undefined ? undefined
      : parseImportanceOrder(gap['importanceOrder']);
    const actions = gap['actions'] === undefined ? undefined
      : parseQuadrantActions(gap['actions']);
    result.quadrantGap = {
      ...(alignment ? { alignment } : {}),
      ...(importanceOrder ? { importanceOrder } : {}),
      ...(actions ? { actions } : {}),
    };
  }
  return result;
}

function nonSyntheticPreviewText(value: string): string {
  return value.startsWith('Preview admin skip:') ||
    value === 'Synthetic current self response for preview testing.' ||
    value.startsWith('Synthetic preview summary for ') ||
    value.startsWith('Synthetic current situation for ') ||
    value === 'Synthetic preview values gap.' ? '' : value;
}

export function mergeSkippedOnboarding(
  state: StudyState, input: PartialOnboarding | undefined, oldAdminSkipped: boolean,
): Profile {
  const saved = state.onboarding;
  const draft = state.onboardingDraft;
  const text = (incoming: string | undefined, drafted: string | undefined,
    stored: string | undefined): string =>
    [incoming, drafted, stored]
      .map((value) => oldAdminSkipped ? nonSyntheticPreviewText(value ?? '') : value ?? '')
      .find((value) => value.length > 0) ?? '';
  const domains = (incoming: DomainSummaries | undefined, drafted: DomainSummaries | undefined,
    stored: DomainSummaries | undefined): DomainSummaries =>
    Object.fromEntries(DOMAINS.map((domain) => [domain,
      text(incoming?.[domain], drafted?.[domain], stored?.[domain]),
    ])) as DomainSummaries;
  const savedGap = saved?.quadrantGap;
  const draftedGap = draft?.quadrantGap;
  const incomingGap = input?.quadrantGap;
  const alignment = {
    ...savedGap?.alignment,
    ...draftedGap?.alignment,
    ...incomingGap?.alignment,
  };
  const importanceOrder = incomingGap?.importanceOrder ?? draftedGap?.importanceOrder ??
    savedGap?.importanceOrder;
  const actions = incomingGap?.actions || draftedGap?.actions || savedGap?.actions
    ? { ...savedGap?.actions, ...draftedGap?.actions, ...incomingGap?.actions }
    : undefined;
  return {
    bestPossibleSelf: {
      writeup: text(input?.bestPossibleSelf?.writeup, draft?.bestPossibleSelf?.writeup,
        saved?.bestPossibleSelf.writeup),
      domains: domains(input?.bestPossibleSelf?.domains, draft?.bestPossibleSelf?.domains,
        saved?.bestPossibleSelf.domains),
    },
    currentSelf: {
      writeup: text(input?.currentSelf?.writeup, draft?.currentSelf?.writeup,
        saved?.currentSelf?.writeup),
      domains: domains(input?.currentSelf?.domains, draft?.currentSelf?.domains,
        saved?.currentSelf?.domains),
    },
    quadrantGap: {
      alignment: alignment as AlignmentMap,
      ...(importanceOrder ? { importanceOrder } : {}),
      ...(actions ? { actions } : {}),
    },
    calendarByDate: state.calendarByDate,
  };
}

export const studyAdminSkipStep = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const step = raw['step'];
  if (!['onboarding', 'calendar', 'session', 'survey', 'comparative'].includes(String(step))) {
    throw new HttpsError('invalid-argument', 'Choose a valid step to skip.');
  }
  const key = step === 'session' || step === 'survey' ? parseSessionKey(raw['key']) : undefined;
  const onboardingInput = step === 'onboarding'
    ? parseAdminSkipOnboarding(raw['onboarding']) : undefined;
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    requirePreviewAdmin(request, state);
    const now = new Date().toISOString();
    const metadata = analysisMetadata(snap.data()).patch;
    if (step === 'onboarding') {
      if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
        throw new HttpsError('failed-precondition', 'Onboarding is locked after the first activity.');
      }
      const onboarding = mergeSkippedOnboarding(state, onboardingInput,
        asRecord(snap.data()?.['onboarding'])['adminSkipped'] === true);
      const patch = {
        onboarding, onboardingSavedAt: now, ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      ensureDocumentCapacity(snap.data(), patch);
      tx.update(ref, { ...patch,
        onboardingDraft: admin.firestore.FieldValue.delete() });
      return { ...state, onboarding, onboardingSavedAt: now, onboardingDraft: undefined };
    }
    if (!isEditableAdminRun(request, state) && !completedOnboarding(state, snap.data())) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    if (step === 'calendar') {
      if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
        throw new HttpsError('failed-precondition', 'Calendar is locked after the first activity.');
      }
      const patch = { calendarSkippedAt: now, ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp() };
      tx.update(ref, { ...patch,
        calendarSetupDraft: admin.firestore.FieldValue.delete() });
      return { ...state, calendarSkippedAt: now, calendarSetupDraft: undefined };
    }
    if (step === 'session' && key) {
      if (state.sessions[key]) return state;
      if (!state.calendarSkippedAt && !state.calendarEvents.length &&
        !Object.values(state.calendarByDate).some((day) => day.events?.length)) {
        throw new HttpsError('failed-precondition', 'Finish calendar first.');
      }
      const index = state.protocol.sessionOrder.indexOf(key);
      for (const prior of state.protocol.sessionOrder.slice(0, index)) {
        if (!sessionCompleteForProgress(prior, state.sessions[prior])) {
          throw new HttpsError('failed-precondition', 'Finish the previous activity first.');
        }
      }
      const survey = state.surveys.postIntervention[key];
      const saved: Session = { data: {}, completedAt: now, skippedAt: now,
        ...(survey ? { survey: survey.answers, surveySubmittedAt: survey.submittedAt } : {}),
      };
      const sessions = { ...state.sessions, [key]: saved };
      const patch = {
        sessions,
        sessionAnalysis: {
          ...asRecord(snap.data()?.['sessionAnalysis']),
          [key]: summarizeSession(key, now, {}, saved.survey, saved.surveySubmittedAt, now),
        },
        ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      ensureDocumentCapacity(snap.data(), patch);
      tx.update(ref, { ...patch,
        ...(key === 'reflection_active'
          ? { reflectionActiveDraft: admin.firestore.FieldValue.delete() } : {}),
        ...(key === 'challenge_active'
          ? { challengeActiveDraft: admin.firestore.FieldValue.delete() } : {}),
      });
      return { ...state, sessions,
        ...(key === 'reflection_active' ? { reflectionActiveDraft: undefined } : {}),
        ...(key === 'challenge_active' ? { challengeActiveDraft: undefined } : {}),
      };
    }
    if (step === 'survey' && key) {
      const session = state.sessions[key];
      if (!session) {
        throw new HttpsError('failed-precondition', 'Finish the activity first.');
      }
      if (session.surveySubmittedAt) return state;
      const survey: SubmittedSurvey<SurveyAnswers> = {
        answers: {} as SurveyAnswers, submittedAt: now, skippedAt: now,
      };
      const saved: Session = { ...session, survey: {} as SurveyAnswers,
        surveySubmittedAt: now };
      const sessions = { ...state.sessions, [key]: saved };
      const surveys: StudySurveys = {
        ...state.surveys,
        postIntervention: { ...state.surveys.postIntervention, [key]: survey },
      };
      const patch = {
        sessions,
        surveys,
        sessionAnalysis: {
          ...asRecord(snap.data()?.['sessionAnalysis']),
          [key]: summarizeSession(key, saved.completedAt, saved.data,
            undefined, now, saved.skippedAt),
        },
        ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      ensureDocumentCapacity(snap.data(), patch);
      tx.update(ref, patch);
      return { ...state, sessions, surveys };
    }
    if (!state.protocol.sessionOrder.every((sessionKey) =>
      sessionCompleteForProgress(sessionKey, state.sessions[sessionKey]))) {
      throw new HttpsError('failed-precondition', 'Finish all activities and their check-ins first.');
    }
    if (state.comparativeFeedback) return state;
    const feedback: ComparativeFeedback = { submittedAt: now, skippedAt: now };
    const comparative: SubmittedSurvey<ComparativeFeedbackInput> = {
      answers: {}, submittedAt: now, skippedAt: now,
    };
    const patch = {
      surveys: { ...state.surveys, comparative },
      comparativeFeedbackAnalysis: { submittedAt: now, skippedAt: now },
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...metadata,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.update(ref, patch);
    return { ...state, completedAt: now, comparativeFeedback: feedback,
      surveys: { ...state.surveys, comparative } };
  });
});

export const studyGetState = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const ref = runRef(uid);
  const adminSession = isStudyAdmin(request);
  // Admin preview ignores Prolific URL data, even when the admin button is
  // opened from a paid launch page.
  const launchContext = adminSession ? null
    : parseLaunchContext(asRecord(request.data)['launchContext']);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const state = await stateFromSnapshot(tx, uid, snap);
      rejectAdminPaidRun(request, state);
      if (!adminSession) {
        const storedPid = canonicalProlificPid(state.participant?.prolificPid);
        if (!storedPid || !['prolific', 'preview'].includes(state.participant?.source ?? '')) {
          throw new HttpsError('failed-precondition',
            'This study account has conflicting participant details. Contact the study team.');
        }
        if (launchContext && (launchContext.prolificPid !== storedPid ||
          state.participant?.source !== 'prolific')) {
          throw new HttpsError('failed-precondition',
            'This ID cannot be used for this Prolific launch. Contact the study team.');
        }
      } else if (state.participant?.source !== 'preview') {
        throw new HttpsError('permission-denied', 'Admin accounts can use preview runs only.');
      }
      const { patch } = analysisMetadata(snap.data());
      if (Object.keys(patch).length) tx.set(ref, patch, { merge: true });
      return state;
    }
    if (!adminSession) {
      throw new HttpsError('failed-precondition', 'Sign in with a Prolific ID to start the study.');
    }
    const analysisRunId = randomBytes(16).toString('hex');
    const protocol = buildProtocol(EXERCISES, 'fixed_admin');
    const participant: Participant = { source: 'preview' };
    const state = { ...emptyState(), protocol, participant,
      startedAt: new Date().toISOString() };
    tx.create(ref, {
      schemaVersion: 5,
      analysisRunId,
      protocol: protocolForStorage(protocol),
      participant,
      startedAt: admin.firestore.FieldValue.serverTimestamp(),
      sessions: {},
      surveys: { postIntervention: {} },
      sessionAnalysis: {},
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return state;
  });
});

export const studySaveDemographics = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const demographics = parseDemographics(raw['data']);
  const providedPid = raw['prolificPid'] === undefined ? undefined
    : canonicalProlificPid(raw['prolificPid']);
  if (providedPid === null) {
    throw new HttpsError('invalid-argument', 'Invalid Prolific participant ID.');
  }
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (isStudyAdmin(request) && providedPid) {
      throw new HttpsError('permission-denied', 'Admin preview cannot attach a participant ID.');
    }
    const existing = state.participant ?? {
      source: state.launchContext ? 'prolific' as const : 'preview' as const,
      ...(state.launchContext?.prolificPid
        ? { prolificPid: state.launchContext.prolificPid } : {}),
    };
    if (providedPid && existing.prolificPid && providedPid !== existing.prolificPid) {
      throw new HttpsError('failed-precondition',
        'This participant ID differs from the one already saved.');
    }
    if (!isStudyAdmin(request) && (!existing.prolificPid ||
      !canonicalProlificPid(existing.prolificPid))) {
      throw new HttpsError('failed-precondition',
        'This study account has no valid Prolific ID. Sign in again.');
    }
    if (existing.demographics &&
      JSON.stringify(existing.demographics) === JSON.stringify(demographics)) return state;
    if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition',
        'Participant details are locked after the first activity.');
    }
    const participant: Participant = {
      ...existing,
      ...(providedPid ? { prolificPid: providedPid } : {}),
      demographics,
    };
    if (JSON.stringify(participant) === JSON.stringify(state.participant)) return state;
    const patch = {
      participant,
      ...analysisMetadata(snap.data()).patch,
      schemaVersion: 5,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
    return { ...state, participant };
  });
});

export const studyLogEvent = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const name = parseEventName(raw['name']);
  const metadata = parseEventMetadata(name, raw['metadata']);
  const db = admin.firestore();
  const ref = runRef(uid);
  const quotaRef = db.collection('studyEventQuota').doc(uid);
  const eventRef = ref.collection('events').doc();
  await db.runTransaction(async (tx) => {
    const [runSnap, quotaSnap] = await Promise.all([tx.get(ref), tx.get(quotaRef)]);
    if (!runSnap.exists) {
      throw new HttpsError('failed-precondition', 'Open the study before logging events.');
    }
    const state = stateFrom(runSnap.data());
    rejectAdminPaidRun(request, state);
    if (name === 'admin_skip') requirePreviewAdmin(request, state);
    const quota = asRecord(quotaSnap.data());
    const total = Number(quota['total'] ?? 0);
    if (!Number.isFinite(total) || total >= 500) {
      throw new HttpsError('resource-exhausted', 'Study event limit reached.');
    }
    const now = Date.now();
    const minuteStart = Number(quota['minuteStart'] ?? 0);
    const minuteCount = now - minuteStart < 60000 ? Number(quota['minuteCount'] ?? 0) : 0;
    if (!Number.isFinite(minuteCount) || minuteCount >= 60) {
      throw new HttpsError('resource-exhausted', 'Too many study events.');
    }
    const analysis = analysisMetadata(runSnap.data());
    if (Object.keys(analysis.patch).length) tx.set(ref, analysis.patch, { merge: true });
    tx.create(eventRef, {
      analysisRunId: analysis.id,
      name,
      metadata,
      protocolVersion: 1,
      recordedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.set(quotaRef, {
      total: total + 1,
      minuteStart: minuteCount === 0 ? now : minuteStart,
      minuteCount: minuteCount + 1,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  return { ok: true };
});

export const studySaveOnboardingProgress = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const input = parseOnboardingProgress(asRecord(request.data)['data']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isStudyAdmin(request) && state.protocol.assignmentStrategy !== 'legacy_fixed' &&
      !state.participant?.demographics) {
      throw new HttpsError('failed-precondition', 'Complete participant details first.');
    }
    if (input.bestPossibleSelf?.writeup?.startsWith('Preview admin skip:')) {
      throw new HttpsError('failed-precondition', 'Refresh the study to use the current admin skip.');
    }
    if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Onboarding is locked after the first session.');
    }
    const onboardingDraft = mergeOnboardingProgress(state, input, new Date().toISOString());
    validateOnboardingProgressStage(state, onboardingDraft);
    const onboarding = materializeOnboardingProgress(state, input, onboardingDraft);
    const patch = {
      onboardingDraft,
      ...(onboarding ? { onboarding } : {}),
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    // Replace each top-level map to avoid retaining fields removed from a draft.
    tx.set(ref, patch, { mergeFields: Object.keys(patch) });
    return { ...state, onboardingDraft, ...(onboarding ? { onboarding } : {}) };
  });
});

export const studySaveBestPossibleSelfDraft = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const draftInput = parseBestPossibleSelfDraft(asRecord(request.data)['data']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isStudyAdmin(request) && state.protocol.assignmentStrategy !== 'legacy_fixed' &&
      !state.participant?.demographics) {
      throw new HttpsError('failed-precondition', 'Complete participant details first.');
    }
    if (draftInput.writeup.startsWith('Preview admin skip:')) {
      throw new HttpsError('invalid-argument', 'Use the admin skip control to skip this step.');
    }
    if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Onboarding is locked after the first session.');
    }
    const bestPossibleSelf: BestPossibleSelfDraft = {
      ...draftInput, updatedAt: new Date().toISOString(),
    };
    if (state.onboarding) {
      const onboarding = {
        ...state.onboarding,
        bestPossibleSelf: {
          writeup: draftInput.writeup,
          domains: draftInput.domains ?? state.onboarding.bestPossibleSelf.domains,
        },
      };
      const patch = {
        onboarding,
        ...analysisMetadata(snap.data()).patch,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      ensureDocumentCapacity(snap.data(), patch);
      tx.update(ref, { ...patch,
        onboardingDraft: admin.firestore.FieldValue.delete() });
      return { ...state, onboarding, onboardingDraft: undefined };
    }
    const onboardingDraft: OnboardingDraft = {
      ...state.onboardingDraft, bestPossibleSelf,
    };
    const patch = {
      onboardingDraft,
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    // Replace the draft map as one field so removed legacy values
    // does not leave old values behind in Firestore's recursive merge.
    tx.set(ref, patch, { mergeFields: Object.keys(patch) });
    return { ...state, onboardingDraft };
  });
});

export const studySaveOnboarding = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const input = asRecord(request.data)['data'];
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    const profile = parseOnboardingProfile(input,
      state.onboarding?.quadrantGap?.actions ?? state.onboardingDraft?.quadrantGap?.actions);
    if (!isStudyAdmin(request) && state.protocol.assignmentStrategy !== 'legacy_fixed' &&
      !state.participant?.demographics) {
      throw new HttpsError('failed-precondition', 'Complete participant details first.');
    }
    if (state.protocol.assignmentStrategy !== 'legacy_fixed' &&
      (!profile.currentSelf || !profile.quadrantGap)) {
      throw new HttpsError('invalid-argument',
        'Complete Current Realistic Self and the four life-domain alignment ratings.');
    }
    if (profile.bestPossibleSelf.writeup.startsWith('Preview admin skip:')) {
      throw new HttpsError('invalid-argument', 'Use the admin skip control to skip onboarding.');
    }
    if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Onboarding is locked after the first session.');
    }
    const storedOnboarding = { ...profile, calendarByDate: state.calendarByDate };
    const next = { ...state, onboarding: storedOnboarding };
    delete next.onboardingDraft;
    const patch = {
      onboarding: storedOnboarding,
      onboardingSavedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.update(ref, { ...patch,
      onboardingDraft: admin.firestore.FieldValue.delete() });
    return { ...next, onboardingSavedAt: new Date().toISOString() };
  });
});

export const studySaveCalendarEvents = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const events = parseCalendarEvents(asRecord(request.data)['events']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    if (Number(snap.data()?.['schemaVersion']) >= 2) {
      throw new HttpsError('failed-precondition', 'Save a dated calendar day instead.');
    }
    rejectAdminPaidRun(request, state);
    if (!completedOnboarding(state, snap.data())) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    if (!isEditableAdminRun(request, state) && Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Calendar is locked after the first session.');
    }
    const next = { ...state, calendarEvents: events };
    const patch = {
      calendarEvents: events,
      calendarSavedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
    return next;
  });
});

export const studySaveCalendarSetup = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const setup = parseCalendarSetup(request.data);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isEditableAdminRun(request, state) && !completedOnboarding(state, snap.data())) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    const existing = state.calendarByDate[setup.dateKey];
    if (!isEditableAdminRun(request, state) && existing &&
      reflectionUsesDate(state.sessions as Record<string, unknown>, setup.dateKey)) {
      throw new HttpsError('failed-precondition',
        'This calendar day is locked because a reflection used it.');
    }
    if (!existing && Object.keys(state.calendarByDate).length >= MAX_CALENDAR_DAYS) {
      throw new HttpsError('resource-exhausted', 'Calendar day limit reached.');
    }
    if (state.calendarSetupDraft?.dateKey === setup.dateKey &&
      state.calendarSetupDraft.wakeTime === setup.wakeTime &&
      state.calendarSetupDraft.bedTime === setup.bedTime) return state;
    const calendarSetupDraft = { ...setup, savedAt: new Date().toISOString() };
    const patch = { calendarSetupDraft,
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { mergeFields: Object.keys(patch) });
    return { ...state, calendarSetupDraft };
  });
});

export const studySaveCalendarDate = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const dateKey = raw['dateKey'];
  if (!isCalendarDateKey(dateKey)) {
    throw new HttpsError('invalid-argument', 'Choose a valid calendar date.');
  }
  const events = parseCalendarEvents(raw['events'], dateKey);
  const timing = parseCalendarTiming(raw);
  if (!events.length) {
    throw new HttpsError('invalid-argument', 'Add at least one calendar event.');
  }
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isEditableAdminRun(request, state) && !completedOnboarding(state, snap.data())) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    const existing = state.calendarByDate[dateKey];
    const dayTiming = timing ?? (existing?.wakeTime && existing?.bedTime
      ? { wakeTime: existing.wakeTime, bedTime: existing.bedTime } : undefined);
    if (existing && JSON.stringify(existing.events) === JSON.stringify(events) &&
      existing.wakeTime === dayTiming?.wakeTime && existing.bedTime === dayTiming?.bedTime &&
      !state.calendarSetupDraft) return state;
    if (existing && reflectionUsesDate(state.sessions as Record<string, unknown>, dateKey) &&
      !isEditableAdminRun(request, state)) {
      throw new HttpsError('failed-precondition',
        'This calendar day is locked because a reflection used it.');
    }
    if (existing && isEditableAdminRun(request, state)) {
      const referenced = reflectionReferencedEventIds(
        state.sessions as Record<string, unknown>, state.reflectionActiveDraft, dateKey);
      const newIds = new Set(events.map((event) => event.id));
      if (Array.isArray(asRecord(state.sessions.reflection_baseline?.data)['eventReflections']) &&
        asRecord(state.sessions.reflection_baseline?.data)['day'] === dateKey &&
        !sameEventIdSet(existing.events, events)) {
        throw new HttpsError('failed-precondition',
          'This reflection covers every calendar event. Keep the same events while editing this day.');
      }
      if ([...referenced].some((id) => !newIds.has(id))) {
        throw new HttpsError('failed-precondition',
          'An event used by a saved reflection cannot be removed. Edit its details instead.');
      }
    }
    if (!existing && Object.keys(state.calendarByDate).length >= MAX_CALENDAR_DAYS) {
      throw new HttpsError('resource-exhausted', 'Calendar day limit reached.');
    }
    const now = new Date().toISOString();
    const day: CalendarDay = { events, savedAt: existing?.savedAt ?? now,
      ...(existing ? { editedAt: now } : {}), ...dayTiming };
    const calendarByDate = { ...state.calendarByDate, [dateKey]: day };
    const onboarding = { ...state.onboarding, calendarByDate };
    const next = { ...state, onboarding, calendarByDate,
      calendarSetupDraft: undefined };
    const patch = {
      onboarding,
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.update(ref, { ...patch,
      calendarSetupDraft: admin.firestore.FieldValue.delete() });
    return next;
  });
});

/** Correct the calendar attached to a completed day reflection. Event IDs used
 * by another reflection stay in place, so its saved ratings remain joinable. */
export const studyUpdateReflectionCalendarDate = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const dateKey = raw['dateKey'];
  if (!isCalendarDateKey(dateKey)) {
    throw new HttpsError('invalid-argument', 'Choose a valid calendar date.');
  }
  const events = parseCalendarEvents(raw['events'], dateKey);
  const timing = parseCalendarTiming(raw);
  if (!events.length) {
    throw new HttpsError('invalid-argument', 'Keep at least one calendar event.');
  }
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isEditableAdminRun(request, state)) {
      throw new HttpsError('permission-denied', 'Only preview admins can edit a completed reflection’s calendar.');
    }
    const baseline = state.sessions.reflection_baseline;
    if (!baseline?.completedAt || baseline.skippedAt ||
      asRecord(baseline.data)['day'] !== dateKey) {
      throw new HttpsError('failed-precondition',
        'Edit the calendar date used by your saved day reflection.');
    }
    const existing = state.calendarByDate[dateKey];
    if (!state.onboarding || !existing) {
      throw new HttpsError('failed-precondition', 'Save this calendar date first.');
    }
    const dayTiming = timing ?? (existing.wakeTime && existing.bedTime
      ? { wakeTime: existing.wakeTime, bedTime: existing.bedTime } : undefined);
    if (JSON.stringify(existing.events) === JSON.stringify(events) &&
      existing.wakeTime === dayTiming?.wakeTime &&
      existing.bedTime === dayTiming?.bedTime) return state;
    const oldIds = new Set(existing.events.map((event) => event.id));
    const newIds = new Set(events.map((event) => event.id));
    // Each per-event baseline answers exactly this set. Editing event details is
    // fine; adding or removing one would leave a completed response incomplete.
    if (Array.isArray(asRecord(baseline.data)['eventReflections']) &&
      !sameEventIdSet(existing.events, events)) {
      throw new HttpsError('failed-precondition',
        'This reflection covers every calendar event. Keep the same events while editing this day.');
    }
    const referenced = reflectionReferencedEventIds(
      state.sessions as Record<string, unknown>, state.reflectionActiveDraft, dateKey);
    for (const id of referenced) {
      if (oldIds.has(id) && !newIds.has(id)) {
        throw new HttpsError('failed-precondition',
          'This event is used by a reflection. Edit its details instead of removing it.');
      }
    }
    const day: CalendarDay = { events, savedAt: existing.savedAt,
      editedAt: new Date().toISOString(), ...dayTiming };
    const calendarByDate = { ...state.calendarByDate, [dateKey]: day };
    const onboarding = { ...state.onboarding, calendarByDate };
    const metadata = analysisMetadata(snap.data()).patch;
    const patch = { onboarding, ...metadata,
      updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    ensureDocumentCapacity(snap.data(), patch);
    tx.update(ref, patch);
    return { ...state, onboarding, calendarByDate };
  });
});

export const studySaveReflectionActiveDraft = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(asRecord(request.data)['data']);
  const dateKey = raw['day'];
  if (!isCalendarDateKey(dateKey)) {
    throw new HttpsError('invalid-argument', 'Choose a saved reflection date.');
  }
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    const editableAdmin = isEditableAdminRun(request, state);
    if ((!editableAdmin && !completedOnboarding(state, snap.data())) ||
      (!editableAdmin && !sessionCompleteForProgress('reflection_baseline', state.sessions.reflection_baseline))) {
      throw new HttpsError('failed-precondition', 'Finish Version 1 and its check-in first.');
    }
    if (!editableAdmin && (state.sessions.reflection_active?.completedAt || state.completedAt)) {
      throw new HttpsError('failed-precondition', 'This reflection is already finished.');
    }
    const dayEvents = state.calendarByDate[dateKey]?.events ??
      (Object.keys(state.calendarByDate).length === 0 ? state.calendarEvents : []);
    if (!dayEvents.length) {
      throw new HttpsError('failed-precondition', 'Save this calendar date first.');
    }
    const previous = state.reflectionActiveDraft;
    const input = previous?.day === dateKey && previous.selectedEventIds && raw['selectedEventIds'] === undefined
      ? { ...raw, selectedEventIds: previous.selectedEventIds } : raw;
    const parsed = parseReflectionActiveDraft(input, new Set(dayEvents.map((event) => event.id)));
    if (parsed.phase === 'chat') {
      const savedMessages = previous?.phase === 'chat' && previous.day === parsed.day
        ? previous.messages ?? [] : [];
      const incomingMessages = parsed.messages ?? [];
      if ((!previous || previous.phase !== 'chat' || previous.day !== parsed.day) &&
        incomingMessages.length) {
        throw new HttpsError('failed-precondition',
          'Save your reflection ratings before starting the conversation.');
      }
      if (!reflectionChatPrefix(savedMessages, incomingMessages) ||
        incomingMessages.length > savedMessages.length + 1 ||
        (incomingMessages.length === savedMessages.length + 1 &&
          (incomingMessages.at(-1)?.role !== 'user' ||
            savedMessages.at(-1)?.role !== 'assistant'))) {
        throw new HttpsError('failed-precondition',
          'The reflection conversation changed in another tab. Reopen it to continue.');
      }
      if (savedMessages.length &&
        ((previous?.affectSkipped === true) !== (parsed.affectSkipped === true) ||
          !isDeepStrictEqual(previous?.eventReflections, parsed.eventReflections))) {
        throw new HttpsError('failed-precondition',
          'Return to the reflection steps before changing answers used in the conversation.');
      }
    }
    if (previous && previous.day === parsed.day && previous.phase === parsed.phase &&
      previous.affectSkipped === parsed.affectSkipped &&
      isDeepStrictEqual(previous.selectedEventIds, parsed.selectedEventIds) &&
      isDeepStrictEqual(previous.eventReflections, parsed.eventReflections) &&
      isDeepStrictEqual(previous.messages, parsed.messages)) return state;
    const reflectionActiveDraft: ReflectionActiveDraft = {
      ...parsed,
      ...(parsed.messages?.length && previous?.comparison ? { comparison: previous.comparison } : {}),
      updatedAt: new Date().toISOString(),
    };
    const patch = { reflectionActiveDraft, ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    ensureDocumentCapacity(snap.data(), patch);
    tx.update(ref, patch);
    return { ...state, reflectionActiveDraft };
  });
});

export const studyUpdateBaselineReflection = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const response = asRecord(parseSessionData(asRecord(request.data)['data']));
  const day = response['day'];
  if (!isCalendarDateKey(day)) {
    throw new HttpsError('invalid-argument', 'Choose a saved reflection date.');
  }
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isEditableAdminRun(request, state)) {
      throw new HttpsError('permission-denied', 'Only preview admins can edit a completed reflection.');
    }
    const previous = state.sessions.reflection_baseline;
    if (!previous?.completedAt || previous.skippedAt) {
      throw new HttpsError('failed-precondition', 'Finish Version 1 before editing it.');
    }
    const dayEvents = state.calendarByDate[day]?.events ??
      (Object.keys(state.calendarByDate).length === 0 ? state.calendarEvents : []);
    if (!dayEvents.length) {
      throw new HttpsError('failed-precondition', 'Save this calendar date first.');
    }
    const data = parseBaselineReflectionEdit(response, previous.data,
      new Set(dayEvents.map((event) => event.id)));
    const previousDay = asRecord(previous.data)['day'];
    const dayChanged = previousDay !== day;
    if (isDeepStrictEqual(previous.data, data)) return state;
    const editedAt = new Date().toISOString();
    const saved: Session = { ...previous, data, editedAt };
    const summary = summarizeSession('reflection_baseline', saved.completedAt, data,
      saved.survey, saved.surveySubmittedAt, saved.skippedAt);
    const metadata = analysisMetadata(snap.data()).patch;
    ensureDocumentCapacity(snap.data(), {
      sessions: { reflection_baseline: saved },
      sessionAnalysis: { reflection_baseline: summary }, ...metadata,
    });
    tx.update(ref, {
      'sessions.reflection_baseline': saved,
      'sessionAnalysis.reflection_baseline': summary,
      ...(dayChanged ? { reflectionActiveDraft: admin.firestore.FieldValue.delete() } : {}),
      ...metadata,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { ...state,
      sessions: { ...state.sessions, reflection_baseline: saved },
      ...(dayChanged ? { reflectionActiveDraft: undefined } : {}),
    };
  });
});

export const studySaveSession = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const key = parseSessionKey(raw['key']);
  // Both Challenge conversations can approach 80k plain characters. Leave
  // space for escaped punctuation and line breaks before per-field validation.
  const submittedData = parseSessionData(raw['data'], key === 'challenge_active' ? 160000 : undefined);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    const editableAdmin = isEditableAdminRun(request, state);
    // Rebuild the canonical response on each Firestore transaction attempt.
    let data = submittedData;
    const sessionData = asRecord(submittedData);
    if (sessionData['adminSkipped'] !== undefined || sessionData['preview'] === true) {
      throw new HttpsError('invalid-argument', 'Use the admin skip control to skip this activity.');
    }
    const previous = state.sessions[key];
    // A successful V2 save clears its working draft. A network retry must
    // still succeed without validating that now-deleted draft a second time.
    const selectedReflection = key === 'reflection_active' && sessionData['selectedEventIds'] !== undefined;
    if (previous?.completedAt && (key === 'challenge_active' || (key === 'reflection_active' && !selectedReflection))) {
      if (key === 'challenge_active' ? isChallengeSaveRetry(previous.data, sessionData)
        : isDeepStrictEqual(previous.data, data)) return state;
      if (!editableAdmin) throw new HttpsError('failed-precondition', 'Session already finished.');
    }
    if (!editableAdmin && !completedOnboarding(state, snap.data())) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    if (!editableAdmin && !state.calendarSkippedAt && !state.calendarEvents.length &&
      !Object.values(state.calendarByDate).some((day) =>
        Array.isArray(day.events) && day.events.length > 0)) {
      throw new HttpsError('failed-precondition', 'Save a calendar day first.');
    }
    if (key === 'reflection_baseline' || key === 'reflection_active') {
      const dateKey = sessionData['day'];
      if (!isCalendarDateKey(dateKey)) {
        throw new HttpsError('invalid-argument', 'Choose a saved reflection date.');
      }
      const datedEvents = state.calendarByDate[dateKey]?.events;
      const dayEvents = Array.isArray(datedEvents) ? datedEvents :
        Object.keys(state.calendarByDate).length === 0 ? state.calendarEvents : [];
      if (!dayEvents.length) {
        throw new HttpsError('failed-precondition', 'Save this calendar date first.');
      }
      const ids = new Set(dayEvents.map((event) => event.id));
      if (key === 'reflection_baseline') {
        data = editableAdmin && previous?.completedAt && !previous.skippedAt && Array.isArray(sessionData['eventReflections'])
          ? parseBaselineReflectionEdit(sessionData, previous.data, ids)
          : parseBaselineReflection(sessionData, ids);
      } else {
        validateActiveReflection(sessionData, ids);
        if (selectedReflection) {
          // Finished responses identify all chosen events by their ratings. Check
          // the selection before stripping it, including on a lost-response retry.
          const { selectedEventIds: _selection, ...answer } = sessionData;
          data = answer;
          if (previous?.completedAt && isDeepStrictEqual(previous.data, data)) return state;
          if (previous?.completedAt && !editableAdmin) {
            throw new HttpsError('failed-precondition', 'Session already finished.');
          }
        }
        const draft = state.reflectionActiveDraft;
        if (!draft || draft.day !== dateKey || draft.phase !== 'chat') {
          throw new HttpsError('failed-precondition',
            sessionData['affectSkipped'] === true
              ? 'Finish meaning ratings and the conversation first.'
              : 'Finish the reflection ratings and conversation first.');
        }
        if ((draft.affectSkipped === true) !== (sessionData['affectSkipped'] === true)) {
          throw new HttpsError('failed-precondition',
            'Your affect skip choice changed. Reopen the reflection before continuing.');
        }
        const submittedMessages = parseReflectionChatMessages(sessionData['messages']);
        if (sessionData['comparison'] !== undefined &&
          !isDeepStrictEqual(sessionData['comparison'], draft.comparison)) {
          throw new HttpsError('failed-precondition', 'The reflection comparison changed. Reopen the reflection.');
        }
        if (JSON.stringify(submittedMessages) !== JSON.stringify(draft.messages ?? [])) {
          throw new HttpsError('failed-precondition',
            'The reflection conversation changed. Reopen it before continuing.');
        }
        const rated = reflectionChatEvents(draft.eventReflections, dayEvents,
          draft.affectSkipped === true);
        const submitted = sessionData['events'] as Record<string, unknown>[];
        if (rated.length !== submitted.length || rated.some((event) => {
          const item = submitted.find((entry) => asRecord(entry)['eventId'] === event.eventId);
          const response = asRecord(item);
          return !item || REFLECTION_RATING_FIELDS.some((field) =>
            (response[field] ?? undefined) !== (event[field] ?? undefined)) ||
            (response['meaningNote'] ?? '') !== (event.meaningNote ?? '');
        })) {
          throw new HttpsError('failed-precondition',
            'The reflection ratings changed. Return to the ratings step before continuing.');
        }
        const skippedInDraft = Object.entries(draft.eventReflections)
          .filter(([, item]) => item.skipped === true)
          .map(([eventId]) => eventId).sort();
        const skippedSubmitted = Array.isArray(sessionData['skippedEventIds'])
          ? [...sessionData['skippedEventIds'] as string[]].sort() : [];
        if (JSON.stringify(skippedInDraft) !== JSON.stringify(skippedSubmitted)) {
          throw new HttpsError('failed-precondition',
            'The skipped events changed. Return to the ratings step before continuing.');
        }
      }
    }
    if (key === 'philosophy_active') {
      validatePhilosophyResponse(sessionData);
    }
    if (key === 'challenge_active') {
      data = validateChallengeFinalResponse(sessionData, state.challengeActiveDraft);
    }
    if (!editableAdmin) {
      const index = state.protocol.sessionOrder.indexOf(key);
      for (const prior of state.protocol.sessionOrder.slice(0, index)) {
        if (!sessionCompleteForProgress(prior, state.sessions[prior])) {
          throw new HttpsError('failed-precondition', 'Finish the previous activity first.');
        }
      }
    }
    // Lock the participant's response as soon as the activity is complete.
    if (previous?.completedAt) {
      if (!previous.skippedAt && isDeepStrictEqual(previous.data, data)) return state;
      if (!editableAdmin) throw new HttpsError('failed-precondition', 'Session already finished.');
    }
    const now = new Date().toISOString();
    const completedAt = previous?.completedAt ?? now;
    const survey = state.surveys.postIntervention[key];
    const saved: Session = editableAdmin ? {
      data, completedAt,
      ...(survey ? { survey: survey.answers, surveySubmittedAt: survey.submittedAt } : {}),
      ...(previous?.completedAt ? { editedAt: now } : {}),
    } : { data, completedAt };
    const sessions = {
      ...state.sessions,
      [key]: saved,
    };
    const next = { ...state, sessions,
      ...(key === 'reflection_active' ? { reflectionActiveDraft: undefined } : {}),
      ...(key === 'challenge_active' ? { challengeActiveDraft: undefined } : {}) };
    const summary: SessionAnalysis = summarizeSession(
      key, completedAt, data, saved.survey, saved.surveySubmittedAt,
    );
    const metadata = analysisMetadata(snap.data()).patch;
    const patch = {
      sessions: { [key]: saved },
      sessionAnalysis: { [key]: summary },
      ...metadata,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(key === 'reflection_active'
        ? { reflectionActiveDraft: admin.firestore.FieldValue.delete() } : {}),
      ...(key === 'challenge_active'
        ? { challengeActiveDraft: admin.firestore.FieldValue.delete() } : {}),
    };
    ensureDocumentCapacity(snap.data(), patch);
    if (editableAdmin) {
      tx.update(ref, {
        [`sessions.${key}`]: saved,
        [`sessionAnalysis.${key}`]: summary,
        ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(key === 'reflection_active'
          ? { reflectionActiveDraft: admin.firestore.FieldValue.delete() } : {}),
        ...(key === 'challenge_active'
          ? { challengeActiveDraft: admin.firestore.FieldValue.delete() } : {}),
      });
    } else {
      tx.set(ref, patch, { merge: true });
    }
    return next;
  });
});

export const studySaveSurvey = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const key = parseSessionKey(raw['key']);
  const answers = parseSurvey(key, raw['answers']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    const editableAdmin = isEditableAdminRun(request, state);
    const session = state.sessions[key];
    if (!session?.completedAt && !editableAdmin) {
      throw new HttpsError('failed-precondition', 'Finish this session before its survey.');
    }
    const previous = state.surveys.postIntervention[key];
    if (previous) {
      if (isDeepStrictEqual(previous.answers, answers)) return state;
      if (!editableAdmin) throw new HttpsError('failed-precondition', 'Survey already submitted.');
      if (isOlderExitSurvey(answers.instrument, previous.answers.instrument)) {
        throw new HttpsError('failed-precondition', 'Reload the study to edit this exit survey.');
      }
    }
    const submittedAt = previous && !previous.skippedAt && previous.answers.instrument === answers.instrument
      ? previous.submittedAt : new Date().toISOString();
    const canonicalSurvey: SubmittedSurvey<SurveyAnswers> = { answers, submittedAt };
    const surveys: StudySurveys = {
      ...state.surveys,
      postIntervention: { ...state.surveys.postIntervention, [key]: canonicalSurvey },
    };
    const metadata = analysisMetadata(snap.data()).patch;
    // An admin can inspect and save a survey before doing its activity. Only
    // create session completion and analysis records when the activity exists.
    if (!session?.completedAt) {
      ensureDocumentCapacity(snap.data(), { surveys, ...metadata });
      tx.update(ref, {
        [`surveys.postIntervention.${key}`]: canonicalSurvey,
        ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { ...state, surveys };
    }
    const saved: Session = {
      ...session, survey: answers, surveySubmittedAt: submittedAt,
    };
    const sessions = {
      ...state.sessions,
      [key]: saved,
    };
    const next = { ...state, sessions, surveys };
    const summary: SessionAnalysis = summarizeSession(
      key, saved.completedAt, saved.data, answers, saved.surveySubmittedAt,
      saved.skippedAt,
    );
    const patch = {
      ...(editableAdmin ? { sessions: { [key]: saved } } : {}),
      surveys: { postIntervention: { [key]: canonicalSurvey } },
      sessionAnalysis: { [key]: summary },
      ...metadata,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    if (editableAdmin) {
      tx.update(ref, {
        [`sessions.${key}`]: saved,
        [`surveys.postIntervention.${key}`]: canonicalSurvey,
        [`sessionAnalysis.${key}`]: summary,
        ...metadata,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      tx.set(ref, patch, { merge: true });
    }
    return next;
  });
});

/** Remove one admin preview activity and its check-in without touching the other five. */
export function resetEudiaTestSessionState(state: StudyState, key: SessionKey): StudyState {
  const sessions = { ...state.sessions };
  delete sessions[key];
  const postIntervention = { ...state.surveys.postIntervention };
  delete postIntervention[key];
  const surveys = { ...state.surveys, postIntervention };
  delete surveys.comparative;
  const next: StudyState = { ...state, sessions, surveys };
  delete next.completedAt;
  delete next.comparativeFeedback;
  if (key === 'reflection_active') delete next.reflectionActiveDraft;
  if (key === 'challenge_active') delete next.challengeActiveDraft;
  return next;
}

export const studyResetTestSession = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const key = parseSessionKey(asRecord(request.data)['key']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('failed-precondition', 'Open the study first.');
    const state = await stateFromSnapshot(tx, uid, snap);
    if (!isEditableAdminRun(request, state)) {
      throw new HttpsError('permission-denied',
        'Admins can reset activities only in their own preview runs.');
    }
    const next = resetEudiaTestSessionState(state, key);
    tx.update(ref, {
      [`sessions.${key}`]: admin.firestore.FieldValue.delete(),
      [`surveys.postIntervention.${key}`]: admin.firestore.FieldValue.delete(),
      [`sessionAnalysis.${key}`]: admin.firestore.FieldValue.delete(),
      ...(key === 'reflection_active'
        ? { reflectionActiveDraft: admin.firestore.FieldValue.delete() } : {}),
      ...(key === 'challenge_active'
        ? { challengeActiveDraft: admin.firestore.FieldValue.delete() } : {}),
      'surveys.comparative': admin.firestore.FieldValue.delete(),
      comparativeFeedback: admin.firestore.FieldValue.delete(),
      comparativeFeedbackAnalysis: admin.firestore.FieldValue.delete(),
      completedAt: admin.firestore.FieldValue.delete(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return next;
  });
});

export const studySaveComparativeFeedback = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const feedback = parseComparativeFeedback(asRecord(request.data)['data']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isEditableAdminRun(request, state) && !state.protocol.sessionOrder.every((key) =>
      sessionCompleteForProgress(key, state.sessions[key]))) {
      throw new HttpsError('failed-precondition', 'Finish all activities and their check-ins first.');
    }
    if (state.comparativeFeedback) {
      const { submittedAt: _submittedAt, ...saved } = state.comparativeFeedback;
      if (isDeepStrictEqual(saved, feedback)) return state;
      if (!isEditableAdminRun(request, state)) {
        throw new HttpsError('failed-precondition', 'Comparative feedback already submitted.');
      }
      if ((saved.instrument && !feedback.instrument) ||
          (saved.instrument === COMPARATIVE_INSTRUMENT && feedback.instrument !== COMPARATIVE_INSTRUMENT)) {
        throw new HttpsError('failed-precondition', 'Reload the study to edit comparative feedback.');
      }
    }
    const submittedAt = state.comparativeFeedback?.submittedAt ?? new Date().toISOString();
    const saved: ComparativeFeedback = { ...feedback, submittedAt };
    const canonicalSurvey: SubmittedSurvey<ComparativeFeedbackInput> = {
      answers: feedback, submittedAt,
    };
    const next = { ...state, comparativeFeedback: saved,
      completedAt: submittedAt,
      surveys: { ...state.surveys, comparative: canonicalSurvey } };
    const patch = {
      surveys: { comparative: canonicalSurvey },
      comparativeFeedbackAnalysis: feedback.instrument ? {
        instrument: feedback.instrument,
        gaps: feedback.gaps,
        ...(feedback.instrument === COMPARATIVE_INSTRUMENT
          ? { dimensions: feedback.dimensions } : { mechanisms: feedback.mechanisms }),
        initiative: feedback.initiative,
        followUpChoices: feedback.followUpChoices,
        complementarity: feedback.complementarity,
        submittedAt,
      } : {
        preferredExercise: feedback.preferredExercise,
        preferredConditionByExercise: feedback.preferredConditionByExercise,
        submittedAt,
      },
      ...analysisMetadata(snap.data()).patch,
      completedAt: state.completedAt ?? admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    if (isEditableAdminRun(request, state) && state.comparativeFeedback) {
      tx.update(ref, {
        'surveys.comparative': canonicalSurvey,
        comparativeFeedback: saved,
        comparativeFeedbackAnalysis: patch.comparativeFeedbackAnalysis,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } else {
      tx.set(ref, patch, { merge: true });
    }
    return next;
  });
});
