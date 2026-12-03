import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { preflightAdminAccounts } from './seed-admin-accounts.mjs';

const PROJECT_ID = 'eudia-usability-study-2026';
const TEST_USERNAME = 'eudio-test';

/** Create only the dedicated test Auth record. The password is random and never printed;
 * the study UI signs in through the username-only custom-token callable. */
export async function seedEudioTestAuth(auth, makePassword = () => randomBytes(48).toString('base64url')) {
  const slots = await preflightAdminAccounts(auth);
  const slot = slots.find((item) => item.username === TEST_USERNAME);
  if (!slot) throw new Error('The test account is missing from the admin allowlist.');
  if (slot.exists) return { created: false, uid: slot.uid };

  const password = makePassword();
  if (typeof password !== 'string' || password.length < 32 || password.length > 128) {
    throw new Error('Random password generator returned an invalid value.');
  }
  await auth.createUser({
    uid: slot.uid,
    email: slot.email,
    password,
    displayName: slot.username,
    emailVerified: false,
  });
  await auth.setCustomUserClaims(slot.uid, {
    studyAdmin: true,
    studyAdminUsername: slot.username,
  });
  await preflightAdminAccounts(auth);
  return { created: true, uid: slot.uid };
}

function parseArgs(args) {
  if (args.length < 2 || args[0] !== '--project' || args[1] !== PROJECT_ID ||
    (args.length !== 2 && !(args.length === 3 && args[2] === '--preflight'))) {
    throw new Error(`Usage: node scripts/seed-eudio-test-auth.mjs --project ${PROJECT_ID} [--preflight]`);
  }
  return { preflightOnly: args[2] === '--preflight' };
}

async function main() {
  const { preflightOnly } = parseArgs(process.argv.slice(2));
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
  const auth = getAuth(app);
  if (preflightOnly) {
    const slots = await preflightAdminAccounts(auth);
    const slot = slots.find((item) => item.username === TEST_USERNAME);
    if (!slot) throw new Error('The test account is missing from the admin allowlist.');
    process.stdout.write(`Test account preflight passed: ${slot.exists ? 'already configured' : 'ready to create'}.\n`);
    return;
  }
  const result = await seedEudioTestAuth(auth);
  process.stdout.write(`Test account Auth seed complete: ${result.created ? 'created' : 'already configured'}.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Test account Auth seed failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    process.exitCode = 1;
  });
}
