// Simulated instruments (SIMULATED_INSTRUMENTS=1): a stand-in hallmarking centre and a stand-in XRF meter.
// Their answers must be stored as simulated and labelled SIMULATED on the receipt. DEMO data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedInOwner } from './helpers.mjs';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
let srv, off;

before(async () => {
  process.env.SIMULATED_INSTRUMENTS = '1';
  srv = await signedInOwner(await startServer());
  delete process.env.SIMULATED_INSTRUMENTS;
  off = await signedInOwner(await startServer());
});
after(async () => { if (srv) await srv.stop(); if (off) await off.stop(); });

async function exchange(s) {
  const t = (await s.call('POST', '/api/tx', { body: { shop: 'Demo Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (type, payload) => s.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
  assert.equal((await J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' })).s, 200);
  assert.equal((await J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' })).s, 200);
  const events = async () => (await s.call('GET', `/api/tx/${t.txId}`, { token: t.jToken })).b.events;
  return { J, events };
}
const purity = (evs) => evs.filter((e) => e.type === 'MeasurementRecorded' && e.payload.field === 'fineness').at(-1)?.payload;

test('info says the instruments are simulated', async () => {
  const i = (await srv.call('GET', '/api/info')).b;
  assert.equal(i.simulated, true);
  assert.equal(i.huidService, 'simulator');
  assert.equal(i.simHallmarks.HM1234, 916);
  assert.equal((await off.call('GET', '/api/info')).b.simulated, false);
});

test('a known HUID with its own purity is confirmed, and the receipt label says SIMULATED', async () => {
  const ex = await exchange(srv);
  assert.equal((await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'hm1234', frame: JPEG })).s, 200);
  const evs = await ex.events();
  assert.deepEqual(purity(evs).huidCheck, { result: 'matches', simulated: true });
  assert.equal((await ex.J('RateRecorded', { ratePaise: 1300000, source: 'reference' })).s, 200);
  assert.equal((await ex.J('ValuationGenerated', {})).s, 200);
  const line = (await ex.events()).at(-1).payload.lines.find((l) => l.key === 'fineness');
  assert.match(line.source, /SIMULATED hallmarking centre/);
});

test('an unknown HUID, or a purity that disagrees with the record, is refused', async () => {
  const ex = await exchange(srv);
  const unknown = await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'ZZ99ZZ', frame: JPEG });
  assert.equal(unknown.s, 400);
  assert.match(unknown.b.error, /not found by the SIMULATED hallmarking centre/);
  const wrong = await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'EF34GH', frame: JPEG });
  assert.equal(wrong.s, 400);
  assert.match(wrong.b.error, /records HUID EF34GH as 750, not 916/);
  assert.equal(purity(await ex.events()), undefined, 'nothing was recorded');
});

test('the simulated meter reads near the sample grade, never below it, and labels itself', async () => {
  const ex = await exchange(srv);
  assert.equal((await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'meter', simulated: true, compositionBp: { au: 9999 } })).s, 200);
  const p = purity(await ex.events());
  assert.equal(p.value, 916);
  assert.equal(p.simulated, true);
  const c = p.compositionBp;
  assert.ok(c.au >= 9160 && c.au <= 9185, `gold ${c.au} bp`);
  assert.equal(c.au + c.ag + c.cu + c.zn, 10000);
  assert.equal((await ex.J('RateRecorded', { ratePaise: 1300000, source: 'reference' })).s, 200);
  assert.equal((await ex.J('ValuationGenerated', {})).s, 200, 'a labelled simulated reading can price a demo offer');
  const line = (await ex.events()).at(-1).payload.lines.find((l) => l.key === 'fineness');
  assert.match(line.source, /^SIMULATED karat meter reading/);
});

test('with the simulators off: no simulated meter, and HUIDs are recorded as entered', async () => {
  const ex = await exchange(off);
  const r = await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'meter', simulated: true });
  assert.equal(r.s, 400);
  assert.match(r.b.error, /simulated instruments are off/);
  assert.equal((await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'ZZ99ZZ', frame: JPEG })).s, 200);
  assert.equal(purity(await ex.events()).huidCheck, undefined);
  assert.equal((await off.call('POST', '/api/huid/check', { body: { huid: 'HM1234' } })).b.status, 'not connected');
});

test('the register records a simulated check under its own method', async () => {
  const reg = (await srv.call('GET', '/api/register/session')).b.token;
  const R = (type, payload) => srv.call('POST', '/api/register/events', { token: reg, body: { type, payload, cid: crypto.randomUUID() } });
  assert.equal((await R('StockAdded', { huid: 'KA22AU', item: 'Coin', mg: 10000, fineness: 999 })).s, 200);
  const ans = (await srv.call('POST', '/api/huid/check', { body: { huid: 'KA22AU', fineness: 999 } })).b;
  assert.equal(ans.status, 'checked');
  assert.equal(ans.result, 'matches');
  assert.equal(ans.simulated, true);
  assert.equal((await R('HUIDChecked', { huid: 'KA22AU', result: ans.result, method: 'simulated' })).s, 200);
  const item = (await srv.call('GET', '/api/register/ledger', { token: reg })).b.stock.find((s) => s.huid === 'KA22AU');
  assert.equal(item.lastCheck.method, 'simulated');
});
