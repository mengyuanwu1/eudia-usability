import { HttpsError } from 'firebase-functions/v2/https';

export type PhilosophyMessage = { role: 'user' | 'assistant'; content: string };

export const MIN_PHILOSOPHY_TURNS = 3;
export const MAX_PHILOSOPHY_TURNS = 12;

/** The model opens the conversation, followed by alternating participant and Eudia turns. */
export function parsePhilosophyMessages(raw: unknown): PhilosophyMessage[] {
  if (!Array.isArray(raw) || raw.length > MAX_PHILOSOPHY_TURNS * 2 + 1) {
    throw new HttpsError('invalid-argument', 'Conversation is invalid or too long.');
  }
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new HttpsError('invalid-argument', `Message ${index + 1} is invalid.`);
    }
    const value = entry as Record<string, unknown>;
    const expectedRole = index % 2 === 0 ? 'assistant' : 'user';
    if (value['role'] !== expectedRole) {
      throw new HttpsError('invalid-argument', 'Conversation turns must alternate.');
    }
    const content = value['content'];
    if (typeof content !== 'string' || !content.trim() || content.length > 2000) {
      throw new HttpsError('invalid-argument', `Message ${index + 1} is invalid.`);
    }
    return { role: expectedRole, content: content.trim() };
  });
}

export function validatePhilosophyTurnRequest(messages: readonly PhilosophyMessage[]): void {
  if (messages.length > 0 && messages.at(-1)?.role !== 'user') {
    throw new HttpsError('invalid-argument', 'Write a reply before asking Eudia to continue.');
  }
  if (messages.length >= MAX_PHILOSOPHY_TURNS * 2 + 1) {
    throw new HttpsError('failed-precondition', 'This conversation is complete.');
  }
}

export function validateCompletedPhilosophySession(raw: unknown): void {
  const messages = parsePhilosophyMessages(raw);
  if (messages.length < MIN_PHILOSOPHY_TURNS * 2 + 1 ||
    messages.at(-1)?.role !== 'assistant') {
    throw new HttpsError('invalid-argument',
      `Exchange at least ${MIN_PHILOSOPHY_TURNS} messages in the conversation before finishing.`);
  }
}
