import {
  EXIT_INSTRUMENT, TEXT_LIMIT, exitSurveys, frequencyOptions, scales, validResponse,
  validateExitSurvey, type SurveyAnswers, type SurveyItem,
} from '../functions/src/exitSurvey';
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

function SurveyQuestion({ item, value, change }: {
  item: SurveyItem;
  value?: number | string;
  change: (value?: number | string) => void;
}) {
  const prompt = <>{item.label}{item.optional && <span className="survey-optional">Optional</span>}</>;
  if (item.type === 'text') return (
    <label className="survey-question">
      <span className="field-label">{prompt}</span>
      <textarea className="textarea" rows={2} maxLength={TEXT_LIMIT}
        value={value ?? ''} onChange={event => change(event.target.value)} />
    </label>
  );
  const scale = item.type === 'frequency' ? null : scales[item.type];
  const choices = scale ? Array.from({ length: scale.max }, (_, i) => i + 1) : frequencyOptions;
  return (
    <div className="survey-question">
      <p id={`survey-${item.key}`}>{prompt}</p>
      <div className={scale ? 'survey-scale' : 'survey-scale survey-frequency'} role="radiogroup"
        aria-labelledby={`survey-${item.key}`} aria-required={!item.optional}
        style={scale ? { gridTemplateColumns: `repeat(${scale.max}, minmax(0, 1fr))` } : undefined}>
        {choices.map(choice => {
          const anchor = !scale ? undefined : choice === 1 ? scale.low : choice === scale.max ? scale.high
            : choice === (scale.max + 1) / 2 ? scale.middle : undefined;
          return <label key={choice}>
            <input type="radio" name={`survey-${item.key}`} value={choice}
              aria-label={anchor ? `${choice} – ${anchor}` : undefined}
              checked={choice === value} onChange={() => change(choice)} />
            <span>{choice}</span>
          </label>;
        })}
      </div>
      {scale && <div className="survey-scale-ends" aria-hidden="true">
        <span>{scale.low}</span>{scale.middle && <span>{scale.middle}</span>}<span>{scale.high}</span>
      </div>}
      {item.optional && value !== undefined &&
        <button className="survey-clear" type="button" onClick={() => change()}>Clear rating</button>}
    </div>
  );
}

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
    <p className="eyebrow">{sessionLabel}</p>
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
