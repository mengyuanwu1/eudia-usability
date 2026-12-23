import { HttpsError } from 'firebase-functions/v2/https';
import { parseQuadrantActions, type QuadrantActions } from './studyInputs';

export type ChallengeOutcome = 'done' | 'partly' | 'not_today';
export type ChallengeChatStatus = 'completed' | 'unavailable';
export type ChallengeMessage = { role: 'user' | 'assistant'; content: string };
export type ChallengeProposal = {
  title: string;
  action: string;
  why: string;
  durationMinutes: 5;
};
export type ChallengeContext = {
  proposal: ChallengeProposal;
  action: string;
  outcome: ChallengeOutcome;
  note: string;
  startedAt: string;
  returnedAt: string;
};
export type ChallengeDraft = {
  phase: 'proposal' | 'chat';
  proposal: ChallengeProposal;
  actions?: QuadrantActions;
  action?: string;
  outcome?: ChallengeOutcome;
  note?: string;
  startedAt?: string;
  returnedAt?: string;
  messages?: ChallengeMessage[];
  chatUnavailableAt?: string;
  updatedAt: string;
};
type ChallengeResult = ChallengeContext & {
  actions?: QuadrantActions;
  messages: ChallengeMessage[];
  chatStatus: ChallengeChatStatus;
};

export const MAX_CHALLENGE_USER_TURNS = 6;
const MAX_MESSAGES = MAX_CHALLENGE_USER_TURNS * 2 + 1;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function text(value: unknown, name: string, maximum: number, required = true): string {
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) {
    throw new HttpsError('invalid-argument', `${name} is invalid.`);
  }
  return value.trim();
}

function timestamp(value: unknown, name: string): string {
  const result = text(value, name, 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(result) ||
    !Number.isFinite(Date.parse(result))) {
    throw new HttpsError('invalid-argument', `${name} is invalid.`);
  }
  return result;
}

export function parseChallengeProposal(value: unknown): ChallengeProposal {
  const raw = record(value);
  if (raw['durationMinutes'] !== 5) {
    throw new HttpsError('invalid-argument', 'Challenge duration is invalid.');
  }
  return {
    title: text(raw['title'], 'Challenge title', 100),
    action: text(raw['action'], 'Challenge action', 500),
    why: text(raw['why'], 'Challenge reason', 350),
    durationMinutes: 5,
  };
}

export function parseChallengeContext(value: unknown): ChallengeContext {
  const raw = record(value);
  const outcome = raw['outcome'];
  if (outcome !== 'done' && outcome !== 'partly' && outcome !== 'not_today') {
    throw new HttpsError('invalid-argument', 'Choose how the challenge went.');
  }
  const startedAt = timestamp(raw['startedAt'], 'Challenge start time');
  const returnedAt = timestamp(raw['returnedAt'], 'Challenge return time');
  if (Date.parse(returnedAt) < Date.parse(startedAt)) {
    throw new HttpsError('invalid-argument', 'Challenge return time is invalid.');
  }
  return {
    proposal: parseChallengeProposal(raw['proposal']),
    action: text(raw['action'], 'Challenge action', 500),
    outcome,
    note: raw['note'] === undefined ? '' : text(raw['note'], 'Challenge note', 2000, false),
    startedAt,
    returnedAt,
  };
}

/** Assistant opens, followed by alternating participant and Eudia messages. */
export function parseChallengeMessages(value: unknown): ChallengeMessage[] {
  if (!Array.isArray(value) || value.length > MAX_MESSAGES) {
    throw new HttpsError('invalid-argument', 'Challenge conversation is invalid.');
  }
  return value.map((entry, index) => {
    const message = record(entry);
    const role: ChallengeMessage['role'] = index % 2 === 0 ? 'assistant' : 'user';
    if (message['role'] !== role) {
      throw new HttpsError('invalid-argument', 'Challenge conversation order is invalid.');
    }
    return { role, content: text(message['content'], 'Challenge message', role === 'user' ? 1000 : 1200) };
  });
}

