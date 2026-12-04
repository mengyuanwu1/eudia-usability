import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSyntheticFixture } from './seed-eudia-test-firestore.mjs';
import {
  assertSyntheticTestDocument, runTestMigration,
} from './migrate-eudio-test-to-eudia-test.mjs';

const OLD_UID = 'study-admin-eudio-test';
const NEW_UID = 'study-admin-eudia-test';

function account(username) {
  return {
    uid: `study-admin-${username}`,
    email: `${username}@users.eudia.invalid`,
    disabled: false,
    customClaims: { studyAdmin: true, studyAdminUsername: username },
  };
}

function fakeServices() {
  const source = buildSyntheticFixture({ now: new Date('2026-12-03T18:00:00Z') });
  // This migration's source is the old, fully expanded test record even after
  // the fixture builder starts emitting compact metadata for new records.
  source.analysisSchemaVersion = 6;
  source.protocol.conditionOrder = ['baseline', 'active'];
  source.protocol.sessionOrder = [
    'reflection_baseline', 'reflection_active', 'philosophy_baseline',
    'philosophy_active', 'challenge_baseline', 'challenge_active',
  ];
  const docs = new Map([
    [`users/${OLD_UID}`, source],
    [`studyEventQuota/${OLD_UID}`, {
      total: 1, minuteStart: 1000, minuteCount: 1, updatedAt: new Date(),
    }],
    [`studyAiQuota/${OLD_UID}`, {
      day: '2026-12-03', counts: { draftDomains: 1 }, updatedAt: new Date(),
    }],
  ]);
  const oldEvents = new Map([['event-1', {
    analysisRunId: source.analysisRunId,
    name: 'screen_view', metadata: {}, protocolVersion: 1, recordedAt: new Date(),
  }]]);
  const newEvents = new Map();
  const accounts = new Map([
    [OLD_UID, account('eudio-test')], [NEW_UID, account('eudia-test')],
  ]);
  const ref = (path) => ({
    path,
    async get() {
      return { exists: docs.has(path), data: () => docs.get(path) };
    },
    async create(value) {
      if (docs.has(path)) throw Object.assign(new Error('already exists'), { code: 6 });
      docs.set(path, value);
    },
    async delete() { docs.delete(path); },
    async listCollections() {
      return path === `users/${OLD_UID}` && oldEvents.size ? [{ id: 'events' }] : [];
    },
    collection(name) {
      assert.equal(name, 'events');
      const collection = path === `users/${OLD_UID}` ? oldEvents : newEvents;
      return {
        doc: (id) => ({
          async get() {
            return { exists: collection.has(id), data: () => collection.get(id) };
          },
          async create(value) {
            if (collection.has(id)) throw Object.assign(new Error('already exists'), { code: 6 });
            collection.set(id, value);
          },
        }),
        async get() {
          return {
            size: collection.size,
            docs: [...collection].map(([id, event]) => ({
              id,
              data: () => event,
              ref: { listCollections: async () => [] },
            })),
          };
        },
      };
    },
  });
  const db = {
    collection: (name) => ({ doc: (uid) => ref(`${name}/${uid}`) }),
    async recursiveDelete(documentRef) {
      docs.delete(documentRef.path);
      oldEvents.clear();
    },
  };
  const auth = {
    async getUser(uid) {
      if (!accounts.has(uid)) {
        throw Object.assign(new Error('not found'), { code: 'auth/user-not-found' });
      }
      return accounts.get(uid);
    },
    async deleteUser(uid) { accounts.delete(uid); },
  };
  return { auth, db, docs, accounts, oldEvents, newEvents, source };
}

test('migration accepts only the marked fictional preview document', () => {
  const fixture = buildSyntheticFixture();
  assert.equal(assertSyntheticTestDocument(fixture), fixture);
  const compact = structuredClone(fixture);
  delete compact.analysisSchemaVersion;
  delete compact.protocol.sessionOrder;
  delete compact.protocol.conditionOrder;
  assert.equal(assertSyntheticTestDocument(compact), compact);
  assert.throws(() => assertSyntheticTestDocument({
    ...fixture, participant: { source: 'prolific' },
  }), /does not match/);
  assert.throws(() => assertSyntheticTestDocument({
    ...fixture,
    onboarding: {
      ...fixture.onboarding,
      bestPossibleSelf: { ...fixture.onboarding.bestPossibleSelf, writeup: 'A real reflection' },
    },
  }), /does not match/);
});

