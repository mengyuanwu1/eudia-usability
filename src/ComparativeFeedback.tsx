import { useRef } from 'react';
import {
  AGREEMENT_KEYS, COMPARATIVE_EXERCISES, COMPARATIVE_TEXT_LIMIT, FOLLOW_UP_KEYS, FOLLOW_UP_OPTIONS, GAP_KEYS,
  INITIATIVE_KEYS, DIMENSION_KEYS, type ComparativeAnswers, type ComparativeAnswersV2,
} from '../functions/src/comparativeFeedback';
import { SurveyQuestion } from './SurveyQuestion';
import type { ComparativeInput, ExerciseKind } from './studyApi';
import './ComparativeFeedback.css';

const exerciseNames = {
  challenge: 'Eudaimonic Challenge',
  reflection: 'Affective Reflection',
  philosophy: 'Philosophical Inquiry',
};

const sections = [
  {
    name: 'gaps', title: 'Gap-specific effectiveness', rowHeading: 'Gap',
    instructions: 'Which exercise helped most with each gap? Choose one answer per row. For a tie, specify which exercises helped equally.',
  },
  {
    name: 'dimensions', title: 'Dimensions of eudaimonia', rowHeading: 'Dimension',
    instructions: 'Which exercises helped you in each area of your life? Select all that apply in each row, or choose None.',
  },
  {
    name: 'initiative', title: 'Preferred system initiative', rowHeading: 'Exercise',
    instructions: 'If these exercises were available to you in everyday life, how would you prefer Eudia to initiate each exercise? Select all that apply in each row.',
  },
  {
    name: 'follow-up', title: 'Qualitative follow-up', rowHeading: 'Question',
    instructions: 'Choose one answer per row. You can also explain your response in your own words.',
  },
  {
    name: 'agreement', title: 'Complementarity of the three exercises', rowHeading: 'Statement',
    instructions: 'Choose one rating per row, from 1 (Strongly disagree) to 7 (Strongly agree).',
  },
] as const;

const gaps = {
  aspirationAction: ['Aspiration–Action', 'Which exercise best helped you identify ways to translate your aspirations into meaningful everyday actions?'],
  actionExperience: ['Action–Experience', 'Which exercise best helped you understand how your everyday actions contribute to or detract from your sense of fulfillment?'],
  aspirationExperience: ['Aspiration–Experience', 'Which exercise best helped you understand or reconsider the discrepancy between how you aspire to experience life and how you currently experience it?'],
};

const dimensions = {
  autonomy: ['Autonomy', 'Which exercises helped you make choices that reflect what you believe and care about?'],
  competence: ['Competence', 'Which exercises helped you feel capable of doing things that matter to you?'],
  environmentalMastery: ['Environmental mastery', 'Which exercises helped you manage everyday demands or shape your surroundings to fit your needs and values?'],
  personalGrowth: ['Personal growth', 'Which exercises helped you grow as a person?'],
  purpose: ['Purpose', 'Which exercises helped you see what gives your life and efforts meaning?'],
  closeRelationships: ['Close relationships', 'Which exercises helped you feel connected to others or build caring, trusting relationships?'],
  selfAcceptance: ['Self-acceptance', 'Which exercises helped you recognize and accept yourself, including your limitations and your past?'],
  contribution: ['Contribution', 'Which exercises helped you choose actions that improve other people’s lives?'],
};

const initiative = {
  self: ['Self-initiated', 'I would access the exercise whenever I feel I need it.'],
  scheduled: ['Scheduled', 'Eudia would remind me at regular, predetermined times.'],
  context: ['Context-triggered', 'Eudia would suggest the exercise when it identifies a relevant situation in my everyday life.'],
  pattern: ['Pattern-triggered', 'Eudia would suggest the exercise when it recognizes a recurring pattern or discrepancy over time.'],
  exercise: ['Exercise-triggered', 'Eudia would suggest the exercise based on insights gained from another exercise.'],
  none: ['Opt out', 'I would prefer not to receive this exercise.'],
};

const followUp = {
  mostHelpful: 'Which exercise was most helpful in addressing the gap that you personally struggle with the most? Why?',
  overlap: 'Did the exercises offer different or overlapping forms of support? If so, how?',
  unmetNeeds: 'Were there any aspects of navigating your personal gaps that none of the exercises adequately supported?',
  sequencingExample: 'Can you envision situations where engaging in one exercise would lead you to benefit from another? Please describe an example.',
};

