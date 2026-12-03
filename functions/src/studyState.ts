import * as admin from 'firebase-admin';
import { randomBytes } from 'node:crypto';
import { CallableRequest, HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  ANALYSIS_SCHEMA_VERSION, EXERCISES, PROTOCOL, SESSION_ORDER,
  buildProtocol, summarizeSession,
  type Intervention, type SessionAnalysis, type SessionKey, type StudyProtocol,
} from './studyAnalysis';
import {
  isCalendarDateKey, MAX_CALENDAR_DAYS, MAX_EVENTS_PER_DAY, reflectionUsesDate,
} from './studyCalendar';
import { COUNTRY_CODES } from './countryCodes';
import { isStudyAdmin, uidOrThrow } from './studyAuth';
import { canonicalProlificPid } from './studyParticipantLogin';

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
  'onboarding_quadrant_gap', 'calendar', 'session',
  'survey', 'comparative', 'complete',
] as const;
const AI_OPERATIONS = [
  'categorize_bps', 'categorize_current_self', 'recommend_philosopher', 'philosophy_turn',
  'generate_challenge', 'transcribe_bps',
] as const;
const OUTCOMES = ['success', 'error', 'done', 'partly', 'not_today'] as const;
const VISIBILITY_STATES = ['visible', 'hidden'] as const;

interface Profile {
  essay: string;
  domains: Record<(typeof DOMAINS)[number], string>;
  goal?: string;
  calendarByDate?: Record<string, CalendarDay>;
  currentSelf?: {
    essay: string;
    domains: Record<(typeof DOMAINS)[number], string>;
  };
  quadrantGap?: {
    alignment: Record<(typeof DOMAINS)[number], number>;
    largestGap: string;
  };
  adminSkipped?: true;
}

interface BestPossibleSelfDraft {
  essay: string;
  domains?: Profile['domains'];
  goal?: string;
  updatedAt: string;
}

const ONBOARDING_STAGES = [
  'intro', 'imagery', 'essay', 'domains', 'current_self',
  'current_self_domains', 'quadrant_gap',
] as const;
type OnboardingStage = (typeof ONBOARDING_STAGES)[number];

interface CurrentSelfProgress {
  essay?: string;
  domains?: Profile['domains'];
  updatedAt: string;
}

interface QuadrantGapProgress {
  alignment?: Record<(typeof DOMAINS)[number], number>;
  largestGap?: string;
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
  adminSkipped?: true;
}

interface CalendarDay {
  events: CalendarEvent[];
  savedAt: string;
}

interface SurveyAnswers {
  helpful: number;
  relevant: number;
  clarity: number;
  motivation: number;
  comment?: string;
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
}

interface StudySurveys {
  postIntervention: Partial<Record<SessionKey, SubmittedSurvey<SurveyAnswers>>>;
  comparative?: SubmittedSurvey<ComparativeFeedbackInput>;
}

interface ComparativeFeedback {
  preferredExercise: Intervention;
  preferredConditionByExercise: Record<Intervention, 'baseline' | 'active' | 'same'>;
  comment?: string;
  adminSkipped?: true;
  submittedAt: string;
}

type ComparativeFeedbackInput = Omit<ComparativeFeedback, 'submittedAt'>;

interface Session {
  data: unknown;
  completedAt: string;
  survey?: SurveyAnswers;
  surveySubmittedAt?: string;
}

interface StudyState {
  protocolVersion: 1;
  protocol: StudyProtocol;
  participant?: Participant;
  startedAt?: string;
  completedAt?: string;
  onboarding?: Profile;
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
  if (data?.['schemaVersion'] === undefined) {
    patch['schemaVersion'] = 3;
  }
  if (data?.['analysisSchemaVersion'] === undefined) {
    patch['analysisSchemaVersion'] = ANALYSIS_SCHEMA_VERSION;
  }
  if (data?.['protocol'] === undefined) patch['protocol'] = PROTOCOL;
  return { id, patch };
}

function emptyState(): StudyState {
  return {
    protocolVersion: 1, protocol: PROTOCOL,
    calendarEvents: [], calendarByDate: {}, sessions: {},
    surveys: { postIntervention: {} },
  };
}

