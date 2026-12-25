import { useState } from 'react';
import {
  experienceLimits, focusLimits, philosophyStances, validExperience,
  type PhilosophyExperience, type PhilosophyStance,
} from '../functions/src/philosophyExperience';
import { INQUIRY_LIMIT, type PhilosophyInquiry } from '../functions/src/philosophyDialogue';
import { orderedByImportance } from './OnboardingGap';
import type { ParticipantProfile } from './studyApi';
import './PhilosophyExperience.css';

type Topic = { label: string; value: PhilosophyExperience; source?: { aspiration: string; episode: string } };
type TopicEdits = Record<string, PhilosophyExperience>;
const own = 'My own example';
const earlier = 'Previous example';

function onboardingText(value?: string) {
  const text = value?.trim() ?? '';
  return /^(Preview admin skip:|Synthetic (?:preview summary for|current situation for|current self response for preview testing))/i.test(text) ? '' : text;
}

function onboardingTopic(label: string, aspiration: string, episode: string): Topic {
  // Give long notes a complete starting thought where possible. Keep the
  // source accessible here, without passing the whole note to the matcher.
  const excerpt = (text: string) => {
    if (text.length <= 280) return text;
    const first = text.split(/(?<=[.!?。！？])\s+|\n+/u)[0];
    return first.length >= 20 ? first : text;
  };
  return { label, source: { aspiration, episode }, value: {
    kind: 'aspiration_experience', aspiration: excerpt(aspiration), episode: excerpt(episode),
  } };
}

// Keep both sides in the same area. Never fill a missing lived account with a
// model's gap prediction, another exercise's answers or an inferred emotion.
function topicsFor(profile: ParticipantProfile): Topic[] {
  const areas = orderedByImportance(profile.quadrantGap?.importanceOrder);
  const topics: Topic[] = [];
  for (const label of areas) {
    const aspiration = onboardingText(profile.bestPossibleSelf.domains?.[label]);
    const episode = onboardingText(profile.currentSelf?.domains?.[label]);
    if (aspiration || episode) topics.push(onboardingTopic(label, aspiration, episode));
  }
  if (!topics.length) {
    const aspiration = onboardingText(profile.bestPossibleSelf.writeup);
    const episode = onboardingText(profile.currentSelf?.writeup);
    if (aspiration || episode) topics.push(onboardingTopic('My reflections', aspiration, episode));
  }
  topics.push({ label: own, value: { kind: 'aspiration_experience', aspiration: '', episode: '' } });
  return topics;
}

export function philosophyTopic(profile: ParticipantProfile, draft: Record<string, unknown>) {
  const topics = topicsFor(profile);
  const edits = (draft.topicEdits ?? {}) as TopicEdits;
  const saved = draft.experience as PhilosophyExperience | undefined;
  const previous = edits[earlier] ?? (!topics.some(item => item.label === draft.topic) && saved);
  if (previous) topics.unshift({ label: earlier, value: previous });
  const selected = topics.find(t => t.label === draft.topic)
    ?? (previous ? topics[0] : topics.find(t => t.value.aspiration && t.value.episode) ?? topics[0]);
  const value = saved ?? selected.value;
  // Old drafts created before participants answered either feeling question
  // can move straight into the dialogue without losing any text.
  const experience: PhilosophyExperience = !('kind' in value) && !value.expectedFeeling && !value.actualFeeling
    ? { kind: 'aspiration_experience', aspiration: value.aspiration, episode: value.episode } : value;
  return { topics, topic: selected.label, source: selected.source, experience, edits };
}

const labels = { aspiration: 'What I hope for', episode: 'What I’ve experienced' };
const placeholders = {
  aspiration: 'Something you want for yourself…',
  episode: 'A moment you remember or what everyday life has been like…',
};

