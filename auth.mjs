// Shop accounts for the Partner Console and Register. Passwords are stored as scrypt hashes, never in plain text.
// Customers do not log in: they join with the link on the counter QR.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const scrypt = (pw, salt) => new Promise((ok, fail) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? fail(e) : ok(k))));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('hex'), hash: (await scrypt(pw, salt)).toString('hex') };
}

export async function checkPassword(pw, user) {
  const got = await scrypt(pw, Buffer.from(user.salt, 'hex'));
  const want = Buffer.from(user.hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export function loadUsers(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

export function saveUsers(file, users) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(users, null, 2), { mode: 0o600 });
}

// Five wrong passwords lock that username for a minute. The lock is per username, not per address.
const fails = new Map();
export function locked(name) {
  const f = fails.get(name);
  return !!f && f.count >= 5 && Date.now() < f.until;
}
export function failed(name) {
  const f = fails.get(name) || { count: 0, until: 0 };
  f.count += 1; if (f.count >= 5) f.until = Date.now() + 60_000;
  fails.set(name, f);
}
export const cleared = (name) => fails.delete(name);

// Staff rules: you cannot remove yourself, and the shop always keeps one login.
export function canRemove(users, self, target) {
  if (target === self) return { ok: false, why: 'You cannot remove the account you are signed in with.' };
  if (!users[target]) return { ok: false, why: 'No such login.' };
  if (Object.keys(users).length <= 1) return { ok: false, why: 'The shop must keep at least one login.' };
  return { ok: true };
}
export const validName = (n) => /^[a-z0-9_-]{3,30}$/.test(n);
