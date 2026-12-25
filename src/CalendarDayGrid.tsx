import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { CalendarEvent } from './studyApi';
import './CalendarDayGrid.css';

const SLOT_MINUTES = 15;
const EDIT_SLOT_HEIGHT = 22;
const PICK_SLOT_HEIGHT = 26;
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

type TimedEvent = { event: CalendarEvent; start: number; end: number };

function placeEvents(timed: TimedEvent[], windowStart: number, windowEnd: number, slotHeight: number): Placement[] {
  const visible = timed.map(({ event, start, end }) => ({ event,
    start: Math.max(windowStart, start), end: Math.min(windowEnd, end),
  })).filter(item => item.end > item.start).sort((a, b) => a.start - b.start || a.end - b.end);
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
      top: (item.start - windowStart) / SLOT_MINUTES * slotHeight,
      height: Math.max(slotHeight, (item.end - item.start) / SLOT_MINUTES * slotHeight),
      left: item.lane / columns * 100,
      width: 100 / columns,
    }));
  });
}

type EventEditor = {
  eventId: string | null;
  title: string;
  onCancel: () => void;
  form: ReactNode;
};

function EventPopover({ editor, gridRef }: { editor: EventEditor; gridRef: RefObject<HTMLDivElement | null> }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const grid = gridRef.current!;
    const anchor = grid.querySelector<HTMLElement>('.calendar-event-block.is-editing');
    const viewport = window.visualViewport;
    const position = () => {
      const edge = 12;
      const left = (viewport?.offsetLeft ?? 0) + edge;
      const top = (viewport?.offsetTop ?? 0) + edge;
      const right = left + (viewport?.width ?? document.documentElement.clientWidth) - 2 * edge;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 2 * edge;
      dialog.style.maxHeight = `${bottom - top}px`;
      dialog.style.maxWidth = `${right - left}px`;
      anchor?.style.removeProperty('max-width');
      const { width, height } = dialog.getBoundingClientRect();
      const bounds = grid.getBoundingClientRect();
      const block = anchor?.getBoundingClientRect() ?? bounds;
      const start = Math.min(bounds.bottom, Math.max(bounds.top, block.top));
      const end = Math.max(bounds.top, Math.min(bounds.bottom, block.bottom));
      let x = block.right + edge;
      let y = start - edge;
      if (x + width > right) {
        if (block.left - edge - width >= left) {
          x = block.left - edge - width;
        } else if (right - width - block.left >= 150) {
          // Reserve room alongside the active block when the sidebar is hidden.
          x = right - width;
          if (anchor) anchor.style.maxWidth = `${x - edge - block.left}px`;
        } else {
          x = (left + right - width) / 2;
          y = end + edge + height <= bottom ? end + edge : start - edge - height;
          if (y < top && end < (top + bottom) / 2) y = bottom - height;
        }
      }
      dialog.style.left = `${x}px`;
      dialog.style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
    };
    // The top layer keeps the editor outside the scrollable grid's clipping region.
    dialog.showModal();
    position();
    const observer = new ResizeObserver(position);
    observer.observe(dialog);
    observer.observe(grid);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
      anchor?.style.removeProperty('max-width');
      dialog.close();
    };
  }, [gridRef]);
  return <dialog className="calendar-event-editor" id="event-editor" ref={dialogRef}
    aria-labelledby="event-editor-heading" onCancel={editor.onCancel}>
    {editor.form}
    <button type="button" className="event-editor-close" aria-label="Close event editor" onClick={editor.onCancel}>×</button>
  </dialog>;
}

type CalendarGridProps = {
  dateKey: string;
  events: CalendarEvent[];
  disabled?: boolean;
} & ({
  wakeTime?: string;
  bedTime?: string;
  onSelectRange: (start: string, end: string, startDayOffset: number, endDayOffset: number) => void;
  onEdit: (event: CalendarEvent) => void;
  editor?: EventEditor;
  onSelectEvent?: never;
  selectedEventIds?: never;
  dateLabel?: never;
} | {
  dateLabel: string;
  selectedEventIds: ReadonlySet<string>;
  onSelectEvent: (event: CalendarEvent) => void;
  editor?: never;
  onSelectRange?: never;
  onEdit?: never;
  wakeTime?: never;
  bedTime?: never;
});

