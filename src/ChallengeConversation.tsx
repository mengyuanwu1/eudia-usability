import { useEffect, useRef, useState } from 'react';
import { askAboutChallengeFeeling, DOMAINS, type ChallengeDiscovery, type Domain, type ParticipantProfile } from './studyApi';
import './ChallengeConversation.css';

type Topic = { gap: string; domain: Domain };
type Stage = 'focus' | 'edit' | 'barrier' | 'feeling';
export type Preparation = ChallengeDiscovery & { stage: Stage; question?: string };

// Start with a participant-written priority. A model suggestion that was left
// blank on the values map isn't a personal commitment.
function topicsFor(profile?: ParticipantProfile): Topic[] {
  const map = profile?.quadrantGap;
  const order = [...new Set([...(map?.importanceOrder ?? []), ...DOMAINS])];
  return order.flatMap(domain => {
    const gap = map?.alignment?.[domain]?.gapExisting?.userInput?.trim();
    return gap ? [{ domain, gap }] : [];
  }).sort((a, b) => Number(map?.alignment[a.domain]?.gapRating.userInput === 5)
    - Number(map?.alignment[b.domain]?.gapRating.userInput === 5));
}

function start(topic?: Topic): Preparation {
  return { stage: topic ? 'focus' : 'edit', gap: topic?.gap ?? '',
    gapSource: topic ? 'confirmed' : 'own', ...(topic && { domain: topic.domain }),
    barrier: '', feeling: '' };
}

export function sameDiscovery(a?: ChallengeDiscovery, b?: ChallengeDiscovery) {
  return a?.gap === b?.gap && a?.domain === b?.domain && a?.gapSource === b?.gapSource &&
    a?.barrier === b?.barrier && a?.feeling === b?.feeling;
}

const feelingPrompt = 'When you picture taking that step, what feelings come up, if any?';

function Reply({ children, fromUser = false, onEdit }: {
  children: React.ReactNode; fromUser?: boolean; onEdit?: () => void;
}) {
  return <div className={fromUser ? 'chat-line user' : 'chat-line assistant'}>
    <span className="chat-speaker">{fromUser ? 'You' : 'Eudia'}
      {onEdit && <button type="button" className="discovery-edit" onClick={onEdit}>Edit</button>}
    </span>
    {children}
  </div>;
}

