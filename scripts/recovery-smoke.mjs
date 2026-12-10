// Crash recovery: a torn last line in the event log must not stop the server starting, and the damage is reported.
//   node scripts/recovery-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-recovery-'));
const PORT = await freePort();
// A complete-looking line followed by a torn one, as a crash in the middle of a write would leave it.
// The valid event is genuinely signed with this data folder's key, so the startup check accepts it.
const { newSecret, signEvent } = await import('../shared/core.js');
const secret = newSecret();
fs.writeFileSync(path.join(DATA_DIR, 'issuer.key'), secret, { mode: 0o600 });
const good = signEvent({ txId: 'abc', seq: 0, ts: '2026-01-01T00:00:00.000Z', type: 'TransactionCreated', actor: 'jeweller', payload: { shop: 'Test' }, prevHash: 'GENESIS' }, secret);
fs.writeFileSync(path.join(DATA_DIR, 'events.jsonl'), JSON.stringify(good) + '\n{"txId":"ab');
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR, LENDER_KEY: 'x' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
try {
  for (let i = 0; i < 60 && !log.includes('SWARNA running'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(log.includes('SWARNA running'), 'server did not start after a torn line:\n' + log);
  assert.ok(log.includes('unreadable line'), 'the skipped line was not reported:\n' + log);
  const h = await fetch(`http://127.0.0.1:${PORT}/api/health`);
  assert.equal(h.status, 200);
  const health = await h.json();
  assert.equal(health.transactions, 1, 'the valid event before the torn line did not survive the restart');
  console.log('  ✓ torn log line skipped with a warning; server starts and answers');
  console.log('\nrecovery: all passed');
} catch (e) {
  console.error('FAILED:', e.message); process.exitCode = 1;
} finally {
  srv.kill(); fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // Windows keeps the database file locked for a moment
}
