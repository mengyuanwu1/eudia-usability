import {
  buildPhilosopherRecommendation, rankPhilosophersForContext, signalCount,
  type Philosopher, type PhilosopherRecommendation,
} from './studyPhilosopherCatalog';

// Used by the form, the callable functions and the offline study preview.
export const experienceLimits = { aspiration: 360, expectedFeeling: 180, episode: 600, actualFeeling: 180 };
export type LegacyPhilosophyExperience = Record<keyof typeof experienceLimits, string>;
export const focusLimits = { aspiration: 600, episode: 900 };
export type PhilosophyFocus = { kind: 'aspiration_experience' } & Record<keyof typeof focusLimits, string>;
export type PhilosophyExperience = LegacyPhilosophyExperience | PhilosophyFocus;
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
  const paired = Object.hasOwn(obj, 'kind');
  if (paired && obj.kind !== 'aspiration_experience') return false;
  const fields = paired ? focusLimits : experienceLimits;
  return Object.keys(obj).length === Object.keys(fields).length + Number(paired) &&
    Object.entries(fields).every(([key, max]) => {
      const value = obj[key];
      return Object.hasOwn(obj, key) && typeof value === 'string' && !!value.trim() && value.length <= max;
    });
}

export const experienceContext = (experience: PhilosophyExperience) =>
  'kind' in experience ? [experience.aspiration, experience.episode].join('\n')
    : [experience.aspiration, experience.expectedFeeling, experience.episode, experience.actualFeeling].join('\n');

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

export function validPerspectiveQuestion(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 180 &&
    /^[^?？]+[?？]$/u.test(value.trim()) && value.trim().length > 3;
}

// Prefer the sentence most relevant to this lens over the first few words of
// a long account. Never turn an inferred feeling into participant testimony.
function passage(value: string, max = 52, person?: Philosopher) {
  const text = value.trim();
  const source = person && text.length > max
    ? text.split(/(?<=[.!?。！？])\s+|\n+/u).sort((a, b) => signalCount(person, b) - signalCount(person, a))[0]
    : text;
  return excerpt(source.split(/(?<=[?？])/u)[0], max).replace(/[?？]/gu, '…');
}

function guidedLens(person: Philosopher, focus: PhilosophyFocus) {
  const aim = '“' + passage(focus.aspiration, 60, person) + '”';
  const moment = '“' + passage(focus.episode, 76, person) + '”';
  // Avoid repeating a cut-off quotation in all four cards. Longer accounts
  // stay visible under the selected topic and in the matching explanation.
  const detail = focus.episode.length <= 48 ? moment : 'this experience';
  const lenses: Record<string, { reason: string; question: string; alternative: string }> = {
    aristotle: {
      reason: `Aristotle’s idea of practice connects the person you imagine in ${aim} with the everyday choices in ${moment}.`,
      question: `Looking at ${detail}, what qualities are you already practicing?`,
      alternative: 'A quality you practice along the way might matter as much as reaching the goal.',
    },
    epictetus: {
      reason: `Epictetus invites you to separate what you can choose in ${moment} from the outcomes you picture in ${aim}.`,
      question: `When you think of ${detail}, what was yours to choose?`,
      alternative: 'You might judge your part by the choice you made, even if the outcome was out of your hands.',
    },
    confucius: {
      reason: `Confucius would look for the everyday ways of relating to others that might connect ${moment} with ${aim}.`,
      question: `What might ${detail} reveal about the relationships you want?`,
      alternative: 'A small gesture in an ordinary exchange can express a larger hope for a relationship.',
    },
    simone_de_beauvoir: {
      reason: `Beauvoir asks how much freedom you have to pursue ${aim} given what you describe in ${moment}.`,
      question: `In ${detail}, how much room did you have to choose for yourself?`,
      alternative: 'What freedom means to you might depend in part on how your choices affect other people.',
    },
    bell_hooks: {
      reason: `bell hooks asks how the care you imagine in ${aim} takes shape in ${moment}.`,
      question: `What did giving or receiving care mean to you in ${detail}?`,
      alternative: 'The way you care for yourself might belong in the picture of care you want to offer others.',
    },
    john_dewey: {
      reason: `Dewey treats ${moment} as evidence you can use to examine what you hoped for in ${aim}.`,
      question: `What did ${detail} teach you that you couldn’t have known in advance?`,
      alternative: 'This experience may tell you as much about the circumstances as it does about the goal.',
    },
    hannah_arendt: {
      reason: `Arendt asks how others might shape what begins in ${moment} and where it leads toward ${aim}.`,
      question: `What possibilities, if any, did ${detail} open up for you and others?`,
      alternative: 'What an action starts for other people can be part of its meaning for you.',
    },
    martha_nussbaum: {
      reason: `Nussbaum asks what opportunities in ${moment} make the life you picture in ${aim} possible.`,
      question: `Which conditions shaped what was actually possible for you in ${detail}?`,
      alternative: 'What you had the opportunity to do might matter as much as what you wanted to do.',
    },
    soren_kierkegaard: {
      reason: `Kierkegaard’s focus on commitment helps you consider what you would still choose about ${aim} in light of ${moment}.`,
      question: `Looking back on ${detail}, what still feels worth choosing without a guarantee?`,
      alternative: 'You can be unsure how something will turn out and still feel committed to it.',
    },
    laozi: {
      reason: `Laozi invites you to look for the balance of effort and ease in ${moment} as you consider the direction in ${aim}.`,
      question: `As you recall ${detail}, what came naturally and what took effort?`,
      alternative: 'Working with the pace of the situation might give the same goal a different feel.',
    },
    john_stuart_mill: {
      reason: `Mill’s interest in individuality connects what feels personally yours in ${aim} with what you have tried in ${moment}.`,
      question: `In light of ${detail}, how would you define success on your own terms?`,
      alternative: 'Your own measure of a good life might come into focus when you try a different way of living.',
    },
    iris_murdoch: {
      reason: `Murdoch asks what closer attention to ${moment} might reveal about your hope of ${aim}.`,
      question: `What detail in ${detail} might change the way you see your goal?`,
      alternative: 'A detail that was easy to overlook at first might offer another reading of the experience.',
    },
  };
  return lenses[person.id];
}

