/** A curated set of lenses. The education copy is fixed; AI only chooses and explains. */
export type Philosopher = {
  id: string;
  name: string;
  summary: string;
  education: string;
  lens: string;
  theme: string;
  signals: readonly string[];
};

export type PhilosopherOption = Pick<Philosopher, 'id' | 'name' | 'summary' | 'education'> & {
  reason: string;
  question?: string;
};

export type PhilosopherRecommendation = Pick<PhilosopherOption, 'id' | 'name' | 'education' | 'reason'> & {
  selectionVersion: 2;
  options: PhilosopherOption[];
};

export const PHILOSOPHERS: readonly Philosopher[] = [
  {
    id: 'aristotle', name: 'Aristotle',
    summary: 'Explore flourishing through habits, character, and practical judgment.',
    education: 'Aristotle described flourishing as something we do across a whole life. He thought virtues such as courage and generosity grow through practice, and that good choices need judgment about the particular situation.\n\nWhich small, repeated action would help you practice the kind of person you hope to become?',
    lens: 'flourishing, practiced virtue, and practical judgment',
    theme: 'habits and the person you hope to become',
    signals: ['habit', 'routine', 'character', 'practice', 'discipline', 'become', 'flourish', 'improve', 'goal'],
  },
  {
    id: 'epictetus', name: 'Epictetus',
    summary: 'Examine what you can choose when outcomes remain uncertain.',
    education: 'Epictetus, a Stoic philosopher, distinguished our judgments and choices from outcomes we cannot fully control. His perspective asks where we can act with care and integrity amid uncertainty.\n\nWhat part of your response is yours to choose in the situation you described?',
    lens: 'what is within one’s control and how to respond',
    theme: 'uncertainty and the choices within your control',
    signals: ['control', 'uncertain', 'stress', 'anxious', 'outcome', 'worry', 'pressure', 'unexpected', 'fear'],
  },
  {
    id: 'confucius', name: 'Confucius',
    summary: 'Look at relationships and everyday conduct as paths to a good life.',
    education: 'Confucius placed learning, relationships, and everyday conduct at the center of a good life. Character is cultivated in ordinary interactions: listening, keeping commitments, and showing respect.\n\nWhat would thoughtful conduct look like in one relationship that matters to you?',
    lens: 'relationships, everyday conduct, and character',
    theme: 'relationships and everyday conduct',
    signals: ['family', 'parent', 'friend', 'relationship', 'community', 'listen', 'respect', 'duty', 'mentor'],
  },
  {
    id: 'simone_de_beauvoir', name: 'Simone de Beauvoir',
    summary: 'Consider freedom, responsibility, and the people affected by your choices.',
    education: 'Simone de Beauvoir explored freedom as something lived in concrete circumstances alongside other people. We do not choose every condition of life, yet our projects still take shape through our choices.\n\nHow might you pursue your direction while recognizing the people affected by it?',
    lens: 'freedom, responsibility, and choices among others',
    theme: 'freedom, responsibility, and competing commitments',
    signals: ['freedom', 'choice', 'responsibility', 'expectation', 'role', 'obligation', 'independent', 'constraint'],
  },
  {
    id: 'bell_hooks', name: 'bell hooks',
    summary: 'Consider care and love as deliberate practices in relationships.',
    education: 'bell hooks wrote about love as a practice involving care, respect, responsibility, and trust. This view asks us to look at what we do in relationships, not only what we feel.\n\nWhat action would show the kind of care you want to give or receive?',
    lens: 'love as a practice of care, respect, responsibility, and trust',
    theme: 'care and the work of sustaining relationships',
    signals: ['love', 'care', 'support', 'trust', 'kind', 'compassion', 'connection', 'partner', 'belong'],
  },
  {
    id: 'john_dewey', name: 'John Dewey',
    summary: 'Learn from concrete problems through reflection and experimentation.',
    education: 'John Dewey treated experience as a starting point for reflective inquiry. When a situation feels unsettled, we can investigate it, try a considered response, and learn from what follows.\n\nWhat small experiment could help you learn more about the problem in front of you?',
    lens: 'reflective inquiry, experience, and learning from consequences',
    theme: 'learning through practical experiments',
    signals: ['learn', 'study', 'school', 'experiment', 'problem', 'reflect', 'try', 'research', 'curious', 'skill'],
  },
  {
    id: 'hannah_arendt', name: 'Hannah Arendt',
    summary: 'Think about beginning something new through action with others.',
    education: 'Hannah Arendt described action as a way people begin something new in a shared world. Because we act among others, their different perspectives matter too.\n\nWhat could you begin, and who would be part of that beginning?',
    lens: 'new beginnings, action, and plurality',
    theme: 'new beginnings and acting with others',
    signals: ['start', 'begin', 'new', 'change', 'initiative', 'organize', 'public', 'lead', 'collaborate'],
  },
  {
    id: 'martha_nussbaum', name: 'Martha Nussbaum',
    summary: 'Ask what real opportunities people have to live and flourish.',
    education: 'Martha Nussbaum asks what people are actually able to do and be. A good life depends on real opportunities and support, not simply on having an ideal in mind.\n\nWhat condition or resource would make your valued direction more possible?',
    lens: 'human capabilities, real opportunities, and flourishing',
    theme: 'the opportunities and support needed to flourish',
    signals: ['opportunity', 'resource', 'access', 'health', 'wellbeing', 'well-being', 'support', 'barrier', 'ability', 'possible'],
  },
  {
    id: 'soren_kierkegaard', name: 'Søren Kierkegaard',
    summary: 'Consider personal commitment when certainty is unavailable.',
    education: 'Søren Kierkegaard, writing within a Christian philosophical context, explored how a person becomes themselves through lived commitments. Reflection matters, yet it cannot remove every uncertainty before a choice.\n\nWhat commitment feels personally important even without a guaranteed outcome?',
    lens: 'personal commitment, becoming a self, and uncertainty',
    theme: 'personal commitment amid uncertainty',
    signals: ['commit', 'meaning', 'purpose', 'faith', 'identity', 'self', 'authentic', 'decide', 'uncertain'],
  },
  {
    id: 'laozi', name: 'Laozi',
    summary: 'Explore simplicity and unforced action in a difficult situation.',
    education: 'The Laozi tradition values simplicity and wuwei: action that works with the situation rather than forcing it. This is not a call to do nothing.\n\nWhere might a simpler or less forceful response help you move forward?',
    lens: 'simplicity, yielding, and unforced action',
    theme: 'simplicity and a less forceful way forward',
    signals: ['balance', 'simple', 'overwhelm', 'rest', 'slow', 'peace', 'flow', 'nature', 'force', 'calm'],
  },
  {
    id: 'john_stuart_mill', name: 'John Stuart Mill',
    summary: 'Examine individuality and freedom from social conformity.',
    education: 'John Stuart Mill defended individuality and the freedom to try different ways of living, while taking the effects of our actions on others seriously. He challenged conformity that leaves little room for personal growth.\n\nWhich choice feels genuinely yours, and how does it affect others?',
    lens: 'individuality, experiments in living, and freedom',
    theme: 'individuality and room to choose your own path',
    signals: ['conform', 'society', 'independent', 'freedom', 'different', 'creative', 'own path', 'expectation', 'tradition'],
  },
  {
    id: 'iris_murdoch', name: 'Iris Murdoch',
    summary: 'Look closely and fairly before deciding how to act.',
    education: 'Iris Murdoch emphasized moral attention: trying to see a person or situation justly and lovingly, beyond our first assumptions. Clearer perception can change what a good response looks like.\n\nWhat might you notice if you looked at this situation with more patient attention?',
    lens: 'just and loving attention before action',
    theme: 'patient attention and seeing others fairly',
    signals: ['attention', 'notice', 'understand', 'misunderstand', 'judge', 'assumption', 'listen', 'perceive', 'empathy'],
  },
];

