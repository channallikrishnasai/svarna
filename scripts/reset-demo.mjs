// Clear demo data before a rehearsal or the finale:  node scripts/reset-demo.mjs --yes [--keep-logins]
// Stop the server first. The issuer signing key is kept, so earlier downloaded receipts still verify.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (!args.includes('--yes')) {
  console.log('This deletes all transactions, receipts, frames, the register, the access log and share links.');
  console.log('Add --yes to go ahead. Add --keep-logins to keep shop accounts.');
  process.exit(1);
}
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const files = ['events.jsonl', 'sessions.json', 'access.jsonl', ...(args.includes('--keep-logins') ? [] : ['users.json'])];
for (const f of files) fs.rmSync(path.join(DATA, f), { force: true });
fs.rmSync(path.join(DATA, 'frames'), { recursive: true, force: true });
console.log('Demo data cleared' + (args.includes('--keep-logins') ? ' (logins kept).' : '. Open /login.html on the counter computer to create the owner account.'));
