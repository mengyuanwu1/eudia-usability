import assert from 'node:assert/strict';
import test from 'node:test';
import { Auth } from 'firebase-admin/auth';
import { Firestore } from 'firebase-admin/firestore';
import {
  canonicalProlificPid, createOrResumeParticipantRun,
  ensureParticipantAuthUser, nextRateCounter, participantUidForPid, requestedSource,
} from './studyParticipantLogin';

const PID = '5F1A2B3C4D5E6F708192A3B4';
const CANONICAL_PID = PID.toLowerCase();
const KEY = '4f'.repeat(48); // The secret is a hex string used as UTF-8 HMAC key.

class FakeFirestore {
  docs = new Map<string, Record<string, unknown>>();
  writes = 0;
  collection(name: string) {
    return { doc: (id: string) => ({ path: `${name}/${id}` }) };
  }
  runTransaction<T>(callback: (tx: {
    get: (ref: { path: string }) => Promise<{
      exists: boolean;
      data: () => Record<string, unknown> | undefined;
    }>;
    create: (ref: { path: string }, data: Record<string, unknown>) => void;
  }) => Promise<T>): Promise<T> {
    return callback({
      get: async (ref) => ({
        exists: this.docs.has(ref.path),
        data: () => this.docs.get(ref.path),
      }),
      create: (ref, data) => {
        assert.equal(this.docs.has(ref.path), false);
        this.docs.set(ref.path, data);
        this.writes += 1;
      },
    });
  }
}

class FakeAuth {
  users = new Map<string, {
    uid: string;
    email?: string;
    disabled?: boolean;
    customClaims?: Record<string, unknown>;
  }>();
  creates = 0;
  claimWrites = 0;
  async getUser(uid: string) {
    const user = this.users.get(uid);
    if (!user) throw Object.assign(new Error('missing'), { code: 'auth/user-not-found' });
    return user;
  }
  async createUser(data: { uid: string }) {
    this.creates += 1;
    const user = { uid: data.uid };
    this.users.set(data.uid, user);
    return user;
  }
  async setCustomUserClaims(uid: string, claims: Record<string, unknown>) {
    this.claimWrites += 1;
    this.users.get(uid)!.customClaims = claims;
  }
}

test('Prolific IDs are exact 24 hex characters and canonicalized to lowercase', () => {
  assert.equal(canonicalProlificPid(PID), CANONICAL_PID);
  assert.equal(canonicalProlificPid(CANONICAL_PID), CANONICAL_PID);
  assert.equal(canonicalProlificPid(`${PID} `), null);
  assert.equal(canonicalProlificPid('g'.repeat(24)), null);
  assert.equal(canonicalProlificPid('a'.repeat(23)), null);
});

test('only a matching original launch context marks a first login as paid', () => {
  assert.equal(requestedSource({ prolificPid: CANONICAL_PID }, CANONICAL_PID), 'preview');
  assert.equal(requestedSource({
    launchContext: { source: 'prolific', prolificPid: PID },
  }, CANONICAL_PID), 'prolific');
  assert.throws(() => requestedSource({
    launchContext: { source: 'prolific', prolificPid: '0'.repeat(24) },
  }, CANONICAL_PID), /must match/);
  assert.throws(() => requestedSource({
    launchContext: { source: 'preview', prolificPid: CANONICAL_PID },
  }, CANONICAL_PID), /must match/);
});

test('UID is stable and keyed, without exposing the Prolific ID', () => {
  const uid = participantUidForPid(CANONICAL_PID, KEY);
  assert.match(uid, /^study-participant-[0-9a-f]{64}$/);
  assert.equal(participantUidForPid(CANONICAL_PID, KEY), uid);
  assert.notEqual(participantUidForPid(CANONICAL_PID, '5e'.repeat(48)), uid);
  assert.notEqual(participantUidForPid('0'.repeat(24), KEY), uid);
  assert.equal(uid.includes(CANONICAL_PID), false);
  assert.throws(() => participantUidForPid(PID, KEY), /canonical/);
  assert.throws(() => participantUidForPid(CANONICAL_PID, 'short'), /32 bytes/);
});

test('first login creates one randomized run and repeat login does not overwrite it', async () => {
  const fake = new FakeFirestore();
  const db = fake as unknown as Firestore;
  const uid = participantUidForPid(CANONICAL_PID, KEY);
  assert.equal(await createOrResumeParticipantRun(db, uid, CANONICAL_PID, 'preview'),
    'preview');
  const original = fake.docs.get(`users/${uid}`);
  assert.equal(fake.writes, 1);
  assert.deepEqual(original?.['participant'], {
    source: 'preview', prolificPid: CANONICAL_PID,
  });
  assert.equal((original?.['protocol'] as { assignmentStrategy: string }).assignmentStrategy,
    'randomized');
  assert.equal(await createOrResumeParticipantRun(db, uid, CANONICAL_PID, 'preview'),
    'preview');
  assert.equal(fake.writes, 1);
  assert.equal(fake.docs.get(`users/${uid}`), original);
  await assert.rejects(createOrResumeParticipantRun(db, uid, CANONICAL_PID, 'prolific'),
    /already used for a preview/);
});

test('paid source stays paid when the participant resumes by typed ID', async () => {
  const fake = new FakeFirestore();
  const db = fake as unknown as Firestore;
  const uid = participantUidForPid(CANONICAL_PID, KEY);
  assert.equal(await createOrResumeParticipantRun(db, uid, CANONICAL_PID, 'prolific'),
    'prolific');
  assert.equal(await createOrResumeParticipantRun(db, uid, CANONICAL_PID, 'preview'),
    'prolific');
  assert.equal(fake.writes, 1);
  await assert.rejects(createOrResumeParticipantRun(db, uid, '0'.repeat(24), 'preview'),
    /conflicting participant details/);
});

test('login counters cap attempts and reset after the window', () => {
  assert.deepEqual(nextRateCounter(undefined, 1000, 2, 1000),
    { windowStart: 1000, count: 1 });
  assert.deepEqual(nextRateCounter({ windowStart: 1000, count: 1 }, 1001, 2, 1000),
    { windowStart: 1000, count: 2 });
  assert.equal(nextRateCounter({ windowStart: 1000, count: 2 }, 1002, 2, 1000), null);
  assert.deepEqual(nextRateCounter({ windowStart: 1000, count: 2 }, 2000, 2, 1000),
    { windowStart: 2000, count: 1 });
});

test('participant role is persisted for refreshed ID tokens and not rewritten on resume', async () => {
  const fake = new FakeAuth();
  const auth = fake as unknown as Auth;
  const uid = participantUidForPid(CANONICAL_PID, KEY);
  await ensureParticipantAuthUser(auth, uid);
  assert.equal(fake.creates, 1);
  assert.equal(fake.claimWrites, 1);
  assert.deepEqual(fake.users.get(uid)?.customClaims, { studyParticipant: true });
  await ensureParticipantAuthUser(auth, uid);
  assert.equal(fake.creates, 1);
  assert.equal(fake.claimWrites, 1);
});

test('participant login refuses an Auth user with a conflicting role or email', async () => {
  const fake = new FakeAuth();
  const auth = fake as unknown as Auth;
  const uid = participantUidForPid(CANONICAL_PID, KEY);
  fake.users.set(uid, { uid, customClaims: { studyAdmin: true } });
  await assert.rejects(ensureParticipantAuthUser(auth, uid), /conflicting authentication/);
  fake.users.set(uid, { uid, email: 'other@example.com' });
  await assert.rejects(ensureParticipantAuthUser(auth, uid), /conflicting authentication/);
  assert.equal(fake.claimWrites, 0);
});
