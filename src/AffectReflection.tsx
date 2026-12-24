import { useEffect, useRef, useState, type ReactNode } from 'react';
import { runReflectionTurn, trackEvent, type CalendarEvent, type ChatMessage, type ReflectionFocus } from './studyApi';
import { ReflectionCharts } from './ReflectionCharts';
import { TAKEAWAY_LIMIT, type ReflectionComparison, type ReflectionTakeaway } from '../functions/src/reflectionEvidence';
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
  phase: AffectPhase;
  affectSkipped?: true;
  eventReflections: Record<string, AffectEventRatings>;
  messages?: ChatMessage[];
};

export type AffectResponse = {
  day: string;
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
  recoveryControl?: ReactNode;
};

function validRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

function clockTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

function eventTime(event: CalendarEvent, dateKey: string): string {
  const end = new Date(event.end);
  const endDate = [end.getFullYear(), String(end.getMonth() + 1).padStart(2, '0'),
    String(end.getDate()).padStart(2, '0')].join('-');
  return `${clockTime(event.start)}–${clockTime(event.end)}${endDate > dateKey ? ' (next day)' : endDate < dateKey ? ' (previous day)' : ''}`;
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
  onConfirm, onComplete, recoveryControl }: Props) {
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
  const timelineRef = useRef<HTMLDivElement>(null);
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
  const meaningRatedEvents = ratedEvents.filter((event) => validRating(reflections[event.id]?.meaningRating));
  const meaningRated = affectSkipped ? meaningEvents.length >= 3
    : ratedEvents.length >= 3 && ratedEvents.every((event) =>
      validRating(reflections[event.id]?.meaningRating));
  const nowRated = meaningRated && ratedEvents.every((event) => {
    const item = reflections[event.id];
    return validRating(item?.affectNow) && validRating(item?.arousalNow);
  });
  const readyForChat = affectSkipped ? meaningRated : nowRated;
  const currentPhase: AffectPhase = affectSkipped
    ? phase === 'chat' && !meaningRated ? 'alignment' : phase === 'now' ? 'alignment' : phase
    : phase !== 'during' && ratedEvents.length < 3 ? 'during'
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
    if (timelineRef.current) timelineRef.current.scrollTop = 0;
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

  const skipEvent = (id: string) => {
    setSaveError('');
    update({ day: dateKey, eventReflections: {
      ...reflections, [id]: { skipped: true },
    }, messages: [] });
  };

  const rateEventInstead = (id: string) => {
    const next = { ...reflections };
    delete next[id];
    setSaveError('');
    update({ day: dateKey, eventReflections: next, messages: [] });
  };

  const confirm = async (nextPhase: AffectPhase) => {
    setSaveError('');
    setConfirming(true);
    try {
      await onConfirm({ day: dateKey, phase: nextPhase,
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
      await onConfirm({ day: dateKey, phase: target,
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
    onComplete({ day: dateKey, ...(affectSkipped ? { affectSkipped: true as const } : {}),
      ...(draft.comparison ? { comparison: draft.comparison } : {}), takeaway: decision,
      skippedEventIds: events.filter((event) => reflections[event.id]?.skipped === true)
        .map((event) => event.id),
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
        await onConfirm({ day: dateKey, phase: 'chat',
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
      await onConfirm({ day: dateKey, phase: 'chat',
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
    const selectable = [...(view === 'during' || (view === 'alignment' && affectSkipped)
      ? events : ratedEvents)].sort((a, b) =>
      a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    const completed = (item: AffectEventRatings) => view === 'during'
      ? validRating(item.affectDuring) && validRating(item.arousalDuring)
      : view === 'alignment' ? validRating(item.meaningRating)
        : validRating(item.affectNow) && validRating(item.arousalNow);
    const completedCount = selectable.filter((event) => completed(reflections[event.id] ?? {})).length;
    return <div className="affect-event-timeline">
      <div className="affect-timeline-heading">
        <h4>Your calendar</h4>
        <div className="affect-timeline-nav">
          <button type="button" className="btn ghost small" onClick={() => timelineRef.current?.scrollBy({ top: -400, behavior: 'smooth' })}>Earlier</button>
          <button type="button" className="btn ghost small" onClick={() => timelineRef.current?.scrollBy({ top: 400, behavior: 'smooth' })}>Later</button>
          {view === 'during' && <span className="affect-timeline-counter" role="status" aria-live="polite" aria-label={`${Math.min(completedCount, 3)} of 3 events rated for this stage`}>{Math.min(completedCount, 3)} / 3 rated</span>}
        </div>
      </div>
      <div className="affect-timeline-scroll" ref={timelineRef} role="region" tabIndex={0}
        aria-label={`Calendar and reflection questions for ${dayText}`}>
        {selectable.map((event) => {
          const item = reflections[event.id] ?? {};
          const skipped = item.skipped === true;
          const done = completed(item);
          const fixed = event.id === `system-wake:${dateKey}` || event.id === `system-sleep:${dateKey}`;
          return <div key={event.id} className="affect-timeline-row">
            <span className="affect-timeline-time" aria-hidden="true">{clockTime(event.start)}</span>
            <div className={`affect-timeline-event${fixed ? ' is-fixed' : ''}`}>
              <strong>{event.title}</strong><span>{eventTime(event, dateKey)}</span>
            </div>
            <section className={`affect-detail-panel${done ? ' is-complete' : ''}${skipped ? ' is-skipped' : ''}`} aria-label={`${event.title} reflection questions`}>
              <div className="affect-detail-heading"><h4>Reflection</h4><span className="affect-detail-status">{skipped ? 'Skipped' : done ? 'Rated' : 'To do'}</span></div>
              {skipped ? <><p className="affect-detail-instruction">You skipped this event.</p><button type="button" className="affect-clear" disabled={controlsDisabled} onClick={() => rateEventInstead(event.id)}>Rate this event instead</button></> : <>
              {view === 'during' && <>
                <p className="affect-detail-instruction">How did this event feel at the time?</p>
                <div className="affect-rating-pair">
                  <Scale name={`during-valence-${event.id}`} title="How pleasant or unpleasant did this feel at the time?" low="Unpleasant" high="Pleasant" value={item.affectDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { affectDuring: value })} />
                  <Scale name={`during-arousal-${event.id}`} title="How much energy did you feel at the time?" low="Low energy" high="High energy" value={item.arousalDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { arousalDuring: value })} />
                </div>
              </>}
              {view === 'alignment' && <>
                <Scale name={`meaning-${event.id}`} title="How meaningful was this moment to you?" low="Not meaningful" high="Very meaningful" value={item.meaningRating} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { meaningRating: value })} />
              </>}
              {view === 'now' && <>
                <p className="affect-detail-instruction">Now that you have reflected on its meaning, how does this event feel?</p>
                <div className="affect-rating-pair">
                  <Scale name={`now-valence-${event.id}`} title="How pleasant or unpleasant does it feel to think about now?" low="Unpleasant" high="Pleasant" value={item.affectNow} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { affectNow: value })} />
                  <Scale name={`now-arousal-${event.id}`} title="How much energy do you feel thinking about it now?" low="Low energy" high="High energy" value={item.arousalNow} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { arousalNow: value })} />
                </div>
              </>}
              <button type="button" className="affect-clear" disabled={controlsDisabled} onClick={() => skipEvent(event.id)}>Skip this event</button>
              </>}
            </section>
          </div>;
        })}
      </div>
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

  return <div className="affect-flow">
    <h2>{affectSkipped ? 'What mattered on this day?' : `How did ${dayText} feel—and what mattered?`}</h2>
    <section className={`affect-stage${currentPhase === 'during' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-during-title">
      <div className="affect-stage-heading">
        <span className="affect-stage-number">1</span>
        <div><h3 id="affect-during-title">{affectSkipped ? 'Feeling questions skipped' : 'How did each event feel then?'}</h3>
          <p>{affectSkipped ? 'You can add feeling ratings if you want to explore how they changed.' : 'Rate at least three events on your calendar. You can skip any event you do not want to rate.'}</p></div>
        {currentPhase !== 'during' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => editPhase('during', affectSkipped)}>{affectSkipped ? 'Add feeling ratings' : 'Edit'}</button>}
      </div>
      {currentPhase === 'during' ? <>
        {events.length < 3 && <><div className="affect-notice" role="alert">This calendar has fewer than three events. Add another event or choose a different calendar date to continue.</div>{recoveryControl}</>}
        {renderCalendarQuestions('during')}
        <div className="affect-stage-actions"><span>{ratedEvents.length} events rated · minimum 3</span><button type="button" className="btn" disabled={controlsDisabled || ratedEvents.length < 3} onClick={() => void confirm('alignment')}>{confirming ? 'Saving…' : 'Confirm choice'}</button></div>
      </> : <p className="affect-stage-summary">{affectSkipped ? 'Feeling questions skipped' : `${ratedEvents.length} events rated`}</p>}
    </section>

    {currentPhase !== 'during' && <section className={`affect-stage${currentPhase === 'alignment' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-alignment-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">2</span>
        <div><h3 id="affect-alignment-title">How meaningful were these events to you?</h3><p>{affectSkipped ? 'Choose at least three calendar events and rate how meaningful each felt on a scale from 1 to 5.' : 'Rate how meaningful each selected event felt on a scale from 1 to 5.'}</p></div>
        {currentPhase === 'now' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => editPhase('alignment')}>Edit</button>}
      </div>
      {currentPhase === 'alignment' ? <>
        {affectSkipped && events.length < 3 && <><div className="affect-notice" role="alert">This calendar has fewer than three events. Add another event or choose a different calendar date to continue.</div>{recoveryControl}</>}
        {renderCalendarQuestions('alignment')}
        <div className="affect-stage-actions"><span>{affectSkipped ? `${meaningEvents.length} of at least 3 events rated` : `${meaningRatedEvents.length} of ${ratedEvents.length} events rated`}</span><button type="button" className="btn" disabled={controlsDisabled || !meaningRated} onClick={affectSkipped ? enterChat : () => void confirm('now')}>{chatBusy ? 'Opening Eudia…' : confirming ? 'Saving…' : affectSkipped ? 'Continue to Eudia' : 'Confirm choice'}</button></div>
      </> : <p className="affect-stage-summary">Meaning rated for {affectSkipped ? meaningEvents.length : ratedEvents.length} events</p>}
    </section>}

    {!affectSkipped && currentPhase === 'now' && <section className="affect-stage is-current" aria-labelledby="affect-now-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">3</span>
        <div><h3 id="affect-now-title">How do those events feel now?</h3><p>Rate how each event feels after reflecting on its meaning.</p></div>
      </div>
      {renderCalendarQuestions('now')}
      <div className="affect-stage-actions"><span>{ratedEvents.filter((event) => validRating(reflections[event.id]?.affectNow) && validRating(reflections[event.id]?.arousalNow)).length} of {ratedEvents.length} events rated</span><button type="button" className="btn" disabled={controlsDisabled || !nowRated} onClick={() => void confirm('chat')}>{confirming ? 'Saving…' : 'Explore your ratings'}</button></div>
    </section>}

    {saveError && <p className="field-error" role="alert">{saveError}</p>}
  </div>;
}
