import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProtocol, protocolForStorage } from './studyAnalysis';
import { protocolFrom } from './studyState';

test('a randomized run stores one order and restores its six activity versions', () => {
  const runtime = buildProtocol(['challenge', 'reflection', 'philosophy'], 'randomized');
  const stored = protocolForStorage(runtime);
  assert.deepEqual(Object.keys(stored).sort(),
    ['assignmentStrategy', 'exerciseOrder', 'id', 'version']);
  assert.deepEqual(protocolFrom({ protocol: stored }), runtime);
  assert.deepEqual(runtime.sessionOrder, [
    'challenge_baseline', 'challenge_active',
    'reflection_baseline', 'reflection_active',
    'philosophy_baseline', 'philosophy_active',
  ]);
});

test('existing full protocols stay readable, while conflicting order metadata is rejected', () => {
  const legacy = buildProtocol(['philosophy', 'challenge', 'reflection'], 'randomized');
  assert.deepEqual(protocolFrom({ protocol: legacy }), legacy);
  assert.throws(() => protocolFrom({ protocol: {
    ...legacy, sessionOrder: [...legacy.sessionOrder].reverse(),
  } }), /Invalid stored study protocol/);
});
