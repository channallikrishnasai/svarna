// Tamper drill: a customer keeps a receipt; someone changes one stored event; the verification catches it.
// Run it with   node scripts/tamper-drill.mjs   and keep the output as the recorded drill.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { verifyChain, canon } from '../shared/core.js';
import { freePort } from './free-port.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-drill-'));
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
let srv = null, cookie = '';
const start = () => new Promise((ok, bad) => {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR, LENDER_KEY: 'x' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (d) => { log += d; if (log.includes('SWARNA running')) ok(); });
  srv.stderr.on('data', (d) => (log += d)); srv.on('exit', (c) => { if (!log.includes('SWARNA running')) bad(new Error('server did not start: ' + log)); });
});
const stop = () => new Promise((ok) => { srv.on('exit', ok); srv.kill(); });
async function call(method, p, { body, token } = {}) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(token ? { 'x-token': token } : {}) }, body: body && JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set && !set.startsWith('swarna=;')) cookie = set.split(';')[0];
  return { s: r.status, b: await r.json().catch(() => ({})) };
}
const say = (t) => console.log(t);
try {
  await start();
  await call('POST', '/api/setup', { body: { username: 'owner1', password: 'drill-owner-pass-1' } });
  await call('POST', '/api/login', { body: { username: 'owner1', password: 'drill-owner-pass-1' } });
  const t = (await call('POST', '/api/tx', { body: { shop: 'Drill Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (payload) => call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type: 'MeasurementRecorded', payload } });
  await J({ field: 'gross', valueMg: 20000, source: 'manual' });
  await J({ field: 'stones', valueMg: 2000, source: 'manual' });
  await J({ field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  await call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type: 'RateRecorded', payload: { ratePaise: 1300000 } } });
  await call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type: 'ValuationGenerated', payload: {} } });
  const offer = (await call('GET', `/api/tx/${t.txId}`, { token: t.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1).hash;
  await call('POST', `/api/tx/${t.txId}/events`, { token: t.cToken, body: { type: 'OfferAccepted', payload: { valuationHash: offer } } });
  const info = (await call('GET', '/api/info')).b;
  await call('POST', `/api/tx/${t.txId}/events`, { token: t.cToken, body: { type: 'ConsentGiven', payload: { version: info.consent.version, textHash: info.consentHash } } });
  // The customer's phone keeps a copy of the signed record.
  const phoneCopy = (await call('GET', `/api/tx/${t.txId}`, { token: t.cToken })).b;
  say('STEP 1  receipt issued and saved on the customer phone');
  const before = await call('POST', '/api/verify', { body: { events: phoneCopy.events } });
  say(`        verify on the phone: chain ${before.b.chainOk ? 'intact' : 'BROKEN'}, signature ${before.b.sigOk ? 'valid' : 'INVALID'}, matches issuer copy ${before.b.matchesIssuerCopy}`);
  assert.equal(before.b.chainOk, true); assert.equal(before.b.matchesIssuerCopy, true);

  await stop();
  // Someone with access to the data folder changes one stored value: the gross weight, from 20.000 g to 25.000 g.
  const db = new DatabaseSync(path.join(DATA_DIR, 'events.db'));
  const row = db.prepare("SELECT body FROM events WHERE txId = ? AND type = 'MeasurementRecorded' AND body LIKE '%\"field\":\"gross\"%' LIMIT 1").get(t.txId);
  const edited = JSON.parse(row.body); edited.payload.valueMg = 25000;
  db.prepare('UPDATE events SET body = ? WHERE txId = ? AND seq = ?').run(JSON.stringify(edited), t.txId, edited.seq);
  db.close();
  say(`STEP 2  one stored line changed in the data folder (event #${edited.seq}: gross ${20000 / 1000} g -> ${edited.payload.valueMg / 1000} g)`);

  // The server checks every stored event at startup, so a changed record stops it starting: the first catch.
  const refused = await start().then(() => null, (e) => e.message);
  assert.ok(refused && refused.includes('refusing to start'), 'the server should refuse to start on a changed record');
  say('STEP 3  the server, started on the changed data folder, refuses to start: a stored event fails its chain or signature check');
  // The shop's stored copy, checked directly: the chain breaks at the changed event and no longer matches the phone's copy.
  const { openStore } = await import('../storage.mjs');
  const st = openStore(DATA_DIR);
  const shopEvents = st.loadAll().filter((e) => e.txId === t.txId).sort((a, b) => a.seq - b.seq);
  st.close();
  const server = verifyChain(shopEvents, info.pub);
  const same = shopEvents.length === phoneCopy.events.length && shopEvents.every((e, i) => canon(e) === canon(phoneCopy.events[i])); // the whole event, not just its stored hash
  say(`STEP 4  the shop's stored copy checked on its own: chain ${server.chainOk ? 'intact' : 'BROKEN at event ' + server.brokenAt}, matches the copy the phone holds: ${same}`);
  // The phone's own copy is untouched, so it stays intact; the shop's changed copy is the one that breaks.
  const phoneOwn = verifyChain(phoneCopy.events, info.pub);
  assert.equal(phoneOwn.chainOk, true); assert.equal(server.chainOk, false); assert.equal(server.brokenAt, edited.seq);
  assert.equal(same, false);
  say(`RESULT  the change is caught at event #${edited.seq}: the server will not start on it, and the shop's copy fails its chain check and no longer matches the copy the customer saved.`);
} catch (e) {
  console.error('DRILL FAILED:', e.message); process.exitCode = 1;
} finally {
  if (srv && srv.exitCode === null) await stop();
  fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