function FocusRow({ name, text, source, limit, change }: {
  name: keyof typeof labels; text: string; source?: string; limit: number; change: (value: string) => void;
}) {
  const [editing, setEditing] = useState(!text || text.length > limit);
  const id = 'philosophy-' + name;
  const tooLong = text.length > limit;
  return <div className="focus-row">
    <div className="focus-row-heading">
      <label htmlFor={editing ? id : undefined}>{labels[name]}</label>
      <button className="focus-edit" type="button" aria-label={(editing ? 'Done editing ' : 'Edit ') + labels[name]}
        disabled={editing && (!text.trim() || tooLong)} onClick={() => setEditing(!editing)}>
        {editing ? 'Done' : 'Edit'}
      </button>
    </div>
    {editing ? <>
      <textarea className="textarea" id={id} rows={3} value={text} placeholder={placeholders[name]}
        maxLength={limit} onChange={event => change(event.target.value)}
        aria-invalid={tooLong} aria-describedby={tooLong ? id + '-hint' : undefined} />
      {tooLong && <p className="field-error" id={id + '-hint'}>Choose a shorter excerpt to explore ({text.length} of {limit} characters).</p>}
    </> : <p>{text}</p>}
    {source && source !== text && <details className="focus-source">
      <summary>{source.startsWith(text) && text ? 'View full onboarding note' : 'View original onboarding note'}</summary>
      <p>{source}</p>
      {source.length <= limit && <button type="button" className="btn secondary small"
        onClick={() => { change(source); setEditing(false); }}>Use full note</button>}
    </details>}
  </div>;
}

export function ExperienceForm({ focus, change, proceed, busy, matched }: {
  focus: ReturnType<typeof philosophyTopic>; change: (value: PhilosophyExperience, topic: string) => void;
  proceed: () => void; busy: boolean; matched: boolean;
}) {
  const { topics, topic, source, experience: value, edits } = focus;
  const limits = 'kind' in value ? focusLimits : experienceLimits;
  const edit = (patch: Partial<Pick<PhilosophyExperience, 'aspiration' | 'episode'>>) => change({ ...value, ...patch }, topic);
  return <>
    <h2>What would you like to explore?</h2>
    <p className="lead focus-lead">{topic === own
      ? 'Choose one hope and a real experience that goes with it. A few words are enough.'
      : 'Compare what you hoped for with everyday life. Edit either reflection or choose another topic.'}</p>
    <fieldset className="philosophy-experience" disabled={busy}>
      {topics.length > 1 && <label className="focus-topic">
        <span>Topic</span>
        <select className="select-input" value={topic} onChange={event => {
          const next = topics.find(item => item.label === event.target.value)!;
          change(edits[next.label] ?? next.value, next.label);
        }}>
          {topics.map(item => <option key={item.label}>{item.label}</option>)}
        </select>
      </label>}
      <div className="focus-pair" key={topic}>
        <FocusRow name="aspiration" source={source?.aspiration} text={value.aspiration} limit={limits.aspiration} change={aspiration => edit({ aspiration })} />
        <FocusRow name="episode" source={source?.episode} text={value.episode} limit={limits.episode} change={episode => edit({ episode })} />
      </div>
      {!('kind' in value) && <details className="focus-previous" open={!validExperience(value)}>
        <summary>Your earlier feelings</summary>
        <div className="philosophy-feelings">
          {(['expectedFeeling', 'actualFeeling'] as const).map(key => <label className="field" key={key}>
            <span className="field-label">{key === 'expectedFeeling' ? 'What I expected to feel' : 'How I felt'}</span>
            <textarea className="textarea" value={value[key]} maxLength={experienceLimits[key]}
              onChange={event => change({ ...value, [key]: event.target.value }, topic)} />
          </label>)}
        </div>
      </details>}
      <p className="focus-hint">Eudia will suggest a possible tension. You can edit it or say your experience matched your hopes.</p>
      <div className="actions">
        <button className="btn" type="button" disabled={!validExperience(value)} onClick={proceed}>
          {busy ? 'Comparing your reflections…' : matched ? 'See my choices' : 'Compare my reflections'}
        </button>
      </div>
    </fieldset>
  </>;
}

