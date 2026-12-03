import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const PROJECT_ID = 'eudia-usability-study-2026';
const UID = 'study-admin-eudia-test';
const EMAIL = 'eudia-test@users.eudia.invalid';
const DAY = '2026-12-02';
const SESSION_ORDER = [
  'reflection_baseline', 'reflection_active', 'philosophy_baseline',
  'philosophy_active', 'challenge_baseline', 'challenge_active',
];

const bestDomains = {
  'Work & Learning': 'I own a welcoming neighborhood bookshop and host small writing workshops.',
  'Leisure & Enjoyment': 'I make time to read fiction, sketch, and take unhurried weekend walks.',
  Relationships: 'I have dependable friendships and share creative time with my local community.',
  'Growth & Well-being': 'I sleep consistently, move regularly, and keep learning without rushing.',
};
const currentDomains = {
  'Work & Learning': 'I work in inventory operations and have not tried hosting a writing workshop.',
  'Leisure & Enjoyment': 'I read after work when I can, but sketching and longer walks are sporadic.',
  Relationships: 'I keep in touch with friends but rarely arrange time together in person.',
  'Growth & Well-being': 'My sleep is fairly regular, though I often skip movement on busy days.',
};
const gaps = {
  'Work & Learning': 'I have not tested whether I enjoy leading a small writing workshop.',
  'Leisure & Enjoyment': 'Reading fits my week better than sketching or outdoor time does.',
  Relationships: 'I want more shared creative time, but rarely make a concrete plan.',
  'Growth & Well-being': 'Movement still depends on whether work leaves enough time.',
};
const predictedRatings = {
  'Work & Learning': 2, 'Leisure & Enjoyment': 3,
  Relationships: 3, 'Growth & Well-being': 3,
};
const participantRatings = {
  'Work & Learning': 2, 'Leisure & Enjoyment': 3,
  Relationships: 4, 'Growth & Well-being': 3,
};
const actions = [
  'Outline a twenty-minute writing workshop for a few neighbors.',
  'Find one local space that could host a small reading gathering.',
  'Reserve half an hour this week for sketching or creative reading.',
  'Invite a friend to talk about a book over coffee.',
  'Add a short walk to one workday calendar slot.',
];

function event(id, title, start, end) {
  return {
    id, title,
    start: new Date(`${start}-05:00`).toISOString(),
    end: new Date(`${end}-05:00`).toISOString(),
    dateKey: DAY,
  };
}

