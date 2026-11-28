import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAX_MEMORY = 64 * 1024 * 1024;
const SALT_BYTES = 32;
const HASH_BYTES = 64;
const HASH_PATTERN = /^scrypt:v1:32768:8:1:([0-9a-f]{64}):([0-9a-f]{128})$/;

/** Stored in Secret Manager; never put the password or this value in client code. */
export function hashAdminPassword(password: string, salt = randomBytes(SALT_BYTES)): string {
  if (!password || salt.length !== SALT_BYTES) {
    throw new Error('Invalid admin password or salt.');
  }
  const hash = scryptSync(password, salt, HASH_BYTES, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAX_MEMORY,
  });
  return `scrypt:v1:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyAdminPassword(password: string, storedHash: string): boolean {
  const match = HASH_PATTERN.exec(storedHash.trim());
  if (!match) throw new Error('Invalid admin password hash configuration.');
  const salt = Buffer.from(match[1], 'hex');
  const expected = Buffer.from(match[2], 'hex');
  const actual = scryptSync(password, salt, HASH_BYTES, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAX_MEMORY,
  });
  return timingSafeEqual(actual, expected);
}
