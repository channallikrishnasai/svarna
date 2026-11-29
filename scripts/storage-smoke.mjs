// Event storage: import of the old log, reopening, duplicate refusal, backups, and the single-server lock.
//   node scripts/storage-smoke.mjs
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openStore, acquireLock, StorageError, pruneBackups } from '../storage.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-storage-'));
const ev = (seq, type = 'TransactionCreated') => ({ txId: 'tx-1', seq, ts: new Date(Date.UTC(2026, 0, 1, 0, seq)).toISOString(), type, actor: 'jeweller', payload: { seq }, prevHash: 'GENESIS', hash: 'h' + seq, sig: 's' + seq });
try {
  // 1. The old text log, with a torn last line, is imported once and the original is kept.
  const log = path.join(DIR, 'events.jsonl');
  fs.writeFileSync(log, [ev(0), ev(1, 'ChargesFrozen')].map((e) => JSON.stringify(e)).join('\n') + '\n{"txId":"tx-1","se');
  let store = openStore(DIR);
  const m = store.migrateFrom(log);
  assert.deepEqual(m, { imported: 2, skipped: 1 });
  assert.ok(!fs.existsSync(log) && fs.existsSync(log + '.migrated'), 'original kept as a backup');
  console.log('  ✓ old log imported once: 2 events, 1 torn line skipped, original kept');

  // 2. Events survive closing and reopening, in order.
  store.insert(ev(2, 'MeasurementRecorded'));
  store.close();
  store = openStore(DIR);
  assert.deepEqual(store.loadAll().map((e) => e.seq), [0, 1, 2]);
  assert.equal(store.migrateFrom(log).imported, 0); // a second import does nothing
  console.log('  ✓ events survive a restart, in order; a second import is a no-op');

  // 3. The same (transaction, sequence) cannot be written twice.
  assert.throws(() => store.insert(ev(2)), /UNIQUE|constraint/i);
  assert.equal(store.count(), 3);
  console.log('  ✓ a duplicate event is refused and nothing changes');

  // 4. A consistent backup restores on its own and holds every event.
  const backup = store.backupTo(path.join(DIR, 'backups', 'copy.db'));
  const restoredDir = path.join(DIR, 'restored');
  fs.mkdirSync(restoredDir, { recursive: true });
  fs.copyFileSync(backup, path.join(restoredDir, 'events.db'));
  const restored = openStore(restoredDir);
  assert.equal(restored.count(), 3);
  restored.close();
  store.close();
  console.log('  ✓ backup is a consistent copy; restoring it gives all 3 events');

  // 5. One server per data folder: a live server holding the lock blocks a second one; a stale lock does not.
  const live = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
  await new Promise((ok) => setTimeout(ok, 300));
  fs.writeFileSync(path.join(DIR, 'swarna.lock'), String(live.pid));
  assert.throws(() => acquireLock(DIR), StorageError);
  live.kill();
  await new Promise((ok) => live.on('exit', ok));
  fs.writeFileSync(path.join(DIR, 'swarna.lock'), '999999'); // a process that no longer exists
  const release = acquireLock(DIR);
  assert.equal(fs.readFileSync(path.join(DIR, 'swarna.lock'), 'utf8'), String(process.pid));
  release();
  assert.ok(!fs.existsSync(path.join(DIR, 'swarna.lock')));
  console.log('  ✓ a live server blocks a second one; a stale lock is taken over and released');

  // 6. Old backups are pruned, keeping the newest.
  const bdir = path.join(DIR, 'prune');
  fs.mkdirSync(bdir, { recursive: true });
  for (const n of ['2026-01-01', '2026-01-02', '2026-01-03']) fs.writeFileSync(path.join(bdir, `swarna-${n}.db`), 'x');
  assert.deepEqual(pruneBackups(bdir, 2), ['swarna-2026-01-01.db']);
  assert.deepEqual(fs.readdirSync(bdir).sort(), ['swarna-2026-01-02.db', 'swarna-2026-01-03.db']);
  console.log('  ✓ old backups are pruned, keeping the newest');

  console.log('\nstorage: all passed');
} catch (e) {
  console.error('FAILED:', e.message); process.exitCode = 1;
} finally {
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
