import assert from 'node:assert/strict';
import test from 'node:test';
import {
  planStudyMetadataCompaction, runStudyMetadataCompaction,
} from './compact-study-metadata.mjs';

const exerciseOrder = ['challenge', 'reflection', 'philosophy'];
const sessionOrder = exerciseOrder.flatMap((exercise) =>
  [`${exercise}_baseline`, `${exercise}_active`]);

function expandedRun() {
  return {
    schemaVersion: 5, analysisSchemaVersion: 6,
    protocol: {
      id: 'web-pilot-v1', version: 1, assignmentStrategy: 'randomized',
      exerciseOrder: [...exerciseOrder], conditionOrder: ['baseline', 'active'],
      sessionOrder: [...sessionOrder],
    },
    sessionAnalysis: {
      reflection_baseline: { orderIndex: 2, protocolVersion: 1,
        completedAt: '2026-12-01T12:00:00Z' },
      challenge_active: { orderIndex: 1, protocolVersion: 1,
        completedAt: '2026-12-01T13:00:00Z' },
    },
    comparativeFeedbackAnalysis: { protocolVersion: 1,
      submittedAt: '2026-12-01T14:00:00Z' },
    onboarding: { bestPossibleSelf: { writeup: 'Private answer stays untouched.' } },
  };
}

function fakeDb(initial) {
  const docs = new Map(Object.entries(initial).map(([id, value]) =>
    [`users/${id}`, structuredClone(value)]));
  let writes = 0;
  const DELETE = Symbol('delete');
  const db = {
    collection(name) {
      assert.equal(name, 'users');
      return { async get() {
        return { size: docs.size, docs: [...docs].map(([path, data]) => ({
          ref: { path }, data: () => structuredClone(data),
        })) };
      } };
    },
    async runTransaction(callback) {
      return callback({
        async get(ref) {
          return { exists: docs.has(ref.path), data: () => structuredClone(docs.get(ref.path)) };
        },
        update(ref, changes) {
          writes++;
          const data = docs.get(ref.path);
          for (const [path, value] of Object.entries(changes)) {
            assert.equal(value, DELETE);
            const parts = path.split('.');
            const field = parts.pop();
            let parent = data;
            for (const part of parts) parent = parent[part];
            delete parent[field];
          }
        },
      });
    },
  };
  return { db, docs, deleteField: () => DELETE, writes: () => writes };
}

test('compacts only repeated order and analysis markers, preserving source order and answers', async () => {
  const source = expandedRun();
  const services = fakeDb({ participant: source });
  assert.deepEqual(planStudyMetadataCompaction(source), [
    'analysisSchemaVersion', 'protocol.sessionOrder', 'protocol.conditionOrder',
    'sessionAnalysis.reflection_baseline.orderIndex',
    'sessionAnalysis.reflection_baseline.protocolVersion',
    'sessionAnalysis.challenge_active.orderIndex',
    'sessionAnalysis.challenge_active.protocolVersion',
    'comparativeFeedbackAnalysis.protocolVersion',
  ]);
  assert.deepEqual(await runStudyMetadataCompaction(
    services.db, services.deleteField), {
    mode: 'dry-run', usersScanned: 1, usersChanged: 1, fieldsRemoved: 8,
  });
  assert.equal(services.writes(), 0);
  assert.deepEqual(services.docs.get('users/participant'), source);

  const result = await runStudyMetadataCompaction(
    services.db, services.deleteField, true);
  assert.equal(result.mode, 'apply');
  assert.equal(result.fieldsRemoved, 8);
  const compact = services.docs.get('users/participant');
  assert.equal(compact.schemaVersion, 5);
  assert.deepEqual(compact.protocol.exerciseOrder, exerciseOrder);
  assert.equal(compact.protocol.assignmentStrategy, 'randomized');
  assert.equal('sessionOrder' in compact.protocol, false);
  assert.equal('conditionOrder' in compact.protocol, false);
  assert.equal('analysisSchemaVersion' in compact, false);
  assert.equal('orderIndex' in compact.sessionAnalysis.reflection_baseline, false);
  assert.equal('protocolVersion' in compact.sessionAnalysis.reflection_baseline, false);
  assert.equal('protocolVersion' in compact.comparativeFeedbackAnalysis, false);
  assert.equal(compact.comparativeFeedbackAnalysis.submittedAt,
    source.comparativeFeedbackAnalysis.submittedAt);
  assert.equal(compact.sessionAnalysis.reflection_baseline.completedAt,
    source.sessionAnalysis.reflection_baseline.completedAt);
  assert.deepEqual(compact.onboarding, source.onboarding);
  assert.deepEqual(planStudyMetadataCompaction(compact), []);
  assert.equal((await runStudyMetadataCompaction(
    services.db, services.deleteField, true)).usersChanged, 0);
  assert.equal(services.writes(), 1);
});

test('preflight rejects a contradictory saved session order before any write', async () => {
  const bad = expandedRun();
  bad.protocol.sessionOrder = [...bad.protocol.sessionOrder].reverse();
  const services = fakeDb({ valid: expandedRun(), invalid: bad });
  await assert.rejects(runStudyMetadataCompaction(
    services.db, services.deleteField, true), /stored session order disagrees/);
  assert.equal(services.writes(), 0);
  assert.equal(services.docs.get('users/valid').analysisSchemaVersion, 6);
});

test('refuses an inconsistent per-session order index', () => {
  const bad = expandedRun();
  bad.sessionAnalysis.reflection_baseline.orderIndex = 0;
  assert.throws(() => planStudyMetadataCompaction(bad), /stored order index/);
});

test('refuses a protocol version copy that differs from the root protocol', () => {
  const badSession = expandedRun();
  badSession.sessionAnalysis.challenge_active.protocolVersion = 2;
  assert.throws(() => planStudyMetadataCompaction(badSession),
    /protocol version for challenge_active/);
  const badComparative = expandedRun();
  badComparative.comparativeFeedbackAnalysis.protocolVersion = 2;
  assert.throws(() => planStudyMetadataCompaction(badComparative),
    /comparative feedback protocol version/);
});

test('legacy fixed runs can lose redundant metadata without creating an order', () => {
  const old = {
    schemaVersion: 3, analysisSchemaVersion: 4,
    sessionAnalysis: { philosophy_active: { orderIndex: 3, completedAt: 'old' } },
  };
  assert.deepEqual(planStudyMetadataCompaction(old), [
    'analysisSchemaVersion', 'sessionAnalysis.philosophy_active.orderIndex',
  ]);
  assert.deepEqual(planStudyMetadataCompaction({ schemaVersion: 99,
    analysisSchemaVersion: 6 }), []);
});
