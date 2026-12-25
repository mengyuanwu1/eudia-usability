import { TEXT_LIMIT, frequencyOptions, scales, type SurveyItem } from '../functions/src/exitSurvey';

export function SurveyQuestion({ item, value, change, textLimit = TEXT_LIMIT }: {
  textLimit?: number;
  item: SurveyItem;
  value?: number | string;
  change: (value?: number | string) => void;
}) {
  const prompt = <>{item.label}{item.optional && <span className="survey-optional">Optional</span>}</>;
  if (item.type === 'text') return (
    <label className="survey-question">
      <span className="field-label">{prompt}</span>
      <textarea className="textarea" rows={2} maxLength={textLimit}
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
