export const MAX_CALENDAR_DAYS = 7;
export const MAX_EVENTS_PER_DAY = 15;

/** A finished per-event response remains complete when event details change,
 * but not when the saved day gains or loses an event. */
export function sameEventIdSet(
  before: readonly { id: string }[], after: readonly { id: string }[],
): boolean {
  if (before.length !== after.length) return false;
  const ids = new Set(before.map((event) => event.id));
  return ids.size === before.length && after.every((event) => ids.delete(event.id)) &&
    ids.size === 0;
}

/** A participant's local calendar day, independent of its UTC event timestamps. */
export function isCalendarDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function reflectionUsesDate(
  sessions: Record<string, unknown>,
  dateKey: string,
): boolean {
  return ['reflection_baseline', 'reflection_active'].some((key) => {
    const session = sessions[key];
    if (!session || typeof session !== 'object' || Array.isArray(session)) return false;
    const saved = session as Record<string, unknown>;
    const data = saved['data'];
    return typeof saved['completedAt'] === 'string' &&
      data !== null && typeof data === 'object' && !Array.isArray(data) &&
      (data as Record<string, unknown>)['day'] === dateKey;
  });
}

/** Event IDs already attached to a saved response or an unfinished affect draft.
 * Calendar corrections may change an event's details, but must keep these IDs. */
export function reflectionReferencedEventIds(
  sessions: Record<string, unknown>,
  activeDraft: unknown,
  dateKey: string,
): Set<string> {
  const used = new Set<string>();
  const savedData = (key: string): Record<string, unknown> | undefined => {
    const session = sessions[key];
    if (!session || typeof session !== 'object' || Array.isArray(session)) return undefined;
    const record = session as Record<string, unknown>;
    if (typeof record['completedAt'] !== 'string') return undefined;
    const data = record['data'];
    if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
    const response = data as Record<string, unknown>;
    return response['day'] === dateKey ? response : undefined;
  };
  const baseline = savedData('reflection_baseline');
  if (typeof baseline?.['eventId'] === 'string') used.add(baseline['eventId']);
  if (Array.isArray(baseline?.['eventReflections'])) {
    for (const item of baseline['eventReflections']) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const id = (item as Record<string, unknown>)['eventId'];
        if (typeof id === 'string') used.add(id);
      }
    }
  }
  const active = savedData('reflection_active');
  if (Array.isArray(active?.['events'])) {
    for (const item of active['events']) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const id = (item as Record<string, unknown>)['eventId'];
        if (typeof id === 'string') used.add(id);
      }
    }
  }
  if (Array.isArray(active?.['skippedEventIds'])) {
    for (const id of active['skippedEventIds']) {
      if (typeof id === 'string') used.add(id);
    }
  }
  if (activeDraft && typeof activeDraft === 'object' && !Array.isArray(activeDraft)) {
    const draft = activeDraft as Record<string, unknown>;
    const reflections = draft['eventReflections'];
    if (draft['day'] === dateKey && reflections && typeof reflections === 'object' &&
      !Array.isArray(reflections)) {
      for (const id of Object.keys(reflections)) used.add(id);
    }
  }
  return used;
}