export function ChallengeConversation({ profile, preparation, saved, onChange, onGenerate, onQuestion, busy }: {
  profile?: ParticipantProfile;
  preparation?: Preparation;
  saved?: ChallengeDiscovery;
  onChange: (next: Preparation) => void;
  onGenerate: (next: ChallengeDiscovery) => void;
  onQuestion: (outcome: 'success' | 'error', startedAt: number) => void;
  busy: boolean;
}) {
  const topics = topicsFor(profile);
  const current: Preparation = preparation ?? (saved ? { ...saved, stage: 'focus' } : start(topics[0]));
  const { stage, gap, domain, barrier, feeling, gapSource } = current;
  const [asking, setAsking] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);
  useEffect(() => {
    if (stage === 'barrier' || stage === 'feeling') end.current?.scrollIntoView({ block: 'nearest' });
  }, [stage, asking]);
  const change = (patch: Partial<Preparation>) => onChange({ ...current, ...patch });
  const submitGap = () => {
    if (!gap.trim()) return;
    const original = topics.find(t => t.domain === domain)?.gap;
    change({ stage: 'barrier', gap: gap.trim(),
      gapSource: domain ? (gap.trim() === original ? 'confirmed' : 'edited') : 'own',
      ...(saved && gap.trim() !== saved.gap ? { barrier: '', feeling: '', question: undefined } : {}) });
  };
  const submitBarrier = async (answer: string) => {
    if (busy || asking) return;
    const next = answer.trim();
    const patch: Partial<Preparation> = { barrier: next, stage: 'feeling' };
    if (!next) {
      change({ ...patch, question: feelingPrompt, ...(barrier.trim() && { feeling: '' }) });
      return;
    }
    if ((next === saved?.barrier && saved.gap === gap) ||
        (current.question && next === barrier)) {
      change({ ...patch, question: current.question || feelingPrompt });
      return;
    }
    const turn = ++request.current;
    const startedAt = performance.now();
    setAsking(true);
    let question = feelingPrompt;
    try {
      question = await askAboutChallengeFeeling({ gap, domain, gapSource, barrier: next, feeling: '' });
      onQuestion('success', startedAt);
    } catch {
      // A slow or unavailable follow-up must not prevent a participant from continuing.
      onQuestion('error', startedAt);
    }
    if (turn === request.current) {
      change({ ...patch, question });
      setAsking(false);
    }
  };
  const propose = (answer: string) => onGenerate({
    gap, gapSource, ...(domain && { domain }), barrier, feeling: answer.trim(),
  });
  const alternatives = topics.filter(topic => topic.domain !== domain);
  return <div className="challenge-discovery">
    <h2>Let’s find a step that fits.</h2>
    <fieldset disabled={busy || asking}>
      <div className="discovery-messages" aria-live="polite">
        {stage === 'focus' && <Reply>
          <span className="discovery-source">{domain && gapSource === 'confirmed' ? domain + ' · Your values map' : 'Your focus'}</span>
          <span className="discovery-gap">{gap}</span>
          Is this what you’d like to work on today?
        </Reply>}
        {stage === 'edit' && <Reply>What would you like to do more of, and what’s happening instead? A few words are enough.</Reply>}
        {(stage === 'barrier' || stage === 'feeling') && <>
          <Reply fromUser onEdit={() => change({ stage: 'focus' })}>{gap}</Reply>
          <Reply>Think of the last time you wanted to take a step in that direction. What, if anything, got in the way?</Reply>
        </>}
        {stage === 'feeling' && <>
          {barrier && <Reply fromUser onEdit={() => change({ stage: 'barrier' })}>{barrier}</Reply>}
          <Reply>{current.question || feelingPrompt}</Reply>
        </>}
      </div>
      {stage === 'focus' && <>
        <div className="actions">
          <button type="button" className="btn" onClick={submitGap}>Yes, let’s explore this</button>
          <button type="button" className="btn secondary" onClick={() => change({ stage: 'edit' })}>Edit this</button>
          <button type="button" className="btn ghost" onClick={() => onChange(start())}>Something else</button>
        </div>
        {!!alternatives.length && <details className="discovery-topics">
          <summary>Choose another area from your values map</summary>
          {alternatives.map(topic => <button key={topic.domain} type="button" onClick={() => onChange(start(topic))}>
            <strong>{topic.domain}</strong>{topic.gap}
          </button>)}
        </details>}
      </>}
      {stage === 'edit' && <>
        <label className="field"><span className="field-label">Your focus</span>
          <textarea className="textarea" rows={3} maxLength={1000} value={gap} placeholder="I’d like to…"
            onChange={event => change({ gap: event.target.value, question: undefined, barrier: '', feeling: '' })} />
        </label>
        <div className="actions">
          <button className="btn" type="button" disabled={!gap.trim()} onClick={submitGap}>Use this focus</button>
          {!!topics.length && <button type="button" className="btn ghost" onClick={() => onChange(start(topics[0]))}>Use my values map</button>}
        </div>
      </>}
      {stage === 'barrier' && <>
        <label className="field"><span className="field-label">Your reply</span>
          <textarea className="textarea" rows={2} maxLength={500} placeholder="Last time…" value={barrier}
            onChange={event => change({ barrier: event.target.value, question: undefined, feeling: '' })} />
        </label>
        <div className="actions">
          <button className="btn" type="button" disabled={!barrier.trim()} onClick={() => void submitBarrier(barrier)}>{asking ? 'Eudia is thinking…' : 'Send'}</button>
          <button className="btn ghost" type="button" onClick={() => void submitBarrier('')}>Skip this question</button>
        </div>
      </>}
      {stage === 'feeling' && <>
        <label className="field"><span className="field-label">Your reply</span>
          <textarea className="textarea" rows={2} maxLength={500} placeholder="A word or two is enough…" value={feeling}
            onChange={event => change({ feeling: event.target.value })} />
        </label>
        <div className="actions">
          <button className="btn" type="button" disabled={!feeling.trim()} onClick={() => propose(feeling)}>{busy ? 'Preparing your step…' : 'Suggest a five-minute step'}</button>
          <button className="btn ghost" type="button" onClick={() => propose('')}>Continue without answering</button>
          {!barrier && <button className="btn ghost small" type="button" onClick={() => change({ stage: 'barrier' })}>Add what got in the way</button>}
        </div>
      </>}
      <div ref={end} />
    </fieldset>
  </div>;
}