export function sameChallengeContext(left: ChallengeContext, right: ChallengeContext): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Retain the chosen priorities when the proposal becomes a chat and with each later reply. */
export function challengeChatDraft(
  draft: ChallengeDraft, context: ChallengeContext, messages: ChallengeMessage[],
): ChallengeDraft {
  return { phase: 'chat', ...context, ...(draft.actions ? { actions: draft.actions } : {}),
    messages, updatedAt: new Date().toISOString() };
}

export function parseStoredChallengeDraft(value: unknown): ChallengeDraft | undefined {
  try {
    const raw = record(value);
    const proposal = parseChallengeProposal(raw['proposal']);
    const actions = raw['actions'] === undefined ? undefined : parseQuadrantActions(raw['actions'], true);
    const updatedAt = timestamp(raw['updatedAt'], 'Challenge update time');
    if (raw['phase'] === 'proposal') {
      return { phase: 'proposal', proposal, ...(actions ? { actions } : {}), updatedAt };
    }
    if (raw['phase'] !== 'chat') return undefined;
    const context = parseChallengeContext(raw);
    const messages = parseChallengeMessages(raw['messages']);
    return { phase: 'chat', ...context, ...(actions ? { actions } : {}), messages,
      ...(raw['chatUnavailableAt'] ? { chatUnavailableAt: timestamp(raw['chatUnavailableAt'],
        'Challenge service failure time') } : {}), updatedAt };
  } catch {
    return undefined;
  }
}

export function validateChallengeFinalResponse(
  value: unknown, draft: ChallengeDraft | undefined,
): ChallengeResult {
  const final = parseChallengeFinalResponse(value);
  const { messages, chatStatus } = final;
  const context = parseChallengeContext(final);
  if (!draft || JSON.stringify(draft.proposal) !== JSON.stringify(context.proposal)) {
    throw new HttpsError('failed-precondition', 'Generate this challenge again before finishing.');
  }
  if (final.actions && JSON.stringify(final.actions) !== JSON.stringify(draft.actions)) {
    throw new HttpsError('failed-precondition', 'Your action ranking changed. Reopen the challenge before finishing.');
  }
  if (draft.phase === 'chat') {
    const savedContext = parseChallengeContext(draft);
    if (!sameChallengeContext(savedContext, context) ||
      JSON.stringify(draft.messages ?? []) !== JSON.stringify(messages)) {
      throw new HttpsError('failed-precondition', 'This challenge changed. Reopen it before finishing.');
    }
  } else if (messages.length) {
    throw new HttpsError('failed-precondition', 'Start the Eudia conversation before finishing.');
  }
  if (chatStatus === 'completed' &&
    (draft.phase !== 'chat' || messages.length < 3 || messages.at(-1)?.role !== 'assistant')) {
    throw new HttpsError('failed-precondition', 'Finish the Eudia reply before continuing.');
  }
  if (chatStatus === 'unavailable' && !draft.chatUnavailableAt) {
    throw new HttpsError('failed-precondition', 'Retry Eudia before finishing without chat.');
  }
  // The ranking saved with the proposal is authoritative even when an older client omits it.
  return draft.actions ? { ...final, actions: draft.actions } : final;
}

/** Parse a previously validated final payload for an idempotent save retry. */
export function parseChallengeFinalResponse(
  value: unknown,
): ChallengeResult {
  const raw = record(value);
  const context = parseChallengeContext(raw);
  const messages = parseChallengeMessages(raw['messages']);
  const chatStatus = raw['chatStatus'];
  if (chatStatus !== 'completed' && chatStatus !== 'unavailable') {
    throw new HttpsError('invalid-argument', 'Challenge conversation status is invalid.');
  }
  return { ...context, messages, chatStatus,
    ...(raw['actions'] !== undefined ? { actions: parseQuadrantActions(raw['actions'], true) } : {}),
  };
}

/** Normalize Firestore's map key order and allow retries from clients that omit the ranking. */
export function isChallengeSaveRetry(saved: unknown, incoming: unknown): boolean {
  const next = parseChallengeFinalResponse(incoming);
  let previous: ChallengeResult;
  try {
    previous = parseChallengeFinalResponse(saved);
  } catch {
    // A skipped admin run or a legacy response can still be replaced by a new challenge.
    return false;
  }
  if (!next.actions && previous.actions) next.actions = previous.actions;
  return JSON.stringify(previous) === JSON.stringify(next);
}
