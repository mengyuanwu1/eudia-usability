#!/usr/bin/env node
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

const PROJECT_ID = 'eudia-usability-study-2026';
const EXERCISES = ['reflection', 'philosophy', 'challenge'];
const CONDITIONS = ['baseline', 'active'];
const FIXED_SESSION_ORDER = EXERCISES.flatMap((exercise) =>
  CONDITIONS.map((condition) => `${exercise}_${condition}`));

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** Build deletion paths only after checking every stored copy of the order. */
export function planStudyMetadataCompaction(value) {
  const data = record(value);
  if (![2, 3, 4, 5].includes(data.schemaVersion)) return [];
  const paths = [];
  if (Object.hasOwn(data, 'analysisSchemaVersion')) paths.push('analysisSchemaVersion');

  let sessionOrder = FIXED_SESSION_ORDER;
  let protocolVersion = 1;
  if (data.protocol !== undefined) {
    const protocol = record(data.protocol);
    if (protocol.version !== 1) {
      throw new Error('The stored protocol version is invalid.');
    }
    protocolVersion = protocol.version;
    const order = protocol.exerciseOrder;
    if (!Array.isArray(order) || order.length !== EXERCISES.length ||
      new Set(order).size !== EXERCISES.length ||
      order.some((exercise) => !EXERCISES.includes(exercise))) {
      throw new Error('The stored exercise order is invalid.');
    }
    sessionOrder = order.flatMap((exercise) =>
      CONDITIONS.map((condition) => `${exercise}_${condition}`));
    if (Object.hasOwn(protocol, 'sessionOrder')) {
      if (!isDeepStrictEqual(protocol.sessionOrder, sessionOrder)) {
        throw new Error('The stored session order disagrees with the exercise order.');
      }
      paths.push('protocol.sessionOrder');
    }
    if (Object.hasOwn(protocol, 'conditionOrder')) {
      if (!isDeepStrictEqual(protocol.conditionOrder, CONDITIONS)) {
        throw new Error('The stored condition order is invalid.');
      }
      paths.push('protocol.conditionOrder');
    }
  }

  for (const [key, value] of Object.entries(record(data.sessionAnalysis))) {
    const summary = record(value);
    if (Object.hasOwn(summary, 'orderIndex')) {
      const expected = sessionOrder.indexOf(key);
      if (expected < 0 || summary.orderIndex !== expected) {
        throw new Error(`The stored order index for ${key} disagrees with the exercise order.`);
      }
      paths.push(`sessionAnalysis.${key}.orderIndex`);
    }
    if (Object.hasOwn(summary, 'protocolVersion')) {
      if (summary.protocolVersion !== protocolVersion) {
        throw new Error(`The stored protocol version for ${key} disagrees with the run protocol.`);
      }
      paths.push(`sessionAnalysis.${key}.protocolVersion`);
    }
  }
  const comparative = record(data.comparativeFeedbackAnalysis);
  if (Object.hasOwn(comparative, 'protocolVersion')) {
    if (comparative.protocolVersion !== protocolVersion) {
      throw new Error('The comparative feedback protocol version disagrees with the run protocol.');
    }
    paths.push('comparativeFeedbackAnalysis.protocolVersion');
  }
  return paths;
}

/** Validate the whole collection before the first write; revalidate each row in its transaction. */
export async function runStudyMetadataCompaction(db, deleteField, apply = false) {
  const snapshots = await db.collection('users').get();
  const planned = snapshots.docs.map((snapshot) => {
    try {
      return { ref: snapshot.ref, paths: planStudyMetadataCompaction(snapshot.data()) };
    } catch (error) {
      throw new Error(`${snapshot.ref.path}: ${error.message}`);
    }
  });
  const summary = {
    mode: apply ? 'apply' : 'dry-run', usersScanned: snapshots.size,
    usersChanged: planned.filter((plan) => plan.paths.length).length,
    fieldsRemoved: planned.reduce((count, plan) => count + plan.paths.length, 0),
  };
  if (!apply) return summary;
  for (const plan of planned) {
    if (!plan.paths.length) continue;
    await db.runTransaction(async (tx) => {
      const current = await tx.get(plan.ref);
      if (!current.exists) throw new Error(`${plan.ref.path}: document disappeared during migration.`);
      const paths = planStudyMetadataCompaction(current.data());
      if (!paths.length) return;
      tx.update(plan.ref, Object.fromEntries(paths.map((path) => [path, deleteField()])));
    });
  }
  return summary;
}

function parseArgs(args) {
  const projectArg = `--project=${PROJECT_ID}`;
  if ((args.length !== 1 && args.length !== 2) || args[0] !== projectArg ||
    (args.length === 2 && args[1] !== '--apply')) {
    throw new Error(`Usage: node scripts/compact-study-metadata.mjs ${projectArg} [--apply]`);
  }
  return args.length === 2;
}

async function main() {
  const apply = parseArgs(process.argv.slice(2));
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const admin = require('firebase-admin');
  admin.initializeApp({ projectId: PROJECT_ID });
  const summary = await runStudyMetadataCompaction(
    admin.firestore(), () => admin.firestore.FieldValue.delete(), apply);
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    process.stderr.write(`Metadata compaction failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
