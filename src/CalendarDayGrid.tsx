import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { CalendarEvent } from './studyApi';
import './CalendarDayGrid.css';

const SLOT_MINUTES = 15;
const SLOT_HEIGHT = 22;
const MINUTES_PER_DAY = 24 * 60;

function minutesFromTime(time: string | undefined): number | null {
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [hour, minute] = time.split(':').map(Number);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

function timeFromMinutes(minutes: number): string {
  const withinDay = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(withinDay / 60)).padStart(2, '0')}:${String(withinDay % 60).padStart(2, '0')}`;
}

function clockLabel(minutes: number): string {
  const withinDay = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hour = Math.floor(withinDay / 60);
  const minute = String(withinDay % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

function labelForMinutes(minutes: number): string {
  const dayOffset = Math.floor(minutes / MINUTES_PER_DAY);
  const dayLabel = dayOffset < 0 ? ' · previous day' : dayOffset > 0 ? ' · next day' : '';
  return `${clockLabel(minutes)}${dayLabel}`;
}

/** Calendar position in wall-clock minutes relative to the selected local date.
 * Using local date components avoids shifting the grid on daylight-saving days. */
function eventMinutes(iso: string, dateKey: string): number {
  const date = new Date(iso);
  const [year, month, day] = dateKey.split('-').map(Number);
  const selectedDay = Date.UTC(year, month - 1, day) / 86400000;
  const eventDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  return (eventDay - selectedDay) * MINUTES_PER_DAY + date.getHours() * 60 + date.getMinutes();
}

type Placement = { event: CalendarEvent; top: number; height: number; left: number; width: number };

function placeEvents(events: CalendarEvent[], dateKey: string, windowStart: number, windowEnd: number): Placement[] {
  const visible = events.map((event) => ({ event,
    start: Math.max(windowStart, eventMinutes(event.start, dateKey)),
    end: Math.min(windowEnd, eventMinutes(event.end, dateKey)),
  })).filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const groups: typeof visible[] = [];
  for (const item of visible) {
    let group = groups[groups.length - 1];
    if (!group || item.start >= Math.max(...group.map((other) => other.end))) {
      group = [];
      groups.push(group);
    }
    group.push(item);
  }
  return groups.flatMap((group) => {
    const laneEnds: number[] = [];
    const assigned = group.map((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = item.end;
      return { ...item, lane };
    });
    const columns = laneEnds.length;
    return assigned.map((item) => ({ event: item.event,
      top: (item.start - windowStart) / SLOT_MINUTES * SLOT_HEIGHT,
      height: Math.max(SLOT_HEIGHT, (item.end - item.start) / SLOT_MINUTES * SLOT_HEIGHT),
      left: item.lane / columns * 100,
      width: 100 / columns,
    }));
  });
}

export function CalendarDayGrid({ dateKey, events, wakeTime, bedTime, disabled, readOnly = false, heading = 'Remember your day', onSelectRange, onEdit, onSelectEvent, selectedEventId, selectableEventIds, completedEventIds }: {
  dateKey: string;
  events: CalendarEvent[];
  wakeTime?: string;
  bedTime?: string;
  disabled?: boolean;
  readOnly?: boolean;
  heading?: string;
  onSelectRange: (start: string, end: string, startDayOffset: number, endDayOffset: number) => void;
  onEdit: (event: CalendarEvent) => void;
  onSelectEvent?: (event: CalendarEvent) => void;
  selectedEventId?: string;
  selectableEventIds?: ReadonlySet<string>;
  completedEventIds?: ReadonlySet<string>;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<{ pointerId: number; start: number; end: number } | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [keyboardSlot, setKeyboardSlot] = useState(4);
  const wake = minutesFromTime(wakeTime);
  const bed = minutesFromTime(bedTime);
  const windowStart = wake !== null && bed !== null
    ? Math.floor((wake - 60) / SLOT_MINUTES) * SLOT_MINUTES : 0;
  const bedMinute = wake !== null && bed !== null && bed <= wake ? bed + MINUTES_PER_DAY : bed;
  const windowEnd = wake !== null && bedMinute !== null
    ? Math.ceil((bedMinute + 60) / SLOT_MINUTES) * SLOT_MINUTES : MINUTES_PER_DAY;
  const slotCount = Math.max(1, (windowEnd - windowStart) / SLOT_MINUTES);
  const canvasHeight = slotCount * SLOT_HEIGHT;
  const hourTicks = [windowStart];
  for (let hour = Math.ceil((windowStart + 1) / 60) * 60; hour < windowEnd; hour += 60) hourTicks.push(hour);
  const placements = placeEvents(events, dateKey, windowStart, windowEnd);

  useEffect(() => {
    const initial = Math.max(0, Math.min(slotCount - 1,
      Math.floor(((wake ?? 8 * 60) - windowStart) / SLOT_MINUTES)));
    setKeyboardSlot(initial);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [dateKey, wake, bed, windowStart, slotCount]);

  const slotAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(slotCount - 1,
      Math.floor((event.clientY - rect.top) / SLOT_HEIGHT)));
  };
  const finish = (start: number, end: number) => {
    const first = Math.min(start, end);
    const last = Math.max(start, end);
    const startMinute = windowStart + first * SLOT_MINUTES;
    const endMinute = windowStart + (last + 1) * SLOT_MINUTES;
    onSelectRange(timeFromMinutes(startMinute), timeFromMinutes(endMinute),
      Math.floor(startMinute / MINUTES_PER_DAY), Math.floor(endMinute / MINUTES_PER_DAY));
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || readOnly || event.button !== 0) return;
    const slot = slotAt(event);
    selectionRef.current = { pointerId: event.pointerId, start: slot, end: slot };
    setSelection({ start: slot, end: slot });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = selectionRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const slot = slotAt(event);
    if (slot === current.end) return;
    current.end = slot;
    setSelection({ start: current.start, end: slot });
  };
  const pointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = selectionRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const end = slotAt(event);
    selectionRef.current = null;
    setSelection(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    finish(current.start, end);
  };
  return <section className="calendar-grid-section" aria-label={`Day schedule for ${dateKey}`}>
    <div className="calendar-grid-heading">
      <h2>{heading}</h2>
      <div className="calendar-scroll-controls">
        <button type="button" className="btn ghost small" onClick={() => scrollRef.current?.scrollBy({ top: -352, behavior: 'smooth' })}>Earlier</button>
        <button type="button" className="btn ghost small" onClick={() => scrollRef.current?.scrollBy({ top: 352, behavior: 'smooth' })}>Later</button>
      </div>
    </div>
    <div className="calendar-grid-scroll" ref={scrollRef}>
      <div className="calendar-hour-gutter" style={{ height: canvasHeight }} aria-hidden="true">
        {hourTicks.map((minute, index) => <span key={minute} className={index === 0 ? 'is-first' : ''}
          style={{ top: `${(minute - windowStart) / SLOT_MINUTES * SLOT_HEIGHT}px` }}>{clockLabel(minute)}
          {minute < 0 && <small>previous day</small>}{minute >= MINUTES_PER_DAY && <small>next day</small>}
        </span>)}
      </div>
      <div className={`calendar-day-canvas${readOnly ? ' is-readonly' : ''}`} style={{ height: canvasHeight }} role="group" tabIndex={disabled || readOnly ? -1 : 0}
        aria-label={readOnly ? `Day schedule from ${labelForMinutes(windowStart)} to ${labelForMinutes(windowEnd)}.` : `Day schedule from ${labelForMinutes(windowStart)} to ${labelForMinutes(windowEnd)}. Drag to add an event. Use up and down arrow keys to choose a time, then press Enter. Selected time ${labelForMinutes(windowStart + keyboardSlot * SLOT_MINUTES)}.`}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
        onPointerCancel={() => { selectionRef.current = null; setSelection(null); }}
        onKeyDown={(event) => {
          if (disabled || readOnly || event.target !== event.currentTarget) return;
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const next = Math.max(0, Math.min(slotCount - 1, keyboardSlot + (event.key === 'ArrowDown' ? 1 : -1)));
            setKeyboardSlot(next);
            const desired = next * SLOT_HEIGHT;
            const container = scrollRef.current;
            if (container && (desired < container.scrollTop || desired + SLOT_HEIGHT > container.scrollTop + container.clientHeight)) {
              container.scrollTop = Math.max(0, desired - container.clientHeight / 2);
            }
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); finish(keyboardSlot, Math.min(slotCount - 1, keyboardSlot + 1));
          }
        }}>
        {hourTicks.map((minute) => <div key={minute} className="calendar-hour-rule" style={{ top: `${(minute - windowStart) / SLOT_MINUTES * SLOT_HEIGHT}px` }} />)}
        {selection && <div className="calendar-selection" style={{
          top: `${Math.min(selection.start, selection.end) * SLOT_HEIGHT}px`,
          height: `${(Math.abs(selection.start - selection.end) + 1) * SLOT_HEIGHT}px`,
        }} aria-hidden="true" />}
        {placements.map(({ event, top, height, left, width }) => {
          const fixed = event.id === `system-wake:${dateKey}` || event.id === `system-sleep:${dateKey}`;
          const selectable = !selectableEventIds || selectableEventIds.has(event.id);
          const selected = onSelectEvent && selectedEventId === event.id;
          const completed = onSelectEvent && completedEventIds?.has(event.id);
          const short = height < SLOT_HEIGHT * 2;
          const startLabel = labelForMinutes(eventMinutes(event.start, dateKey));
          const endLabel = labelForMinutes(eventMinutes(event.end, dateKey));
          const style = { top: `${top}px`, height: `${height}px`, left: `calc(${left}% + 3px)`,
            width: `calc(${width}% - 6px)` } as CSSProperties;
          const contents = <><strong>{event.title}</strong>{!short && <span>{clockLabel(eventMinutes(event.start, dateKey))}–{clockLabel(eventMinutes(event.end, dateKey))}</span>}</>;
          return (fixed || readOnly) && !onSelectEvent ? <div key={event.id} className={`calendar-event-block${fixed ? ' is-fixed' : ''}${readOnly ? ' is-readonly' : ''}${short ? ' is-short' : ''}`} role="note"
            onPointerDown={(input) => input.stopPropagation()} style={style}
            title={`${event.title}, ${startLabel} to ${endLabel}`} aria-label={`${event.title}, ${startLabel} to ${endLabel}`}>{contents}</div>
            : <button key={event.id} type="button" className={`calendar-event-block${fixed ? ' is-fixed' : ''}${short ? ' is-short' : ''}${selected ? ' is-selected' : ''}${completed ? ' is-complete' : ''}${!selectable ? ' is-unavailable' : ''}`}
              onPointerDown={(input) => input.stopPropagation()}
              onClick={(input) => { input.stopPropagation(); if (onSelectEvent) onSelectEvent(event); else onEdit(event); }}
              disabled={onSelectEvent ? disabled || !selectable : undefined} aria-pressed={onSelectEvent ? !!selected : undefined} style={style}
              title={`${event.title}, ${startLabel} to ${endLabel}`}
              aria-label={`${onSelectEvent ? 'Rate' : 'Edit'} ${event.title}, ${startLabel} to ${endLabel}${completed ? ', rated' : ''}`}>{contents}{completed && <span className="calendar-event-complete" aria-hidden="true">✓</span>}</button>;
        })}
      </div>
    </div>
  </section>;
}
