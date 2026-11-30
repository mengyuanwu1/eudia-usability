import { getApps, initializeApp } from 'firebase-admin/app';

if (getApps().length === 0) initializeApp();

export {
  studyCategorizeBps,
  studyTranscribeBps,
  studyRecommendPhilosopher,
  studyPhilosophyTurn,
  studyGenerateChallenge,
} from './studyAi';

export {
  studyGetState,
  studySaveDemographics,
  studySaveOnboarding,
  studySaveCalendarEvents,
  studySaveCalendarDate,
  studySaveSession,
  studySaveSurvey,
  studySaveComparativeFeedback,
  studyLogEvent,
} from './studyState';

export { studyAdminLogin } from './studyAdmin';
