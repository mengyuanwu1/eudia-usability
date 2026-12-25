// Shared with the web build, which has no server-side Firebase dependencies.
export const challengeDomains = [
  'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
] as const;

export type DiscoveryOpening = { focus: string; barrier: string; skipped: string };

// The participant chooses when to move on. These limits only bound storage
// and model requests for unusually long conversations.
export const MAX_CHALLENGE_EXPLORATION_TURNS = 32;
export const MAX_CHALLENGE_EXPLORATION_ANSWER = 800;
export const MAX_CHALLENGE_QUESTION = 400;
export const MAX_CHALLENGE_USER_TURNS = 10;

export type ChallengeDiscovery = {
  gap: string;
  gapSource: 'confirmed' | 'edited' | 'own';
  domain?: (typeof challengeDomains)[number];
  barrier: string;
  feeling: string;
  barrierQuestion?: string;
  feelingQuestion?: string;
  /** Completed follow-ups after the initial feeling, in chronological order. */
  exploration?: Array<{ question: string; answer: string }>;
};
