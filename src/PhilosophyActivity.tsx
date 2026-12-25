import { useEffect, useRef, useState } from 'react';
import {
  getPhilosophers, preparePhilosophyInquiry, recommendPhilosopher, runPhilosophy,
  type ChatMessage, type ParticipantProfile, type PhilosopherRecommendation, type PhilosophyReply,
} from './studyApi';
import { ExperienceForm, FocusSummary, InquiryReview, StanceChoices, philosophyTopic } from './PhilosophyExperience';
import { validExperience, type PhilosophyExperience, type PhilosophyStance } from '../functions/src/philosophyExperience';
import {
  guidedInquiry, matchInquiry, MAX_DIALOGUE_REPLIES, nextStages, validInquiry, validStances,
  type PhilosophyInquiry, type PhilosophyStage,
} from '../functions/src/philosophyDialogue';
import { PHILOSOPHER_INTRODUCTIONS } from './philosopherIntroductions';
import { PHILOSOPHER_PORTRAITS, type PhilosopherPortrait } from './philosopherPortraits';

type Props = {
  profile: ParticipantProfile; draft: Record<string, unknown>;
  update: (patch: Record<string, unknown>) => void;
  busy: boolean; onComplete: (data: unknown) => void;
  trackAi: (operation: 'recommend_philosopher' | 'philosophy_turn', outcome: 'success' | 'error', startedAt: number) => void;
};

const emptyChat = {
  messages: [], stages: [], input: '', stance: undefined, stances: [],
  wrapping: false, closing: false, guided: false,
};

function Transcript({ messages, name, portrait, sending, summary }: {
  messages: ChatMessage[]; name: string; portrait?: PhilosopherPortrait; sending: boolean; summary: boolean;
}) {
  const stream = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = stream.current;
    const last = panel?.lastElementChild;
    if (!panel || !last) return;
    // For a long reply on a narrow phone, reveal its start, not just the last question.
    const top = panel.scrollTop + last.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    panel.scrollTop = Math.min(panel.scrollHeight - panel.clientHeight, top - 4);
  }, [messages.length, sending]);
  const turns: ChatMessage[] = sending ? [...messages, { role: 'assistant', content: 'Thinking…' }] : messages;
  return <div ref={stream} className="chat-stream philosopher-chat-stream" role="log"
    aria-label={`Conversation with ${name}`} tabIndex={0}>
    {turns.map(({ role, content }, index) => <div className={`philosopher-chat-turn ${role}`} key={index}>
      {role === 'assistant' && portrait && <img className="philosopher-chat-avatar" src={portrait.src} style={{ objectPosition: portrait.position }} alt="" />}
      <div className={`chat-line ${role}`}>
        <span className="chat-speaker">{role === 'assistant' ? name : 'You'}
          {summary && index === turns.length - 1 && ' · Summary'}</span>
        <span>{content}</span>
      </div>
    </div>)}
  </div>;
}

