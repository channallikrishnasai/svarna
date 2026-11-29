// Event storage for SWARNA: one SQLite file per data folder.
// Each event is one row, keyed by (transaction, sequence). A second row with the same key is refused, so the
// same event can never be written twice. A row is written in a single transaction, so a crash leaves either the
// whole event or none of it. The old text log is imported once and kept as a backup.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class StorageError extends Error {}

export function acquireLock(dir) {
  const file = path.join(dir, 'swarna.lock');
  try {
    fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const other = Number(fs.readFileSync(file, 'utf8'));
    let alive = false;
    try { process.kill(other, 0); alive = true; } catch { alive = false; }
    if (alive && other !== process.pid) throw new StorageError(`Another SWARNA server (process ${other}) is using this data folder. Stop it first.`);
    fs.writeFileSync(file, String(process.pid)); // a lock left by a process that is no longer running
  }
  const release = () => { try { if (fs.readFileSync(file, 'utf8') === String(process.pid)) fs.unlinkSync(file); } catch { /* already gone */ } };
  process.on('exit', release);
  return release;
}

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'events.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    txId TEXT NOT NULL, seq INTEGER NOT NULL, ts TEXT NOT NULL, type TEXT NOT NULL, actor TEXT NOT NULL,
    body TEXT NOT NULL, PRIMARY KEY (txId, seq))`);
  const check = db.prepare('PRAGMA integrity_check').get();
  if (Object.values(check)[0] !== 'ok') throw new StorageError('The event database failed its integrity check. Restore it from a backup.');
  const put = db.prepare('INSERT INTO events (txId, seq, ts, type, actor, body) VALUES (?, ?, ?, ?, ?, ?)');
  return {
    insert(ev) {
      put.run(ev.txId, ev.seq, ev.ts, ev.type, ev.actor, JSON.stringify(ev)); // throws on a duplicate (txId, seq)
    },
    loadAll() {
      return db.prepare('SELECT body FROM events ORDER BY rowid').all().map((r) => JSON.parse(r.body));
    },
    count() { return db.prepare('SELECT COUNT(*) AS n FROM events').get().n; },
    // One-time import of the old text log. Unreadable lines are skipped and counted; the old file is kept as a backup.
    migrateFrom(logFile) {
      if (!fs.existsSync(logFile) || this.count() > 0) return { imported: 0, skipped: 0 };
      let imported = 0, skipped = 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const line of fs.readFileSync(logFile, 'utf8').split('\n')) {
          if (!line) continue;
          let ev;
          try { ev = JSON.parse(line); } catch { skipped++; continue; }
          // A line that parses but lacks the fields the table needs is skipped, never allowed to stop the server.
          try { put.run(ev.txId, ev.seq, ev.ts, ev.type, ev.actor, JSON.stringify(ev)); imported++; }
          catch { skipped++; }
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      fs.renameSync(logFile, logFile + '.migrated');
      return { imported, skipped };
    },
    // A consistent copy of the whole database, safe to take while the server runs.
    backupTo(file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      return file;
    },
    close() { db.close(); },
  };
}

// Keep the newest `keep` backups in a folder and delete the rest. Backup names sort by time.
export function pruneBackups(dir, keep) {
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => /^swarna-.*\.db$/.test(f)).sort();
  const removed = files.slice(0, Math.max(0, files.length - keep));
  for (const f of removed) fs.unlinkSync(path.join(dir, f));
  return removed;
}
