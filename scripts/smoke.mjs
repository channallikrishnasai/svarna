// End-to-end smoke test over HTTP on a throwaway data folder. Never touches the demo data.
//   node scripts/smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { consentHash, CONSENT, verifyChain } from '../shared/core.js';
import { freePort } from './free-port.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-smoke-'));
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const LENDER_KEY = 'smoke-lender-key';

const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR, LENDER_KEY }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));

let cookie = '';
async function call(method, p, { body, token, headers = {} } = {}) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(token ? { 'x-token': token } : {}), ...headers }, body: body && JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  return { s: r.status, b: await r.json().catch(() => ({})) };
}
const step = (name) => console.log('  ✓ ' + name);

try {
  for (let i = 0; i < 50 && !log.includes('SWARNA running'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(log.includes('SWARNA running'), 'server did not start:\n' + log);

  // First run: owner created from the counter computer.
  assert.equal((await call('GET', '/api/setup')).b.needed, true);
  assert.equal((await call('POST', '/api/setup', { body: { username: 'owner1', password: 'short' } })).s, 400);
  assert.equal((await call('POST', '/api/setup', { body: { username: 'owner1', password: 'smoke-owner-pass' } })).s, 200);
  assert.equal((await call('POST', '/api/setup', { body: { username: 'second', password: 'smoke-owner-pass' } })).s, 403);
  step('first-run setup creates one owner, then closes');

  assert.equal((await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).s, 401);
  assert.equal((await call('POST', '/api/login', { body: { username: 'owner1', password: 'smoke-owner-pass' } })).s, 200);
  step('counter sessions need sign-in');

  const tx = (await call('POST', '/api/tx', { body: { shop: 'Smoke Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = tx.jToken, C = tx.cToken, ev = (t, type, payload, cid) => call('POST', `/api/tx/${tx.txId}/events`, { token: t, body: { type, payload, cid } });
  assert.equal((await ev(J, 'MeasurementRecorded', { field: 'gross', valueMg: 0, source: 'manual' })).s, 400);
  step('a zero gross weight is refused');
  await ev(J, 'MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await ev(J, 'MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await ev(J, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  assert.equal((await ev(J, 'RateRecorded', { ratePaise: 1300000 }, 'cid-rate')).b.ok, true);
  assert.equal((await ev(J, 'RateRecorded', { ratePaise: 1300000 }, 'cid-rate')).b.duplicate, true);
  step('a retried offline draft is not written twice');

  await ev(J, 'DeductionEntered', { name: 'refining', amountPaise: 200000 });
  let evs = (await call('GET', `/api/tx/${tx.txId}`, { token: C })).b.events;
  assert.ok(evs.some((e) => e.type === 'DeductionFlagged'));
  assert.equal((await ev(C, 'DRSRequested', { name: 'refining' })).s, 200);
  await ev(J, 'DeductionEntered', { name: 'refining', amountPaise: 100000 });
  step('unusual deduction flagged, DRS requested, corrected');

  assert.equal((await ev(C, 'RateRecorded', { ratePaise: 1 })).s, 400);
  step('customer link cannot enter jeweller values');

  await ev(J, 'ValuationGenerated', {});

  // The offer waits for the review: the counter explains it, and the customer accepts that explanation first.
  const resp = await call('POST', `/api/drs/${tx.txId}/respond`, { body: { name: 'refining', text: 'The re-test fee applies for this piece.' } }); assert.equal(resp.s, 200, JSON.stringify(resp.b));
  const dec = await ev(C, 'DRSCustomerDecision', { name: 'refining', decision: 'accepted' }); assert.equal(dec.s, 200, JSON.stringify(dec.b));
  evs = (await call('GET', `/api/tx/${tx.txId}`, { token: C })).b.events;
  const offer = evs.filter((e) => e.type === 'ValuationGenerated').at(-1);
  assert.equal(offer.payload.offerPaise, 21284400);
  assert.equal((await ev(C, 'OfferAccepted', { valuationHash: offer.hash })).s, 200);
  assert.equal((await ev(C, 'ConsentGiven', { version: CONSENT.version, textHash: consentHash() })).s, 200);
  step('offer ₹2,12,844 accepted, consent recorded, receipt issued');

  const shared = (await call('POST', `/api/tx/${tx.txId}/share`, { token: C, body: {} })).b, share = shared.s;
  assert.ok(Math.abs(shared.exp - Date.now() - 2 * 3600_000) < 60_000, 'a share link lives 2 hours');
  assert.equal((await call('GET', `/api/tx/${tx.txId}/receipt`, { headers: { 'x-share': share } })).s, 200);
  assert.equal((await call('GET', `/api/tx/${tx.txId}/receipt`, { headers: { 'x-share': 'wrong' } })).s, 403);
  assert.equal((await call('GET', `/api/tx/${tx.txId}/receipt?s=${share}`)).s, 403, 'a share token in the address is ignored');
  step('share link works; a wrong link is refused');

  const L = (s, key) => call('GET', `/api/lender/receipt/${tx.txId}`, { headers: { 'x-share': s, ...(key ? { 'x-lender-key': key } : {}) } });
  assert.equal((await L(share)).s, 403);
  assert.equal((await L(share, 'wrong-key')).s, 403);
  assert.equal((await L('wrong', LENDER_KEY)).s, 403);
  const lent = await L(share, LENDER_KEY);
  assert.equal(lent.s, 200);
  assert.ok(lent.b.verify.chainOk && lent.b.verify.sigOk);
  assert.ok(verifyChain(lent.b.events, lent.b.pub).sigOk);
  step('lender needs key AND customer share; chain and signature verify');

  const access = (await call('GET', '/api/access?route=lender')).b.rows;
  assert.equal(access.filter((r) => r.granted).length, 1);
  assert.ok(access.filter((r) => !r.granted).length >= 1);
  step('every lender read is in the access log');

  assert.equal((await call('POST', '/api/staff', { body: { username: 'clerk', password: 'smoke-clerk-pass', role: 'staff' } })).s, 200);
  await call('POST', '/api/logout');
  await call('POST', '/api/login', { body: { username: 'clerk', password: 'smoke-clerk-pass' } });
  assert.equal((await call('GET', '/api/register/session')).s, 403);
  assert.equal((await call('GET', '/api/access')).s, 403);
  assert.equal((await call('POST', '/api/staff', { body: { username: 'x123', password: 'smoke-clerk-pass' } })).s, 400);
  assert.equal((await call('POST', '/api/tx', { body: { refiningPaise: 1, testingPaise: 1 } })).s, 200);
  step('staff run the counter but cannot open register, log or staff changes');

  assert.equal((await call('GET', '/api/health')).b.ok, true);
  step('health check answers');
  console.log('\nsmoke: all passed');
} catch (e) {
  console.error('\nsmoke FAILED:', e.message);
  process.exitCode = 1;
} finally {
  srv.kill();
  fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // Windows keeps the database file locked for a moment
}
