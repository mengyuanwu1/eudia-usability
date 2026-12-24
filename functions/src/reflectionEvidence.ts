// Pure logic shared by the ratings chart, preview and Firebase function.
// Scores stay on their own scales. A comparison is a prompt, not a finding.
export type ReflectionFocus = { eventId?: string; view: 'day' | 'pleasantness' | 'energy' };
export type ReflectionComparison = ReflectionFocus & {
  eventId: string;
  selected: boolean;
  otherEventId?: string;
  metric: 'pleasantness' | 'energy';
};
export type ReflectionTakeaway = { status: 'confirmed'; text: string } | { status: 'dismissed' };
export const TAKEAWAY_LIMIT = 300;

type EventRatings = {
  eventId: string;
  eventTitle: string;
  affectDuring?: number;
  affectNow?: number;
  arousalDuring?: number;
  arousalNow?: number;
  meaningRating?: number;
};
type Rated = Required<EventRatings>;
// A shared activity word is a cue to ask about context. It cannot establish
// that the participant experienced two activities as the same.
const commonWords = new Set(['after', 'before', 'during', 'from', 'into', 'other', 'that', 'this',
  'through', 'today', 'with', 'without', 'morning', 'afternoon', 'evening', 'night']);
const activityWords = (title: string) =>
  (title.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter(word => !commonWords.has(word));
const contrastingRatings = (event: Rated) =>
  (event.meaningRating >= 4 && event.affectDuring <= 2) ||
  (event.meaningRating <= 2 && event.affectDuring >= 4);
const rated = (event: EventRatings): event is Rated =>
  [event.affectDuring, event.affectNow, event.arousalDuring, event.arousalNow, event.meaningRating]
    .every(value => value !== undefined && Number.isInteger(value) && value >= 1 && value <= 5);

export function reflectionEvidence(source: EventRatings[], rawFocus?: unknown) {
  // Stable tie-breaking across calendar order, the sorted chart and restored drafts.
  const events = source.filter(rated).sort((a, b) => a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0);
  const focus = rawFocus as Partial<ReflectionFocus> | undefined;
  const selected = focus && (focus.view === 'energy' || focus.view === 'pleasantness' || focus.view === 'day')
    ? events.find(e => e.eventId === focus.eventId) : undefined;
  if (events.length && focus && (focus.view === 'energy' || focus.view === 'pleasantness') &&
    (selected || focus.eventId === undefined)) {
    const energy = focus.view === 'energy';
    const duringKey = energy ? 'arousalDuring' : 'affectDuring';
    const nowKey = energy ? 'arousalNow' : 'affectNow';
    const distance = (item: Rated) => Math.abs(item[nowKey] - item[duringKey]);
    const event = selected ?? events.reduce((a, b) => distance(a) >= distance(b) ? a : b);
    const then = event[duringKey];
    const now = event[nowKey];
    const comparison: ReflectionComparison = { eventId: event.eventId, view: focus.view,
      metric: focus.view, selected: !!selected };
    return { comparison, observation: `For “${event.eventTitle}”, you rated ${focus.view} ${then}/5 at the time and ${now}/5 looking back.`,
      question: then === now ? 'What, if anything, has stayed with you about that activity?'
        : 'What might feel different about doing this activity and remembering it?' };
  }

  const words = new Map(events.map(event => [event, activityWords(event.eventTitle)]));
  let best: { first: Rated; second: Rated; metric: ReflectionComparison['metric']; score: number;
    related: boolean } | undefined;
  for (const first of selected ? [selected] : events) {
    for (const second of events) {
      if (first.eventId === second.eventId) continue;
      const related = first.eventTitle.trim().toLowerCase() === second.eventTitle.trim().toLowerCase() ||
        words.get(first)!.some(word => words.get(second)!.includes(word));
      for (const metric of ['pleasantness', 'energy'] as const) {
        const key = metric === 'energy' ? 'arousalDuring' : 'affectDuring';
        const feeling = Math.abs(first[key] - second[key]);
        const meaning = Math.abs(first.meaningRating - second.meaningRating);
        // Prefer a clear comparison. Give extra weight to repeated activities
        // and cases where pleasantness and meaning point in different directions.
        // These heuristics only choose a conversation starter, never an outcome.
        const contrast = metric === 'pleasantness' && (contrastingRatings(first) || contrastingRatings(second));
        const score = (feeling === 0 || meaning === 0 ? 5 : 0) + Math.max(feeling, meaning)
          + (contrast ? 5 : 0) + (related && feeling >= 2 ? 5 : 0);
        if ((feeling || meaning) && (!best || score > best.score)) best = { first, second, metric, score, related };
      }
    }
  }
  const first = selected ?? best?.first ?? events[0];
  const second = best?.second ?? events.find(e => e !== first);
  if (!first || !second) return undefined;
  const metric = best?.metric ?? 'pleasantness';
  const key = metric === 'energy' ? 'arousalDuring' : 'affectDuring';
  const comparison: ReflectionComparison = { eventId: first.eventId, otherEventId: second.eventId,
    view: 'day', selected: !!selected, metric };
  const names = `“${first.eventTitle}” and “${second.eventTitle}”`;
  const observation = first.meaningRating === second.meaningRating
    ? `You rated ${names} ${first.meaningRating}/5 for meaning. Your ${metric} ratings at the time were ${first[key]}/5 and ${second[key]}/5.`
    : first[key] === second[key]
      ? `You rated ${names} ${first[key]}/5 for ${metric} at the time. Your meaning ratings were ${first.meaningRating}/5 and ${second.meaningRating}/5.`
      : `For “${first.eventTitle}”, you rated ${metric} ${first[key]}/5 and meaning ${first.meaningRating}/5. For “${second.eventTitle}”, you rated them ${second[key]}/5 and ${second.meaningRating}/5.`;
  const question = !best ? 'Did these moments feel alike, or did the ratings miss something?'
    : best.related && first[key] !== second[key]
      ? 'What, if anything, about the circumstances might help explain how these two moments felt?'
      : metric === 'pleasantness' && (contrastingRatings(first) || contrastingRatings(second))
        ? 'How do you make sense of how enjoyable each moment was and how much it mattered to you?'
        : first.meaningRating === second.meaningRating
          ? 'What, if anything, mattered to you in each of these moments?'
          : 'What, if anything, do you notice about how these activities felt and what they meant to you?';
  return { comparison, observation, question };
}
