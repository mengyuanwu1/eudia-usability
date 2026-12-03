import { useState, type ReactNode } from 'react';
import type { CalendarEvent } from './studyApi';
import './AffectReflection.css';

export type AffectPhase = 'during' | 'alignment' | 'now';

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
};

export type AffectCheckpoint = {
  day: string;
  phase: AffectPhase;
  eventReflections: Record<string, AffectEventRatings>;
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

function EventHeading({ event, dateKey }: { event: CalendarEvent; dateKey: string }) {
  return <div className="affect-event-heading"><strong>{event.title}</strong><span>{eventTime(event, dateKey)}</span></div>;
}

export function AffectReflection({ dateKey, dayText, events, draft, update, busy,
  onConfirm, onComplete, recoveryControl }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [saveError, setSaveError] = useState('');
  const stored = draft.day && draft.day !== dateKey ? {} : draft.eventReflections;
  const reflections = stored && typeof stored === 'object' && !Array.isArray(stored)
    ? stored as Record<string, AffectEventRatings> : {};
  const rawPhase = draft.phase;
  const phase: AffectPhase = rawPhase === 'alignment' || rawPhase === 'now' ? rawPhase : 'during';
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
  const currentPhase: AffectPhase = phase === 'now' && !aligned ? 'alignment'
    : phase !== 'during' && ratedEvents.length < 3 ? 'during' : phase;
  const controlsDisabled = busy || confirming;

  const updateEvent = (id: string, patch: Partial<AffectEventRatings>) => {
    setSaveError('');
    update({ day: dateKey, eventReflections: {
      ...reflections,
      [id]: { ...reflections[id], ...patch },
    } });
  };

  const clearDuring = (id: string) => {
    const next = { ...reflections, [id]: { ...reflections[id] } };
    delete next[id].affectDuring;
    delete next[id].arousalDuring;
    setSaveError('');
    update({ day: dateKey, eventReflections: next });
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

  const editPhase = (target: AffectPhase) => {
    setSaveError('');
    update({ phase: target });
  };

  const finish = () => {
    if (!nowRated) return;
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
    }) });
  };

  return <div className="affect-flow">
    <h2>How did {dayText} feel—and what mattered?</h2>
    <section className={`affect-stage${currentPhase === 'during' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-during-title">
      <div className="affect-stage-heading">
        <span className="affect-stage-number">1</span>
        <div><h3 id="affect-during-title">How did each event feel then?</h3>
          <p>Rate valence and arousal for at least three events. You can leave other events unrated.</p></div>
        {currentPhase !== 'during' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => editPhase('during')}>Edit</button>}
      </div>
      {currentPhase === 'during' ? <>
        {events.length < 3 && <><div className="affect-notice" role="alert">This calendar has fewer than three events. Add another event or choose a different calendar date to continue.</div>{recoveryControl}</>}
        <div className="affect-event-list">
          {events.map((event) => {
            const item = reflections[event.id] ?? {};
            return <article className="affect-event" key={event.id}>
              <EventHeading event={event} dateKey={dateKey} />
              <div className="affect-rating-pair">
                <Scale name={`during-valence-${event.id}`} title="Valence during the event" low="Unpleasant" high="Pleasant" value={item.affectDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { affectDuring: value })} />
                <Scale name={`during-arousal-${event.id}`} title="Arousal during the event" low="Low energy" high="High energy" value={item.arousalDuring} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { arousalDuring: value })} />
              </div>
              {(validRating(item.affectDuring) || validRating(item.arousalDuring)) && <button type="button" className="affect-clear" disabled={controlsDisabled} onClick={() => clearDuring(event.id)}>Clear ratings for this event</button>}
            </article>;
          })}
        </div>
        <div className="affect-stage-actions"><span>{ratedEvents.length} events rated · minimum 3</span><button type="button" className="btn" disabled={controlsDisabled || ratedEvents.length < 3} onClick={() => void confirm('alignment')}>{confirming ? 'Saving…' : 'Confirm choice'}</button></div>
      </> : <p className="affect-stage-summary">{ratedEvents.length} events rated</p>}
    </section>

    {currentPhase !== 'during' && <section className={`affect-stage${currentPhase === 'alignment' ? ' is-current' : ' is-folded'}`} aria-labelledby="affect-alignment-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">2</span>
        <div><h3 id="affect-alignment-title">How did those events align with your values?</h3><p>Think about the direction you want for your life.</p></div>
        {currentPhase === 'now' && <button type="button" className="affect-edit" disabled={controlsDisabled} onClick={() => editPhase('alignment')}>Edit</button>}
      </div>
      {currentPhase === 'alignment' ? <>
        <div className="affect-event-list">{ratedEvents.map((event) => <article className="affect-event" key={event.id}>
          <EventHeading event={event} dateKey={dateKey} />
          <Scale name={`alignment-${event.id}`} title="Alignment with what matters to you" low="Far away" high="Very aligned" value={reflections[event.id]?.alignment} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { alignment: value })} />
        </article>)}</div>
        <div className="affect-stage-actions"><span>{ratedEvents.filter((event) => validRating(reflections[event.id]?.alignment)).length} of {ratedEvents.length} events rated</span><button type="button" className="btn" disabled={controlsDisabled || !aligned} onClick={() => void confirm('now')}>{confirming ? 'Saving…' : 'Confirm choice'}</button></div>
      </> : <p className="affect-stage-summary">Alignment rated for {ratedEvents.length} events</p>}
    </section>}

    {currentPhase === 'now' && <section className="affect-stage is-current" aria-labelledby="affect-now-title">
      <div className="affect-stage-heading"><span className="affect-stage-number">3</span>
        <div><h3 id="affect-now-title">How do those events feel now?</h3><p>Consider what each moment means to you, then rate your feelings as you look back.</p></div>
      </div>
      <div className="affect-event-list">{ratedEvents.map((event) => {
        const item = reflections[event.id] ?? {};
        return <article className="affect-event" key={event.id}>
          <EventHeading event={event} dateKey={dateKey} />
          <label className="affect-meaning"><span>What does this moment mean to you now? <small>Optional</small></span>
            <textarea value={item.meaningNote ?? ''} maxLength={1000} disabled={controlsDisabled} onChange={(change) => updateEvent(event.id, { meaningNote: change.target.value })} placeholder="Looking back, this moment…" /></label>
          <div className="affect-rating-pair">
            <Scale name={`now-valence-${event.id}`} title="Valence now" low="Unpleasant" high="Pleasant" value={item.affectNow} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { affectNow: value })} />
            <Scale name={`now-arousal-${event.id}`} title="Arousal now" low="Low energy" high="High energy" value={item.arousalNow} disabled={controlsDisabled} onChange={(value) => updateEvent(event.id, { arousalNow: value })} />
          </div>
        </article>;
      })}</div>
      <div className="affect-stage-actions"><span>{ratedEvents.filter((event) => validRating(reflections[event.id]?.affectNow) && validRating(reflections[event.id]?.arousalNow)).length} of {ratedEvents.length} events rated</span><button type="button" className="btn" disabled={controlsDisabled || !nowRated} onClick={finish}>{busy ? 'Saving…' : 'Finish reflection'}</button></div>
    </section>}

    {saveError && <p className="field-error" role="alert">{saveError}</p>}
  </div>;
}
