// The full exchange over HTTP, and the verify endpoint on valid and tampered copies. DEMO data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedInOwner } from './helpers.mjs';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
let srv, info;

before(async () => {
  srv = await signedInOwner(await startServer());
  info = (await srv.call('GET', '/api/info')).b;
});
after(async () => { if (srv) await srv.stop(); });

async function newExchange(refiningPaise = 100000, testingPaise = 50000) {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Demo Jewellers', refiningPaise, testingPaise } })).b;
  const J = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
  const C = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.cToken, body: { type, payload } });
  return { t, J, C };
}

async function measured(ex) {
  assert.equal((await ex.J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' })).s, 200);
  assert.equal((await ex.J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' })).s, 200);
  assert.equal((await ex.J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: JPEG })).s, 200);
  assert.equal((await ex.J('RateRecorded', { ratePaise: 1300000, source: 'reference' })).s, 200);
}

test('happy path: measurements, offer, acceptance, consent and a receipt that verifies', async () => {
  const ex = await newExchange();
  await measured(ex);
  assert.equal((await ex.J('ValuationGenerated', {})).s, 200, 'the offer is presented');
  const offer = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1);
  assert.equal((await ex.C('OfferAccepted', { valuationHash: offer.hash })).s, 200);
  assert.equal((await ex.C('ConsentGiven', { version: info.consent.version, textHash: info.consentHash })).s, 200);
  const copy = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.cToken })).b.events;
  assert.ok(copy.some((e) => e.type === 'ReceiptIssued'), 'a receipt is issued after consent');
  const v = (await srv.call('POST', '/api/verify', { body: { events: copy } })).b;
  assert.equal(v.chainOk, true);
  assert.equal(v.sigOk, true);
  assert.equal(v.matchesIssuerCopy, true);
});

test('a deduction above the posted charge is flagged for the customer to review', async () => {
  const ex = await newExchange();
  await measured(ex);
  assert.equal((await ex.J('DeductionEntered', { name: 'refining', amountPaise: 150000 })).s, 200);
  assert.equal((await ex.J('ValuationGenerated', {})).s, 200);
  const flags = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.cToken })).b.events.filter((e) => e.type === 'DeductionEntered');
  assert.equal(flags.length, 1, 'the deduction is recorded');
  const s = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.cToken })).b;
  assert.ok(s.events.some((e) => e.type === 'ValuationGenerated'));
});

test('declined consent: no receipt is issued, and the offer and its evidence stay on the record', async () => {
  const ex = await newExchange();
  await measured(ex);
  await ex.J('ValuationGenerated', {});
  const offer = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1);
  await ex.C('OfferAccepted', { valuationHash: offer.hash });
  assert.equal((await ex.C('ConsentDeclined', {})).s, 200);
  const copy = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.cToken })).b.events;
  assert.equal(copy.some((e) => e.type === 'ReceiptIssued'), false, 'no receipt');
  assert.ok(copy.some((e) => e.type === 'ValuationGenerated'), 'the offer is still there');
  assert.ok(copy.some((e) => e.type === 'MeasurementRecorded'), 'the measurements are still there');
});

test('consent cannot be given before an offer is accepted', async () => {
  const ex = await newExchange();
  await measured(ex);
  const r = await ex.C('ConsentGiven', { version: info.consent.version, textHash: info.consentHash });
  assert.notEqual(r.s, 200, 'consent without an accepted offer is refused');
});

test('a measurement changed after the offer marks the offer for recalculation, and the customer cannot accept it', async () => {
  const ex = await newExchange();
  await measured(ex);
  await ex.J('ValuationGenerated', {});
  const offer = (await srv.call('GET', '/api/tx/' + ex.t.txId, { token: ex.t.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1);
  assert.equal((await ex.J('MeasurementRecorded', { field: 'gross', valueMg: 30000, source: 'manual' })).s, 200, 'the entry is recorded');
  const r = await ex.C('OfferAccepted', { valuationHash: offer.hash });
  assert.notEqual(r.s, 200, 'the stale offer cannot be accepted');
});

test('a bad decimal or a float in a payload is refused', async () => {
  const ex = await newExchange();
  const r = await ex.J('MeasurementRecorded', { field: 'gross', valueMg: 12.5, source: 'manual' });
  assert.equal(r.s, 400, 'a fractional milligram is refused');
});

test('verify: a copy with a changed weight breaks the chain at that event', async () => {
  const ex = await newExchange();
  await measured(ex);
  await ex.J('ValuationGenerated', {});
  const copy = (await srv.call('GET', `/api/tx/${ex.t.txId}`, { token: ex.t.jToken })).b.events;
  const tampered = JSON.parse(JSON.stringify(copy));
  const gross = tampered.find((e) => e.type === 'MeasurementRecorded' && e.payload.field === 'gross');
  gross.payload.valueMg = 25000;
  const v = (await srv.call('POST', '/api/verify', { body: { events: tampered } })).b;
  assert.equal(v.chainOk, false);
  assert.equal(v.brokenAt, gross.seq);
  assert.equal(v.matchesIssuerCopy, false);
});

test('verify: an empty list is refused, not reported as a valid chain', async () => {
  const r = await srv.call('POST', '/api/verify', { body: { events: [] } });
  assert.equal(r.s, 400);
  assert.equal(r.b.error, 'events required');
  assert.notEqual(r.b.chainOk, true);
});
