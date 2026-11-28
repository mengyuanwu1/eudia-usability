export interface RateCounter {
  windowStart: number;
  count: number;
}

/** Return the next counter, or null when this window has reached its cap. */
export function nextRateCounter(
  data: unknown,
  now: number,
  limit: number,
  windowMs: number,
): RateCounter | null {
  const record = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  const start = Number(record['windowStart']);
  const count = Number(record['count']);
  const expired = !Number.isFinite(start) || now < start || now - start >= windowMs ||
    !Number.isInteger(count) || count < 0;
  const current = expired ? { windowStart: now, count: 0 } : { windowStart: start, count };
  return current.count >= limit ? null : { ...current, count: current.count + 1 };
}