test('verification accepts a corrected document after safe metadata compaction', async () => {
  const services = fakeServices();
  services.source.sessionAnalysis.reflection_baseline = {
    orderIndex: 0, protocolVersion: 1, completedAt: '2026-12-02T12:00:00Z',
  };
  services.source.comparativeFeedbackAnalysis = {
    protocolVersion: 1, submittedAt: '2026-12-02T13:00:00Z',
  };
  await runTestMigration(services.auth, services.db, '--copy');
  const compact = structuredClone(services.docs.get(`users/${NEW_UID}`));
  delete compact.analysisSchemaVersion;
  delete compact.protocol.sessionOrder;
  delete compact.protocol.conditionOrder;
  delete compact.sessionAnalysis.reflection_baseline.orderIndex;
  delete compact.sessionAnalysis.reflection_baseline.protocolVersion;
  delete compact.comparativeFeedbackAnalysis.protocolVersion;
  services.docs.set(`users/${NEW_UID}`, compact);
  assert.match(await runTestMigration(services.auth, services.db, '--verify'), /legacy events/);
  assert.match(await runTestMigration(services.auth, services.db, '--cleanup'), /Removed/);
});

test('migration copies the full source using create-only, verifies, then removes legacy locations', async () => {
  const services = fakeServices();
  assert.match(await runTestMigration(services.auth, services.db, '--preflight'),
    /legacy present, corrected absent/);
  assert.match(await runTestMigration(services.auth, services.db, '--copy'), /Copied or verified/);
  assert.strictEqual(services.docs.get(`users/${NEW_UID}`), services.source);
  assert.strictEqual(services.docs.get(`users/${NEW_UID}`).onboardingSavedAt,
    services.source.onboardingSavedAt);
  assert.match(await runTestMigration(services.auth, services.db, '--copy'), /Copied or verified/);
  assert.match(await runTestMigration(services.auth, services.db, '--verify'), /legacy events/);
  assert.equal(services.oldEvents.size, 1);
  assert.equal(services.newEvents.size, 1);
  assert.strictEqual(services.newEvents.get('event-1'), services.oldEvents.get('event-1'));
  assert.equal(services.accounts.has(OLD_UID), true);
  assert.match(await runTestMigration(services.auth, services.db, '--cleanup'), /Removed/);
  assert.equal(services.docs.has(`users/${OLD_UID}`), false);
  assert.equal(services.docs.has(`studyEventQuota/${OLD_UID}`), false);
  assert.equal(services.docs.has(`studyAiQuota/${OLD_UID}`), false);
  assert.equal(services.oldEvents.size, 0);
  assert.equal(services.newEvents.size, 1);
  assert.equal(services.accounts.has(OLD_UID), false);
  assert.equal(services.docs.has(`users/${NEW_UID}`), true);
  assert.match(await runTestMigration(services.auth, services.db, '--verify'), /completed/);
  assert.match(await runTestMigration(services.auth, services.db, '--cleanup'), /already absent/);
});

test('migration refuses to overwrite a different corrected document', async () => {
  const services = fakeServices();
  services.docs.set(`users/${NEW_UID}`, buildSyntheticFixture());
  await assert.rejects(runTestMigration(services.auth, services.db, '--copy'), /does not preserve/);
  await assert.rejects(runTestMigration(services.auth, services.db, '--cleanup'), /does not preserve/);
  assert.equal(services.docs.has(`users/${OLD_UID}`), true);
  assert.equal(services.accounts.has(OLD_UID), true);
});

test('verification permits later corrected-account preview activity while retaining legacy data', async () => {
  const services = fakeServices();
  await runTestMigration(services.auth, services.db, '--copy');
  const target = structuredClone(services.docs.get(`users/${NEW_UID}`));
  target.updatedAt = new Date('2026-12-04T18:00:00Z');
  target.sessions.reflection_baseline = { response: 'A synthetic follow-up' };
  services.docs.set(`users/${NEW_UID}`, target);
  services.newEvents.set('new-preview-event', {
    analysisRunId: target.analysisRunId,
    name: 'screen_view', metadata: {}, protocolVersion: 1, recordedAt: new Date(),
  });
  const eventQuota = services.docs.get(`studyEventQuota/${NEW_UID}`);
  services.docs.set(`studyEventQuota/${NEW_UID}`, { ...eventQuota, total: eventQuota.total + 1 });
  const aiQuota = services.docs.get(`studyAiQuota/${NEW_UID}`);
  services.docs.set(`studyAiQuota/${NEW_UID}`, {
    ...aiQuota, counts: { ...aiQuota.counts, draftDomains: 2 },
  });
  assert.match(await runTestMigration(services.auth, services.db, '--verify'), /legacy events/);
  assert.match(await runTestMigration(services.auth, services.db, '--cleanup'), /Removed/);
  assert.equal(services.newEvents.size, 2);
  assert.deepEqual(services.docs.get(`users/${NEW_UID}`).sessions.reflection_baseline,
    { response: 'A synthetic follow-up' });
});

test('migration stops before copy when corrected Auth claims are wrong', async () => {
  const services = fakeServices();
  services.accounts.get(NEW_UID).customClaims.studyAdminUsername = 'someone-else';
  await assert.rejects(runTestMigration(services.auth, services.db, '--copy'),
    /unexpected identity or claims/);
  assert.equal(services.docs.has(`users/${NEW_UID}`), false);
});
