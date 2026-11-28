#!/usr/bin/env node
import { randomBytes, scryptSync } from 'node:crypto';
import { chmod, mkdir, open, rename, stat, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--rotate')) {
  throw new Error('Usage: node scripts/setup-admin-password.mjs [--rotate]');
}
const rotate = args[0] === '--rotate';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const directory = join(root, '.admin-credentials');
const credentialPath = join(directory, 'study-admin-credentials.txt');
const hashPath = join(directory, 'STUDY_ADMIN_PASSWORD_HASH.txt');

async function exists(path) {
  try { await stat(path); return true; } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function writePrivate(path, content, replace) {
  const temporary = `${path}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  const file = await open(temporary, 'wx', 0o600);
  try {
    await file.writeFile(content, { encoding: 'utf8' });
    await file.sync();
  } finally {
    await file.close();
  }
  await chmod(temporary, 0o600);
  try {
    if (!replace && await exists(path)) throw new Error(`Refusing to overwrite ${path}`);
    await rename(temporary, path);
    await chmod(path, 0o600);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

await mkdir(directory, { recursive: true, mode: 0o700 });
await chmod(directory, 0o700);
if (!rotate && (await exists(credentialPath) || await exists(hashPath))) {
  throw new Error('Admin credentials already exist. Use --rotate to replace them.');
}

const password = randomBytes(32).toString('base64url');
const salt = randomBytes(32);
const hash = scryptSync(password, salt, 64, {
  N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024,
});
const storedHash = `scrypt:v1:32768:8:1:${salt.toString('hex')}:${hash.toString('hex')}`;
await writePrivate(hashPath, `${storedHash}\n`, rotate);
await writePrivate(credentialPath, `Username: eudia-admin\nPassword: ${password}\n`, rotate);

process.stdout.write(`Credentials: ${credentialPath}\n`);
process.stdout.write(`Secret value file: ${hashPath}\n`);
process.stdout.write('Set STUDY_ADMIN_PASSWORD_HASH from the secret value file, then deploy studyAdminLogin. Never paste the password into source or deployment logs.\n');
if (rotate) {
  process.stdout.write('Previous password remains active until the new secret version is applied and the function is redeployed.\n');
  process.stdout.write('Existing signed-in admin sessions remain valid until the server-side eight-hour session limit.\n');
}
