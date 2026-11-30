export const MAX_CALENDAR_DAYS = 7;
export const MAX_EVENTS_PER_DAY = 15;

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