export function findPhilosopher(raw: unknown): Philosopher | undefined {
  if (typeof raw !== 'string') return undefined;
  const identifier = raw.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '');
  return PHILOSOPHERS.find((item) => item.id === identifier ||
    item.name.toLowerCase().replace(/[^a-z]+/g, '_') === identifier);
}

function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function signalMatch(text: string, signal: string): boolean {
  return new RegExp(`(^|[^a-z])${signal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[^a-z]|$)`, 'i').test(text);
}

export function signalCount(person: Philosopher, text: string): number {
  return person.signals.filter(signal => signalMatch(text, signal)).length;
}

export function rankPhilosophersForContext(context: string, lived?: string): Philosopher[] {
  const normalized = context.toLowerCase();
  // A signal from the lived account counts again even when the aspiration is long.
  return PHILOSOPHERS.map(person => ({
    person,
    score: signalCount(person, normalized) + (lived ? signalCount(person, lived) : 0),
    tie: hash(`${normalized}|${person.id}`),
  })).sort((a, b) => b.score - a.score || a.tie - b.tie).map(item => item.person);
}

function fallbackReason(person: Philosopher, context: string): string {
  const relevant = person.signals.some((signal) => signalMatch(context, signal));
  return relevant
    ? `Your reflections touch on ${person.theme}. ${person.name}'s ideas offer a way to examine that in your own choices.`
    : `${person.name}'s perspective on ${person.lens} offers another way to consider the direction you described.`;
}

/** The model may choose only among the context-ranked shortlist. Invalid or repeated
 * IDs fall back to a stable selection derived from the participant's writing. */
export function buildPhilosopherRecommendation(
  raw: unknown, context: string, shortlist = rankPhilosophersForContext(context).slice(0, 6),
  explain: (person: Philosopher) => string = (person) => fallbackReason(person, context),
): PhilosopherRecommendation {
  const answer = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown> : {};
  const proposed = Array.isArray(answer['options']) ? answer['options'] : [];
  const parsed = proposed.map((item) => {
    const entry = item && typeof item === 'object' && !Array.isArray(item)
      ? item as Record<string, unknown> : {};
    const person = shortlist.find((candidate) => candidate.id === entry['id']);
    return person ? { person, reason: typeof entry['reason'] === 'string'
      ? entry['reason'].trim().replace(/\s+/g, ' ').slice(0, 240).trim() : '' } : undefined;
  });
  const valid = parsed.length === 4 && parsed.every(Boolean) &&
    new Set(parsed.map((entry) => entry?.person.id)).size === 4;
  const selected = valid
    ? parsed as { person: Philosopher; reason: string }[]
    : shortlist.slice(0, 4).map((person) => ({ person, reason: '' }));
  const options = selected.map(({ person, reason }) => ({
    id: person.id, name: person.name, summary: person.summary,
    education: person.education, reason: reason || explain(person),
  }));
  return { ...options[0], selectionVersion: 2, options };
}

export function validPhilosopherOptionIds(raw: unknown, selected: unknown): boolean {
  return Array.isArray(raw) && raw.length === 4 &&
    raw.every((id) => typeof id === 'string' && !!findPhilosopher(id)) &&
    new Set(raw).size === 4 && raw.includes(selected);
}
