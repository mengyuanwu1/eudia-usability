import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import {
  MAX_CHALLENGE_EXPLORATION_ANSWER, MAX_CHALLENGE_EXPLORATION_TURNS,
} from '../functions/src/challengeDiscovery';
import {
  askChallengeQuestion, getChallengeOpening, DOMAINS,
  type ChallengeDiscovery, type DiscoveryOpening, type Domain, type ParticipantProfile,
} from './studyApi';
import './ChallengeConversation.css';

type Topic = { gap: string; domain: Domain };
type Stage = 'focus' | 'edit' | 'barrier' | 'feeling' | 'explore';
export type Preparation = ChallengeDiscovery & {
  stage: Stage;
  focusQuestion?: string;
  // Older drafts could have a preset question instead of a generated one.
  generatedQuestion?: boolean;
  // Only the current prompt and unsent answer live outside the completed pairs.
  question?: string;
  reply?: string;
};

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
    a?.barrier === b?.barrier && a?.feeling === b?.feeling &&
    a?.barrierQuestion === b?.barrierQuestion && a?.feelingQuestion === b?.feelingQuestion &&
    (a?.exploration?.length ?? 0) === (b?.exploration?.length ?? 0) &&
    (a?.exploration ?? []).every((turn, index) =>
      turn.question === b?.exploration?.[index]?.question && turn.answer === b?.exploration?.[index]?.answer);
}

// When only a saved proposal is available, reopen its last answer in the
// composer. The participant can build on it without repeating the interview.
function resume(saved: ChallengeDiscovery): Preparation {
  const { exploration = [] } = saved;
  const last = exploration.at(-1);
  if (last) return { ...saved, stage: 'explore', exploration: exploration.slice(0, -1),
    question: last.question, reply: last.answer };
  return { ...saved, stage: 'feeling', question: saved.feelingQuestion };
}

function focusOnly(current: Preparation): ChallengeDiscovery {
  const { gap, gapSource, domain } = current;
  return { gap: gap.trim(), gapSource, ...(domain && { domain }), barrier: '', feeling: '' };
}

