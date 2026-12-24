import {
  experienceLimits, philosophyStances, validExperience,
  type PhilosophyExperience, type PhilosophyStance,
} from '../functions/src/philosophyExperience';
import { DOMAINS, type ParticipantProfile } from './studyApi';
import './PhilosophyExperience.css';

export function initialExperience(profile: ParticipantProfile): PhilosophyExperience {
  const areas = profile.quadrantGap?.importanceOrder ?? DOMAINS;
  const idea = areas.map(area => profile.bestPossibleSelf.domains[area]?.trim()).find(Boolean)
    || profile.bestPossibleSelf.writeup.trim().split(/(?<=[.!?])\s+|\n/)[0] || '';
  return { aspiration: idea.slice(0, experienceLimits.aspiration), episode: '', expectedFeeling: '', actualFeeling: '' };
}

export function ExperienceForm({ value, change, proceed, busy }: {
  value: PhilosophyExperience; change: (next: PhilosophyExperience) => void;
  proceed: () => void; busy: boolean;
}) {
  const field = (key: keyof PhilosophyExperience, label: string, placeholder: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <textarea className="textarea" rows={2} placeholder={placeholder} maxLength={experienceLimits[key]}
        value={value[key]} onChange={event => change({ ...value, [key]: event.target.value })} />
    </label>
  );
  return <>
    <h2>What did pursuing a goal feel like?</h2>
    <p className="lead">Choose one goal and a moment when you worked toward it. A few words are enough.</p>
    <fieldset className="philosophy-experience" disabled={busy}>
      {field('aspiration', 'What did you want to do or become?', 'Use a goal from your best possible self or write another one.')}
      {field('episode', 'What happened in one specific moment?', 'For example, I led my first team meeting.')}
      <div className="philosophy-feelings">
        {field('expectedFeeling', 'How did you expect to feel?', 'I expected…')}
        {field('actualFeeling', 'How did you feel at the time?', 'I felt…')}
      </div>
      <p className="field-hint">The feelings can be the same, different or mixed. “I’m unsure” is fine too.</p>
      <div className="actions">
        <button className="btn" type="button" disabled={!validExperience(value)} onClick={proceed}>
          {busy ? 'Finding perspectives…' : 'Find four perspectives'}
        </button>
      </div>
    </fieldset>
  </>;
}

export function StanceChoices({ value, change }: {
  value?: PhilosophyStance; change: (value?: PhilosophyStance) => void;
}) {
  return <fieldset className="philosophy-stance">
    <legend className="field-label">Where do you stand? <span>Optional</span></legend>
    {Object.entries(philosophyStances).map(([key, label]) => (
      <button type="button" key={key} aria-pressed={value === key}
        onClick={() => change(key === value ? undefined : key as PhilosophyStance)}>{label}</button>
    ))}
  </fieldset>;
}
