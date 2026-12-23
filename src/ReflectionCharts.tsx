import type { CalendarEvent, ReflectionFocus } from './studyApi';
import './ReflectionCharts.css';

type ChartEvent = Pick<CalendarEvent, 'id' | 'title' | 'start'> & {
  affectDuring: number;
  affectNow: number;
  arousalDuring: number;
  arousalNow: number;
  meaningRating: number;
};

type View = ReflectionFocus['view'];
type Metric = Exclude<View, 'day'>;
const metrics = {
  pleasantness: { name: 'Pleasantness', low: 'Unpleasant', high: 'Pleasant', then: 'affectDuring', now: 'affectNow' },
  energy: { name: 'Energy', low: 'Low energy', high: 'High energy', then: 'arousalDuring', now: 'arousalNow' },
} as const;
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const scorePosition = (rating: number) => (rating - 1) * 25;

function EventName({ event }: { event: ChartEvent }) {
  return <span className="reflection-event-name">
    <time dateTime={event.start}>{clock.format(new Date(event.start))}</time>
    <strong>{event.title}</strong>
  </span>;
}

function RatingPair({ then, now }: { then: number; now: number }) {
  const from = scorePosition(then);
  const to = scorePosition(now);
  return <>
    <span className="reflection-track" aria-hidden="true">
      <span className="reflection-connection" style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }} />
      <span className={`reflection-then${then === now ? ' is-equal' : ''}`} style={{ left: `${from}%` }} />
      <span className="reflection-now" style={{ left: `${to}%` }} />
    </span>
    <span className="reflection-pair" aria-hidden="true">{then} → {now}</span>
  </>;
}

function reflectionPrompt(event: ChartEvent, events: ChartEvent[], view: View) {
  if (view !== 'day') {
    const metric = metrics[view];
    const then = event[metric.then];
    const now = event[metric.now];
    const label = view === 'energy' ? 'energy' : 'pleasantness';
    return then === now
      ? `You rated ${label} ${then} both times. What stayed with you about this moment?`
      : `You rated ${label} ${then} at the time and ${now} looking back. What might explain the difference?`;
  }
  // Compare like ratings across events. A high or low score alone isn't a judgment.
  const sameFeeling = events.find(other => other.affectDuring === event.affectDuring
    && other.meaningRating !== event.meaningRating);
  if (sameFeeling) return `You gave this event and “${sameFeeling.title}” the same pleasantness rating but different meaning ratings. What stood out about each?`;
  const sameMeaning = events.find(other => other.meaningRating === event.meaningRating
    && other.affectDuring !== event.affectDuring);
  if (sameMeaning) return `You gave this event and “${sameMeaning.title}” the same meaning rating but different pleasantness ratings. What felt different?`;
  const sameEnergy = events.find(other => other.arousalDuring === event.arousalDuring
    && other.meaningRating !== event.meaningRating);
  if (sameEnergy) return `You gave this event and “${sameEnergy.title}” the same energy rating but different meaning ratings. What stood out about each?`;
  return 'How did this moment compare with the rest of your day? What, if anything, made it meaningful to you?';
}

export function ReflectionCharts({ events, metricKey, showDay, selectedId, onMetric, onShowDay, onSelect, reviewing }: {
  events: ChartEvent[];
  metricKey: Metric;
  showDay: boolean;
  selectedId?: string;
  reviewing: boolean;
  onMetric: (metric: Metric) => void;
  onShowDay: (day: boolean) => void;
  onSelect: (id?: string) => void;
}) {
  const ordered = [...events].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const selected = ordered.find(event => event.id === selectedId);
  const metric = showDay ? null : metrics[metricKey];
  return <div className="reflection-charts">
    <div className="reflection-switch reflection-views" role="group" aria-label="View ratings">
      <button type="button" aria-pressed={!showDay} onClick={() => onShowDay(false)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h14M3 14h14"/><circle cx="7" cy="6" r="2.5"/><circle cx="13" cy="14" r="2.5"/></svg>
        Then and now
      </button>
      <button type="button" aria-pressed={showDay} onClick={() => onShowDay(true)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="2"/><path d="M3 10h14M10 3v14"/></svg>
        Day at a glance
      </button>
    </div>
    <section className="reflection-chart" aria-label={metric ? 'Then and now' : 'Day at a glance'}>
      {metric ? <>
        <h3>How does it feel looking back?</h3>
        <div className="reflection-switch reflection-measures" role="group" aria-label="Feeling to compare">
          {(['pleasantness', 'energy'] as Metric[]).map(key =>
            <button type="button" key={key} aria-pressed={metricKey === key} onClick={() => onMetric(key)}>{metrics[key].name}</button>)}
        </div>
        <div className="reflection-key">
          <span><i className="reflection-then" />During the event</span>
          <span><i className="reflection-now" />Looking back now</span>
        </div>
      </> : <>
        <h3>How did each part of your day feel?</h3>
        <p className="reflection-caption">How you felt during each event and how meaningful it was to you, from 1 to 5.</p>
      </>}
      <div className="reflection-event-list" role="group" aria-label="Choose an event to explore">
        {!metric && <div className="reflection-columns reflection-day-row" aria-hidden="true">
          <span>Event</span><span>Pleasantness</span><span>Energy</span><span>Meaning</span>
        </div>}
        {ordered.map(event => {
          const ratings = metric
            ? `${metric.name} during the event ${event[metric.then]}, looking back ${event[metric.now]}`
            : `Pleasantness ${event.affectDuring}, energy ${event.arousalDuring}, meaning ${event.meaningRating}`;
          return <button type="button" key={event.id} aria-pressed={event === selected}
            aria-label={`${clock.format(new Date(event.start))}, ${event.title}. ${ratings}`}
            className={`reflection-event-row ${metric ? 'reflection-shift-row' : 'reflection-day-row'}`}
            onClick={() => onSelect(event === selected ? undefined : event.id)}>
            <EventName event={event} />
            {metric ? <RatingPair then={event[metric.then]} now={event[metric.now]} /> : <>
              <span className="reflection-cell" data-score={event.affectDuring}>{event.affectDuring}</span>
              <span className="reflection-cell" data-score={event.arousalDuring}>{event.arousalDuring}</span>
              <span className="reflection-cell" data-score={event.meaningRating}>{event.meaningRating}</span>
            </>}
          </button>;
        })}
        {metric && <div className="reflection-shift-row reflection-scale" aria-hidden="true">
          <div><div className="reflection-ticks">{[1, 2, 3, 4, 5].map(n => <span key={n}>{n}</span>)}</div>
            <div className="reflection-extremes"><span>{metric.low}</span><span>{metric.high}</span></div>
          </div>
        </div>}
      </div>
      {!metric && <div className="reflection-ramp" aria-hidden="true">
        Lower rating {[1, 2, 3, 4, 5].map(n => <i key={n} data-score={n} />)} Higher rating
      </div>}
    </section>
    <div className="reflection-observation" aria-live="polite">
      {selected ? <>
        <div className="reflection-selection">
          <strong>{selected.title}</strong>
          <button type="button" onClick={() => onSelect()}>Clear selection</button>
        </div>
        <p>{reflectionPrompt(selected, ordered, showDay ? 'day' : metricKey)}</p>
      </> :
        <p>{reviewing ? 'Select any event to look more closely at your ratings.' : 'Select an event to talk about with Eudia, or continue with your whole day.'}</p>}
    </div>
  </div>;
}