function submitted(current: Preparation): ChallengeDiscovery {
  const { barrier, barrierQuestion, feeling, stage, question, reply, exploration = [] } = current;
  const feelingQuestion = current.feelingQuestion || (stage === 'feeling' ? question : undefined);
  return {
    ...focusOnly(current), barrier: barrier.trim(), ...(barrierQuestion && { barrierQuestion }),
    ...(feelingQuestion && { feelingQuestion }), feeling: feeling.trim(),
    exploration: stage === 'explore' && reply?.trim() && question
      ? [...exploration, { question, answer: reply.trim() }] : exploration,
  };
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
  const original = preparation ?? (saved ? resume(saved) : start(topics[0]));
  const [edit, setEdit] = useState<Preparation>();
  const current = edit ?? original;
  const { stage, gap, domain, barrier, feeling, focusQuestion, gapSource, exploration = [] } = current;
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const stream = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const request = useRef(0);
  const discussing = stage === 'feeling' || stage === 'explore';
  const answering = stage === 'barrier' || discussing;
  const response = stage === 'explore' ? current.reply ?? '' : feeling;
  const full = stage === 'explore' && exploration.length >= MAX_CHALLENGE_EXPLORATION_TURNS - 1;
  const pending = busy || asking;
  const focus = { ...focusOnly(current),
    gapSource: domain ? (gap.trim() === topics.find(t => t.domain === domain)?.gap ? 'confirmed' : 'edited') : 'own',
  } satisfies ChallengeDiscovery;
  // Keep historical exchanges as they were. Ask for a fresh prompt before an
  // unanswered, unverified question can be used from an older draft.
  const refreshBarrier = !edit && stage === 'barrier' && !barrier && (!current.generatedQuestion || !current.barrierQuestion);
  const refreshFeeling = !edit && stage === 'feeling' && !feeling && (!current.generatedQuestion || !current.feelingQuestion);
  const barrierQuestion = refreshBarrier ? undefined : current.barrierQuestion;
  const feelingQuestion = refreshFeeling ? undefined : current.feelingQuestion || (stage === 'feeling' ? current.question : undefined);
  const afterBarrier: ChallengeDiscovery = { ...focusOnly(current), ...(barrierQuestion && { barrierQuestion }), barrier: barrier.trim() };
  useEffect(() => () => { request.current += 1; }, []);
  useLayoutEffect(() => {
    const panel = stream.current;
    const last = panel?.lastElementChild;
    if (!panel || !last || !answering) return;
    const top = panel.scrollTop + last.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    panel.scrollTop = Math.min(panel.scrollHeight - panel.clientHeight, top - 4);
  }, [answering, stage, current.question, exploration.length, asking, !!edit]);
  const activeEdit = !!edit;
  useEffect(() => {
    if (activeEdit && !asking) composer.current?.focus({ preventScroll: true });
  }, [activeEdit, asking, stage]);

  function commit(next: Preparation) {
    setFailed(false);
    setEdit(undefined);
    onChange(next);
  }
  function change(patch: Partial<Preparation>) {
    setFailed(false);
    if (edit) setEdit({ ...current, ...patch });
    else onChange({ ...current, ...patch });
  }
  function revise(next?: Preparation) {
    setFailed(false);
    setEdit(next);
  }
  function choose(topic?: Topic) {
    const next = { ...start(topic), focusQuestion };
    if (edit) revise(next);
    else commit(next);
  }

  const ask = async (target: 'barrier' | 'feeling' | 'explore', discovery: ChallengeDiscovery) => {
    if (pending || !discovery.gap) return;
    const turn = ++request.current;
    const started = performance.now();
    setAsking(true);
    setFailed(false);
    setSkipping(target === 'feeling' && !discovery.barrier);
    try {
      const question = await askChallengeQuestion(target, discovery);
      if (turn !== request.current) return;
      onQuestion('success', started);
      const next = { ...discovery, stage: target, focusQuestion, generatedQuestion: true };
      if (target === 'barrier') commit({ ...next, barrierQuestion: question });
      else if (target === 'feeling') commit({ ...next, feelingQuestion: question, question });
      else commit({ ...next, question, reply: '' });
      // Keep the composer in reach when the conversation grows on small screens.
      window.requestAnimationFrame(() => {
        if (turn === request.current) composer.current?.scrollIntoView({ block: 'nearest' });
      });
    } catch {
      if (turn === request.current) {
        onQuestion('error', started);
        setFailed(true);
      }
    } finally {
      if (turn === request.current) setAsking(false);
    }
  };
  const submitGap = () => {
    if (!gap.trim()) return;
    if (edit && gap.trim() === original.gap && domain === original.domain) return revise();
    void ask('barrier', focus);
  };
  const submitBarrier = (skip = false) => {
    const next = { ...afterBarrier, barrier: skip ? '' : barrier.trim() };
    if (edit && next.barrier === original.barrier) return revise();
    void ask('feeling', next);
  };
  const unchangedReply = edit && discussing && (stage === 'feeling'
    ? feeling.trim() === original.feeling
    : response.trim() === original.exploration?.[exploration.length]?.answer);
  const followUp = () => {
    if (!response.trim() || full) return;
    if (unchangedReply) return revise();
    void ask('explore', submitted(current));
  };
  const propose = () => {
    if (pending) return;
    // Simply opening Edit must never silently discard the replies that followed.
    const selected = unchangedReply ? original : current;
    if (edit) commit(selected);
    onGenerate(submitted(selected));
  };
  const alternatives = topics.filter(topic => topic.domain !== domain);
  const retry = failed && !pending;
  const error = retry && <p role="alert" className="inline-error">Eudia couldn’t load the next question. Your reply is still here.</p>;
  const loading = <OpeningQuestions onReady={questions => change({ focusQuestion: questions.focus })} onQuestion={onQuestion} />;
  const startEdit = (next: Preparation) => !edit ? () => revise(next) : undefined;

  return <div className="challenge-discovery">
    <h2>Let’s explore your barrier</h2>
    <fieldset disabled={pending}>
      <div className={`discovery-messages${answering ? ' chat-stream' : ''}`} ref={stream}
        role="log" aria-label="Exploring your goal with Eudia" aria-live="polite"
        tabIndex={answering ? 0 : undefined}>
        {stage === 'focus' && <Reply>
          <span className="discovery-source">{domain && gapSource === 'confirmed' ? domain + ' · Your values map' : 'Your focus'}</span>
          <span className="discovery-gap">{gap}</span>
          {focusQuestion ?? loading}
        </Reply>}
        {answering && <>
          <Reply fromUser onEdit={startEdit({ ...current, stage: 'edit' })}>{gap}</Reply>
          {barrierQuestion && <Reply>{barrierQuestion}</Reply>}
        </>}
        {discussing && <>
          {barrier && <Reply fromUser onEdit={startEdit({ ...current, stage: 'barrier' })}>{barrier}</Reply>}
          {feelingQuestion && <Reply>{feelingQuestion}</Reply>}
        </>}
        {stage === 'explore' && <>
          <Reply fromUser onEdit={startEdit({ ...afterBarrier, stage: 'feeling', focusQuestion, feeling,
            question: feelingQuestion, feelingQuestion })}>{feeling}</Reply>
          {exploration.map((pair, index) => <Fragment key={index}>
            <Reply>{pair.question}</Reply>
            <Reply fromUser onEdit={startEdit({ ...current, exploration: exploration.slice(0, index),
              question: pair.question, reply: pair.answer })}>{pair.answer}</Reply>
          </Fragment>)}
          <Reply>{current.question}</Reply>
        </>}
      </div>
      {edit && <div className="discovery-revision">
        <span>Changing this reply will replace the conversation that followed.</span>
        <button type="button" className="discovery-edit" onClick={() => revise()}>Cancel edit</button>
      </div>}
      {stage === 'focus' && <>
        {error}
        <div className="actions">
          <button type="button" className="btn" disabled={!focusQuestion} onClick={submitGap}>{asking ? 'Eudia is thinking…' : retry ? 'Try again' : 'Yes, let’s explore this'}</button>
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
          <textarea ref={composer} className="textarea" rows={3} maxLength={1000} value={gap} placeholder="I’d like to…"
            onChange={event => change({ gap: event.target.value })} />
        </label>
        {error}
        <div className="actions">
          <button className="btn" type="button" disabled={!gap.trim()} onClick={submitGap}>{asking ? 'Eudia is thinking…' : retry ? 'Try again' : 'Use this focus'}</button>
          {!!topics.length && <button type="button" className="btn ghost" onClick={() => choose(topics[0])}>Use my values map</button>}
        </div>
      </>}
      {(refreshBarrier || refreshFeeling) && <>
        {error}
        <button className="btn" type="button" onClick={() => refreshBarrier
          ? void ask('barrier', focus) : void ask('feeling', afterBarrier)}>
          {asking ? 'Eudia is thinking…' : retry ? 'Try again' : 'Continue with Eudia'}
        </button>
      </>}
      {stage === 'barrier' && !refreshBarrier && <>
        <label className="field"><span className="field-label">Your reply</span>
          <textarea ref={composer} className="textarea" rows={2} maxLength={500} placeholder="Last time…" value={barrier}
            onChange={event => change({ barrier: event.target.value })} />
        </label>
        {error}
        <div className="actions">
          <button className="btn" type="button" disabled={!barrier.trim()} onClick={() => submitBarrier()}>{asking && !skipping ? 'Thinking…' : retry && !skipping ? 'Try again' : 'Send'}</button>
          <button className="btn ghost" type="button" onClick={() => submitBarrier(true)}>{asking && skipping ? 'Thinking…' : retry && skipping ? 'Try skipping again' : 'Skip this question'}</button>
        </div>
      </>}
      {discussing && !refreshFeeling && <>
        <label className="field"><span className="field-label">Your reply</span>
          <textarea ref={composer} className="textarea" rows={2} maxLength={stage === 'feeling' ? 500 : MAX_CHALLENGE_EXPLORATION_ANSWER}
            placeholder={stage === 'feeling' ? 'A word or two is enough…' : 'Share a thought or ask a question…'} value={response}
            onChange={event => change(stage === 'feeling' ? { feeling: event.target.value } : { reply: event.target.value })} />
        </label>
        {error}
        {full && <p className="field-hint">You’ve reached the conversation limit. You can include one last reply with your step.</p>}
        <div className="actions discovery-actions">
          {!full && <button className="btn" type="button" disabled={!response.trim()} onClick={followUp}>{asking ? 'Thinking…' : retry ? 'Try again' : 'Send'}</button>}
          <button className={full ? 'btn' : 'btn secondary'} type="button" onClick={propose}>
            {busy ? 'Preparing your step…' : 'Suggest a five-minute step'}
          </button>
        </div>
        {!full && !edit && !asking && <p className="discovery-hint">Send a reply to keep exploring, or ask for a step whenever you’re ready.</p>}
        {!barrier && !edit && <button className="btn ghost small" type="button"
          onClick={() => revise({ ...current, stage: 'barrier' })}>Add what got in the way</button>}
      </>}
      <span className="sr-only" role="status">{asking ? 'Eudia is thinking…' : ''}</span>
    </fieldset>
  </div>;
}
