// The off-device copy of a daily backup. Every file is compared with its source by SHA-256, recursively,
// before the copy is marked complete. The copy is written to a temporary folder and renamed into place only
// when every file matches, so a half-written copy never looks finished.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// Every file under a folder, as paths relative to it, sorted.
export function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else if (e.isFile()) out.push(path.relative(base, p));
  }
  return out.sort();
}

// Copies the event backup and its companion folder into mirrorDir. Returns the final folder, or throws.
// A mismatch throws and leaves no finished copy behind.
export function mirrorBackup(mirrorDir, dbFile, companionDir, dataDir) {
  const dest = path.resolve(mirrorDir);
  // A different folder on the same drive is not a second disk; say so rather than let it pass.
  if (path.parse(dest).root.toLowerCase() === path.parse(path.resolve(dataDir)).root.toLowerCase()) {
    console.warn('WARNING: the off-device folder is on the same drive as the data folder. It may be the same physical disk; choose another disk.');
  }
  fs.mkdirSync(dest, { recursive: true });
  const name = path.basename(dbFile, '.db');
  const tmp = path.join(dest, '.partial-' + name);
  const final = path.join(dest, name);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const dbName = path.basename(dbFile), compName = path.basename(companionDir);
    fs.copyFileSync(dbFile, path.join(tmp, dbName));
    fs.cpSync(companionDir, path.join(tmp, compName), { recursive: true });
    // Every file, recursively: the event backup, and every file in the companion folder (frames, logos, keys, logins).
    const pairs = [[dbFile, path.join(tmp, dbName)]];
    for (const rel of listFiles(companionDir)) pairs.push([path.join(companionDir, rel), path.join(tmp, compName, rel)]);
    const manifest = {};
    for (const [src, dst] of pairs) {
      const h = sha256(src);
      if (sha256(dst) !== h) throw new Error('checksum differs for ' + path.relative(tmp, dst));
      manifest[path.relative(tmp, dst).split(path.sep).join('/')] = h;
    }
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 1));
    fs.rmSync(final, { recursive: true, force: true });
    fs.renameSync(tmp, final);
    return { folder: final, files: pairs.length };
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}
