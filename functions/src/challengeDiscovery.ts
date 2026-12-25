// Shared with the web build, which has no server-side Firebase dependencies.
export const challengeDomains = [
  'Work & Learning', 'Leisure & Enjoyment', 'Relationships', 'Growth & Well-being',
] as const;

export type DiscoveryOpening = { focus: string; barrier: string; skipped: string };

export type ChallengeDiscovery = {
  gap: string;
  gapSource: 'confirmed' | 'edited' | 'own';
  domain?: (typeof challengeDomains)[number];
  barrier: string;
  feeling: string;
};
