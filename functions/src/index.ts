import { getApps, initializeApp } from 'firebase-admin/app';

if (getApps().length === 0) initializeApp();

export {
  studyCategorizeBps,
  studyCategorizeCurrentSelf,
  studySuggestQuadrantGap,
  studySuggestAlignedActions,
  studyTranscribeBps,
  studyRecommendPhilosopher,
  studyPhilosophyTurn,
  studyReflectionTurn,
  studyChallengeDiscoveryTurn,
  studyGenerateChallenge,
  studyChallengeTurn,
} from './studyAi';

export {
  studyGetState,
  studySaveDemographics,
  studySaveOnboardingProgress,
  studySaveBestPossibleSelfDraft,
  studySaveOnboarding,
  studySaveCalendarEvents,
  studySaveCalendarSetup,
  studySaveCalendarDate,
  studyUpdateReflectionCalendarDate,
  studySaveReflectionActiveDraft,
  studyUpdateBaselineReflection,
  studySaveSession,
  studySaveSurvey,
  studyResetTestSession,
  studySaveComparativeFeedback,
  studyAdminSkipStep,
  studyLogEvent,
} from './studyState';

export { studyParticipantLogin } from './studyParticipantLogin';
export { studyAdminUsernameLogin } from './studyAdminUsernameLogin';
