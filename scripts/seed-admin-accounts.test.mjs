import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import {
  ADMIN_USERNAMES, preflightAdminAccounts, seedAdminAccounts,
} from './seed-admin-accounts.mjs';
import { seedEudioTestAuth } from './seed-eudio-test-auth.mjs';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const backendAdmins = require('../functions/lib/studyAuth.js').ADMIN_USERNAMES;

class FakeAuth {
  users = new Map();
  creates = 0;
  async getUserByEmail(email) {
    const user = [...this.users.values()].find((candidate) => candidate.email === email);
    if (!user) throw Object.assign(new Error('missing'), { code: 'auth/user-not-found' });
    return user;
  }
  async getUser(uid) {
    const user = this.users.get(uid);
    if (!user) throw Object.assign(new Error('missing'), { code: 'auth/user-not-found' });
    return user;
  }
  async createUser(data) {
    this.creates += 1;
    this.users.set(data.uid, { ...data, customClaims: {} });
  }
  async setCustomUserClaims(uid, claims) {
    this.users.get(uid).customClaims = claims;
  }
}

test('seed and backend reserve the same six usernames', () => {
  assert.deepEqual(ADMIN_USERNAMES, backendAdmins);
});

test('first run creates six admins; rerun preserves their changed passwords', async () => {
  const auth = new FakeAuth();
  const slots = await preflightAdminAccounts(auth);
  assert.equal(slots.length, 6);
  assert.equal(auth.creates, 0);
  assert.deepEqual(await seedAdminAccounts(auth, 'initial-secret', slots),
    { created: 6, existing: 0 });
  assert.equal(auth.creates, 6);
  const millie = auth.users.get('study-admin-eudia-millie');
  const synthetic = auth.users.get('study-admin-eudio-test');
  assert.notEqual(synthetic.password, 'initial-secret');
  assert.ok(synthetic.password.length >= 32);
  millie.password = 'changed-by-millie';
  assert.deepEqual(await seedAdminAccounts(auth, 'new-seed-secret'),
    { created: 0, existing: 6 });
  assert.equal(auth.creates, 6);
  assert.equal(millie.password, 'changed-by-millie');
});

test('preflight refuses to promote an existing participant or unclaimed account', async () => {
  const auth = new FakeAuth();
  auth.users.set('participant-uid', {
    uid: 'participant-uid',
    email: 'eudia-millie@users.eudia.invalid',
    customClaims: {},
  });
  await assert.rejects(preflightAdminAccounts(auth), /unexpected account or role/);
  assert.equal(auth.creates, 0);

  auth.users.clear();
  auth.users.set('study-admin-eudia-millie', {
    uid: 'study-admin-eudia-millie',
    email: 'eudia-millie@users.eudia.invalid',
    customClaims: {},
  });
  await assert.rejects(preflightAdminAccounts(auth), /unexpected account or role/);
  assert.equal(auth.creates, 0);
});

test('dedicated test seed creates only eudio-test and never replaces existing accounts', async () => {
  const auth = new FakeAuth();
  const millie = {
    uid: 'study-admin-eudia-millie',
    email: 'eudia-millie@users.eudia.invalid',
    password: 'unchanged-private-secret',
    customClaims: { studyAdmin: true, studyAdminUsername: 'eudia-millie' },
  };
  auth.users.set(millie.uid, millie);
  assert.deepEqual(await seedEudioTestAuth(auth, () => 'x'.repeat(48)), {
    created: true, uid: 'study-admin-eudio-test',
  });
  assert.equal(auth.creates, 1);
  assert.equal(auth.users.size, 2);
  assert.equal(auth.users.get(millie.uid), millie);
  const testAccount = auth.users.get('study-admin-eudio-test');
  assert.equal(testAccount.email, 'eudio-test@users.eudia.invalid');
  assert.equal(testAccount.password, 'x'.repeat(48));
  assert.deepEqual(testAccount.customClaims,
    { studyAdmin: true, studyAdminUsername: 'eudio-test' });
  assert.deepEqual(await seedEudioTestAuth(auth, () => { throw new Error('must not regenerate'); }), {
    created: false, uid: 'study-admin-eudio-test',
  });
  assert.equal(auth.creates, 1);
});

test('dedicated test seed refuses a colliding account or weak generator', async () => {
  const auth = new FakeAuth();
  auth.users.set('study-admin-eudio-test', {
    uid: 'study-admin-eudio-test', email: 'eudio-test@users.eudia.invalid',
    customClaims: {},
  });
  await assert.rejects(seedEudioTestAuth(auth), /unexpected account or role/);
  assert.equal(auth.creates, 0);
  auth.users.clear();
  await assert.rejects(seedEudioTestAuth(auth, () => 'short'), /invalid value/);
  assert.equal(auth.creates, 0);
});