// Accept a model ordering only with four usable, different questions and
// explanations. The catalog owns names and educational material in both paths.
function matchFocus(focus: PhilosophyFocus, context: string, raw: unknown): PhilosopherRecommendation {
  const ranked = rankPhilosophersForContext(context, focus.episode);
  const proposed = raw && typeof raw === 'object' && 'options' in raw && Array.isArray(raw.options)
    ? raw.options : [];
  const cards = proposed.map(item => {
    if (!item || typeof item !== 'object' || typeof item.reason !== 'string' ||
        !item.reason.trim() || item.reason.length > 240 || !validPerspectiveQuestion(item.question)) return;
    const person = ranked.find(candidate => candidate.id === item.id);
    if (!person) return;
    return { person, question: item.question.trim(), reason: item.reason.trim() };
  }).filter(card => card !== undefined);
  const distinct = (text: string) => text.toLowerCase().replace(/\s+/g, ' ');
  const valid = proposed.length === 4 && cards.length === 4 &&
    new Set(cards.map(card => card.person.id)).size === 4 &&
    new Set(cards.map(card => distinct(card.question))).size === 4 &&
    new Set(cards.map(card => distinct(card.reason))).size === 4;
  const choices = valid ? cards : ranked.slice(0, 4).map(person =>
    ({ person, ...guidedLens(person, focus) }));
  const options = choices.map(({ person, reason, question }) => ({
    id: person.id, name: person.name, summary: person.summary, education: person.education, reason, question,
  }));
  return { ...options[0], selectionVersion: 2, options };
}

function guidedFocusReply(person: Philosopher, focus: PhilosophyFocus, replies: string[],
  stance?: PhilosophyStance, question?: string): string {
  const lens = guidedLens(person, focus);
  const aim = passage(focus.aspiration, 100, person);
  switch (replies.length) {
    case 0:
      return `You wrote “${aim}”. I’m curious about how that hope compares with what you’ve lived. ${validPerspectiveQuestion(question) ? question.trim() : lens.question}`;
    case 1:
      return `You said “${passage(replies[0], 90)}”. ${lens.alternative} How does that idea fit, if at all, with what you expected and how it actually felt?`;
    case 2:
      return `Taking “${passage(replies[1], 90)}” as our starting point, what would you keep or reconsider about “${aim}”, how you pursue it, or what you expect from it?`;
    default:
      return `We explored what “${passage(focus.episode, 110, person)}” means for your hope of “${aim}”. ${stance ? `You chose “${philosophyStances[stance]}”. ` : ''}You put it this way, “${passage(replies[2], 180)}”.`;
  }
}

// Keep demo, network and model fallbacks on the same participant-specific ranking.
export function matchExperience(experience: PhilosophyExperience, raw?: unknown, inquiry = ''): PhilosopherRecommendation {
  const context = [experienceContext(experience), inquiry].filter(Boolean).join('\n');
  if ('kind' in experience) return matchFocus(experience, context, raw);
  const ranked = rankPhilosophersForContext(context);
  return buildPhilosopherRecommendation(raw, context, ranked, (person) =>
    `Consider your expectation of “${excerpt(experience.expectedFeeling, 55)}” and your experience of “${excerpt(experience.actualFeeling, 65)}” through ${person.theme}.`);
}

export function guidedPhilosophyReply(person: Philosopher, experience: PhilosophyExperience,
  replies: string[], reason: string, stance?: PhilosophyStance, question?: string): string {
  if ('kind' in experience) return guidedFocusReply(person, experience, replies, stance, question);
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
