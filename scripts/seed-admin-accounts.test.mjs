import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import {
  ADMIN_USERNAMES, preflightAdminAccounts, seedAdminAccounts,
} from './seed-admin-accounts.mjs';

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

test('seed and backend reserve the same five usernames', () => {
  assert.deepEqual(ADMIN_USERNAMES, backendAdmins);
});

test('first run creates five admins; rerun preserves their changed passwords', async () => {
  const auth = new FakeAuth();
  const slots = await preflightAdminAccounts(auth);
  assert.equal(slots.length, 5);
  assert.equal(auth.creates, 0);
  assert.deepEqual(await seedAdminAccounts(auth, 'initial-secret', slots),
    { created: 5, existing: 0 });
  assert.equal(auth.creates, 5);
  const millie = auth.users.get('study-admin-eudia-millie');
  millie.password = 'changed-by-millie';
  assert.deepEqual(await seedAdminAccounts(auth, 'new-seed-secret'),
    { created: 0, existing: 5 });
  assert.equal(auth.creates, 5);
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
