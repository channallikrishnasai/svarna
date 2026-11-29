// Witness check: the daily witness file lists each exchange's last event, its digest is stable, and it
// leaves out events after its date.
//   node scripts/witness-smoke.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { newSecret, signEvent } from '../shared/core.js';
import { openStore } from '../storage.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-witness-'));
const OUT = path.join(DATA, 'witness.json');
const secret = newSecret();
const ev = (txId, seq, ts, prevHash) => signEvent({ txId, seq, ts, type: 'TransactionCreated', actor: 'jeweller', payload: { shop: 'Test' }, prevHash }, secret);
try {
  // Two exchanges on the day, and one event from the next day that must not appear in the witness.
  const a0 = ev('tx-a', 0, '2026-03-10T09:00:00.000Z', 'GENESIS');
  const a1 = ev('tx-a', 1, '2026-03-10T10:00:00.000Z', a0.hash);
  const b0 = ev('tx-b', 0, '2026-03-10T11:00:00.000Z', 'GENESIS');
  const late = ev('tx-a', 2, '2026-03-11T09:00:00.000Z', a1.hash);
  const store = openStore(DATA);
  for (const e of [a0, a1, b0, late]) store.insert(e);
  store.close();

  const run = () => execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'witness.mjs'), '--data', DATA, '--date', '2026-03-10', '--out', OUT], { encoding: 'utf8' });
  run();
  const first = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  assert.equal(first.exchanges, 2, 'the witness should list both exchanges on the day');
  assert.deepEqual(first.heads.map((h) => [h.txId, h.seq, h.hash]), [['tx-a', 1, a1.hash], ['tx-b', 0, b0.hash]], 'each exchange should be listed at its last event on or before the day');
  assert.ok(!first.heads.some((h) => h.seq === 2), 'an event from the next day must not appear');
  assert.match(first.digest, /^[0-9a-f]{64}$/);

  // Running it again gives the same digest; only the generation time changes.
  run();
  const second = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  assert.equal(second.digest, first.digest, 'the digest should not change between runs');
  console.log('  ✓ witness lists each exchange at its last event on the day, leaves out later events, and its digest is stable');
  console.log('\nwitness: all passed');
} catch (e) {
  console.error('FAILED:', e.message); process.exitCode = 1;
} finally {
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
