import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CalendarEvent } from './studyApi';
import './ReflectionEvents.css';

export const MIN_REFLECTION_EVENTS = 3;

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
function localDay(iso: string) {
  const date = new Date(iso);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

function eventTime(event: CalendarEvent, day: string) {
  const range = clock.format(new Date(event.start)) + '–' + clock.format(new Date(event.end));
  const startDay = localDay(event.start);
  const endDay = localDay(event.end);
  if (startDay === endDay && startDay !== day) {
    return range + (startDay > day ? ' (next day)' : ' (previous day)');
  }
  if (endDay > day) return range + ' (ends next day)';
  if (startDay < day) return range + ' (starts previous day)';
  return range;
}

export function orderedEvents(events: CalendarEvent[]) {
  return [...events].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end));
}

export function selectionForDay(events: CalendarEvent[], ids: unknown) {
  const selected = new Set(Array.isArray(ids) ? ids : []);
  return events.filter(event => selected.has(event.id));
}

export function ReflectionEventPicker({ day, dateLabel, events, initialIds, onContinue, busy,
  controls, fromBaseline, disabled, next }: {
  day: string;
  dateLabel: string;
  events: CalendarEvent[];
  initialIds: string[];
  onContinue: (ids: string[]) => void | Promise<void>;
  busy: boolean;
  controls?: ReactNode;
  fromBaseline?: boolean;
  disabled?: boolean;
  next: 'write' | 'rate';
}) {
  const [selected, setSelected] = useState(() => new Set(initialIds));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [changed, setChanged] = useState(false);
  const ids = selectionForDay(events, [...selected]).map(event => event.id);
  const needed = MIN_REFLECTION_EVENTS - ids.length;
  const unavailable = busy || saving || disabled;
  const header = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    header.current?.focus({ preventScroll: true });
  }, []);
  const start = async () => {
    if (needed > 0 || unavailable) return;
    setError('');
    setSaving(true);
    try { await onContinue(ids); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save your selection. Please try again.'); }
    finally { setSaving(false); }
  };
  return <section className="reflection-picker" aria-labelledby="reflection-picker-title">
    <h2 ref={header} tabIndex={-1} id="reflection-picker-title">Choose events to reflect on</h2>
    <p className="lead">Select at least {MIN_REFLECTION_EVENTS} events from your calendar.
      {next === 'write' ? ' You’ll write a few words about each one.' : ' You’ll rate how each one felt and how much it mattered.'}</p>
    {controls}
    {events.length < MIN_REFLECTION_EVENTS ? (
      <p className="affect-notice" role="status">Choose or add a day with at least {MIN_REFLECTION_EVENTS} events to continue.</p>
    ) : <>
      <fieldset className="reflection-picker-list" disabled={unavailable}>
        <legend>{dateLabel}</legend>
        {fromBaseline && !changed && <p className="reflection-picker-hint">Your events from Version 1 are checked. Keep them or choose others.</p>}
        <div className="reflection-picker-rows">
          {events.map(event => (
            <label key={event.id} className={selected.has(event.id) ? 'is-chosen' : ''}>
              <input type="checkbox" checked={selected.has(event.id)} onChange={() => {
                setError('');
                setChanged(true);
                setSelected(previous => {
                  const result = new Set(previous);
                  if (result.has(event.id)) result.delete(event.id);
                  else result.add(event.id);
                  return result;
                });
              }} />
              <strong>{event.title}</strong>
              <span>{eventTime(event, day)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {disabled && <p className="field-hint">Save or cancel your calendar changes to continue.</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="reflection-picker-actions">
        <span role="status" aria-live="polite">{ids.length} selected{needed > 0 && <span> · Choose {needed} more</span>}</span>
        <button type="button" className="btn" disabled={unavailable || needed > 0} onClick={() => void start()}>
          {saving ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </>}
  </section>;
}

export function ReflectionSelection({ count, onChange, busy, dayLabel }: {
  count: number; onChange: () => void; busy: boolean; dayLabel: string;
}) {
  return <div className="reflection-selection-summary">
    <span>{dayLabel} · {count} events</span>
    <button type="button" className="btn ghost small" disabled={busy} onClick={onChange}>Change events</button>
  </div>;
}

export function ReflectionEventCard({ event, day, status, children }: {
  event: CalendarEvent; day: string; status?: string; children: ReactNode;
}) {
  return <section className="reflection-question" aria-label={event.title + ' reflection questions'}>
    <header><div><strong>{event.title}</strong><span>{eventTime(event, day)}</span></div>
      {status && <span className="reflection-question-status">{status}</span>}
    </header>
    {children}
  </section>;
}
