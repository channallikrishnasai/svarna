// Daily witness: writes the end-of-day chain head of every exchange to a file. Publishing that file somewhere the shop
// does not control (a public repository, a lender's log, a timestamping service) lets anyone check later that a
// receipt existed on that day. This script only writes the file; it publishes nothing.
//   node scripts/witness.mjs [--data <folder>] [--date YYYY-MM-DD] [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../storage.mjs';
import { sha } from '../shared/core.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.resolve(arg('--data', path.join(ROOT, 'data')));
// The shop's calendar day, not UTC: an exchange at 01:00 IST belongs to that day.
const localDay = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const date = arg('--date', localDay(new Date()));
const out = path.resolve(arg('--out', path.join(ROOT, 'witness', `${date}.json`)));

const store = openStore(data);
const events = store.loadAll().filter((e) => localDay(new Date(e.ts)) <= date);
store.close();
const last = new Map(); // txId -> last event on or before the date
for (const ev of events) if (ev.txId !== 'register') last.set(ev.txId, ev);
const heads = [...last.values()].map((e) => ({ txId: e.txId, seq: e.seq, hash: e.hash })).sort((a, b) => (a.txId < b.txId ? -1 : 1));
const digest = sha(JSON.stringify(heads));
const record = { date, generatedAt: new Date().toISOString(), exchanges: heads.length, digest, heads };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n');
console.log(`wrote ${out}`);
console.log(`exchanges: ${heads.length}, digest: ${digest}`);
console.log('Publish this file somewhere the shop does not control. Publishing is a separate step and was not done here.');
