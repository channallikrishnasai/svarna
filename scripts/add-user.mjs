// Create or reset a shop login:  node scripts/add-user.mjs <username> <password>
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, loadUsers, saveUsers } from '../auth.mjs';

const [name, pw] = process.argv.slice(2);
if (!name || !/^[a-z0-9_-]{3,30}$/i.test(name)) { console.error('username: 3–30 letters, digits, - or _'); process.exit(1); }
if (!pw || pw.length < 8) { console.error('password: at least 8 characters'); process.exit(1); }

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'users.json');
const users = loadUsers(file);
users[name.toLowerCase()] = { ...(await hashPassword(pw)), created: new Date().toISOString() };
saveUsers(file, users);
console.log(`saved login "${name.toLowerCase()}"`);
