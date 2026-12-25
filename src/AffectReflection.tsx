import { useEffect, useRef, useState } from 'react';
import { runReflectionTurn, trackEvent, type CalendarEvent, type ChatMessage, type ReflectionFocus } from './studyApi';
import { ReflectionCharts } from './ReflectionCharts';
import { TAKEAWAY_LIMIT, type ReflectionComparison, type ReflectionTakeaway } from '../functions/src/reflectionEvidence';
import { ReflectionEventCard, ReflectionSelection } from './ReflectionEvents';
import './AffectReflection.css';

const eudiaAvatarUrl = `${import.meta.env.BASE_URL}eudia.png`;

export type AffectPhase = 'during' | 'alignment' | 'now' | 'chat';

export type AffectEventRatings = {
  skipped?: true;
  affectDuring?: number;
  arousalDuring?: number;
  meaningRating?: number;
  /** Historical value-alignment rating, retained when reopening an older response. */
  alignment?: number;
  affectNow?: number;
  arousalNow?: number;
  meaningNote?: string;
};

export type AffectDraft = Record<string, unknown> & {
  day?: string;
  selectedEventIds?: string[];
  choosingEvents?: boolean;
  phase?: AffectPhase;
  affectSkipped?: boolean;
  eventReflections?: Record<string, AffectEventRatings>;
  messages?: ChatMessage[];
  chatInput?: string;
  comparison?: ReflectionComparison;
  suggestedTakeaway?: string;
  priorTakeaway?: string;
};

export type AffectCheckpoint = {
  day: string;
  selectedEventIds?: string[];
  phase: AffectPhase;
  affectSkipped?: true;
  eventReflections: Record<string, AffectEventRatings>;
  messages?: ChatMessage[];
};

export type AffectResponse = {
  day: string;
  selectedEventIds?: string[];
  affectSkipped?: true;
  skippedEventIds: string[];
  events: Array<{
    eventId: string;
    eventTitle: string;
    affectDuring?: number;
    arousalDuring?: number;
    meaningRating: number;
    affectNow?: number;
    arousalNow?: number;
  }>;
  messages: ChatMessage[];
  chatStatus: 'completed' | 'unavailable';
  comparison?: ReflectionComparison;
  takeaway: ReflectionTakeaway;
};

type Props = {
  dateKey: string;
  dayText: string;
  events: CalendarEvent[];
  draft: AffectDraft;
  update: (patch: Partial<AffectDraft>) => void;
  busy: boolean;
  onConfirm: (checkpoint: AffectCheckpoint) => Promise<unknown>;
  onComplete: (response: AffectResponse) => void;
  onChangeEvents: () => void;
};

function validRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

function Scale({ name, title, low, high, value, onChange, disabled }: {
  name: string;
  title: string;
  low: string;
  high: string;
  value?: number;
  onChange: (value: number) => void;
  disabled: boolean;
}) {
  return <fieldset className="affect-scale" disabled={disabled}>
    <legend>{title}</legend>
    <div className="affect-scale-options">
      {[1, 2, 3, 4, 5].map((rating) => <label key={rating}>
        <input type="radio" name={name} value={rating} checked={value === rating} onChange={() => onChange(rating)} />
        <span>{rating}</span>
      </label>)}
    </div>
    <div className="affect-scale-ends"><span>{low}</span><span>{high}</span></div>
  </fieldset>;
}