const agreement = {
  distinctAspects: 'The three exercises supported different aspects of my pursuit of a meaningful life.',
  crossExerciseInsights: 'Insights gained from one exercise could inform or enhance my experience with another.',
  personalization: 'I would find it helpful if Eudia used insights from one exercise to personalize subsequent exercises.',
  combinedSupport: 'Together, the three exercises helped me better understand how to navigate tensions between what I aspire to, what I do, and how I experience what I do.',
};

type ComparativeDraft = { page: number; answers: ComparativeInput };

export function createComparativeDraft(saved?: ComparativeAnswers | ComparativeAnswersV2): ComparativeDraft {
  return { page: 0, answers: {
    gaps: saved?.gaps ?? {},
    dimensions: saved && 'dimensions' in saved ? saved.dimensions : {},
    initiative: saved?.initiative ?? {},
    followUpChoices: saved?.followUpChoices ?? {},
    followUp: saved?.followUp ?? {},
    complementarity: saved?.complementarity ?? {},
  } };
}

function toggle<T extends string>(selected: T[], option: T) {
  return selected.includes(option) ? selected.filter(item => item !== option) : [...selected, option];
}

const choiceQuestions = FOLLOW_UP_KEYS.filter(key => key !== 'sequencingExample');
const optionLabels = {
  ...exerciseNames, multiple: 'Multiple exercises equally', none: 'None',
  different: 'Different forms of support', overlapping: 'Overlapping forms of support',
  both: 'Both', neither: 'Neither', unsure: 'Not sure', yes: 'Yes', no: 'No',
};
const ratings = [1, 2, 3, 4, 5, 6, 7];

function ExerciseHeaders({ order }: { order: ExerciseKind[] }) {
  return order.map((exercise, index) => (
    <th scope="col" key={exercise} id={`column-${exercise}`}>
      <span className="matrix-full"><small>Exercise {index + 1}</small>{exerciseNames[exercise]}</span>
      <span className="matrix-short" aria-hidden="true">E{index + 1}</span>
    </th>
  ));
}