function protocolFrom(data: admin.firestore.DocumentData | undefined): StudyProtocol {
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
  if (JSON.stringify(raw['sessionOrder']) !== JSON.stringify(protocol.sessionOrder) ||
    JSON.stringify(raw['conditionOrder']) !== JSON.stringify(protocol.conditionOrder)) {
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

function stateFrom(data: admin.firestore.DocumentData | undefined): StudyState {
  if (!data) return emptyState();
  const onboarding = data['onboarding'] as Profile | undefined;
  const onboardingDraft = data['onboardingDraft'] as OnboardingDraft | undefined;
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
        submittedAt: storedSurvey['submittedAt'] } : undefined;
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
  const canonicalComparativeSurvey = canonicalComparative['answers'] &&
    typeof canonicalComparative['submittedAt'] === 'string'
    ? { answers: canonicalComparative['answers'] as ComparativeFeedbackInput,
      submittedAt: canonicalComparative['submittedAt'] } : undefined;
  const legacyComparative = data['comparativeFeedback'] as ComparativeFeedback | undefined;
  const comparativeSurvey = canonicalComparativeSurvey ??
    (legacyComparative ? {
      answers: { ...legacyComparative, submittedAt: undefined } as ComparativeFeedbackInput,
      submittedAt: legacyComparative.submittedAt,
    } : undefined);
  const comparativeFeedback = comparativeSurvey
    ? { ...comparativeSurvey.answers, submittedAt: comparativeSurvey.submittedAt }
    : undefined;
  const rawParticipant = asRecord(data['participant']);
  const participant: Participant | undefined =
    rawParticipant['source'] === 'prolific' || rawParticipant['source'] === 'preview'
      ? rawParticipant as unknown as Participant : undefined;
  const startedAt = timestampIso(data['startedAt']) || timestampIso(data['createdAt']);
  const completedAt = timestampIso(data['completedAt']) ||
    legacyComparative?.submittedAt;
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
    protocolVersion: 1,
    protocol: protocolFrom(data),
    participant,
    ...(startedAt ? { startedAt } : {}),
    ...(completedAt ? { completedAt } : {}),
    onboarding,
    ...(onboardingDraft ? { onboardingDraft } : {}),
    calendarEvents: Array.isArray(data['calendarEvents'])
      ? data['calendarEvents'] as CalendarEvent[] : [],
    calendarByDate: asRecord(asRecord(onboarding)['calendarByDate']) as Record<string, CalendarDay>,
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

function plainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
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

function cleanText(value: unknown, max: number, name: string): string {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${name} must be text.`);
  }
  const text = value.trim();
  if (text.length > max) {
    throw new HttpsError('invalid-argument', `${name} is too long.`);
  }
  return text;
}

export function parseBestPossibleSelfDraft(value: unknown): Omit<BestPossibleSelfDraft, 'updatedAt'> {
  const raw = asRecord(value);
  const essay = cleanText(raw['essay'], 12000, 'Best Possible Self');
  if (!essay) {
    throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  let domains: Profile['domains'] | undefined;
  if (raw['domains'] !== undefined) {
    if (!plainRecord(raw['domains'])) {
      throw new HttpsError('invalid-argument', 'Best Possible Self domains must be an object.');
    }
    const rawDomains = raw['domains'];
    domains = Object.fromEntries(DOMAINS.map((domain) => [
      domain, cleanText(rawDomains[domain] ?? '', 3000, domain),
    ])) as Profile['domains'];
  }
  const goal = raw['goal'] === undefined ? '' : cleanText(raw['goal'], 1000, 'Goal');
  return { essay, ...(domains ? { domains } : {}), ...(goal ? { goal } : {}) };
}

interface OnboardingProgressInput {
  stage: OnboardingStage;
  essay?: string;
  domains?: Profile['domains'];
  goal?: string;
  currentSelf?: Omit<CurrentSelfProgress, 'updatedAt'>;
  quadrantGap?: Omit<QuadrantGapProgress, 'updatedAt'>;
}

function parseProgressDomains(value: unknown, name: string): Profile['domains'] | undefined {
  if (!plainRecord(value)) {
    throw new HttpsError('invalid-argument', `${name} domains must be an object.`);
  }
  const domains = Object.fromEntries(DOMAINS.map((domain) => [
    domain, cleanText(value[domain] ?? '', 3000, `${name} ${domain}`),
  ])) as Profile['domains'];
  return domains;
}

export function parseOnboardingProgress(value: unknown): OnboardingProgressInput {
  const raw = asRecord(value);
  const stage = raw['stage'];
  if (!ONBOARDING_STAGES.includes(stage as OnboardingStage)) {
    throw new HttpsError('invalid-argument', 'Choose a valid onboarding stage.');
  }
  const essay = raw['essay'] === undefined
    ? '' : cleanText(raw['essay'], 12000, 'Best Possible Self');
  const domains = raw['domains'] === undefined
    ? undefined : parseProgressDomains(raw['domains'], 'Best Possible Self');
  const goal = raw['goal'] === undefined ? '' : cleanText(raw['goal'], 1000, 'Goal');
  let currentSelf: OnboardingProgressInput['currentSelf'];
  if (raw['currentSelf'] !== undefined) {
    if (!plainRecord(raw['currentSelf'])) {
      throw new HttpsError('invalid-argument', 'Current Realistic Self must be an object.');
    }
    const current = raw['currentSelf'];
    const currentEssay = current['essay'] === undefined
      ? '' : cleanText(current['essay'], 12000, 'Current Realistic Self');
    const currentDomains = current['domains'] === undefined
      ? undefined : parseProgressDomains(current['domains'], 'Current Realistic Self');
    if (currentEssay || currentDomains) {
      currentSelf = {
        ...(currentEssay ? { essay: currentEssay } : {}),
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
    let alignment: Record<(typeof DOMAINS)[number], number> | undefined;
    if (gap['alignment'] !== undefined) {
      if (!plainRecord(gap['alignment'])) {
        throw new HttpsError('invalid-argument', 'Values map alignment must be an object.');
      }
      alignment = {} as Record<(typeof DOMAINS)[number], number>;
      for (const domain of DOMAINS) {
        const score = gap['alignment'][domain];
        if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) {
          throw new HttpsError('invalid-argument', `${domain} alignment must be 1–5.`);
        }
        alignment[domain] = score;
      }
    }
    const largestGap = gap['largestGap'] === undefined
      ? '' : cleanText(gap['largestGap'], 1000, 'Largest gap');
    if (alignment || largestGap) {
      quadrantGap = {
        ...(alignment ? { alignment } : {}),
        ...(largestGap ? { largestGap } : {}),
      };
    }
  }
  return {
    stage: stage as OnboardingStage,
    ...(essay ? { essay } : {}),
    ...(domains ? { domains } : {}),
    ...(goal ? { goal } : {}),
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
  const hasBestPossibleSelf = input.essay !== undefined || input.domains !== undefined ||
    input.goal !== undefined;
  const essay = input.essay ?? previous.bestPossibleSelf?.essay ?? state.onboarding?.essay;
  if (hasBestPossibleSelf && !essay) {
    throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  const bestPossibleSelf = hasBestPossibleSelf ? {
    essay: essay!,
    ...(input.domains ?? previous.bestPossibleSelf?.domains ?? state.onboarding?.domains
      ? { domains: input.domains ?? previous.bestPossibleSelf?.domains ?? state.onboarding?.domains }
      : {}),
    ...(input.goal ?? previous.bestPossibleSelf?.goal ?? state.onboarding?.goal
      ? { goal: input.goal ?? previous.bestPossibleSelf?.goal ?? state.onboarding?.goal }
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
  const essay = draft.bestPossibleSelf?.essay ?? state.onboarding?.essay ?? '';
  const domains = draft.bestPossibleSelf?.domains ?? state.onboarding?.domains;
  const currentEssay = draft.currentSelf?.essay ?? state.onboarding?.currentSelf?.essay ?? '';
  const currentDomains = draft.currentSelf?.domains ?? state.onboarding?.currentSelf?.domains;
  if (stage === 'domains' || stage === 'current_self' ||
    stage === 'current_self_domains' || stage === 'quadrant_gap') {
    if (!essay) throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  if (stage === 'current_self' || stage === 'current_self_domains' || stage === 'quadrant_gap') {
    if (!domains || DOMAINS.some((domain) => !domains[domain]?.trim())) {
      throw new HttpsError('invalid-argument', 'Complete the four Best Possible Self areas first.');
    }
  }
  if (stage === 'current_self_domains' || stage === 'quadrant_gap') {
    if (!currentEssay) {
      throw new HttpsError('invalid-argument', 'Write your Current Realistic Self first.');
    }
  }
  if (stage === 'quadrant_gap' &&
    (!currentDomains || DOMAINS.some((domain) => !currentDomains[domain]?.trim()))) {
    throw new HttpsError('invalid-argument', 'Complete the four Current Realistic Self areas first.');
  }
}

function completeDomainMap(domains: Profile['domains'] | undefined): domains is Profile['domains'] {
  return !!domains && DOMAINS.every((domain) => !!domains[domain]?.trim());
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

function parseProfile(value: unknown): Profile {
  const raw = asRecord(value);
  const essay = cleanText(raw['essay'], 12000, 'Best Possible Self');
  if (!essay) {
    throw new HttpsError('invalid-argument', 'Write your Best Possible Self first.');
  }
  const rawDomains = asRecord(raw['domains']);
  const domains = Object.fromEntries(DOMAINS.map((domain) => [
    domain, cleanText(rawDomains[domain] ?? '', 3000, domain),
  ])) as Profile['domains'];
  const goal = cleanText(raw['goal'] ?? '', 1000, 'Goal');
  let currentSelf: Profile['currentSelf'];
  if (raw['currentSelf'] !== undefined) {
    const current = asRecord(raw['currentSelf']);
    const currentEssay = cleanText(current['essay'], 12000, 'Current Realistic Self');
    if (!currentEssay) {
      throw new HttpsError('invalid-argument', 'Write your Current Realistic Self first.');
    }
    const currentDomains = asRecord(current['domains']);
    const parsedCurrentDomains = {} as Profile['domains'];
    for (const domain of DOMAINS) {
      const note = cleanText(currentDomains[domain] ?? '', 3000, `Current ${domain}`);
      if (!note) {
        throw new HttpsError('invalid-argument', `Describe your current ${domain} domain.`);
      }
      parsedCurrentDomains[domain] = note;
    }
    currentSelf = {
      essay: currentEssay,
      domains: parsedCurrentDomains,
    };
  }
  let quadrantGap: Profile['quadrantGap'];
  if (raw['quadrantGap'] !== undefined) {
    const gap = asRecord(raw['quadrantGap']);
    const rawAlignment = asRecord(gap['alignment']);
    const alignment = {} as Record<(typeof DOMAINS)[number], number>;
    for (const domain of DOMAINS) {
      const score = rawAlignment[domain];
      if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) {
        throw new HttpsError('invalid-argument', `${domain} alignment must be 1–5.`);
      }
      alignment[domain] = score;
    }
    const largestGap = cleanText(gap['largestGap'], 1000, 'Largest gap');
    if (!largestGap) throw new HttpsError('invalid-argument', 'Describe your largest gap.');
    quadrantGap = { alignment, largestGap };
  }
  if (raw['adminSkipped'] !== undefined && typeof raw['adminSkipped'] !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Invalid admin skip marker.');
  }
  return { essay, domains, ...(goal ? { goal } : {}),
    ...(currentSelf ? { currentSelf } : {}),
    ...(quadrantGap ? { quadrantGap } : {}),
    ...(raw['adminSkipped'] === true ? { adminSkipped: true as const } : {}) };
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
    if (raw['adminSkipped'] !== undefined && typeof raw['adminSkipped'] !== 'boolean') {
      throw new HttpsError('invalid-argument', `Event ${index + 1} has invalid admin skip marker.`);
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
      ...(dateKey ? { dateKey } : {}),
      ...(raw['adminSkipped'] === true ? { adminSkipped: true as const } : {}) };
  });
}

function parseSessionKey(value: unknown): SessionKey {
  if (typeof value !== 'string' || !SESSION_ORDER.includes(value as SessionKey)) {
    throw new HttpsError('invalid-argument', 'Unknown study session.');
  }
  return value as SessionKey;
}

function parseSessionData(value: unknown): unknown {
  if (value === undefined || value === null) {
    throw new HttpsError('invalid-argument', 'Session response is missing.');
  }
  let encoded: string;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new HttpsError('invalid-argument', 'Session response is invalid.');
  }
  if (!encoded || encoded.length > 80000) {
    throw new HttpsError('invalid-argument', 'Session response is too long.');
  }
  return JSON.parse(encoded) as unknown;
}

function parseSurvey(value: unknown): SurveyAnswers {
  const raw = asRecord(value);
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
  const preferredExercise = raw['preferredExercise'];
  if (typeof preferredExercise !== 'string' ||
    !EXERCISES.includes(preferredExercise as Intervention)) {
    throw new HttpsError('invalid-argument', 'Choose a preferred exercise.');
  }
  const rawConditions = asRecord(raw['preferredConditionByExercise']);
  const preferredConditionByExercise = {} as ComparativeFeedback['preferredConditionByExercise'];
  for (const exercise of EXERCISES) {
    const choice = rawConditions[exercise];
    if (!['baseline', 'active', 'same'].includes(String(choice))) {
      throw new HttpsError('invalid-argument', `Compare both ${exercise} activities.`);
    }
    preferredConditionByExercise[exercise] = choice as 'baseline' | 'active' | 'same';
  }
  const comment = cleanText(raw['comment'] ?? '', 1000, 'Comparative comment');
  if (raw['adminSkipped'] !== undefined && raw['adminSkipped'] !== true) {
    throw new HttpsError('invalid-argument', 'Invalid admin skip marker.');
  }
  return {
    preferredExercise: preferredExercise as Intervention,
    preferredConditionByExercise,
    ...(comment ? { comment } : {}),
    ...(raw['adminSkipped'] === true ? { adminSkipped: true as const } : {}),
  };
}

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
      schemaVersion: 3,
      analysisSchemaVersion: ANALYSIS_SCHEMA_VERSION,
      analysisRunId,
      protocol,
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
    if (Object.keys(state.sessions).length) {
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
      schemaVersion: 3,
      analysisSchemaVersion: ANALYSIS_SCHEMA_VERSION,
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
    if (input.essay?.startsWith('Preview admin skip:')) requirePreviewAdmin(request, state);
    if (Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Onboarding is locked after the first session.');
    }
    const onboardingDraft = mergeOnboardingProgress(state, input, new Date().toISOString());
    validateOnboardingProgressStage(state, onboardingDraft);
    let onboarding = state.onboarding;
    let profileChanged = false;
    if (onboarding) {
      const mirror: Record<string, unknown> = {};
      if (input.essay) mirror['essay'] = input.essay;
      if (completeDomainMap(input.domains)) mirror['domains'] = input.domains;
      if (input.goal) mirror['goal'] = input.goal;
      if (input.currentSelf) {
        const essay = input.currentSelf.essay ?? onboarding.currentSelf?.essay ??
          onboardingDraft.currentSelf?.essay;
        const domains = completeDomainMap(input.currentSelf.domains)
          ? input.currentSelf.domains : onboarding.currentSelf?.domains;
        if (essay && completeDomainMap(domains)) {
          mirror['currentSelf'] = { essay, domains };
        }
      }
      if (input.quadrantGap) {
        const alignment = input.quadrantGap.alignment ?? onboarding.quadrantGap?.alignment;
        const largestGap = input.quadrantGap.largestGap ?? onboarding.quadrantGap?.largestGap;
        if (alignment && largestGap) {
          mirror['quadrantGap'] = { alignment, largestGap };
        }
      }
      profileChanged = Object.keys(mirror).length > 0;
      if (profileChanged) {
        onboarding = {
          ...parseProfile({ ...onboarding, ...mirror }),
          calendarByDate: state.calendarByDate,
        };
      }
    }
    const patch = {
      onboardingDraft,
      ...(onboarding && profileChanged ? { onboarding } : {}),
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
    if (draftInput.essay.startsWith('Preview admin skip:')) {
      requirePreviewAdmin(request, state);
    }
    if (Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Onboarding is locked after the first session.');
    }
    const bestPossibleSelf: BestPossibleSelfDraft = {
      ...draftInput, updatedAt: new Date().toISOString(),
    };
    if (state.onboarding) {
      const onboarding = {
        ...state.onboarding,
        essay: draftInput.essay,
        ...(draftInput.domains ? { domains: draftInput.domains } : {}),
        ...(draftInput.goal ? { goal: draftInput.goal } : {}),
      };
      const patch = {
        onboarding,
        onboardingDraft: admin.firestore.FieldValue.delete(),
        ...analysisMetadata(snap.data()).patch,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      ensureDocumentCapacity(snap.data(), patch);
      tx.set(ref, patch, { merge: true });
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
    // Replace the draft map as one field so removing an optional goal or domains
    // does not leave old values behind in Firestore's recursive merge.
    tx.set(ref, patch, { mergeFields: Object.keys(patch) });
    return { ...state, onboardingDraft };
  });
});

export const studySaveOnboarding = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const profile = parseProfile(asRecord(request.data)['data']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!isStudyAdmin(request) && state.protocol.assignmentStrategy !== 'legacy_fixed' &&
      !state.participant?.demographics) {
      throw new HttpsError('failed-precondition', 'Complete participant details first.');
    }
    if (state.protocol.assignmentStrategy !== 'legacy_fixed' &&
      (!profile.currentSelf || !profile.quadrantGap)) {
      throw new HttpsError('invalid-argument',
        'Complete Current Realistic Self and the four life-domain alignment ratings.');
    }
    if (profile.adminSkipped || profile.essay.startsWith('Preview admin skip:')) {
      requirePreviewAdmin(request, state);
    }
    if (Object.keys(state.sessions).length) {
      throw new HttpsError('failed-precondition', 'Onboarding is locked after the first session.');
    }
    const storedOnboarding = { ...profile, calendarByDate: state.calendarByDate };
    const next = { ...state, onboarding: storedOnboarding };
    delete next.onboardingDraft;
    const patch = {
      onboarding: storedOnboarding,
      onboardingDraft: admin.firestore.FieldValue.delete(),
      onboardingSavedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
    return next;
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
    if (events.some((event) => event.adminSkipped || event.id.startsWith('preview-admin-'))) {
      requirePreviewAdmin(request, state);
    }
    if (!state.onboarding) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    if (Object.keys(state.sessions).length) {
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

export const studySaveCalendarDate = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const dateKey = raw['dateKey'];
  if (!isCalendarDateKey(dateKey)) {
    throw new HttpsError('invalid-argument', 'Choose a valid calendar date.');
  }
  const events = parseCalendarEvents(raw['events'], dateKey);
  if (!events.length) {
    throw new HttpsError('invalid-argument', 'Add at least one calendar event.');
  }
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    if (!state.onboarding) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    if (events.some((event) => event.adminSkipped || event.id.startsWith('preview-admin-'))) {
      requirePreviewAdmin(request, state);
    }
    const existing = state.calendarByDate[dateKey];
    if (existing && JSON.stringify(existing.events) === JSON.stringify(events)) return state;
    if (existing && reflectionUsesDate(state.sessions as Record<string, unknown>, dateKey)) {
      throw new HttpsError('failed-precondition',
        'This calendar day is locked because a reflection used it.');
    }
    if (!existing && Object.keys(state.calendarByDate).length >= MAX_CALENDAR_DAYS) {
      throw new HttpsError('resource-exhausted', 'Calendar day limit reached.');
    }
    const day: CalendarDay = { events, savedAt: new Date().toISOString() };
    const calendarByDate = { ...state.calendarByDate, [dateKey]: day };
    const onboarding = { ...state.onboarding, calendarByDate };
    const next = { ...state, onboarding, calendarByDate };
    const patch = {
      onboarding,
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
    return next;
  });
});

export const studySaveSession = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const key = parseSessionKey(raw['key']);
  const data = parseSessionData(raw['data']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    const sessionData = asRecord(data);
    const adminSkipped = sessionData['adminSkipped'] === true ||
      sessionData['preview'] === true;
    if (adminSkipped) {
      requirePreviewAdmin(request, state);
    }
    if (!state.onboarding) {
      throw new HttpsError('failed-precondition', 'Finish onboarding first.');
    }
    if (!state.calendarEvents.length && !Object.values(state.calendarByDate).some((day) =>
      Array.isArray(day.events) && day.events.length > 0)) {
      throw new HttpsError('failed-precondition', 'Save a calendar day first.');
    }
    if (key === 'reflection_baseline' || key === 'reflection_active') {
      if (!adminSkipped) {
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
          if (typeof sessionData['eventId'] !== 'string' ||
            !ids.has(sessionData['eventId'])) {
            throw new HttpsError('invalid-argument',
              'Choose an event from the saved calendar date.');
          }
        } else {
          const selected = sessionData['events'];
          if (!Array.isArray(selected) || !selected.length ||
            selected.some((event) => typeof asRecord(event)['eventId'] !== 'string' ||
              !ids.has(asRecord(event)['eventId'] as string))) {
            throw new HttpsError('invalid-argument',
              'Reflect on events from the saved calendar date.');
          }
        }
      }
    }
    const index = state.protocol.sessionOrder.indexOf(key);
    for (const prior of state.protocol.sessionOrder.slice(0, index)) {
      if (!state.sessions[prior]?.survey) {
        throw new HttpsError('failed-precondition', 'Finish the previous survey first.');
      }
    }
    const previous = state.sessions[key];
    if (previous?.survey) {
      throw new HttpsError('failed-precondition', 'Session already finished.');
    }
    const completedAt = previous?.completedAt ?? new Date().toISOString();
    const saved: Session = { data, completedAt };
    const sessions = {
      ...state.sessions,
      [key]: saved,
    };
    const next = { ...state, sessions };
    const summary: SessionAnalysis = summarizeSession(
      key, completedAt, data, undefined, undefined, state.protocol,
    );
    const patch = {
      sessions: { [key]: saved },
      sessionAnalysis: { [key]: summary },
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
    return next;
  });
});

export const studySaveSurvey = onCall({ region: REGION }, async (request) => {
  const uid = uidOrThrow(request);
  const raw = asRecord(request.data);
  const key = parseSessionKey(raw['key']);
  const answers = parseSurvey(raw['answers']);
  const ref = runRef(uid);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = await stateFromSnapshot(tx, uid, snap);
    rejectAdminPaidRun(request, state);
    const session = state.sessions[key];
    if (!session) {
      throw new HttpsError('failed-precondition', 'Finish this session before its survey.');
    }
    if (session.survey) {
      if (JSON.stringify(session.survey) === JSON.stringify(answers)) return state;
      throw new HttpsError('failed-precondition', 'Survey already submitted.');
    }
    const submittedAt = new Date().toISOString();
    const canonicalSurvey: SubmittedSurvey<SurveyAnswers> = { answers, submittedAt };
    const saved: Session = {
      ...session, survey: answers, surveySubmittedAt: submittedAt,
    };
    const sessions = {
      ...state.sessions,
      [key]: saved,
    };
    const surveys: StudySurveys = {
      ...state.surveys,
      postIntervention: { ...state.surveys.postIntervention, [key]: canonicalSurvey },
    };
    const next = { ...state, sessions, surveys };
    const summary: SessionAnalysis = summarizeSession(
      key, saved.completedAt, saved.data, answers, saved.surveySubmittedAt,
      state.protocol,
    );
    const patch = {
      surveys: { postIntervention: { [key]: canonicalSurvey } },
      sessionAnalysis: { [key]: summary },
      ...analysisMetadata(snap.data()).patch,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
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
    if (feedback.adminSkipped) requirePreviewAdmin(request, state);
    if (!state.protocol.sessionOrder.every((key) =>
      !!state.sessions[key]?.survey && !!state.sessions[key]?.surveySubmittedAt)) {
      throw new HttpsError('failed-precondition', 'Finish all six activity surveys first.');
    }
    if (state.comparativeFeedback) {
      const { submittedAt: _submittedAt, ...saved } = state.comparativeFeedback;
      if (JSON.stringify(saved) === JSON.stringify(feedback)) return state;
      throw new HttpsError('failed-precondition', 'Comparative feedback already submitted.');
    }
    const submittedAt = new Date().toISOString();
    const saved: ComparativeFeedback = { ...feedback, submittedAt };
    const canonicalSurvey: SubmittedSurvey<ComparativeFeedbackInput> = {
      answers: feedback, submittedAt,
    };
    const next = { ...state, comparativeFeedback: saved,
      completedAt: submittedAt,
      surveys: { ...state.surveys, comparative: canonicalSurvey } };
    const patch = {
      surveys: { comparative: canonicalSurvey },
      comparativeFeedbackAnalysis: {
        preferredExercise: feedback.preferredExercise,
        preferredConditionByExercise: feedback.preferredConditionByExercise,
        adminSkipped: feedback.adminSkipped === true,
        submittedAt,
        protocolVersion: state.protocol.version,
      },
      ...analysisMetadata(snap.data()).patch,
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    ensureDocumentCapacity(snap.data(), patch);
    tx.set(ref, patch, { merge: true });
    return next;
  });
});