export function PhilosophyActive({ profile, draft, update, busy, onComplete, trackAi }: Props) {
  const focus = philosophyTopic(profile, draft);
  const { experience, topic, edits } = focus;
  const recommendation = draft.recommendation as PhilosopherRecommendation | undefined;
  const selectedId = typeof draft.philosopherId === 'string' ? draft.philosopherId : '';
  const options = recommendation?.options ?? [];
  const selected = options.find(option => option.id === selectedId);
  const inquiry = validInquiry(draft.inquiry) ? draft.inquiry : undefined;
  // Keep a prior choice or work in progress, but never relabel an unreviewed
  // pre-update connection as a freshly generated tension.
  const previousQuestion = typeof draft.suggestion === 'string' &&
    (inquiry || recommendation || draft.correction || draft.editingInquiry) ? draft.suggestion : '';
  const suggestion = typeof draft.tension === 'string' ? draft.tension : previousQuestion;
  const wording = inquiry?.status === 'edited' ? inquiry.text : suggestion;
  const editTension = () => update({ phase: 'inquiry', editingInquiry: true, correction: wording });
  // Older drafts may have stopped on the separate rationale screen.
  const savedPhase = draft.phase === 'reason' ? 'education' : draft.phase;
  const phase = savedPhase === 'experience' || !validExperience(draft.experience) ? 'experience'
    : savedPhase === 'inquiry' && suggestion ? 'inquiry' : !recommendation ? 'experience'
    : selected && (savedPhase === 'education' || savedPhase === 'chat') ? savedPhase : 'choose';
  const messages = Array.isArray(draft.messages) ? draft.messages as ChatMessage[] : [];
  const stages = Array.isArray(draft.stages) ? draft.stages as PhilosophyStage[] : [];
  const input = typeof draft.input === 'string' ? draft.input : '';
  const stances = validStances(draft.stances) ? draft.stances : [];
  // An already-started, pre-inquiry chat keeps its original three-reply protocol.
  const stance = draft.stance as PhilosophyStance | undefined;
  const userTurns = messages.filter(message => message.role === 'user').length;
  const awaitingAssistant = messages.at(-1)?.role === 'user';
  const completed = inquiry ? stages.at(-1) === 'summary' : !awaitingAssistant && userTurns === 3;
  const canWrap = !!inquiry && nextStages(stages, true).includes('summary');
  const finalTurn = userTurns >= MAX_DIALOGUE_REPLIES - 1;
  const wrapping = canWrap && (finalTurn || !!draft.wrapping);
  const [sending, setSending] = useState(false);
  const [localError, setLocalError] = useState('');
  const [backup, setBackup] = useState<PhilosophyReply>();
  const chosenForSuggestion = selectedId === recommendation?.id;
  const whyThisPerson = selected?.reason ?? '';
  const previous = getPhilosophers().find(person => person.id === selectedId);
  const education = selected?.education ?? '';
  const idea = education.split(/\n\n+/)[0];
  const question = selected?.question ? { perspectiveQuestion: selected.question } : {};
  const introduction = selected ? PHILOSOPHER_INTRODUCTIONS[selected.id] : undefined;
  const portrait = selected ? PHILOSOPHER_PORTRAITS[selected.id] : undefined;
  const request = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { request.current += 1; }, []);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [phase]);

  const changeFocus = (value: PhilosophyExperience, nextTopic: string) => {
    update({ phase: 'experience', topic: nextTopic, experience: value,
      topicEdits: { ...edits, [topic]: experience, [nextTopic]: value },
      tension: undefined, suggestion: undefined, correction: '', editingInquiry: false, inquiry: undefined,
      recommendation: undefined, philosopherId: '', ...emptyChat });
  };

  const review = async () => {
    if (sending || busy || !validExperience(experience)) return;
    if (recommendation || suggestion) {
      update({ phase: recommendation ? 'choose' : 'inquiry', experience, topic });
      return;
    }
    const attempt = ++request.current;
    setSending(true);
    const startedAt = performance.now();
    let text: string;
    try {
      const result = await preparePhilosophyInquiry(experience);
      text = result.suggestion;
      trackAi('recommend_philosopher', 'success', startedAt);
    } catch {
      trackAi('recommend_philosopher', 'error', startedAt);
      text = guidedInquiry(experience);
    }
    if (attempt !== request.current) return;
    update({ phase: 'inquiry', experience, topic, tension: text });
    setSending(false);
  };

  const findPerspectives = async (choice: PhilosophyInquiry) => {
    if (sending || busy || !validInquiry(choice) || !validExperience(experience)) return;
    if (recommendation && inquiry?.status === choice.status &&
      (!('text' in choice) || ('text' in inquiry && choice.text === inquiry.text))) {
      update({ phase: 'choose', editingInquiry: false, correction: '' });
      return;
    }
    const attempt = ++request.current;
    setSending(true);
    const startedAt = performance.now();
    let result: PhilosopherRecommendation;
    try {
      result = await recommendPhilosopher(experience, choice);
      trackAi('recommend_philosopher', 'success', startedAt);
    } catch {
      trackAi('recommend_philosopher', 'error', startedAt);
      result = matchInquiry(experience, choice);
    }
    if (attempt !== request.current) return;
    const restorePrevious = !recommendation && result.options.some(item => item.id === selectedId);
    update({ phase: 'choose', experience, topic, inquiry: choice, recommendation: result,
      editingInquiry: false, correction: '',
      philosopherId: restorePrevious ? selectedId : result.id, ...emptyChat });
    setSending(false);
  };

  const receive = (result: PhilosophyReply, transcript: ChatMessage[]) => {
    setBackup(undefined);
    update({ messages: [...transcript, { role: 'assistant', content: result.reply }],
      ...(result.stage ? { stages: [...stages, result.stage] } : {}),
      closing: false, wrapping: false, guided: !!(draft.guided || result.guided) });
  };

  const sendTurn = async () => {
    if (!selected || sending || busy || completed) return;
    const opening = phase !== 'chat' || !messages.length;
    const closing = awaitingAssistant ? !!draft.closing : wrapping;
    if (!opening && !awaitingAssistant && !input.trim()) return;
    if (inquiry && !nextStages(stages, closing).length) return;
    const next: ChatMessage[] = opening ? [] : awaitingAssistant ? messages
      : [...messages, { role: 'user', content: input.trim() }];
    const attempt = ++request.current;
    // Persist the pending message and intent first so refresh/retry never duplicates a reply.
    update({ phase: 'chat', messages: next, input: '', closing });
    setSending(true); setLocalError(''); setBackup(undefined);
    const startedAt = performance.now();
    try {
      const result = await runPhilosophy({ philosopher: selected.id, messages: next, experience,
        recommendationReason: whyThisPerson, ...question,
        ...(inquiry ? { inquiry, stages, closing, ...(closing && stances.length ? { stances } : {}) }
          : stance ? { stance } : {}) });
      if (attempt !== request.current) return;
      trackAi('philosophy_turn', result.offerRetry ? 'error' : 'success', startedAt);
      if (result.offerRetry) setBackup(result);
      else receive(result, next);
    } catch (cause) {
      if (attempt !== request.current) return;
      trackAi('philosophy_turn', 'error', startedAt);
      setLocalError(cause instanceof Error ? cause.message : 'Could not retrieve a reply. Please try again.');
    } finally { if (attempt === request.current) setSending(false); }
  };

  if (phase === 'experience') return <>
    {previous && !recommendation && <p className="body-copy">Your previous choice was {previous.name}.</p>}
    <ExperienceForm focus={focus} busy={busy || sending} matched={!!recommendation}
      proceed={() => void review()} change={changeFocus} />
  </>;
  return <>
    <h2 ref={heading} tabIndex={-1}>{phase === 'inquiry' ? 'Does this capture it?'
      : phase === 'choose' ? 'Who would you like to talk with?'
      : phase === 'education' ? `Meet ${selected?.name}.`
        : `A conversation with ${selected?.name}`}</h2>
    {phase === 'inquiry' && <InquiryReview experience={experience} wording={wording}
      original={suggestion} own={inquiry?.status === 'edited'} earlier={!!previousQuestion}
      edit={editTension} editing={!!draft.editingInquiry} correction={typeof draft.correction === 'string' ? draft.correction : ''}
      update={update} accept={choice => void findPerspectives(choice)} busy={busy || sending}
      back={() => update({ phase: 'experience', recommendation: undefined })} />}
    {phase === 'choose' && <>
      <p className="lead focus-lead">Choose a question to explore with one of these four philosophers.</p>
      <details className="focus-previous"><summary>What you shared</summary><FocusSummary value={experience} inquiry={inquiry} /></details>
      <div className="philosopher-grid" role="group" aria-label="Choose a philosopher">
        {options.map(person => <button type="button" key={person.id}
          className={`philosopher-option ${selectedId === person.id ? 'selected' : ''}`}
          aria-pressed={selectedId === person.id} onClick={() => update({ philosopherId: person.id })}>
          <strong>{person.name}{recommendation?.id === person.id && <span className="recommended-tag">Suggested</span>}</strong>
          <span className="philosopher-question">{person.question || person.reason || person.summary}</span>
        </button>)}
      </div>
      <div className="actions">
        <button className="btn" disabled={!selected} onClick={() => update({ phase: 'education' })}>Meet {selected?.name ?? 'this philosopher'}</button>
        {suggestion && inquiry && 'text' in inquiry
          ? <button type="button" className="btn ghost" onClick={editTension}>Edit tension</button>
          : <button type="button" className="btn ghost" onClick={() => update({ phase: suggestion ? 'inquiry' : 'experience' })}>
            {suggestion ? 'Review my answer' : 'Change topic'}
          </button>}
      </div>
    </>}
    {phase === 'education' && selected && <>
      <div className="philosopher-intro">
        {portrait && <figure className="philosopher-portrait">
          <img src={portrait.src} style={{ objectPosition: portrait.position }} alt={portrait.alt} />
          <figcaption>
            <a href={portrait.sourceUrl} target="_blank" rel="noopener noreferrer">{portrait.credit}</a>
            {' · '}<a href={portrait.licenseUrl ?? portrait.sourceUrl} target="_blank" rel="noopener noreferrer">{portrait.license}</a>
          </figcaption>
        </figure>}
        <p className="philosopher-bio">{introduction?.bio ?? selected.summary}</p>
        {introduction && <div className="philosopher-quote">
          <blockquote>“{introduction.quote}”</blockquote>
          <a className="philosopher-source" href={introduction.quoteSourceUrl} target="_blank" rel="noopener noreferrer">
            {introduction.quoteAttribution}
          </a>
        </div>}
        <details className="focus-previous philosopher-more">
          <summary>More about this idea</summary>
          <p>{idea}</p>
          {introduction?.bioSourceUrl && <a className="philosopher-source" href={introduction.bioSourceUrl}
            target="_blank" rel="noopener noreferrer">Learn more about {selected.name}</a>}
        </details>
      </div>
      <section className="panel tint philosopher-match">
        <h3>{chosenForSuggestion ? `Why Eudia suggested ${selected.name}` : 'How this perspective fits'}</h3>
        <p className="body-copy">{whyThisPerson}</p>
        {selected.question && <p className="focus-question">{selected.question}</p>}
        <details className="focus-previous">
          <summary>What you shared</summary>
          <FocusSummary value={experience} inquiry={inquiry} />
        </details>
      </section>
      <div className="actions philosopher-actions">
        <button className="btn" disabled={busy || sending} onClick={() => void sendTurn()}>
          {sending ? 'Beginning…' : 'Start conversation'}
        </button>
        <button className="btn ghost" disabled={busy || sending} onClick={() => update({ phase: 'choose' })}>
          Back to choices
        </button>
      </div>
    </>}
    {phase === 'chat' && selected && <>
      <p className="body-copy">Eudia is using AI to explore {selected.name}’s ideas with you. Ask a question, disagree, or follow a thought that interests you.</p>
      <details className="focus-previous"><summary>What you shared</summary><FocusSummary value={experience} inquiry={inquiry} /></details>
      <Transcript messages={messages} name={selected.name} portrait={portrait} sending={sending} summary={completed} />
      {localError && <div className="inline-error" role="alert">{localError}</div>}
      {!sending && (!messages.length || awaitingAssistant) && <div className="dialogue-recovery">
        {backup && <p className="body-copy" role="status">The live reply wasn’t available. You can try again or use a guided {draft.closing ? 'summary' : 'prompt'} for this turn.</p>}
        <div className="actions">
          <button className="btn secondary" disabled={busy} onClick={() => void sendTurn()}>
            {backup || localError ? 'Try again' : `Get ${selected.name}’s reply`}
          </button>
          {backup && <button className="btn ghost" onClick={() => receive(backup, messages)}>
            {draft.closing ? 'Use guided summary' : 'Use guided prompt'}
          </button>}
        </div>
      </div>}
      {!sending && !!messages.length && !awaitingAssistant && !completed && (wrapping ?
        <div className="philosophy-wrapup">
          <h3>What do you take away?</h3>
          {finalTurn && <p className="body-copy">This is the last reply in this study conversation.</p>}
          <label className="field">
            <span className="field-label">What would you keep or reconsider, and why?</span>
            <textarea className="textarea" value={input} maxLength={2000} rows={3}
              placeholder="I still think… or I’m starting to wonder…" onChange={event => update({ input: event.target.value })} />
          </label>
          <StanceChoices values={stances} change={next => update({ stances: next })} />
          <div className="actions">
            <button className="btn" disabled={busy || !input.trim()} onClick={() => void sendTurn()}>Summarize my reflection</button>
            {!finalTurn && <button className="btn ghost" onClick={() => update({ wrapping: false })}>Keep exploring</button>}
          </div>
        </div> : <>
          {!inquiry && userTurns === 2 && <StanceChoices single values={stance ? [stance] : []}
            change={next => update({ stance: next[0] })} />}
          <div className="chat-compose philosophy-compose">
            <label className="field">
              <span className="field-label">Your reply</span>
              <textarea className="textarea" value={input} maxLength={2000} onChange={event => update({ input: event.target.value })}
                placeholder="What comes to mind?" />
            </label>
            <button className="btn" disabled={busy || !input.trim()} onClick={() => void sendTurn()}>Send</button>
          </div>
          {canWrap && <div className="inquiry-footer">
            <span>{userTurns === MAX_DIALOGUE_REPLIES - 2 ? 'One more exchange is available before your final reflection.'
              : 'Keep talking, or finish with a short reflection.'}</span>
            <button className="btn secondary small" onClick={() => update({ wrapping: true })}>Wrap up</button>
          </div>}
        </>)}
      {!sending && completed && <div className="actions">
        <button className="btn" disabled={busy} onClick={() => onComplete({
          philosopher: selected.id, philosopherName: selected.name, education, experience,
          recommendation: recommendation?.id, recommendationOptions: options.map(person => person.id),
          recommendationReason: whyThisPerson, ...question, messages, guided: !!draft.guided,
          ...(inquiry ? { inquiry, stages, ...(stances.length ? { stances } : {}) } : stance ? { stance } : {}),
        })}>{busy ? 'Saving…' : 'Finish conversation'}</button>
        {inquiry && <button className="btn ghost" disabled={busy} onClick={() => update({
          messages: messages.slice(0, -2), stages: stages.slice(0, -1), wrapping: true, input: messages.at(-2)?.content ?? '',
        })}>Edit reflection</button>}
      </div>}
    </>}
  </>;
}
