import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarDayGrid } from './CalendarDayGrid';
import { runReflectionTurn, trackEvent, type CalendarEvent, type ChatMessage } from './studyApi';
import './AffectReflection.css';

export type AffectPhase = 'during' | 'alignment' | 'now' | 'chat';

export type AffectEventRatings = {
  affectDuring?: number;
  arousalDuring?: number;
  alignment?: number;
  affectNow?: number;
  arousalNow?: number;
  meaningNote?: string;
};

export type AffectDraft = Record<string, unknown> & {
  day?: string;
  phase?: AffectPhase;
  eventReflections?: Record<string, AffectEventRatings>;
  messages?: ChatMessage[];
  chatInput?: string;
};

export type AffectCheckpoint = {
  day: string;
  phase: AffectPhase;
  eventReflections: Record<string, AffectEventRatings>;
  messages?: ChatMessage[];
};

export type AffectResponse = {
  day: string;
  events: Array<{
    eventId: string;
    eventTitle: string;
    affectDuring: number;
    arousalDuring: number;
    alignment: number;
    affectNow: number;
    arousalNow: number;
    meaningNote?: string;
  }>;
  messages: ChatMessage[];
  chatStatus: 'completed' | 'unavailable';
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

function localTime(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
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

function EventHeading({ event, dateKey }: { event: CalendarEvent; dateKey: string }) {
  return <div className="affect-event-heading"><strong>{event.title}</strong><span>{eventTime(event, dateKey)}</span></div>;
}

export function AffectReflection({ dateKey, dayText, events, draft, update, busy,
  onConfirm, onComplete, recoveryControl }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatFailed, setChatFailed] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [selectedEventId, setSelectedEventId] = useState('');
  const detailRef = useRef<HTMLElement>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  const stored = draft.day && draft.day !== dateKey ? {} : draft.eventReflections;
  const reflections = stored && typeof stored === 'object' && !Array.isArray(stored)
    ? stored as Record<string, AffectEventRatings> : {};
  const rawPhase = draft.phase;
  const phase: AffectPhase = rawPhase === 'alignment' || rawPhase === 'now' || rawPhase === 'chat' ? rawPhase : 'during';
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
    return validRating(item?.affectDuring) && validRating(item?.arousalDuring);
  });
  const aligned = ratedEvents.length >= 3 && ratedEvents.every((event) =>
    validRating(reflections[event.id]?.alignment));
  const nowRated = aligned && ratedEvents.every((event) => {
    const item = reflections[event.id];
    return validRating(item?.affectNow) && validRating(item?.arousalNow);
  });
  const currentPhase: AffectPhase = phase !== 'during' && ratedEvents.length < 3 ? 'during'
    : (phase === 'now' || phase === 'chat') && !aligned ? 'alignment'
      : phase === 'chat' && !nowRated ? 'now' : phase;
  const controlsDisabled = busy || confirming || chatBusy;

  useEffect(() => {
    if (currentPhase === 'chat' && chatLogRef.current) {
      chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
    }
  }, [currentPhase, messages.length, chatBusy]);

  const updateEvent = (id: string, patch: Partial<AffectEventRatings>) => {
    setSaveError('');
    update({ day: dateKey, eventReflections: {
      ...reflections,
      [id]: { ...reflections[id], ...patch },
    }, messages: [] });
  };

  const clearDuring = (id: string) => {
    const next = { ...reflections };
    delete next[id];
    setSaveError('');
    update({ day: dateKey, eventReflections: next, messages: [] });
  };

  const confirm = async (nextPhase: AffectPhase) => {
    setSaveError('');
    setConfirming(true);
    try {
      await onConfirm({ day: dateKey, phase: nextPhase, eventReflections: reflections });
      update({ day: dateKey, phase: nextPhase, eventReflections: reflections });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Could not save these ratings. Try again.');
    } finally {
      setConfirming(false);
    }
  };

  const editPhase = async (target: AffectPhase) => {
    setSaveError('');
    setConfirming(true);
    try {
      await onConfirm({ day: dateKey, phase: target, eventReflections: reflections, messages: [] });
      update({ phase: target, messages: [], chatInput: '' });
      setChatFailed(false);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Could not reopen these ratings. Try again.');
    } finally {
      setConfirming(false);
    }
  };

  const finish = (chatStatus: 'completed' | 'unavailable') => {
    if (!nowRated) return;
    if (chatStatus === 'completed' && (userTurns < 1 || waitingForEudia)) return;
    if (chatStatus === 'unavailable' && !chatFailed) return;
    onComplete({ day: dateKey, events: ratedEvents.map((event) => {
      const item = reflections[event.id];
      const note = item.meaningNote?.trim();
      return {
        eventId: event.id,
        eventTitle: event.title,
        affectDuring: item.affectDuring!,
        arousalDuring: item.arousalDuring!,
        alignment: item.alignment!,
        affectNow: item.affectNow!,
        arousalNow: item.arousalNow!,
        ...(note ? { meaningNote: note } : {}),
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
        await onConfirm({ day: dateKey, phase: 'chat', eventReflections: reflections, messages: pending });
        update({ day: dateKey, phase: 'chat', messages: pending, chatInput: '' });
      }
      const startedAt = performance.now();
      let result: { reply: string; messages: ChatMessage[] };
      try {
        result = await runReflectionTurn({ day: dateKey, messages: pending });
        void trackEvent('ai_request', { operation: 'reflection_turn', outcome: 'success',
          latencyMs: Math.min(120000, Math.round(performance.now() - startedAt)) }).catch(() => {});
      } catch (cause) {
        aiFailed = true;
        void trackEvent('ai_request', { operation: 'reflection_turn', outcome: 'error',
          latencyMs: Math.min(120000, Math.round(performance.now() - startedAt)) }).catch(() => {});
        throw cause;
      }
      await onConfirm({ day: dateKey, phase: 'chat', eventReflections: reflections,
        messages: result.messages });
      update({ day: dateKey, phase: 'chat', messages: result.messages, chatInput: '' });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Eudia could not respond. Please retry.');
      setChatFailed(aiFailed);
    } finally {
      setChatBusy(false);
    }
  };

  const enterChat = () => {
    if (!nowRated || controlsDisabled) return;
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

  const wake = events.find((event) => event.id === `system-wake:${dateKey}`);
  const sleep = events.find((event) => event.id === `system-sleep:${dateKey}`);
  const wakeTime = wake ? localTime(wake.start) : undefined;
  const bedTime = sleep ? localTime(sleep.start) : undefined;

  const renderCalendarQuestions = (view: AffectPhase) => {
    const selectable = view === 'during' ? events : ratedEvents;
    const selectableIds = new Set(selectable.map((event) => event.id));
    const selected = selectable.find((event) => event.id === selectedEventId) ?? selectable[0];
    const selectedIndex = selected ? selectable.findIndex((event) => event.id === selected.id) : -1;
    const item = selected ? reflections[selected.id] ?? {} : {};
    const completedIds = new Set(selectable.filter((event) => {
      const ratings = reflections[event.id];
      if (view === 'during') return validRating(ratings?.affectDuring) && validRating(ratings?.arousalDuring);
      if (view === 'alignment') return validRating(ratings?.alignment);
      return validRating(ratings?.affectNow) && validRating(ratings?.arousalNow);
    }).map((event) => event.id));
    const choose = (event: CalendarEvent) => {
      setSelectedEventId(event.id);
      if (window.matchMedia('(max-width: 700px)').matches) {
        requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    };
    return <div className="affect-calendar-layout">
      <CalendarDayGrid dateKey={dateKey} events={events} wakeTime={wakeTime} bedTime={bedTime}
        readOnly heading="Your calendar" disabled={controlsDisabled}
        onSelectRange={() => {}} onEdit={() => {}} onSelectEvent={choose}
        selectedEventId={selected?.id} selectableEventIds={selectableIds} completedEventIds={completedIds} />
      <section className="affect-detail-panel" ref={detailRef} aria-label="Questions for selected calendar event">
        {selected ? <>
          <p className="affect-detail-kicker">Event {selectedIndex + 1} of {selectable.length}</p>
          <EventHeading event={selected} dateKey={dateKey} />
          {view === 'during' && <>
            <p className="affect-detail-instruction">How did this event feel at the time?</p>
            <div className="affect-rating-pair">
              <Scale name={`during-valence-${selected.id}`} title="Valence during the event" low="Unpleasant" high="Pleasant" value={item.affectDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(selected.id, { affectDuring: value })} />
              <Scale name={`during-arousal-${selected.id}`} title="Arousal during the event" low="Low energy" high="High energy" value={item.arousalDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(selected.id, { arousalDuring: value })} />
            </div>
            {(validRating(item.affectDuring) || validRating(item.arousalDuring)) && <button type="button" className="affect-clear" disabled={controlsDisabled} onClick={() => clearDuring(selected.id)}>Clear ratings for this event</button>}
          </>}
          {view === 'alignment' && <>
            <label className="affect-meaning"><span>What does this moment mean to you? <small>Optional</small></span>
              <textarea value={item.meaningNote ?? ''} maxLength={1000} disabled={controlsDisabled} onChange={(change) => updateEvent(selected.id, { meaningNote: change.target.value })} placeholder="Looking back, this moment…" /></label>
            <Scale name={`alignment-${selected.id}`} title="How aligned was this with what matters to you?" low="Far away" high="Very aligned" value={item.alignment} disabled={controlsDisabled} onChange={(value) => updateEvent(selected.id, { alignment: value })} />
          </>}
          {view === 'now' && <>
            <p className="affect-detail-instruction">Now that you have reflected on its meaning, how does this event feel?</p>
            <div className="affect-rating-pair">
              <Scale name={`now-valence-${selected.id}`} title="Valence now" low="Unpleasant" high="Pleasant" value={item.affectNow} disabled={controlsDisabled} onChange={(value) => updateEvent(selected.id, { affectNow: value })} />
              <Scale name={`now-arousal-${selected.id}`} title="Arousal now" low="Low energy" high="High energy" value={item.arousalNow} disabled={controlsDisabled} onChange={(value) => updateEvent(selected.id, { arousalNow: value })} />
            </div>
          </>}
          {selectable.length > 1 && <div className="affect-event-nav">
            <button type="button" className="btn ghost small" disabled={controlsDisabled || selectedIndex <= 0} onClick={() => setSelectedEventId(selectable[selectedIndex - 1].id)}>Previous event</button>
            <button type="button" className="btn ghost small" disabled={controlsDisabled || selectedIndex >= selectable.length - 1} onClick={() => setSelectedEventId(selectable[selectedIndex + 1].id)}>Next event</button>
          </div>}
        </> : <p className="affect-detail-instruction">Rate events in the first step to continue.</p>}
      </section>
    </div>;
  };

  return <div className="affect-flow">
    <h2>How did {dayText} feel—and what mattered?</h2>
    <section className={`affect-stage${currentPhase === 'during' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-during-title">
      <div className="affect-stage-heading">
        <span className="affect-stage-number">1</span>
        <div><h3 id="affect-during-title">How did each event feel then?</h3>
          <p>Select events on your calendar and rate valence and arousal for at least three. You can leave other events unrated.</p></div>
        {currentPhase !== 'during' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => editPhase('during')}>Edit</button>}
      </div>
      {currentPhase === 'during' ? <>
        {events.length < 3 && <><div className="affect-notice" role="alert">This calendar has fewer than three events. Add another event or choose a different calendar date to continue.</div>{recoveryControl}</>}
        {renderCalendarQuestions('during')}
        <div className="affect-stage-actions"><span>{ratedEvents.length} events rated · minimum 3</span><button type="button" className="btn" disabled={controlsDisabled || ratedEvents.length < 3} onClick={() => void confirm('alignment')}>{confirming ? 'Saving…' : 'Confirm choice'}</button></div>
      </> : <p className="affect-stage-summary">{ratedEvents.length} events rated</p>}
    </section>

    {currentPhase !== 'during' && <section className={`affect-stage${currentPhase === 'alignment' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-alignment-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">2</span>
        <div><h3 id="affect-alignment-title">What did those events mean to you?</h3><p>Select each rated event on the calendar to reflect on its meaning and value alignment.</p></div>
        {currentPhase === 'now' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => editPhase('alignment')}>Edit</button>}
      </div>
      {currentPhase === 'alignment' ? <>
        {renderCalendarQuestions('alignment')}
        <div className="affect-stage-actions"><span>{ratedEvents.filter((event) => validRating(reflections[event.id]?.alignment)).length} of {ratedEvents.length} events rated</span><button type="button" className="btn" disabled={controlsDisabled || !aligned} onClick={() => void confirm('now')}>{confirming ? 'Saving…' : 'Confirm choice'}</button></div>
      </> : <p className="affect-stage-summary">Alignment rated for {ratedEvents.length} events</p>}
    </section>}

    {(currentPhase === 'now' || currentPhase === 'chat') && <section className={`affect-stage${currentPhase === 'now' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-now-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">3</span>
        <div><h3 id="affect-now-title">How do those events feel now?</h3><p>Select each rated event on the calendar and rate how it feels after reflecting on its meaning.</p></div>
        {currentPhase === 'chat' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => void editPhase('now')}>Edit</button>}
      </div>
      {currentPhase === 'now' ? <>
        {renderCalendarQuestions('now')}
        <div className="affect-stage-actions"><span>{ratedEvents.filter((event) => validRating(reflections[event.id]?.affectNow) && validRating(reflections[event.id]?.arousalNow)).length} of {ratedEvents.length} events rated</span><button type="button" className="btn" disabled={controlsDisabled || !nowRated} onClick={enterChat}>{chatBusy ? 'Opening Eudia…' : 'Continue to Eudia'}</button></div>
      </> : <p className="affect-stage-summary">Feelings after reflection rated for {ratedEvents.length} events</p>}
    </section>}

    {currentPhase === 'chat' && <section className="affect-stage is-current" aria-labelledby="affect-chat-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">4</span>
        <div><h3 id="affect-chat-title">Talk it through with Eudia</h3>
          <p>Explore how your feelings changed as you considered what these moments mean to you.</p></div>
      </div>
      <div className="affect-chat-log" ref={chatLogRef} role="log" aria-label="Conversation with Eudia" aria-live="polite">
        {messages.map((message, index) => <div className={`affect-chat-message is-${message.role}`} key={`${index}-${message.role}`}>
          <strong>{message.role === 'assistant' ? 'Eudia' : 'You'}</strong><p>{message.content}</p>
        </div>)}
        {chatBusy && <p className="affect-chat-pending" role="status">Eudia is reflecting on your ratings…</p>}
      </div>
      {chatFailed && <p className="affect-chat-error">Eudia could not respond. You can retry or continue without the chat.</p>}
      {!chatBusy && (messages.length === 0 || waitingForEudia) && <div className="affect-chat-retry">
        <button type="button" className="btn secondary" disabled={controlsDisabled} onClick={retryEudia}>{chatFailed ? 'Retry Eudia' : messages.length ? 'Ask Eudia to respond' : 'Start conversation'}</button>
      </div>}
      {!chatBusy && messages.at(-1)?.role === 'assistant' && userTurns < 3 && <div className="affect-chat-compose">
        <label htmlFor="affect-chat-input">Your response to Eudia</label>
        <textarea id="affect-chat-input" maxLength={1000} value={chatInput} disabled={controlsDisabled}
          onChange={(event) => update({ chatInput: event.target.value })} placeholder="What do you notice about the difference?" />
        <button type="button" className="btn secondary" disabled={controlsDisabled || !chatInput.trim()} onClick={sendChat}>Send to Eudia</button>
      </div>}
      <div className="affect-stage-actions">
        <span>{userTurns} of up to 3 replies</span>
        {userTurns >= 1 && messages.at(-1)?.role === 'assistant' && <button type="button" className="btn" disabled={controlsDisabled} onClick={() => finish('completed')}>Finish reflection</button>}
        {chatFailed && <button type="button" className="btn ghost" disabled={controlsDisabled} onClick={() => finish('unavailable')}>Continue without chat</button>}
      </div>
    </section>}

    {saveError && <p className="field-error" role="alert">{saveError}</p>}
  </div>;
}
