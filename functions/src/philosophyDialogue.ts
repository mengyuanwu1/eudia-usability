import {
  matchExperience, philosophyStances, validPerspectiveQuestion,
  type PhilosophyExperience, type PhilosophyStance,
} from './philosophyExperience';
import type { Philosopher } from './studyPhilosopherCatalog';

export const MAX_DIALOGUE_REPLIES = 12;
export const INQUIRY_LIMIT = 360;
export type PhilosophyInquiry = { status: 'confirmed' | 'edited'; text: string } | { status: 'open' | 'aligned' };
export type PhilosophyStage = 'explore' | 'compare' | 'deepen' | 'summary';

export function validInquiry(raw: unknown): raw is PhilosophyInquiry {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !('status' in raw)) return false;
  if (raw.status === 'open' || raw.status === 'aligned') return Object.keys(raw).length === 1;
  return (raw.status === 'confirmed' || raw.status === 'edited') && 'text' in raw &&
    typeof raw.text === 'string' && !!raw.text.trim() && raw.text.length <= INQUIRY_LIMIT && Object.keys(raw).length === 2;
}

// A participant may reconsider several things at once. Two choices stand alone.
export function validStances(raw: unknown): raw is PhilosophyStance[] {
  return Array.isArray(raw) && raw.length <= 3 && raw.every(item =>
    typeof item === 'string' && Object.hasOwn(philosophyStances, item)) &&
    new Set(raw).size === raw.length && (raw.length < 2 || (!raw.includes('keep') && !raw.includes('unsure')));
}

// One stage per assistant turn. The last available reply is reserved for
// the participant's own takeaway. A model can never choose to end the chat.
export function nextStages(stages: readonly PhilosophyStage[], closing: boolean): PhilosophyStage[] {
  const last = stages.at(-1);
  if (stages.length > MAX_DIALOGUE_REPLIES || last === 'summary') return [];
  if (closing) return last === 'deepen' ? ['summary'] : [];
  if (stages.length === MAX_DIALOGUE_REPLIES) return [];
  if (!stages.length) return ['explore'];
  if (last === 'explore') return stages.length === 1 ? ['compare', 'explore'] : ['compare'];
  return ['deepen'];
}

export function matchInquiry(experience: PhilosophyExperience, inquiry: PhilosophyInquiry, raw?: unknown) {
  // Previous four-field examples can also be reopened in the new dialogue.
  const focus = { kind: 'aspiration_experience' as const, aspiration: experience.aspiration, episode: experience.episode };
  return matchExperience(focus, raw, 'text' in inquiry ? inquiry.text : '');
}

function quote(text: string, length = 84): string {
  const clean = text.trim().replace(/\s+/gu, ' ').replace(/[?？]/gu, '…').replace(/[.!。！]+$/u, '');
  const clipped = clean.slice(0, length).replace(/\s+\S*$/u, '');
  return '“' + (clean.length > length ? (clipped || clean.slice(0, length)) + '…' : clean) + '”';
}

export function guidedInquiry(experience: PhilosophyExperience): string {
  if ('expectedFeeling' in experience && experience.expectedFeeling.trim() && experience.actualFeeling.trim()) {
    return `You expected ${quote(experience.expectedFeeling, 74)} and described feeling ${quote(experience.actualFeeling, 74)}. What, if anything, felt different from what you imagined?`;
  }
  return 'When you think about how you hoped this part of life would feel, what, if anything, feels different in your everyday experience?';
}

export function guidedDialogue(person: Philosopher, experience: PhilosophyExperience, replies: string[],
  stages: PhilosophyStage[], closing: boolean, inquiry: PhilosophyInquiry, stances: PhilosophyStance[] = [],
  question?: string): { reply: string; stage: PhilosophyStage; guided: true } {
  const stage = nextStages(stages, closing)[0];
  const last = quote(replies.at(-1) ?? '', closing ? 280 : 95);
  const aim = quote(experience.aspiration);
  let reply: string;
  switch (stage) {
    case 'explore': {
      const opening = 'text' in inquiry ? `Let’s start with ${quote(inquiry.text, 155)}.`
        : inquiry.status === 'aligned' ? 'Your experience matched what you hoped for.'
          : `You’re exploring what ${aim} means in your life.`;
      reply = opening + ' ' + (validPerspectiveQuestion(question) ? question.trim()
        : `Thinking about ${person.theme}, how did this compare with what you imagined?`);
      break;
    }
    case 'compare':
      reply = `One possibility is that ${last} tells you something about the place of ${person.theme} in the life you hope for.\n\nIt might also reflect the circumstances of this particular moment.\n\nWhat do these readings capture or miss?`;
      break;
    case 'deepen': {
      const questions = [
        `In light of ${last}, what would you keep or reconsider about ${aim}?`,
        `What would ${last} mean if you looked at it through ${person.theme}?`,
        `You put it this way, ${last}. When else has that felt true or played out differently?`,
        `How does ${last} fit with the experience you imagined when you pictured ${aim}?`,
        `What would someone who shares your interest in ${person.theme} miss about ${last}?`,
        `Taking ${last} seriously, what seems worth protecting about your original hope?`,
        `What part of ${last} seems specific to that situation?`,
        `Where, if anywhere, does ${last} challenge what you imagined about ${aim}?`,
        `What does ${last} suggest about the way you pursue this hope?`,
        `Looking at ${last} alongside ${aim}, what feels clearer or still unresolved?`,
      ];
      reply = questions[stages.filter(s => s === 'deepen').length];
      break;
    }
    case 'summary':
      reply = `We explored ${aim} alongside ${quote(experience.episode)}. ` +
        (stances.length ? 'You chose ' + stances.map(s => quote(philosophyStances[s])).join(' and ') + '. ' : '') +
        `Your takeaway, in your words, was ${last}.`;
      break;
    default:
      throw new Error('This conversation is complete.');
  }
  return { stage, reply, guided: true };
}
