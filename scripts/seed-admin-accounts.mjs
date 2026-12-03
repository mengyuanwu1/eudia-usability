import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fstatSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PROJECT_ID = 'eudia-usability-study-2026';
const USER_DOMAIN = 'users.eudia.invalid';
const TEST_USERNAME = 'eudia-test';
export const ADMIN_USERNAMES = Object.freeze([
  'eudia-millie', 'eudia-ryan', 'eudia-orson', 'eudia-grace', 'eudia-annie',
  'eudia-test',
]);

function expectedAccount(username) {
  return {
    username,
    uid: `study-admin-${username}`,
    email: `${username}@${USER_DOMAIN}`,
  };
}

async function lookup(auth, method, value) {
  try {
    return await auth[method](value);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') return undefined;
    throw error;
  }
}

/** Inspect every reserved slot before creating any account. Never adopt an existing user. */
export async function preflightAdminAccounts(auth) {
  const slots = [];
  for (const username of ADMIN_USERNAMES) {
    const expected = expectedAccount(username);
    const byEmail = await lookup(auth, 'getUserByEmail', expected.email);
    const byUid = await lookup(auth, 'getUser', expected.uid);
    if (!byEmail && !byUid) {
      slots.push({ ...expected, exists: false });
      continue;
    }
    if (!byEmail || !byUid || byEmail.uid !== expected.uid ||
      byUid.email !== expected.email ||
      byEmail.customClaims?.studyAdmin !== true ||
      byEmail.customClaims?.studyAdminUsername !== username ||
      byUid.customClaims?.studyAdmin !== true ||
      byUid.customClaims?.studyAdminUsername !== username) {
      throw new Error(`Admin slot ${username} already has an unexpected account or role. Review it manually.`);
    }
    slots.push({ ...expected, exists: true });
  }
  return slots;
}

export async function seedAdminAccounts(auth, password, slots) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 128 ||
    /[\r\n\0]/.test(password)) {
    throw new Error('The initial password must be 6–128 characters on one line.');
  }
  const checked = slots ?? await preflightAdminAccounts(auth);
  let created = 0;
  for (const slot of checked) {
    if (slot.exists) continue; // Never replace a changed password or claims on a rerun.
    await auth.createUser({
      uid: slot.uid,
      email: slot.email,
      password: slot.username === TEST_USERNAME
        ? randomBytes(48).toString('base64url') : password,
      displayName: slot.username,
      emailVerified: false,
    });
    await auth.setCustomUserClaims(slot.uid, {
      studyAdmin: true,
      studyAdminUsername: slot.username,
    });
    created += 1;
  }
  return { created, existing: checked.length - created };
}

function parseArgs(args) {
  if (args.length < 2 || args[0] !== '--project' || args[1] !== PROJECT_ID ||
    (args.length !== 2 && !(args.length === 3 && args[2] === '--preflight'))) {
    throw new Error(`Usage: node scripts/seed-admin-accounts.mjs --project ${PROJECT_ID} [--preflight]`);
  }
  return { preflightOnly: args[2] === '--preflight' };
}

function passwordFromStdin() {
  if (process.stdin.isTTY) {
    throw new Error('Provide the initial password on stdin from an owner-only ignored file or a hidden prompt.');
  }
  const inputStat = fstatSync(0);
  if (inputStat.isFile() && (inputStat.mode & 0o077) !== 0) {
    throw new Error('The password file must be readable only by its owner (mode 0600).');
  }
  return readFileSync(0, 'utf8').replace(/\r?\n$/, '');
}

async function main() {
  const { preflightOnly } = parseArgs(process.argv.slice(2));
  // Resolve Firebase Admin from the functions package without a root dependency.
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp, applicationDefault } = require('firebase-admin/app');
  const { getAuth } = require('firebase-admin/auth');
  const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
  const auth = getAuth(app);
  const slots = await preflightAdminAccounts(auth);
  if (preflightOnly) {
    process.stdout.write(`Preflight passed: ${slots.length} admin slots checked; no changes made.\n`);
    return;
  }
  const password = passwordFromStdin();
  const result = await seedAdminAccounts(auth, password, slots);
  process.stdout.write(`Admin seed complete: ${result.created} created, ${result.existing} already configured.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`Admin seed failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
    process.exitCode = 1;
  });
}
