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

// Written to a temporary file and renamed, so a crash never leaves a half-written file behind.
export function writeAtomic(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}

export function saveUsers(file, users) {
  writeAtomic(file, JSON.stringify(users, null, 2), 0o600);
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

// Roles: an owner manages logins and roles; staff run the counter and register but cannot change who can sign in.
export const ROLES = ['owner', 'staff'];
export const roleOf = (users, name) => users[name]?.role || 'staff';
const owners = (users) => Object.keys(users).filter((n) => roleOf(users, n) === 'owner');

// Accounts made before roles existed: the oldest login becomes the owner if no owner is set. Returns true if it changed.
export function ensureOwner(users) {
  const names = Object.keys(users);
  if (!names.length || owners(users).length) return false;
  const first = names.sort((a, b) => (users[a].created || '').localeCompare(users[b].created || ''))[0];
  users[first].role = 'owner';
  return true;
}

export function canSetRole(users, self, target, role) {
  if (roleOf(users, self) !== 'owner') return { ok: false, why: 'Only an owner can change roles.' };
  if (!ROLES.includes(role)) return { ok: false, why: 'Role must be owner or staff.' };
  if (!users[target]) return { ok: false, why: 'No such login.' };
  if (roleOf(users, target) === 'owner' && role !== 'owner' && owners(users).length === 1) return { ok: false, why: 'The shop must keep at least one owner.' };
  return { ok: true };
}

export function canRemoveAs(users, self, target) {
  if (roleOf(users, self) !== 'owner') return { ok: false, why: 'Only an owner can remove logins.' };
  if (roleOf(users, target) === 'owner' && owners(users).length === 1) return { ok: false, why: 'The shop must keep at least one owner.' };
  return canRemove(users, self, target);
}
