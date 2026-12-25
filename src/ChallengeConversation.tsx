import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  askAboutChallengeFeeling, getChallengeOpening, standardOpening, DOMAINS,
  type ChallengeDiscovery, type DiscoveryOpening, type Domain, type ParticipantProfile,
} from './studyApi';
import './ChallengeConversation.css';

type Topic = { gap: string; domain: Domain };
type Stage = 'focus' | 'edit' | 'barrier' | 'feeling';
export type Preparation = ChallengeDiscovery & { stage: Stage; opening?: DiscoveryOpening; question?: string };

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

function OpeningQuestions({ onReady, onQuestion }: {
  onReady: (opening: DiscoveryOpening) => void;
  onQuestion: (outcome: 'success' | 'error', startedAt: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const finish = useEffectEvent((opening: DiscoveryOpening | undefined, started: number) => {
    onQuestion(opening ? 'success' : 'error', started);
    if (opening) onReady(opening);
    else setFailed(true);
  });
  useEffect(() => {
    if (failed) return;
    // Cancel a StrictMode remount before calling the service and ignore late
    // results if the participant changes screens or resets this exercise.
    let active = true;
    const timer = window.setTimeout(async () => {
      const started = performance.now();
      const opening = await getChallengeOpening().catch(() => undefined);
      if (active) finish(opening, started);
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [failed]);
  if (!failed) return <span role="status">Eudia is thinking…</span>;
  return <>
    Eudia couldn’t load the questions.
    <div className="actions">
      <button type="button" className="btn secondary small" onClick={() => setFailed(false)}>Try again</button>
      <button type="button" className="btn ghost small" onClick={() => onReady(standardOpening)}>Use standard questions</button>
    </div>
  </>;
}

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
  const { stage, gap, domain, barrier, feeling, gapSource, opening } = current;
  const [asking, setAsking] = useState(false);
  const [followUpFailed, setFollowUpFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);
  useEffect(() => {
    if (stage === 'barrier' || stage === 'feeling') end.current?.scrollIntoView({ block: 'nearest' });
  }, [stage, asking, opening]);
  const change = (patch: Partial<Preparation>) => {
    setFollowUpFailed(false);
    onChange({ ...current, ...patch });
  };
  const choose = (topic?: Topic) => onChange({ ...start(topic), opening });
  const loading = <OpeningQuestions onReady={questions => change({ opening: questions })} onQuestion={onQuestion} />;
  const submitGap = () => {
    if (!gap.trim()) return;
    const original = topics.find(t => t.domain === domain)?.gap;
    change({ stage: 'barrier', gap: gap.trim(),
      gapSource: domain ? (gap.trim() === original ? 'confirmed' : 'edited') : 'own' });
  };
  const submitBarrier = async (answer: string) => {
    if (busy || asking || !opening) return;
    const next = answer.trim();
    const patch: Partial<Preparation> = { barrier: next, stage: 'feeling' };
    if (!next) {
      change({ ...patch, question: opening.skipped, ...(barrier.trim() && { feeling: '' }) });
      return;
    }
    if ((next === saved?.barrier && saved.gap === gap) ||
        (current.question && next === barrier)) {
      change({ ...patch, question: current.question || opening.skipped });
      return;
    }
    const turn = ++request.current;
    const startedAt = performance.now();
    setAsking(true);
    setFollowUpFailed(false);
    try {
      const question = await askAboutChallengeFeeling({ gap, domain, gapSource, barrier: next, feeling: '' });
      onQuestion('success', startedAt);
      if (turn === request.current) change({ ...patch, question });
    } catch {
      onQuestion('error', startedAt);
      if (turn === request.current) setFollowUpFailed(true);
    } finally {
      if (turn === request.current) setAsking(false);
    }
  };
  const propose = (answer: string) => onGenerate({
    gap, gapSource, ...(domain && { domain }), barrier, feeling: answer.trim(),
  });
  const alternatives = topics.filter(topic => topic.domain !== domain);
  return <div className="challenge-discovery">
    <h2>Let’s explore your barrier</h2>
    <fieldset disabled={busy || asking}>
      <div className="discovery-messages" aria-live="polite">
        {stage === 'focus' && <Reply>
          <span className="discovery-source">{domain && gapSource === 'confirmed' ? domain + ' · Your values map' : 'Your focus'}</span>
          <span className="discovery-gap">{gap}</span>
          {opening?.focus ?? loading}
        </Reply>}
        {(stage === 'barrier' || stage === 'feeling') && <>
          <Reply fromUser onEdit={() => change({ stage: 'focus' })}>{gap}</Reply>
          <Reply>{opening?.barrier ?? (stage === 'barrier' ? loading : standardOpening.barrier)}</Reply>
        </>}
        {stage === 'feeling' && <>
          {barrier && <Reply fromUser onEdit={() => change({ stage: 'barrier' })}>{barrier}</Reply>}
          <Reply>{current.question || opening?.skipped || standardOpening.skipped}</Reply>
        </>}
      </div>
      {stage === 'focus' && <>
        <div className="actions">
          <button type="button" className="btn" disabled={!opening} onClick={submitGap}>Yes, let’s explore this</button>
          <button type="button" className="btn secondary" onClick={() => change({ stage: 'edit' })}>Edit this</button>
          <button type="button" className="btn ghost" onClick={() => choose()}>Something else</button>
        </div>
        {!!alternatives.length && <details className="discovery-topics">
          <summary>Choose another area from your values map</summary>
          {alternatives.map(topic => <button key={topic.domain} type="button" onClick={() => choose(topic)}>
            <strong>{topic.domain}</strong>{topic.gap}
          </button>)}
        </details>}
      </>}
      {stage === 'edit' && <>
        <label className="field"><span className="field-label">Your focus</span>
          <span className="field-hint">Describe what you’d like to do and what’s happening instead. A few words are enough.</span>
          <textarea className="textarea" rows={3} maxLength={1000} value={gap} placeholder="I’d like to…"
            onChange={event => change({ gap: event.target.value, question: undefined, barrier: '', feeling: '' })} />
        </label>
        <div className="actions">
          <button className="btn" type="button" disabled={!gap.trim()} onClick={submitGap}>Use this focus</button>
          {!!topics.length && <button type="button" className="btn ghost" onClick={() => choose(topics[0])}>Use my values map</button>}
        </div>
      </>}
      {stage === 'barrier' && opening && <>
        <label className="field"><span className="field-label">Your reply</span>
          <textarea className="textarea" rows={2} maxLength={500} placeholder="Last time…" value={barrier}
            onChange={event => change({ barrier: event.target.value, question: undefined, feeling: '' })} />
        </label>
        {followUpFailed && <p role="alert" className="inline-error">Eudia couldn’t generate a follow-up. Your reply is still here.</p>}
        <div className="actions">
          <button className="btn" type="button" disabled={!barrier.trim()} onClick={() => void submitBarrier(barrier)}>{asking ? 'Eudia is thinking…' : followUpFailed ? 'Try again' : 'Send'}</button>
          {followUpFailed && <button className="btn secondary" type="button"
            onClick={() => change({ stage: 'feeling', barrier: barrier.trim(), question: opening.skipped })}>Use a general question</button>}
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