export function AffectReflection({ dateKey, dayText, events, draft, update, busy,
  onConfirm, onComplete, onChangeEvents }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatFailed, setChatFailed] = useState(false);
  const [chartMetric, setChartMetric] = useState<Exclude<ReflectionFocus['view'], 'day'>>(draft.comparison?.metric ?? 'pleasantness');
  const [showDay, setShowDay] = useState(!draft.comparison || draft.comparison.view === 'day');
  const [selectedEventId, setSelectedEventId] = useState<string | undefined>(draft.comparison?.selected ? draft.comparison.eventId : undefined);
  const [viewingRatings, setViewingRatings] = useState(false);
  const [takeaway, setTakeaway] = useState<string>();
  const [reviewingTakeaway, setReviewingTakeaway] = useState(false);
  const [saveError, setSaveError] = useState('');
  const ratingsHeading = useRef<HTMLHeadingElement>(null);
  const selection = draft.selectedEventIds ? { selectedEventIds: draft.selectedEventIds } : {};
  const chatLogRef = useRef<HTMLDivElement>(null);
  const chatHeadingRef = useRef<HTMLHeadingElement>(null);
  const stored = draft.day && draft.day !== dateKey ? {} : draft.eventReflections;
  const reflections = stored && typeof stored === 'object' && !Array.isArray(stored)
    ? stored as Record<string, AffectEventRatings> : {};
  const rawPhase = draft.phase;
  const phase: AffectPhase = rawPhase === 'alignment' || rawPhase === 'now' || rawPhase === 'chat' ? rawPhase : 'during';
  const affectSkipped = (!draft.day || draft.day === dateKey) && draft.affectSkipped === true;
  const messages: ChatMessage[] = (!draft.day || draft.day === dateKey) && Array.isArray(draft.messages)
    ? draft.messages.filter((message): message is ChatMessage =>
      !!message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
    : [];
  const chatInput = (!draft.day || draft.day === dateKey) && typeof draft.chatInput === 'string'
    ? draft.chatInput : '';
  const userTurns = messages.filter((message) => message.role === 'user').length;
  const waitingForEudia = messages.at(-1)?.role === 'user';
  const ratedEvents = events.filter((event) => {
    const item = reflections[event.id];
    return !item?.skipped && validRating(item?.affectDuring) && validRating(item?.arousalDuring);
  });
  const meaningEvents = events.filter((event) => validRating(reflections[event.id]?.meaningRating));
  const duringRated = ratedEvents.length === events.length;
  const meaningRated = (affectSkipped || duringRated) && meaningEvents.length === events.length;
  const nowRatedEvents = ratedEvents.filter((event) => {
    const item = reflections[event.id];
    return validRating(item?.affectNow) && validRating(item?.arousalNow);
  });
  const nowRated = meaningRated && nowRatedEvents.length === events.length;
  const readyForChat = affectSkipped ? meaningRated : nowRated;
  const currentPhase: AffectPhase = affectSkipped
    ? phase === 'chat' && meaningRated ? 'chat' : 'alignment'
    : phase !== 'during' && !duringRated ? 'during'
      : (phase === 'now' || phase === 'chat') && !meaningRated ? 'alignment'
        : phase === 'chat' && !nowRated ? 'now' : phase;
  const controlsDisabled = busy || confirming || chatBusy;
  // A saved chat checkpoint with no messages resumes at the charts, before the first AI turn.
  const showCharts = currentPhase === 'chat' && !affectSkipped &&
    (viewingRatings || (!messages.length && !chatBusy && !chatFailed));

  useEffect(() => {
    if (currentPhase === 'chat' && chatLogRef.current) {
      chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
    }
  }, [currentPhase, showCharts, messages.length, chatBusy]);

  useEffect(() => {
    if (currentPhase !== 'chat') return;
    window.scrollTo({ top: 0 });
    chatHeadingRef.current?.focus({ preventScroll: true });
  }, [currentPhase, showCharts, reviewingTakeaway]);

  useEffect(() => {
    if (currentPhase === 'chat') return;
    window.scrollTo({ top: 0 });
    ratingsHeading.current?.focus({ preventScroll: true });
  }, [dateKey, currentPhase]);

  const updateEvent = (id: string, patch: Partial<AffectEventRatings>) => {
    setSaveError('');
    const { skipped: _skipped, ...answer } = reflections[id] ?? {};
    if (patch.meaningRating !== undefined) {
      delete answer.alignment;
      delete answer.meaningNote;
    }
    update({ day: dateKey, eventReflections: {
      ...reflections,
      [id]: { ...answer, ...patch },
    }, messages: [] });
  };

  const confirm = async (nextPhase: AffectPhase) => {
    setSaveError('');
    setConfirming(true);
    try {
      await onConfirm({ day: dateKey, ...selection, phase: nextPhase,
        ...(affectSkipped ? { affectSkipped: true as const } : {}), eventReflections: reflections });
      update({ day: dateKey, phase: nextPhase, eventReflections: reflections });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Could not save these ratings. Try again.');
    } finally {
      setConfirming(false);
    }
  };

  const editPhase = async (target: AffectPhase, restoreAffect = false) => {
    setSaveError('');
    setConfirming(true);
    try {
      await onConfirm({ day: dateKey, ...selection, phase: target,
        ...(affectSkipped && !restoreAffect ? { affectSkipped: true as const } : {}),
        eventReflections: reflections, messages: [] });
      update({ phase: target, affectSkipped: affectSkipped && !restoreAffect,
        messages: [], chatInput: '', comparison: undefined, suggestedTakeaway: undefined });
      setChatFailed(false);
      setViewingRatings(false);
      setSelectedEventId(undefined);
      setChartMetric('pleasantness');
      setShowDay(true);
      setTakeaway(undefined);
      setReviewingTakeaway(false);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Could not reopen these ratings. Try again.');
    } finally {
      setConfirming(false);
    }
  };

  const review = () => {
    const last = messages.filter(message => message.role === 'user').at(-1)?.content ?? '';
    setTakeaway(previous => previous ?? (draft.suggestedTakeaway || (last.length <= TAKEAWAY_LIMIT ? last : '')));
    setReviewingTakeaway(true);
  };

  const finish = (decision: ReflectionTakeaway) => {
    const chatStatus = chatFailed ? 'unavailable' : 'completed';
    if (!readyForChat) return;
    if (chatStatus === 'completed' && (userTurns < 1 || waitingForEudia)) return;
    onComplete({ day: dateKey, ...selection, ...(affectSkipped ? { affectSkipped: true as const } : {}),
      ...(draft.comparison ? { comparison: draft.comparison } : {}), takeaway: decision,
      skippedEventIds: Object.keys(reflections).filter(id => reflections[id]?.skipped),
      events: (affectSkipped ? meaningEvents : ratedEvents).map((event) => {
      const item = reflections[event.id];
      return {
        eventId: event.id,
        eventTitle: event.title,
        ...(affectSkipped ? {} : { affectDuring: item.affectDuring!, arousalDuring: item.arousalDuring! }),
        meaningRating: item.meaningRating!,
        ...(affectSkipped ? {} : { affectNow: item.affectNow!, arousalNow: item.arousalNow! }),
      };
    }), messages, chatStatus });
  };

  const requestEudiaReply = async (pending: ChatMessage[], checkpointFirst: boolean) => {
    setSaveError('');
    setChatFailed(false);
    setChatBusy(true);
    let aiFailed = false;
    try {
      if (checkpointFirst) {
        await onConfirm({ day: dateKey, ...selection, phase: 'chat',
          ...(affectSkipped ? { affectSkipped: true as const } : {}),
          eventReflections: reflections, messages: pending });
        update({ day: dateKey, phase: 'chat', messages: pending, chatInput: '', suggestedTakeaway: undefined });
        setTakeaway(undefined);
      }
      const startedAt = performance.now();
      let result: Awaited<ReturnType<typeof runReflectionTurn>>;
      try {
        const focus: ReflectionFocus | undefined = !pending.length && !affectSkipped
          ? { view: showDay ? 'day' : chartMetric,
            ...(selectedEventId && ratedEvents.some(event => event.id === selectedEventId)
              ? { eventId: selectedEventId } : {}) } : undefined;
        result = await runReflectionTurn({ day: dateKey, messages: pending, ...(focus ? { focus } : {}) });
        void trackEvent('ai_request', { operation: 'reflection_turn', outcome: 'success',
          latencyMs: Math.min(120000, Math.round(performance.now() - startedAt)) }).catch(() => {});
      } catch (cause) {
        aiFailed = true;
        void trackEvent('ai_request', { operation: 'reflection_turn', outcome: 'error',
          latencyMs: Math.min(120000, Math.round(performance.now() - startedAt)) }).catch(() => {});
        throw cause;
      }
      await onConfirm({ day: dateKey, ...selection, phase: 'chat',
        ...(affectSkipped ? { affectSkipped: true as const } : {}), eventReflections: reflections,
        messages: result.messages });
      update({ day: dateKey, phase: 'chat', messages: result.messages, chatInput: '',
        comparison: result.comparison, suggestedTakeaway: result.suggestedTakeaway });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Eudia could not respond. Please retry.');
      setChatFailed(aiFailed);
    } finally {
      setChatBusy(false);
    }
  };

  const enterChat = () => {
    if (!readyForChat || controlsDisabled) return;
    void requestEudiaReply([], true);
  };

  const sendChat = () => {
    const content = chatInput.trim();
    if (!content || content.length > 1000 || controlsDisabled || userTurns >= 3 ||
      messages.at(-1)?.role !== 'assistant') return;
    const pending: ChatMessage[] = [...messages, { role: 'user', content }];
    void requestEudiaReply(pending, true);
  };

  const retryEudia = () => {
    if (controlsDisabled || (messages.length > 0 && !waitingForEudia)) return;
    void requestEudiaReply(messages, false);
  };

  const renderCalendarQuestions = (view: AffectPhase) => {
    const completed = (item: AffectEventRatings) => view === 'during'
      ? validRating(item.affectDuring) && validRating(item.arousalDuring)
      : view === 'alignment' ? validRating(item.meaningRating)
        : validRating(item.affectNow) && validRating(item.arousalNow);
    return <div className="reflection-questions">
      {events.map(event => {
        const item = reflections[event.id] ?? {};
        return <ReflectionEventCard key={event.id} day={dateKey} event={event} status={completed(item) ? 'Rated' : undefined}>
          {view === 'during' && <>
            <div className="affect-rating-pair">
              <Scale name={`during-valence-${event.id}`} title="How pleasant or unpleasant did this feel at the time?" low="Unpleasant" high="Pleasant" value={item.affectDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { affectDuring: value })} />
              <Scale name={`during-arousal-${event.id}`} title="How much energy did you feel at the time?" low="Low energy" high="High energy" value={item.arousalDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { arousalDuring: value })} />
            </div>
          </>}
          {view === 'alignment' && <>
            <Scale name={`meaning-${event.id}`} title="How much did this event support your aspirations?" low="Not at all" high="A great deal" value={item.meaningRating} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { meaningRating: value })} />
          </>}
          {view === 'now' && <>
            <div className="affect-rating-pair">
              <Scale name={`now-valence-${event.id}`} title="How pleasant or unpleasant does it feel to think about now?" low="Unpleasant" high="Pleasant" value={item.affectNow} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { affectNow: value })} />
              <Scale name={`now-arousal-${event.id}`} title="How much energy do you feel thinking about it now?" low="Low energy" high="High energy" value={item.arousalNow} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { arousalNow: value })} />
            </div>
          </>}
        </ReflectionEventCard>;
      })}
    </div>;
  };

  if (showCharts) {
    const chartEvents = ratedEvents.map(({ id, title, start }) => {
      const item = reflections[id];
      return { id, title, start, affectDuring: item.affectDuring!, affectNow: item.affectNow!,
        arousalDuring: item.arousalDuring!, arousalNow: item.arousalNow!, meaningRating: item.meaningRating! };
    });
    return <div>
      <header className="reflection-review-heading">
        <div><h2 ref={chatHeadingRef} tabIndex={-1}>Explore your ratings</h2><p>{dayText}</p></div>
        {!viewingRatings && <button className="affect-edit" type="button" disabled={controlsDisabled}
          onClick={() => void editPhase('now')}>Edit ratings</button>}
      </header>
      <ReflectionCharts events={chartEvents} metricKey={chartMetric} showDay={showDay}
        onMetric={setChartMetric} onShowDay={setShowDay} selectedId={selectedEventId}
        onSelect={setSelectedEventId} reviewing={viewingRatings} />
      <div className="reflection-review-actions">
        <button className="btn" type="button" disabled={controlsDisabled}
          onClick={() => viewingRatings ? setViewingRatings(false) : void requestEudiaReply([], false)}>
          {viewingRatings ? 'Back to conversation' : 'Continue to Eudia'}
        </button>
      </div>
      {saveError && <p className="field-error" role="alert">{saveError}</p>}
    </div>;
  }

  if (currentPhase === 'chat' && reviewingTakeaway && takeaway !== undefined) return <div className="affect-takeaway">
    <p className="eyebrow">Your reflection</p>
    <h2 ref={chatHeadingRef} tabIndex={-1}>What would you keep?</h2>
    <p className="body-copy">{draft.suggestedTakeaway
      ? 'Eudia drafted this from your words. Change anything that doesn’t fit, or leave it out.'
      : 'Keep a thought in your own words, or leave this reflection without a takeaway.'}</p>
    <label className="field">
      <span className="field-label">My takeaway</span>
      <textarea className="textarea" rows={3} maxLength={TAKEAWAY_LIMIT} value={takeaway}
        disabled={controlsDisabled} onChange={event => setTakeaway(event.target.value)} />
    </label>
    {draft.priorTakeaway && <button type="button" className="affect-edit" disabled={controlsDisabled}
      onClick={() => setTakeaway(draft.priorTakeaway)}>Use my previous takeaway</button>}
    <div className="actions">
      <button type="button" className="btn" disabled={controlsDisabled || !takeaway.trim()}
        onClick={() => finish({ status: 'confirmed', text: takeaway.trim() })}>Save takeaway</button>
      <button type="button" className="btn secondary" disabled={controlsDisabled}
        onClick={() => finish({ status: 'dismissed' })}>Continue without a takeaway</button>
    </div>
    <button type="button" className="affect-edit" disabled={controlsDisabled}
      onClick={() => setReviewingTakeaway(false)}>Back to conversation</button>
  </div>;

  if (currentPhase === 'chat') return <div className="affect-chat-page">
    <header className="affect-chat-header">
      <img className="affect-chat-header-avatar" src={eudiaAvatarUrl} alt="" />
      <div className="affect-chat-header-copy">
        <p className="affect-chat-kicker">Reflection conversation</p>
        <h2 id="affect-chat-title" ref={chatHeadingRef} tabIndex={-1}>Talk it through with Eudia</h2>
        <p>{affectSkipped ? 'Explore what these moments mean to you and how they connect with what matters.' : 'What stood out? It’s fine if you don’t see a pattern.'}</p>
      </div>
      <div className="reflection-chat-actions affect-chat-edit">
        {!affectSkipped && messages.length > 0 && <button type="button" className="affect-edit"
          disabled={controlsDisabled} onClick={() => setViewingRatings(true)}>View ratings</button>}
        <button type="button" className="affect-edit" disabled={controlsDisabled}
          onClick={() => void editPhase(affectSkipped ? 'alignment' : 'now')}>Edit ratings and restart chat</button>
      </div>
    </header>
    <div className="affect-chat-log" ref={chatLogRef} role="log" aria-label="Conversation with Eudia" aria-live="polite">
      {messages.map((message, index) => <div className={`affect-chat-turn is-${message.role}`} key={`${index}-${message.role}`}>
        {message.role === 'assistant' && <img className="affect-chat-avatar" src={eudiaAvatarUrl} alt="" />}
        <div className="affect-chat-message">
          <strong>{message.role === 'assistant' ? 'Eudia' : 'You'}</strong><p>{message.content}</p>
        </div>
      </div>)}
      {chatBusy && <div className="affect-chat-turn is-assistant">
        <img className="affect-chat-avatar" src={eudiaAvatarUrl} alt="" />
        <p className="affect-chat-pending" role="status">{affectSkipped ? 'Eudia is reflecting on what mattered…' : 'Eudia is reflecting on your ratings…'}</p>
      </div>}
      {!messages.length && !chatBusy && <p className="affect-chat-empty">Your conversation will appear here.</p>}
    </div>
    {chatFailed && <p className="affect-chat-error">Eudia could not respond. You can retry or continue without the chat.</p>}
    {!chatBusy && (messages.length === 0 || waitingForEudia) && <div className="affect-chat-retry">
      <button type="button" className="btn secondary" disabled={controlsDisabled} onClick={retryEudia}>{chatFailed ? 'Retry Eudia' : messages.length ? 'Ask Eudia to respond' : 'Start conversation'}</button>
    </div>}
    {!chatBusy && messages.at(-1)?.role === 'assistant' && userTurns < 3 && <div className="affect-chat-compose">
      <label htmlFor="affect-chat-input">Your response to Eudia</label>
      <textarea id="affect-chat-input" maxLength={1000} value={chatInput} disabled={controlsDisabled}
        onChange={(event) => update({ chatInput: event.target.value })} placeholder={affectSkipped ? 'What stands out about what mattered to you?' : 'What do you notice looking back?'} />
      <button type="button" className="btn secondary" disabled={controlsDisabled || !chatInput.trim()} onClick={sendChat}>Send to Eudia</button>
    </div>}
    <div className="affect-chat-footer">
      <span>{userTurns} of up to 3 replies</span>
      {userTurns >= 1 && messages.at(-1)?.role === 'assistant' && <button type="button" className="btn" disabled={controlsDisabled} onClick={review}>Review takeaway</button>}
      {chatFailed && <button type="button" className="btn ghost" disabled={controlsDisabled} onClick={review}>Continue without chat</button>}
    </div>
    {saveError && <p className="field-error" role="alert">{saveError}</p>}
  </div>;

  const stages = [
    {
      phase: 'during', label: 'Then', title: 'How did each event feel then?',
      hint: 'Rate how pleasant each event felt and how much energy you had.',
      count: ratedEvents.length, ready: duringRated, next: 'alignment', action: 'Continue to meaning',
    },
    {
      phase: 'alignment', label: 'Meaning', title: 'How did these events support the future you want?',
      hint: 'Think back to the life you imagined and the person you hope to become.',
      count: meaningEvents.length, ready: meaningRated, next: 'now',
      action: affectSkipped ? 'Continue to Eudia' : 'Continue to how you feel now',
    },
    {
      phase: 'now', label: 'Now', title: 'How do those events feel now?',
      hint: 'Rate how each event feels after reflecting on its meaning.',
      count: nowRatedEvents.length, ready: nowRated, next: 'chat', action: 'Explore your ratings',
    },
  ] as const;
  const stageIndex = stages.findIndex(stage => stage.phase === currentPhase);
  const stage = stages[stageIndex];

  return <div className="affect-flow">
    <h2>Reflect on your events</h2>
    <ReflectionSelection count={events.length} dayLabel={dayText} onChange={onChangeEvents} busy={controlsDisabled} />
    {affectSkipped ? <div className="affect-skipped">
      Feeling questions skipped
      <button type="button" className="affect-edit" disabled={controlsDisabled}
        onClick={() => void editPhase('during', true)}>Add feeling ratings</button>
    </div> : <ol className="affect-steps" aria-label="Rating progress">
      {stages.map(({ phase: target, label }, index) =>
        <li key={target} aria-current={target === currentPhase ? 'step' : undefined}>
          {index < stageIndex
            ? <button type="button" disabled={controlsDisabled} aria-label={`Edit ${label} ratings`}
                onClick={() => void editPhase(target)}>
                <span className="affect-step-marker" aria-hidden="true">✓</span><span>{label}</span>
              </button>
            : <span><span className="affect-step-marker" aria-hidden="true">{index + 1}</span>{label}</span>}
        </li>)}
    </ol>}

    <section className="affect-stage" aria-labelledby="affect-stage-title">
      <h3 id="affect-stage-title" ref={ratingsHeading} tabIndex={-1}>
        {!affectSkipped && <span className="sr-only">Step {stageIndex + 1} of {stages.length}. </span>}
        {stage.title}
      </h3>
      <p>{stage.hint}</p>
      {renderCalendarQuestions(currentPhase)}
      <div className="affect-stage-actions">
        <span>{stage.count} of {events.length} events rated</span>
        <button type="button" className="btn" disabled={controlsDisabled || !stage.ready}
          onClick={affectSkipped ? enterChat : () => void confirm(stage.next)}>
          {chatBusy ? 'Opening Eudia…' : confirming ? 'Saving…' : stage.action}
        </button>
      </div>
    </section>
    {saveError && <p className="field-error" role="alert">{saveError}</p>}
  </div>;
}
