import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { CalendarEvent } from './studyApi';
import './CalendarDayGrid.css';

const SLOT_MINUTES = 15;
const SLOT_HEIGHT = 22;
const SLOT_COUNT = 24 * 60 / SLOT_MINUTES;

function minutesFromTime(time: string | undefined): number | null {
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [hour, minute] = time.split(':').map(Number);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : null;
}

function timeFromMinutes(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function labelForMinutes(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

function eventMinutes(iso: string): number {
  const date = new Date(iso);
  return date.getHours() * 60 + date.getMinutes();
}

type Placement = { event: CalendarEvent; top: number; height: number; left: number; width: number };

function placeEvents(events: CalendarEvent[]): Placement[] {
  const visible = events.map((event) => ({ event,
    start: Math.max(0, Math.min(1439, eventMinutes(event.start))),
    end: Math.max(1, Math.min(1440, eventMinutes(event.start) +
      (Date.parse(event.end) - Date.parse(event.start)) / 60000)),
  })).sort((a, b) => a.start - b.start || a.end - b.end);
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
      top: item.start / SLOT_MINUTES * SLOT_HEIGHT,
      height: Math.max(SLOT_HEIGHT, (item.end - item.start) / SLOT_MINUTES * SLOT_HEIGHT),
      left: item.lane / columns * 100,
      width: 100 / columns,
    }));
  });
}

export function CalendarDayGrid({ dateKey, events, wakeTime, bedTime, disabled, onSelectRange, onEdit }: {
  dateKey: string;
  events: CalendarEvent[];
  wakeTime?: string;
  bedTime?: string;
  disabled?: boolean;
  onSelectRange: (start: string, end: string) => void;
  onEdit: (event: CalendarEvent) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<{ pointerId: number; start: number; end: number } | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [keyboardSlot, setKeyboardSlot] = useState(36);
  const wake = minutesFromTime(wakeTime);
  const bed = minutesFromTime(bedTime);
  const bedIsNextDay = wake !== null && bed !== null && bed < wake;
  const placements = placeEvents(events);

  useEffect(() => {
    const initial = Math.max(0, Math.min(SLOT_COUNT - 1,
      Math.floor(((wake ?? 8 * 60) - 60) / SLOT_MINUTES)));
    setKeyboardSlot(initial);
    if (scrollRef.current) scrollRef.current.scrollTop = initial * SLOT_HEIGHT;
  }, [dateKey]);

  const slotAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(SLOT_COUNT - 1,
      Math.floor((event.clientY - rect.top) / SLOT_HEIGHT)));
  };
  const finish = (start: number, end: number) => {
    const first = Math.min(start, end);
    const last = Math.max(start, end);
    onSelectRange(timeFromMinutes(first * SLOT_MINUTES),
      timeFromMinutes(Math.min(1439, (last + 1) * SLOT_MINUTES)));
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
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
  const marker = (minutes: number, label: string, kind: string) =>
    <div className={`calendar-time-marker ${kind}`} style={{ top: `${minutes / SLOT_MINUTES * SLOT_HEIGHT}px` }} aria-hidden="true"><span>{label}</span></div>;

  return <section className="calendar-grid-section" aria-label={`Day schedule for ${dateKey}`}>
    <div className="calendar-grid-heading">
      <div><h3>Plan your day</h3><p>Drag on the day to add a timed event. Select an event to edit it.</p></div>
      <div className="calendar-scroll-controls">
        <button type="button" className="btn ghost small" onClick={() => scrollRef.current?.scrollBy({ top: -352, behavior: 'smooth' })}>Earlier</button>
        <button type="button" className="btn ghost small" onClick={() => scrollRef.current?.scrollBy({ top: 352, behavior: 'smooth' })}>Later</button>
      </div>
    </div>
    <div className="calendar-grid-scroll" ref={scrollRef}>
      <div className="calendar-hour-gutter" aria-hidden="true">
        {Array.from({ length: 24 }, (_, hour) => <span key={hour} style={{ top: `${hour * 4 * SLOT_HEIGHT}px` }}>{labelForMinutes(hour * 60)}</span>)}
      </div>
      <div className="calendar-day-canvas" role="group" tabIndex={disabled ? -1 : 0}
        aria-label={`Day schedule. Drag to add an event. Use up and down arrow keys to choose a time, then press Enter. Selected time ${labelForMinutes(keyboardSlot * SLOT_MINUTES)}.`}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
        onPointerCancel={() => { selectionRef.current = null; setSelection(null); }}
        onKeyDown={(event) => {
          if (disabled || event.target !== event.currentTarget) return;
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const next = Math.max(0, Math.min(SLOT_COUNT - 1, keyboardSlot + (event.key === 'ArrowDown' ? 1 : -1)));
            setKeyboardSlot(next);
            const desired = next * SLOT_HEIGHT;
            const container = scrollRef.current;
            if (container && (desired < container.scrollTop || desired + SLOT_HEIGHT > container.scrollTop + container.clientHeight)) {
              container.scrollTop = Math.max(0, desired - container.clientHeight / 2);
            }
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); finish(keyboardSlot, Math.min(SLOT_COUNT - 1, keyboardSlot + 1));
          }
        }}>
        {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="calendar-hour-rule" style={{ top: `${hour * 4 * SLOT_HEIGHT}px` }} />)}
        {wake !== null && marker(wake, 'Wake', 'is-wake')}
        {bed !== null && !bedIsNextDay && marker(bed, 'Bed', 'is-bed')}
        {selection && <div className="calendar-selection" style={{
          top: `${Math.min(selection.start, selection.end) * SLOT_HEIGHT}px`,
          height: `${(Math.abs(selection.start - selection.end) + 1) * SLOT_HEIGHT}px`,
        }} aria-hidden="true" />}
        {placements.map(({ event, top, height, left, width }) => <button key={event.id} type="button"
          className="calendar-event-block" onPointerDown={(input) => input.stopPropagation()}
          onClick={(input) => { input.stopPropagation(); onEdit(event); }}
          style={{ top: `${top}px`, height: `${height}px`, left: `calc(${left}% + 3px)`,
            width: `calc(${width}% - 6px)` } as CSSProperties}
          title={`${event.title}, ${labelForMinutes(eventMinutes(event.start))} to ${labelForMinutes(eventMinutes(event.end))}`}
          aria-label={`Edit ${event.title}, ${labelForMinutes(eventMinutes(event.start))} to ${labelForMinutes(eventMinutes(event.end))}`}>
          <strong>{event.title}</strong><span>{labelForMinutes(eventMinutes(event.start))}–{labelForMinutes(eventMinutes(event.end))}</span>
        </button>)}
      </div>
    </div>
    {bedIsNextDay && <p className="calendar-next-day-bed">Bedtime: {labelForMinutes(bed!)} the next day</p>}
  </section>;
}
