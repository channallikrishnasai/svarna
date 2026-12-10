// An insecure production configuration must not start. Every value here is DEMO data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { freePort } from '../scripts/free-port.mjs';

// Starts server.js with the given environment; resolves with how it ended or that it came up.
async function boot(env) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-prod-'));
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(await freePort()), DATA_DIR: dataDir, GEMINI_API_KEY: '', PUBLIC_URL: '', ...env },
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d)); proc.stderr.on('data', (d) => (log += d));
  const result = await new Promise((ok) => {
    proc.on('exit', (code) => ok({ started: false, code }));
    const t = setInterval(() => { if (log.includes('SWARNA running')) { clearInterval(t); ok({ started: true }); } }, 50);
    setTimeout(() => { clearInterval(t); ok({ started: log.includes('SWARNA running'), timeout: true }); }, 10_000);
  });
  if (proc.exitCode === null) { const gone = new Promise((r) => proc.on('exit', r)); proc.kill(); await gone; }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  return { ...result, log };
}

test('production refuses to start without an https PUBLIC_URL', async () => {
  for (const PUBLIC_URL of ['', 'http://swarna.example.org']) {
    const r = await boot({ PUBLIC_URL });
    assert.equal(r.started, false, `started with PUBLIC_URL="${PUBLIC_URL}"`);
    assert.notEqual(r.code, 0);
    assert.match(r.log, /Production requires PUBLIC_URL/);
  }
});

test('production starts with an https PUBLIC_URL, and development needs none', async () => {
  assert.equal((await boot({ PUBLIC_URL: 'https://swarna.example.org' })).started, true);
  assert.equal((await boot({ NODE_ENV: 'development' })).started, true);
});
