import {
  EXIT_INSTRUMENT, exitSurveys, validResponse,
  validateExitSurvey, type SurveyAnswers,
} from '../functions/src/exitSurvey';
import { SurveyQuestion } from './SurveyQuestion';
import type { ExerciseKind } from './studyApi';

// Key each section to its first question. A change in rating scale (e.g.
// difficulty) need not change the source or purpose of the questions.
const agreementPrompt = 'Thinking about this reflection, how much do you agree?';
const sectionStarts: Partial<Record<string, { heading: string; adminSubtitle: string }>> = {
  emotionConfusion: {
    heading: 'How do you feel right now?',
    adminSubtitle: 'Published subscale · S-DERS (lack of emotional clarity)',
  },
  newPerspective: {
    heading: agreementPrompt,
    adminSubtitle: 'Eudia-specific · Action–Experience gap (recognition)',
  },
  reflectionRelevance: { heading: 'How well did this reflection fit you?', adminSubtitle: 'Personalization' },
  newRealization: { heading: 'In your own words', adminSubtitle: 'Open-ended feedback · New insights' },

  alternativePaths: {
    heading: 'During this reflection, how much did each statement apply to you?',
    adminSubtitle: 'Adapted from SWIS · Change and possible outcomes',
  },
  unexpectedFeelings: {
    heading: agreementPrompt,
    adminSubtitle: 'Eudia-specific · Aspiration–Experience gap (reconsideration)',
  },
  perspectiveRelevance: { heading: 'Personal relevance', adminSubtitle: 'Personalization' },
  intendedChanges: { heading: 'Looking ahead', adminSubtitle: 'Open-ended feedback · Possible changes' },

  actionAchievable: {
    heading: 'Think about the action you chose, even if you didn’t finish it.',
    adminSubtitle: 'Eudia-specific · Aspiration–Action gap (enactment)',
  },
  challengeFrequency: { heading: 'Your preferences', adminSubtitle: 'Personalization and feedback' },
};

export function ExitSurvey({ exercise, version, sessionLabel, saved, draft, busy, onChange,
  onSubmit, onSelectVersion, standalone }: {
  exercise: ExerciseKind;
  version: number;
  sessionLabel: string;
  saved?: SurveyAnswers;
  draft?: SurveyAnswers;
  busy: boolean;
  onChange: (answers: SurveyAnswers) => void;
  onSubmit: (answers: SurveyAnswers) => void;
  onSelectVersion?: (version: number) => void;
  standalone: boolean;
}) {
  const items = exitSurveys[exercise];
  const hasSaved = saved?.instrument === EXIT_INSTRUMENT;
  const hasDraft = draft?.instrument === EXIT_INSTRUMENT;
  const answers = hasDraft ? draft : hasSaved ? saved : { instrument: EXIT_INSTRUMENT };
  const update = (key: string, value?: number | string) => {
    const next = { ...answers };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(next);
  };
  const remaining = items.filter(item => !item.optional && !validResponse(item, answers[item.key])).length;
  const unchanged = standalone && hasSaved && !hasDraft;
  const submit = () => {
    if (!remaining && !busy) onSubmit(validateExitSurvey(exercise, answers));
  };
  return <div className="exit-survey">
    <div className="survey-header">
      <h2>Exit survey</h2>
      {onSelectVersion && <div className="survey-versions" role="group" aria-label="Survey version">
        {[1, 2].map(number => <button type="button" key={number} disabled={busy}
          aria-pressed={version === number} onClick={() => onSelectVersion(number)}>V{number}</button>)}
      </div>}
    </div>
    {onSelectVersion && saved?.helpful !== undefined && !hasSaved &&
      <p className="survey-note">Saving these answers will replace the earlier four-question survey for this version in your admin run.</p>}
    <fieldset className="survey-items" disabled={busy}>
      <legend className="sr-only">{sessionLabel} exit survey</legend>
      {items.map(item => {
        const section = sectionStarts[item.key];
        return <div key={item.key} className="survey-row">
          {section && <h3>
            {section.heading}
            {onSelectVersion && <span className="survey-subtitle">{section.adminSubtitle}</span>}
          </h3>}
          <SurveyQuestion item={item} value={answers[item.key]} change={value => update(item.key, value)} />
        </div>;
      })}
    </fieldset>
    <div className="actions">
      <button type="button" className="btn" disabled={!!remaining || busy || unchanged}
        onClick={submit}>{busy ? 'Saving…' : standalone ? 'Save survey' : version === 1 ? 'Continue to Version 2' : 'Continue'}</button>
      <span className="survey-note" role="status">{remaining
        ? `${remaining} required ${remaining === 1 ? 'response' : 'responses'} left`
        : unchanged ? `Version ${version} survey saved.` : ''}</span>
    </div>
  </div>;
}
