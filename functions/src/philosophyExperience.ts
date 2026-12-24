import {
  buildPhilosopherRecommendation, rankPhilosophersForContext,
  type Philosopher, type PhilosopherRecommendation,
} from './studyPhilosopherCatalog';

// Used by the form, the callable functions and the offline study preview.
export const experienceLimits = { aspiration: 360, expectedFeeling: 180, episode: 600, actualFeeling: 180 };
export type PhilosophyExperience = Record<keyof typeof experienceLimits, string>;
export const philosophyStances = {
  keep: 'Keep things as they are',
  revise_expectation: 'Rethink what I expect to feel',
  revise_approach: 'Change how I pursue it',
  revise_aspiration: 'Rethink the goal itself',
  unsure: 'I’m unsure',
};
export type PhilosophyStance = keyof typeof philosophyStances;

export function validExperience(raw: unknown): raw is PhilosophyExperience {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return Object.keys(obj).length === Object.keys(experienceLimits).length &&
    Object.entries(experienceLimits).every(([key, max]) => {
      const value = obj[key];
      return typeof value === 'string' && !!value.trim() && value.length <= max;
    });
}

export const experienceContext = (experience: PhilosophyExperience) =>
  [experience.aspiration, experience.expectedFeeling, experience.episode, experience.actualFeeling].join('\n');

const perspectiveQuestions: Record<string, string> = {
  aristotle: 'What quality might you be practicing, whatever this moment felt like?',
  epictetus: 'How much of the feeling you hoped for depended on something outside your control?',
  confucius: 'What does the way you related to others tell you about this moment?',
  simone_de_beauvoir: 'Whose expectations shaped how you thought this should feel?',
  bell_hooks: 'What might care for yourself or another person look like in this moment?',
  john_dewey: 'What would you want to observe a second time before drawing a conclusion?',
  hannah_arendt: 'How might someone sharing this moment understand what you started?',
  martha_nussbaum: 'What opportunities or limits shaped the way this felt?',
  soren_kierkegaard: 'What would you still choose without knowing how it would feel?',
  laozi: 'How might this have felt if you had let it unfold at its own pace?',
  john_stuart_mill: 'What would you want from this experience if other people had no say?',
  iris_murdoch: 'What comes into view when you set your first interpretation aside?',
};

function excerpt(value: string, max = 65): string {
  const clean = value.trim().replace(/\s+/g, ' ');
  const text = clean.replace(/[.!?。！？…]+$/u, '') || clean;
  if (text.length <= max) return text;
  const clipped = text.slice(0, max - 1);
  const boundary = clipped.lastIndexOf(' ');
  return (boundary > max / 2 ? clipped.slice(0, boundary) : clipped).trimEnd() + '…';
}

// Keep demo, network and model fallbacks on the same participant-specific ranking.
export function matchExperience(experience: PhilosophyExperience, raw?: unknown): PhilosopherRecommendation {
  const context = experienceContext(experience);
  const ranked = rankPhilosophersForContext(context);
  return buildPhilosopherRecommendation(raw, context, ranked, (person) =>
    `Consider your expectation of “${excerpt(experience.expectedFeeling, 55)}” and your experience of “${excerpt(experience.actualFeeling, 65)}” through ${person.theme}.`);
}

export function guidedPhilosophyReply(person: Philosopher, experience: PhilosophyExperience,
  replies: string[], reason: string, stance?: PhilosophyStance): string {
  const { expectedFeeling, actualFeeling, aspiration } = experience;
  switch (replies.length) {
    case 0:
      return `You wrote “${excerpt(expectedFeeling)}” about what you expected and “${excerpt(actualFeeling)}” about how you felt. What did you hope “${excerpt(aspiration)}” would mean for you?`;
    case 1:
      return `You mentioned “${excerpt(replies[0])}”. ${reason.replace(/[?？]+/g, '.')} ${perspectiveQuestions[person.id]}`;
    case 2:
      return `You wrote “${excerpt(replies[1])}”. What, if anything, would you keep or reconsider about your goal, your approach or the feeling you expect? It’s fine to be unsure.`;
    default:
      return `Looking at “${excerpt(aspiration)}” through ${person.lens}, we considered both your expectation of “${excerpt(expectedFeeling, 40)}” and your experience of “${excerpt(actualFeeling, 40)}”. ${stance ? `You chose “${philosophyStances[stance]}”. ` : ''}In your words, “${replies[2].length <= 200 ? replies[2] : excerpt(replies[2], 200)}”`;
  }
}