/** Contains no reference-user text or identifiers. Only record and event IDs vary. */
export function buildSyntheticFixture({ now = new Date(), eventId = () =>
  `synthetic-${randomBytes(8).toString('hex')}` } = {}) {
  const alignment = Object.fromEntries(Object.keys(bestDomains).map((domain) => [domain, {
    gapRating: {
      modelPredict: predictedRatings[domain],
      userInput: participantRatings[domain],
    },
    gapExisting: {
      modelPredict: gaps[domain],
      userInput: domain === 'Relationships'
        ? 'I would like to see friends in person more often and create together.'
        : gaps[domain],
    },
  }]));
  const modelPredict = actions.map((text, index) => ({ id: `action-${index + 1}`, text }));
  const userInput = [
    { id: 'action-1', text: 'Sketch a twenty-minute writing workshop I could try.', rank: 1 },
    { id: 'action-4', text: actions[3], rank: 2 },
    { id: 'action-2', text: actions[1], rank: 3 },
    { id: 'action-3', text: actions[2], rank: 4 },
    { id: 'action-5', text: actions[4], rank: 5 },
  ];
  const events = [
    event(`system-wake:${DAY}`, 'Wake up', `${DAY}T07:15:00`, `${DAY}T07:30:00`),
    event(eventId(), 'Breakfast and coffee', `${DAY}T07:45:00`, `${DAY}T08:15:00`),
    event(eventId(), 'Inventory shift', `${DAY}T09:00:00`, `${DAY}T12:00:00`),
    event(eventId(), 'Lunch and reading', `${DAY}T12:15:00`, `${DAY}T13:00:00`),
    event(eventId(), 'Inventory planning', `${DAY}T13:30:00`, `${DAY}T16:30:00`),
    event(eventId(), 'Walk in the park', `${DAY}T17:30:00`, `${DAY}T18:15:00`),
    event(eventId(), 'Writing practice', `${DAY}T19:30:00`, `${DAY}T20:15:00`),
    event(eventId(), 'Call with a friend', `${DAY}T20:30:00`, `${DAY}T21:00:00`),
    event(`system-sleep:${DAY}`, 'Sleep', `${DAY}T23:15:00`, '2026-12-03T00:15:00'),
  ];
  const onboarding = {
    bestPossibleSelf: {
      writeup: 'Synthetic Eudia test profile: I own a neighborhood bookshop where people gather to read and write. I host small writing workshops, have time to sketch and walk outdoors, maintain close friendships, and support my wellbeing with steady sleep and movement.',
      domains: bestDomains,
    },
    currentSelf: {
      writeup: 'Synthetic Eudia test profile: I work in inventory operations and enjoy reading, but have not tried leading a workshop. I see friends occasionally, sketch less often than I want, and tend to skip walks when work is busy.',
      domains: currentDomains,
    },
    quadrantGap: {
      alignment,
      importanceOrder: [
        'Work & Learning', 'Relationships', 'Growth & Well-being', 'Leisure & Enjoyment',
      ],
      actions: { modelPredict, userInput },
    },
    calendarByDate: {
      [DAY]: { events, savedAt: now.toISOString(), wakeTime: '07:15', bedTime: '23:15' },
    },
  };
  return {
    schemaVersion: 5,
    analysisSchemaVersion: 6,
    analysisRunId: randomBytes(16).toString('hex'),
    protocol: {
      id: 'web-pilot-v1', version: 1, assignmentStrategy: 'fixed_admin',
      exerciseOrder: ['reflection', 'philosophy', 'challenge'],
      conditionOrder: ['baseline', 'active'], sessionOrder: [...SESSION_ORDER],
    },
    participant: { source: 'preview' },
    startedAt: now, onboardingSavedAt: now,
    onboarding, sessions: {}, sessionAnalysis: {},
    surveys: { postIntervention: {} }, updatedAt: now,
  };
}

function parseArgs(args) {
  if (args.length < 2 || args[0] !== '--project' || args[1] !== PROJECT_ID ||
    (args.length !== 2 && !(args.length === 3 && args[2] === '--preflight'))) {
    throw new Error(`Usage: node scripts/seed-eudia-test-firestore.mjs --project ${PROJECT_ID} [--preflight]`);
  }
  return { preflightOnly: args[2] === '--preflight' };
}

async function main() {
  const { preflightOnly } = parseArgs(process.argv.slice(2));
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const { getFirestore } = require('firebase-admin/firestore');
  const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
  const account = await getAuth(app).getUser(UID);
  if (account.email !== EMAIL || account.disabled ||
    account.customClaims?.studyAdmin !== true ||
    account.customClaims?.studyAdminUsername !== 'eudia-test') {
    throw new Error('The reserved Auth account is not configured as eudia-test.');
  }
  const ref = getFirestore(app).collection('users').doc(UID);
  const existing = await ref.get();
  if (existing.exists) {
    process.stdout.write('eudia-test Firestore record already exists; no changes made.\n');
    return;
  }
  if (preflightOnly) {
    process.stdout.write('eudia-test Auth account verified; Firestore record is absent; no changes made.\n');
    return;
  }
  try {
    await ref.create(buildSyntheticFixture());
  } catch (error) {
    if (error?.code === 6 || error?.code === 'already-exists') {
      process.stdout.write('eudia-test Firestore record was created concurrently; no changes made.\n');
      return;
    }
    throw error;
  }
  process.stdout.write('Created the synthetic eudia-test Firestore onboarding record.\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Synthetic Firestore seed failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    process.exitCode = 1;
  });
}
