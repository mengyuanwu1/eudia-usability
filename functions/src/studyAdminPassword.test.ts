import assert from 'node:assert/strict';
import test from 'node:test';
import { hashAdminPassword, verifyAdminPassword } from './studyAdminPassword';

test('scrypt admin hash verifies only the matching password', () => {
  const stored = hashAdminPassword('a-strong-test-password', Buffer.alloc(32, 7));
  assert.match(stored, /^scrypt:v1:32768:8:1:/);
  assert.equal(verifyAdminPassword('a-strong-test-password', stored), true);
  assert.equal(verifyAdminPassword('another-password', stored), false);
});

test('malformed hash configuration fails closed', () => {
  assert.throws(() => verifyAdminPassword('password', 'not-a-scrypt-hash'));
});
