import { HttpsError } from 'firebase-functions/v2/https';

export function plainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function cleanText(value: unknown, max: number, name: string): string {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${name} must be text.`);
  }
  const text = value.trim();
  if (text.length > max) {
    throw new HttpsError('invalid-argument', `${name} is too long.`);
  }
  return text;
}

type ModelAction = { id: string; text: string };
type UserAction = ModelAction & { rank: number };
export type QuadrantActions = { modelPredict?: ModelAction[]; userInput?: UserAction[] };

// Shared by legacy onboarding data and the editable action ranking in Challenge V2.
const ACTION_IDS = ['action-1', 'action-2', 'action-3', 'action-4', 'action-5'];

function actionItems(value: unknown, user: boolean): ModelAction[] | UserAction[] {
  if (!Array.isArray(value) || value.length !== ACTION_IDS.length) {
    throw new HttpsError('invalid-argument', 'Provide exactly five aligned actions.');
  }
  const seen = new Set<string>();
  const ranks = new Set<number>();
  const items = value.map((item) => {
    if (!plainRecord(item)) {
      throw new HttpsError('invalid-argument', 'Each aligned action must be an object.');
    }
    const id = item['id'];
    if (typeof id !== 'string' || !ACTION_IDS.includes(id) || seen.has(id)) {
      throw new HttpsError('invalid-argument', 'Aligned actions need unique action IDs.');
    }
    seen.add(id);
    const text = cleanText(item['text'], 500, `${id} text`);
    if (!text) throw new HttpsError('invalid-argument', 'Write an action for each item.');
    if (!user) return { id, text };
    const rank = item['rank'];
    if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 1 || rank > 5 ||
      ranks.has(rank)) {
      throw new HttpsError('invalid-argument', 'Rank each action from 1 to 5.');
    }
    ranks.add(rank);
    return { id, text, rank };
  });
  return user ? (items as UserAction[]).sort((left, right) => left.rank - right.rank) : items;
}

export function parseQuadrantActions(value: unknown, requireUser = false): QuadrantActions {
  if (!plainRecord(value)) {
    throw new HttpsError('invalid-argument', 'Aligned actions must be an object.');
  }
  const modelPredict = value['modelPredict'] === undefined ? undefined
    : Array.isArray(value['modelPredict']) && value['modelPredict'].length === 0
      ? [] : actionItems(value['modelPredict'], false) as ModelAction[];
  const userInput = value['userInput'] === undefined ? undefined
    : Array.isArray(value['userInput']) && value['userInput'].length === 0 && !requireUser
      ? [] : actionItems(value['userInput'], true) as UserAction[];
  if (requireUser && (!userInput || userInput.length !== ACTION_IDS.length)) {
    throw new HttpsError('invalid-argument', 'Rank five aligned actions before continuing.');
  }
  return {
    ...(modelPredict !== undefined ? { modelPredict } : {}),
    ...(userInput !== undefined ? { userInput } : {}),
  };
}