function MatrixCell({ type, name, value, compactLabel, description, checked, onChange }: {
  type: 'radio' | 'checkbox';
  name: string;
  value: string | number;
  compactLabel?: string;
  description?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return <td className="matrix-cell">
    <label>
      <input type={type} name={name} value={value} aria-labelledby={`${name} column-${value}`} aria-describedby={description}
        checked={checked} onChange={onChange} />
      {compactLabel && <span className="matrix-short" aria-hidden="true">{compactLabel}</span>}
    </label>
  </td>;
}

function GapRow({ id, order, value, onChange }: {
  order: ExerciseKind[];
  id: typeof GAP_KEYS[number];
  value?: ComparativeAnswers['gaps'][typeof id];
  onChange: (answer: ComparativeAnswers['gaps'][typeof id]) => void;
}) {
  const [title, question] = gaps[id];
  const options = [...order, 'multiple', 'none'] as const;
  return <>
    <tr>
      <th scope="row" id={`gap-${id}`}><strong>{title}</strong>{question}</th>
      {options.map(choice => <MatrixCell type="radio" key={choice} name={`gap-${id}`}
        value={choice} checked={value?.choice === choice}
        onChange={() => onChange(choice === 'multiple' ? { choice, exercises: [] } : { choice })} />)}
    </tr>
    {value?.choice === 'multiple' && <tr className="matrix-tie">
      <th scope="row" id={`tie-${id}`}><span className="sr-only">{title}. </span>Which exercises helped equally? Select at least two.</th>
      {order.map(exercise => <MatrixCell type="checkbox" key={exercise} name={`tie-${id}`} value={exercise}
        checked={value.exercises.includes(exercise)}
        onChange={() => onChange({ choice: 'multiple', exercises: toggle(value.exercises, exercise) })} />)}
      <td colSpan={2} className="tie-count" role="status">{value.exercises.length} selected</td>
    </tr>}
  </>;
}

// “None” and “Opt out” each clear the other choices in their row.
function selection<T extends string>(current: T[] | 'none' | undefined, option: T | 'none') {
  if (option === 'none') return current === 'none' ? [] : 'none';
  return toggle(Array.isArray(current) ? current : [], option);
}

function isSelected(current: string[] | 'none' | undefined, option: string) {
  return Array.isArray(current) ? current.includes(option) : current === option;
}

function remainingByPage(answers: ComparativeInput) {
  return [
    GAP_KEYS.filter(key => {
      const gap = answers.gaps[key];
      return !gap || (gap.choice === 'multiple' && gap.exercises.length < 2);
    }).length,
    DIMENSION_KEYS.filter(key => !answers.dimensions[key]?.length).length,
    COMPARATIVE_EXERCISES.filter(key => !answers.initiative[key]?.length).length,
    choiceQuestions.filter(key => !answers.followUpChoices?.[key]).length,
    AGREEMENT_KEYS.filter(key => !answers.complementarity[key]).length,
  ];
}

export function ComparativeFeedbackScreen({ order, draft, busy, replacingLegacy, replacingV2, editing, onChange, onSubmit }: {
  order: ExerciseKind[];
  draft: ComparativeDraft;
  busy: boolean;
  replacingLegacy: boolean;
  replacingV2: boolean;
  editing: boolean;
  onChange: (next: ComparativeDraft) => void;
  onSubmit: (data: ComparativeInput) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { page, answers } = draft;
  const { name, title, instructions, rowHeading } = sections[page];
  const last = page === sections.length - 1;
  const remaining = remainingByPage(answers);
  const update = (patch: Partial<ComparativeInput>) => onChange({ page, answers: { ...answers, ...patch } });
  const move = (next: number) => {
    onChange({ page: next, answers });
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  const advance = () => {
    if (!last) return move(page + 1);
    const incomplete = remaining.findIndex(count => count > 0);
    if (incomplete !== -1) return move(incomplete);
    onSubmit(answers);
  };
  const exerciseColumns = name === 'gaps' || name === 'dimensions';
  const dimensionOptions = [...order, 'none'] as const;
  const initiativeOptions = [...INITIATIVE_KEYS, 'none'] as const;

  return <div className="comparative-survey">
    <p className="eyebrow">Comparative feedback · {page + 1} of {sections.length}</p>
    <h2 ref={heading} id="comparison-title" tabIndex={-1}>{title}</h2>
    <p className="lead" id="comparison-instructions">{instructions}</p>
    {replacingLegacy && <p className="survey-note">Submitting will replace the earlier version preferences in this admin run.</p>}
    {replacingV2 && page === 1 && <p className="survey-note">Section 2 has changed. Your other answers are filled in. Saving will replace the earlier feedback in this admin run.</p>}
    <fieldset className="survey-items" disabled={busy} key={page}>
      <legend className="sr-only">{title}</legend>
      <table className={`comparison-matrix matrix-${name}`} aria-labelledby="comparison-title"
        aria-describedby="comparison-instructions">
        <thead>
          {exerciseColumns && <tr className="matrix-key-row" aria-hidden="true">
            <td colSpan={order.length + 2 + Number(name === 'gaps')}>
              <ol className="matrix-key">
                {order.map((exercise, index) => <li key={exercise}>
                  <strong>E{index + 1}</strong>{exerciseNames[exercise]}
                </li>)}
              </ol>
            </td>
          </tr>}
          <tr>
            <th scope="col">{rowHeading}</th>
            {exerciseColumns && <ExerciseHeaders order={order} />}
            {name === 'gaps' && <th scope="col" id="column-multiple">
              <span className="matrix-full">Multiple exercises equally</span>
              <span className="matrix-short" aria-hidden="true">Tie</span>
            </th>}
            {exerciseColumns && <th scope="col" id="column-none">None</th>}
            {name === 'initiative' && initiativeOptions.map(option => (
              <th scope="col" key={option} id={`column-${option}`}>{initiative[option][0]}</th>
            ))}
            {name === 'follow-up' && <>
              <th scope="col">Choose one</th>
              <th scope="col" id="column-explanation">Explanation <small>(optional)</small></th>
            </>}
            {name === 'agreement' && ratings.map(n => <th scope="col" key={n} id={`column-${n}`}>
              {n}{n === 1 && <span className="sr-only"> – Strongly disagree</span>}
              {n === 7 && <span className="sr-only"> – Strongly agree</span>}
            </th>)}
          </tr>
        </thead>
        <tbody>
          {name === 'gaps' && GAP_KEYS.map(key => <GapRow key={key} id={key} order={order} value={answers.gaps[key]}
            onChange={answer => update({ gaps: { ...answers.gaps, [key]: answer } })} />)}
          {name === 'dimensions' && DIMENSION_KEYS.map(key => <tr key={key}>
            <th scope="row" id={`dimension-${key}`}><strong>{dimensions[key][0]}</strong>{dimensions[key][1]}</th>
            {dimensionOptions.map(option => <MatrixCell type="checkbox" key={option}
              name={`dimension-${key}`} value={option} checked={isSelected(answers.dimensions[key], option)}
              onChange={() => update({ dimensions: { ...answers.dimensions,
                [key]: selection<ExerciseKind>(answers.dimensions[key], option) } })} />)}
          </tr>)}
          {name === 'initiative' && order.map((exercise, index) => <tr key={exercise}>
            <th scope="row" id={`initiative-${exercise}`}>
              <small>Exercise {index + 1}</small> <strong>{exerciseNames[exercise]}</strong>
            </th>
            {initiativeOptions.map(option => <MatrixCell type="checkbox" key={option} name={`initiative-${exercise}`}
              value={option} compactLabel={initiative[option][0]} description={`description-${option}`}
              checked={isSelected(answers.initiative[exercise], option)}
              onChange={() => update({ initiative: { ...answers.initiative,
                [exercise]: selection<typeof INITIATIVE_KEYS[number]>(answers.initiative[exercise], option) } })} />)}
          </tr>)}
          {name === 'follow-up' && choiceQuestions.map(key => {
            const choices = key === 'mostHelpful' ? [...order, 'multiple', 'none'] as const : FOLLOW_UP_OPTIONS[key];
            return <tr key={key}>
              <th scope="row" id={`followUp-${key}`}>{followUp[key]}</th>
              <td className="matrix-choices">
                <div role="radiogroup" aria-labelledby={`followUp-${key}`} aria-required="true">
                  {choices.map(choice => <label key={choice}>
                    <input type="radio" name={`followUp-${key}`} value={choice}
                      checked={answers.followUpChoices?.[key] === choice}
                      onChange={() => update({ followUpChoices: { ...answers.followUpChoices, [key]: choice } })} />
                    <span>{optionLabels[choice]}</span>
                  </label>)}
                </div>
              </td>
              <td className="matrix-explanation">
                <label htmlFor={`explain-${key}`} className="matrix-short">Explanation (optional)</label>
                <textarea className="textarea" id={`explain-${key}`} rows={3} maxLength={COMPARATIVE_TEXT_LIMIT}
                  aria-labelledby={`followUp-${key} column-explanation`} value={answers.followUp[key] ?? ''}
                  onChange={event => update({ followUp: { ...answers.followUp, [key]: event.target.value } })} />
              </td>
            </tr>;
          })}
          {name === 'agreement' && AGREEMENT_KEYS.map(key => <tr key={key}>
            <th scope="row" id={`survey-${key}`}>{agreement[key]}</th>
            {ratings.map(n => <MatrixCell type="radio" key={n} name={`survey-${key}`} value={n}
              checked={answers.complementarity[key] === n}
              onChange={() => update({ complementarity: { ...answers.complementarity, [key]: n } })} />)}
          </tr>)}
        </tbody>
      </table>
      {name === 'initiative' && <dl className="initiative-definitions">
        {initiativeOptions.map(option => <div key={option}>
          <dt>{initiative[option][0]}</dt>
          <dd id={`description-${option}`}>{initiative[option][1]}</dd>
        </div>)}
      </dl>}
      {name === 'agreement' && <SurveyQuestion item={{ key: 'sequencingExample', type: 'text',
        label: followUp.sequencingExample, optional: true }} value={answers.followUp.sequencingExample}
        textLimit={COMPARATIVE_TEXT_LIMIT} change={value => update({ followUp: { ...answers.followUp,
          sequencingExample: String(value ?? '') } })} />}
    </fieldset>
    <div className="actions">
      {page > 0 && <button className="btn secondary" type="button" disabled={busy} onClick={() => move(page - 1)}>Back</button>}
      <button className="btn" type="button" disabled={busy || remaining[page] > 0} onClick={advance}>
        {busy ? 'Saving…' : last ? (editing ? 'Save feedback' : 'Finish study') : 'Continue'}
      </button>
      <span className="survey-note" role="status">{remaining[page] > 0
        ? `${remaining[page]} required ${remaining[page] === 1 ? 'response' : 'responses'} left` : ''}</span>
    </div>
  </div>;
}