export function FocusSummary({ value, inquiry }: { value: PhilosophyExperience; inquiry?: PhilosophyInquiry }) {
  return <dl className="focus-summary">
    <div><dt>{labels.aspiration}</dt><dd>{value.aspiration}</dd></div>
    <div><dt>{labels.episode}</dt><dd>{value.episode}</dd></div>
    {inquiry && 'text' in inquiry && <div><dt>{inquiry.status === 'edited' ? 'My tension' : 'What I’m exploring'}</dt><dd>{inquiry.text}</dd></div>}
  </dl>;
}

export function InquiryReview({ experience, wording, original, own, earlier, editing, edit, correction, update, accept, back, busy }: {
  experience: PhilosophyExperience; wording: string; original: string; own: boolean; earlier: boolean;
  editing: boolean; edit: () => void; correction: string;
  update: (patch: Record<string, unknown>) => void;
  accept: (inquiry: PhilosophyInquiry) => void; back: () => void; busy: boolean;
}) {
  const useWording = (text: string) => {
    const value = text.trim();
    if (!value || value.length > INQUIRY_LIMIT) return;
    // Opening the editor without changing Eudia’s wording is still confirmation.
    accept({ status: value === original.trim() && !(earlier && own) ? 'confirmed' : 'edited', text: value });
  };
  return <>
    <FocusSummary value={experience} />
    <fieldset className="philosophy-experience" disabled={busy}>
      <div className="inquiry-card">
        {editing ? <>
          <label className="field">
            <span className="field-label">Your tension</span>
            <span className="field-hint">Edit the wording or replace it with your own thought or question.</span>
            <textarea className="textarea" autoFocus rows={4} value={correction} maxLength={INQUIRY_LIMIT}
              placeholder="I hoped for… but what I experienced was…"
              onChange={event => update({ correction: event.target.value })} />
          </label>
          <div className="actions">
            <button className="btn" disabled={!correction.trim()} onClick={() => useWording(correction)}>Use my words</button>
            <button className="btn ghost" onClick={() => update({ editingInquiry: false, correction: '' })}>Back to options</button>
          </div>
        </> : <>
          <p className="prompt-meta">{own ? 'YOUR TENSION' : earlier ? 'YOUR EARLIER QUESTION' : 'A POSSIBLE TENSION'}</p>
          <p className="focus-question">{wording}</p>
          <div className="inquiry-options">
            <button className="btn secondary" onClick={() => useWording(wording)}>Yes, let’s explore that</button>
            <button className="btn secondary" onClick={edit}>Edit tension</button>
            <button className="btn secondary" onClick={() => accept({ status: 'aligned' })}>My experience matched my hopes</button>
            <button className="btn secondary" onClick={() => accept({ status: 'open' })}>I’m not sure yet</button>
          </div>
        </>}
      </div>
      <div className="inquiry-footer">
        <span role="status">{busy ? 'Finding four perspectives…' : 'Your choice guides which philosophers Eudia suggests.'}</span>
        <button className="btn ghost small" onClick={back}>Change topic</button>
      </div>
    </fieldset>
  </>;
}

export function StanceChoices({ values, change, single = false }: {
  values: PhilosophyStance[]; change: (values: PhilosophyStance[]) => void; single?: boolean;
}) {
  const toggle = (key: PhilosophyStance) => {
    if (values.includes(key)) return change(values.filter(value => value !== key));
    if (single || key === 'keep' || key === 'unsure') return change([key]);
    change([...values.filter(value => value !== 'keep' && value !== 'unsure'), key]);
  };
  return <fieldset className="philosophy-stance">
    <legend className="field-label">Where do you stand? <span>Optional</span></legend>
    {!single && <p className="field-hint">You can rethink more than one thing.</p>}
    {(Object.keys(philosophyStances) as PhilosophyStance[]).map(key =>
      <button type="button" key={key} aria-pressed={values.includes(key)} onClick={() => toggle(key)}>
        {philosophyStances[key]}
      </button>
    )}
  </fieldset>;
}
