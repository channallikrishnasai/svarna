// The off-device copy: every file is checked by SHA-256, the copy is complete only when all of them match, and the
// mirrored copy restores. DEMO data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../storage.mjs';
import { mirrorBackup, sha256, listFiles } from '../scripts/mirror.mjs';

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-' + name + '-'));

// A data folder shaped like the daily job's: the event database, and the companion files beside each backup.
function makeData() {
  const data = tmp('data');
  fs.writeFileSync(path.join(data, 'issuer.key'), 'demo-key-bytes');
  fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify({ demo: true }));
  fs.mkdirSync(path.join(data, 'frames'), { recursive: true });
  fs.writeFileSync(path.join(data, 'frames', 'a1.jpg'), Buffer.from([1, 2, 3, 4]));
  fs.writeFileSync(path.join(data, 'frames', 'b2.jpg'), Buffer.from([9, 8, 7]));
  const store = openStore(data);
  const backups = path.join(data, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  const file = store.backupTo(path.join(backups, 'swarna-demo.db'));
  const count = store.count();
  store.close();
  const companion = path.join(backups, 'swarna-demo.files');
  fs.mkdirSync(companion, { recursive: true });
  for (const f of ['issuer.key', 'users.json']) fs.copyFileSync(path.join(data, f), path.join(companion, f));
  fs.cpSync(path.join(data, 'frames'), path.join(companion, 'frames'), { recursive: true });
  return { data, file, companion, count };
}

test('every file in the mirror matches its source by SHA-256, recursively', () => {
  const src = makeData();
  const mirror = tmp('mirror');
  const { folder, files } = mirrorBackup(mirror, src.file, src.companion, src.data);
  assert.equal(files, 1 + listFiles(src.companion).length, 'the database and every companion file are counted');
  // Compare every file the source has with the copy, not just the top level.
  for (const rel of listFiles(src.companion)) {
    assert.equal(sha256(path.join(folder, path.basename(src.companion), rel)), sha256(path.join(src.companion, rel)), rel);
  }
  assert.equal(sha256(path.join(folder, path.basename(src.file))), sha256(src.file));
  // The manifest records a checksum for each file.
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  assert.equal(Object.keys(manifest).length, files);
});

test('the copy is only marked complete when it is whole: no partial folder is left behind', () => {
  const src = makeData();
  const mirror = tmp('mirror');
  mirrorBackup(mirror, src.file, src.companion, src.data);
  const entries = fs.readdirSync(mirror);
  assert.deepEqual(entries.filter((e) => e.startsWith('.partial-')), []);
  assert.equal(entries.length, 1);
});

test('the mirrored copy restores: the database opens with the same events, and the files match', () => {
  const src = makeData();
  const mirror = tmp('mirror');
  const { folder } = mirrorBackup(mirror, src.file, src.companion, src.data);
  // Restore from the mirror into a fresh folder, as a restore would.
  const restored = tmp('restored');
  fs.copyFileSync(path.join(folder, path.basename(src.file)), path.join(restored, 'events.db'));
  const store = openStore(restored);
  assert.equal(store.count(), src.count, 'the same number of events');
  store.close();
  for (const rel of listFiles(src.companion)) {
    assert.equal(sha256(path.join(folder, path.basename(src.companion), rel)), sha256(path.join(src.companion, rel)), rel);
  }
});
