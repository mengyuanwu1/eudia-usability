import assert from 'node:assert/strict';
import test from 'node:test';
import { adminUidForUsername } from './studyAuth';
import {
  adminAccountReady, canonicalAdminUsername, nextAdminLoginCounter,
} from './studyAdminUsernameLogin';

test('only reserved admin accounts can request a username-only token', () => {
  for (const name of [
    'eudia-millie', 'eudia-ryan', 'eudia-orson', 'eudia-grace', 'eudia-annie',
    'eudia-test',
  ]) {
    assert.equal(canonicalAdminUsername(` ${name.toUpperCase()} `), name);
    assert.equal(adminUidForUsername(name), `study-admin-${name}`);
  }
  assert.equal(canonicalAdminUsername('eudia-other'), null);
  assert.equal(canonicalAdminUsername('eudio-test'), null);
  assert.equal(canonicalAdminUsername(''), null);
  assert.equal(canonicalAdminUsername(123), null);
});

test('admin sign-in counter limits attempts per window and resets afterward', () => {
  const start = 1_000_000;
  assert.deepEqual(nextAdminLoginCounter(undefined, start, 2),
    { windowStart: start, count: 1 });
  assert.deepEqual(nextAdminLoginCounter({ windowStart: start, count: 1 }, start + 1, 2),
    { windowStart: start, count: 2 });
  assert.equal(nextAdminLoginCounter({ windowStart: start, count: 2 }, start + 2, 2), null);
  assert.deepEqual(nextAdminLoginCounter(
    { windowStart: start, count: 2 }, start + 15 * 60 * 1000, 2,
  ), { windowStart: start + 15 * 60 * 1000, count: 1 });
});

test('username-only login requires a correctly seeded, enabled Auth account', () => {
  const account = {
    disabled: false,
    email: 'eudia-millie@users.eudia.invalid',
    customClaims: { studyAdmin: true, studyAdminUsername: 'eudia-millie' },
  };
  assert.equal(adminAccountReady('eudia-millie', account), true);
  assert.equal(adminAccountReady('eudia-ryan', account), false);
  assert.equal(adminAccountReady('eudia-millie', { ...account, disabled: true }), false);
  assert.equal(adminAccountReady('eudia-millie', {
    ...account, customClaims: { studyAdmin: false, studyAdminUsername: 'eudia-millie' },
  }), false);
});
