import { HttpsError } from 'firebase-functions/v2/https';

export type ReflectionChatMessage = { role: 'assistant' | 'user'; content: string };

export type ReflectionChatEvent = {
  eventId: string;
  eventTitle: string;
  affectDuring: number;
  arousalDuring: number;
  alignment: number;
  affectNow: number;
  arousalNow: number;
  meaningNote?: string;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function rating(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5;
}

/** The assistant opens, followed by at most three participant/assistant pairs.
 * A transcript may end with a user message while the next reply is pending. */
export function parseReflectionChatMessages(value: unknown): ReflectionChatMessage[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 7) {
    throw new HttpsError('invalid-argument', 'Reflection conversation is too long.');
  }
  return value.map((entry, index) => {
    const message = record(entry);
    const role = index % 2 === 0 ? 'assistant' : 'user';
    const content = message['content'];
    if (message['role'] !== role || typeof content !== 'string' ||
      !content.trim() || content.length > (role === 'user' ? 1000 : 1200)) {
      throw new HttpsError('invalid-argument', 'Reflection conversation is invalid.');
    }
    return { role, content: content.trim() };
  });
}

export function completedReflectionChat(messages: readonly ReflectionChatMessage[]): boolean {
  return messages.length >= 3 && messages.length <= 7 && messages.length % 2 === 1;
}

export function reflectionChatPrefix(
  prefix: readonly ReflectionChatMessage[], full: readonly ReflectionChatMessage[],
): boolean {
  return prefix.length <= full.length && prefix.every((message, index) =>
    message.role === full[index].role && message.content === full[index].content);
}

/** Use saved calendar titles rather than client-provided names. Only fully rated
 * events are sent to the model, so partial optional ratings stay out of context. */
export function reflectionChatEvents(
  rawRatings: unknown, rawCalendarEvents: unknown,
): ReflectionChatEvent[] {
  const ratings = record(rawRatings);
  if (!Array.isArray(rawCalendarEvents)) return [];
  return rawCalendarEvents.flatMap((entry) => {
    const event = record(entry);
    const eventId = event['id'];
    const eventTitle = event['title'];
    if (typeof eventId !== 'string' || typeof eventTitle !== 'string') return [];
    const item = record(ratings[eventId]);
    const { affectDuring, arousalDuring, alignment, affectNow, arousalNow } = item;
    if (![affectDuring, arousalDuring, alignment, affectNow, arousalNow].every(rating)) return [];
    const note = item['meaningNote'];
    return [{ eventId, eventTitle: eventTitle.slice(0, 200),
      affectDuring: affectDuring as number,
      arousalDuring: arousalDuring as number,
      alignment: alignment as number,
      affectNow: affectNow as number,
      arousalNow: arousalNow as number,
      ...(typeof note === 'string' && note.trim()
        ? { meaningNote: note.trim().slice(0, 1000) } : {}),
    }];
  }).slice(0, 15);
}

export function reflectionChatPromptEvents(events: readonly ReflectionChatEvent[]) {
  return events.map((event) => ({
    event: event.eventTitle,
    valenceDuring: event.affectDuring,
    valenceNow: event.affectNow,
    valenceChange: event.affectNow - event.affectDuring,
    arousalDuring: event.arousalDuring,
    arousalNow: event.arousalNow,
    arousalChange: event.arousalNow - event.arousalDuring,
    valueAlignment: event.alignment,
    ...(event.meaningNote ? { participantMeaning: event.meaningNote } : {}),
  }));
}
