// Shared helpers for the node:test suites: a throwaway server on its own data folder, and a small HTTP client.
// Every number and name used here is DEMO data.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from '../scripts/free-port.mjs';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// Start the server on a port nobody else is using. Suites run in parallel, so two can pick the same random
// port: when a start fails with "address already in use", the next port is tried.
async function launch(dataDir, port) {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, LENDER_KEY: 'test-lender-key', GEMINI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100 && !log.includes('SWARNA running') && !log.includes('EADDRINUSE'); i++) await new Promise((r) => setTimeout(r, 100));
  return { proc, log, started: log.includes('SWARNA running') };
}

export async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-test-'));
  let port = 0, attempt = null;
  for (let tries = 0; tries < 12; tries++) {
    port = await freePort();
    attempt = await launch(dataDir, port);
    if (attempt.started) break;
    attempt.proc.kill();
  }
  if (!attempt.started) { fs.rmSync(dataDir, { recursive: true, force: true }); throw new Error('server did not start:\n' + attempt.log); }
  const { proc, log: logText } = attempt;
  const base = `http://127.0.0.1:${port}`;
  let log = logText;
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  let cookie = '';
  const call = async (method, p, { body, token } = {}) => {
    const r = await fetch(base + p, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(token ? { 'x-token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = r.headers.get('set-cookie');
    if (set && set.startsWith('swarna=') && !set.startsWith('swarna=;')) cookie = set.split(';')[0];
    return { s: r.status, b: await r.json().catch(() => ({})) };
  };
  const stop = () => new Promise((ok) => { proc.on('exit', ok); proc.kill(); }).then(() => {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  });
  return { base, dataDir, call, stop, log: () => log };
}

// An owner account and a signed-in session on a fresh server.
export async function signedInOwner(srv, password = 'test-owner-pass-1') {
  const setup = await srv.call('POST', '/api/setup', { body: { username: 'owner1', password } });
  if (setup.s !== 200) throw new Error('setup failed');
  const login = await srv.call('POST', '/api/login', { body: { username: 'owner1', password } });
  if (login.s !== 200) throw new Error('login failed');
  return srv;
}
