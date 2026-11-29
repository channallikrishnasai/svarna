// Daily job: a consistent backup of the event database, pruning old copies, and today's witness file.
//   node scripts/daily.mjs [--data <folder>] [--keep 30]
// Schedule it with Windows Task Scheduler, once a day, for example:
//   node C:\path\to\svarna\scripts\daily.mjs --data C:\path\to\svarna\data
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, pruneBackups } from '../storage.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.resolve(arg('--data', path.join(ROOT, 'data')));
const keep = Number(arg('--keep', '30'));
const backups = path.join(data, 'backups');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const store = openStore(data);
const file = store.backupTo(path.join(backups, `swarna-${stamp}.db`));
const events = store.count();
store.close();
const removed = pruneBackups(backups, keep);
console.log(`backup: ${file} (${events} events)`);
console.log(`pruned: ${removed.length} older backup(s), keeping the newest ${keep}`);
// The witness file for today, from the same data.
const witnessDay = new Date().toISOString().slice(0, 10);
const { execFileSync } = await import('node:child_process');
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'witness.mjs'), '--data', data, '--date', witnessDay, '--out', path.join(data, 'witness', `${witnessDay}.json`)], { stdio: 'inherit' });