export function CalendarDayGrid({ dateKey, events, wakeTime, bedTime, disabled, dateLabel,
  onSelectRange, onEdit, onSelectEvent, selectedEventIds, editor }: CalendarGridProps) {
  const picking = !!onSelectEvent;
  const slotHeight = picking ? PICK_SLOT_HEIGHT : EDIT_SLOT_HEIGHT;
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [draftSlots, setDraftSlots] = useState<{ first: number; last: number } | null>(null);
  const selectionRef = useRef<{ pointerId: number; start: number; end: number } | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [keyboardSlot, setKeyboardSlot] = useState(4);
  const wake = minutesFromTime(wakeTime);
  const bed = minutesFromTime(bedTime);
  // The reflection calendar must include every saved event, even when the day
  // has no saved wake/bed times or a block runs past midnight.
  const timed = events.map(event => {
    const start = eventMinutes(event.start, dateKey);
    const end = eventMinutes(event.end, dateKey);
    return { event, start, end: picking ? Math.max(start + SLOT_MINUTES, end) : end };
  });
  const windowStart = picking && timed.length
    ? Math.floor(Math.min(...timed.map(item => item.start)) / 60) * 60
    : wake !== null && bed !== null ? Math.floor((wake - 60) / SLOT_MINUTES) * SLOT_MINUTES : 0;
  const bedMinute = wake !== null && bed !== null && bed <= wake ? bed + MINUTES_PER_DAY : bed;
  const windowEnd = picking && timed.length
    ? Math.ceil(Math.max(...timed.map(item => item.end)) / 60) * 60
    : wake !== null && bedMinute !== null
      ? Math.ceil((bedMinute + 60) / SLOT_MINUTES) * SLOT_MINUTES : MINUTES_PER_DAY;
  const slotCount = Math.max(1, (windowEnd - windowStart) / SLOT_MINUTES);
  const canvasHeight = slotCount * slotHeight;
  const hourTicks = [windowStart];
  for (let hour = Math.ceil((windowStart + 1) / 60) * 60; hour < windowEnd; hour += 60) hourTicks.push(hour);
  const placements = placeEvents(timed, windowStart, windowEnd, slotHeight);
  // Initialize once per picked day. Toggling additional events must never jump the scroll position.
  const initialFocus = useRef(placements.find(item => selectedEventIds?.has(item.event.id))?.top);

  useEffect(() => {
    const initial = Math.max(0, Math.min(slotCount - 1,
      Math.floor(((wake ?? 8 * 60) - windowStart) / SLOT_MINUTES)));
    setKeyboardSlot(initial);
    if (scrollRef.current) scrollRef.current.scrollTop = picking ? Math.max(0, (initialFocus.current ?? 0) - slotHeight) : 0;
  }, [dateKey, wake, bed, windowStart, slotCount, picking, slotHeight]);

  const scrollDay = (direction: 1 | -1) => {
    const container = scrollRef.current;
    if (!container) return;
    const distance = Math.max(slotHeight, Math.min(352, container.clientHeight - 2 * slotHeight));
    container.scrollBy({ top: direction * distance, behavior: 'smooth' });
  };
  const slotAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(slotCount - 1,
      Math.floor((event.clientY - rect.top) / slotHeight)));
  };
  const finish = (start: number, end: number) => {
    const first = Math.min(start, end);
    const last = Math.max(start, end);
    const startMinute = windowStart + first * SLOT_MINUTES;
    const endMinute = windowStart + (last + 1) * SLOT_MINUTES;
    setDraftSlots({ first, last });
    canvasRef.current?.focus({ preventScroll: true });
    onSelectRange?.(timeFromMinutes(startMinute), timeFromMinutes(endMinute),
      Math.floor(startMinute / MINUTES_PER_DAY), Math.floor(endMinute / MINUTES_PER_DAY));
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || picking || event.button !== 0) return;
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
  return <section className={`calendar-grid-section${picking ? ' is-picking' : ''}`}
    aria-label={`Day schedule for ${dateLabel || dateKey}`}>
    <div className="calendar-grid-heading">
      {picking ? <div className="calendar-picker-heading"><h3>Your calendar</h3>
        {dateLabel && <span>{dateLabel}</span>}</div> : <h2>Remember your day</h2>}
      <div className="calendar-scroll-controls">
        <button type="button" className="btn ghost small" onClick={() => scrollDay(-1)}>Earlier</button>
        <button type="button" className="btn ghost small" onClick={() => scrollDay(1)}>Later</button>
      </div>
    </div>
    <div className="calendar-grid-scroll" ref={scrollRef}>
      <div className="calendar-hour-gutter" style={{ height: canvasHeight }} aria-hidden="true">
        {hourTicks.map((minute, index) => <span key={minute} className={index === 0 ? 'is-first' : ''}
          style={{ top: `${(minute - windowStart) / SLOT_MINUTES * slotHeight}px` }}>{clockLabel(minute)}
          {minute < 0 && <small>previous day</small>}{minute >= MINUTES_PER_DAY && <small>next day</small>}
        </span>)}
      </div>
      <div ref={canvasRef} className="calendar-day-canvas" style={{ height: canvasHeight, '--calendar-slot': `${slotHeight}px` } as CSSProperties} role="group" tabIndex={disabled || picking ? -1 : 0}
        aria-label={picking ? `Day schedule from ${labelForMinutes(windowStart)} to ${labelForMinutes(windowEnd)}.` : `Day schedule from ${labelForMinutes(windowStart)} to ${labelForMinutes(windowEnd)}. Drag to add an event. Use up and down arrow keys to choose a time, then press Enter. Selected time ${labelForMinutes(windowStart + keyboardSlot * SLOT_MINUTES)}.`}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
        onTouchEnd={(event) => {
          // A tap already opened the form on pointerup. Don't click a control under the finger.
          if (!disabled && !picking && event.target === event.currentTarget) event.preventDefault();
        }}
        onPointerCancel={() => { selectionRef.current = null; setSelection(null); }}
        onKeyDown={(event) => {
          if (disabled || picking || event.target !== event.currentTarget) return;
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const next = Math.max(0, Math.min(slotCount - 1, keyboardSlot + (event.key === 'ArrowDown' ? 1 : -1)));
            setKeyboardSlot(next);
            const desired = next * slotHeight;
            const container = scrollRef.current;
            if (container && (desired < container.scrollTop || desired + slotHeight > container.scrollTop + container.clientHeight)) {
              container.scrollTop = Math.max(0, desired - container.clientHeight / 2);
            }
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); finish(keyboardSlot, Math.min(slotCount - 1, keyboardSlot + 1));
          }
        }}>
        {hourTicks.map((minute) => <div key={minute} className="calendar-hour-rule" style={{ top: `${(minute - windowStart) / SLOT_MINUTES * slotHeight}px` }} />)}
        {selection && <div className="calendar-selection" style={{
          top: `${Math.min(selection.start, selection.end) * slotHeight}px`,
          height: `${(Math.abs(selection.start - selection.end) + 1) * slotHeight}px`,
        }} aria-hidden="true" />}
        {editor && !editor.eventId && draftSlots && <div
          className={`calendar-event-block is-editing is-draft${draftSlots.first === draftSlots.last ? ' is-short' : ''}`}
          style={{ top: draftSlots.first * slotHeight, height: (draftSlots.last - draftSlots.first + 1) * slotHeight }}
          aria-hidden="true">
          <strong>{editor.title.trim() || 'New event'}</strong>
          {draftSlots.first !== draftSlots.last && <span>{clockLabel(windowStart + draftSlots.first * SLOT_MINUTES)}–{clockLabel(windowStart + (draftSlots.last + 1) * SLOT_MINUTES)}</span>}
        </div>}
        {placements.map(({ event, top, height, left, width }) => {
          const fixed = event.id === `system-wake:${dateKey}` || event.id === `system-sleep:${dateKey}`;
          const editing = editor?.eventId === event.id;
          const selected = selectedEventIds?.has(event.id);
          const short = height < slotHeight * 2;
          const startLabel = labelForMinutes(eventMinutes(event.start, dateKey));
          const endLabel = labelForMinutes(eventMinutes(event.end, dateKey));
          const style = { top: `${top}px`, height: `${height}px`, left: `calc(${left}% + 3px)`,
            width: `calc(${width}% - 6px)` } as CSSProperties;
          const contents = <><strong>{editing ? editor.title.trim() || event.title : event.title}</strong>{!short && <span>{clockLabel(eventMinutes(event.start, dateKey))}–{clockLabel(eventMinutes(event.end, dateKey))}</span>}</>;
          const label = `${event.title}, ${startLabel} to ${endLabel}`;
          const classes = `calendar-event-block${fixed ? ' is-fixed' : ''}${short ? ' is-short' : ''}${editing ? ' is-editing' : ''}`;
          if (fixed && !picking) return <div key={event.id} className={classes} role="note"
            onPointerDown={input => input.stopPropagation()} style={style}
            title={label} aria-label={label}>{contents}</div>;
          return <button key={event.id} type="button" className={classes}
            onPointerDown={input => input.stopPropagation()}
            onClick={input => {
              input.stopPropagation();
              if (onSelectEvent) onSelectEvent(event);
              else onEdit(event);
            }}
            disabled={picking && disabled} aria-pressed={selected} style={style}
            title={label} aria-label={picking ? label : 'Edit ' + label}>
            {contents}
            {picking && <span className="calendar-pick-mark" aria-hidden="true">{selected ? '✓' : ''}</span>}
          </button>;
        })}
      </div>
    </div>
    {editor && <EventPopover editor={editor} gridRef={scrollRef} />}
  </section>;
}
