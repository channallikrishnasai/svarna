// Daily job: a consistent backup of the event database, pruning old copies, today's witness file,
// and, when --publish is given, that witness file committed and pushed to the public witness repository.
//   node scripts/daily.mjs [--data <folder>] [--keep 30] [--publish <witness repository clone> --publish-remote <its origin URL>]
// The publish step refuses to run unless the clone's origin is exactly --publish-remote, and the clone has no
// changes outside witness/. Schedule it with Windows Task Scheduler, once a day, for example:
//   node C:\path\to\svarna\scripts\daily.mjs --publish C:\Users\chann\svarna-witness --publish-remote https://github.com/channallikrishnasai/svarna-witness.git
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { openStore, pruneBackups } from '../storage.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = path.resolve(arg('--data', path.join(ROOT, 'data')));
const keep = Number(arg('--keep', '30'));
const publish = arg('--publish', null);
const publishRemote = arg('--publish-remote', null);
// Refuse before doing anything if publishing is asked for without the remote it must go to.
if (publish && !publishRemote) { console.error('refusing: --publish needs --publish-remote with the expected origin URL'); process.exit(1); }
const backups = path.join(data, 'backups');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const store = openStore(data);
const file = store.backupTo(path.join(backups, `swarna-${stamp}.db`));
const events = store.count();
store.close();
const removed = pruneBackups(backups, keep);
console.log(`backup: ${file} (${events} events)`);
console.log(`pruned: ${removed.length} older backup(s), keeping the newest ${keep}`);
// The witness file for today, from the same data. The shop's calendar day (local time), matching witness.mjs.
const now = new Date();
const witnessDay = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const witnessFile = path.join(data, 'witness', `${witnessDay}.json`);
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'witness.mjs'), '--data', data, '--date', witnessDay, '--out', witnessFile], { stdio: 'inherit' });

// Publishing: copy the day's file into the witness repository clone, commit it, and push. A failure here
// exits non-zero so the scheduler's history shows it; the backup and the local witness file are already written.
if (publish) {
  const repo = path.resolve(publish);
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'inherit' });
  const gitOut = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  // The clone must push to the expected place, and nothing outside witness/ may be pending in it.
  const origin = gitOut('remote', 'get-url', 'origin').replace(/\.git$/, '');
  if (origin !== publishRemote.replace(/\.git$/, '')) { console.error(`refusing to publish: the clone's origin is ${origin}, not ${publishRemote}`); process.exit(1); }
  const stray = gitOut('status', '--porcelain').split('\n').filter((l) => l && !/ witness\//.test(l));
  if (stray.length) { console.error(`refusing to publish: the clone has changes outside witness/: ${stray.join('; ')}`); process.exit(1); }
  git('pull', '--rebase', '--quiet');
  const target = path.join(repo, 'witness', `${witnessDay}.json`);
  // witness.mjs stamps generatedAt on every run, so compare the digest, not the bytes.
  const digestOf = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).digest; } catch { return null; } };
  if (digestOf(target) === digestOf(witnessFile)) {
    console.log(`published: witness/${witnessDay}.json is already up to date`);
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(witnessFile, target);
    git('add', 'witness');
    git('-c', 'user.name=SWARNA witness', '-c', 'user.email=svarna@users.noreply.github.com', 'commit', '-q', '-m', `Witness ${witnessDay}`);
    git('push', '--quiet');
    console.log(`published: witness/${witnessDay}.json`);
  }
}
