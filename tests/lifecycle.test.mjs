// The exchange lifecycle: named states, and the server refusing an event the current state does not accept. DEMO data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lifecycleOf, TRANSITIONS } from '../shared/core.js';
import { startServer, signedInOwner } from './helpers.mjs';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
let srv, info;
before(async () => { srv = await signedInOwner(await startServer()); info = (await srv.call('GET', '/api/info')).b; });
after(async () => { if (srv) await srv.stop(); });

const ev = (seq, type, payload) => ({ txId: 'demo', seq, ts: '2026-01-01T00:00:00.000Z', type, actor: 'demo', payload, hash: 'h' + seq });

test('a new exchange with no charges or measurements is open', () => {
  assert.equal(lifecycleOf([ev(0, 'TransactionCreated', { shop: 'Demo', demo: true })]), 'open');
});

test('charges and measurements move the exchange to measuring; an offer moves it to valued', () => {
  const base = [ev(0, 'TransactionCreated', { shop: 'Demo', demo: true }), ev(1, 'ChargesFrozen', { refiningPaise: 100000, testingPaise: 50000 })];
  assert.equal(lifecycleOf(base), 'measuring');
  const withOffer = [...base, ev(2, 'MeasurementRecorded', { field: 'gross', valueMg: 10000, source: 'manual' }),
    ev(3, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234' }),
    ev(4, 'RateRecorded', { ratePaise: 1300000, source: 'reference' }), ev(5, 'ValuationGenerated', { offerPaise: 1000 })];
  assert.equal(lifecycleOf(withOffer), 'valued');
  assert.equal(lifecycleOf([...withOffer, ev(6, 'OfferAccepted', { valuationHash: 'h5' })]), 'accepted');
  assert.equal(lifecycleOf([...withOffer, ev(6, 'OfferAccepted', { valuationHash: 'h5' }), ev(7, 'MeasurementRecorded', { field: 'gross', valueMg: 9000, source: 'manual' })]), 'stale', 'a change after acceptance makes it stale');
});

test('every state that accepts a consent decision is accepted; receipt accepts nothing', () => {
  assert.ok(TRANSITIONS.accepted.includes('ConsentGiven'));
  assert.ok(!TRANSITIONS.valued.includes('ConsentGiven'), 'consent cannot come before acceptance');
  assert.deepEqual(TRANSITIONS.receipt, [], 'a receipt closes the exchange');
});

test('the server refuses an offer acceptance before any offer, and consent before acceptance', async () => {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Lifecycle Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
  const C = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.cToken, body: { type, payload } });
  const refused = await C('OfferAccepted', { valuationHash: 'none' });
  assert.equal(refused.s, 400);
  assert.match(refused.b.error, /OfferAccepted is not allowed now: this exchange is measuring/);
  await J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: JPEG });
  await J('RateRecorded', { ratePaise: 1300000, source: 'reference' });
  assert.equal((await C('ConsentGiven', { version: info.consent.version, textHash: info.consentHash })).s, 400, 'consent before any offer is refused');
  assert.equal((await J('ValuationGenerated', {})).s, 200);
  assert.equal((await srv.call('GET', `/api/tx/${t.txId}`, { token: t.jToken })).b.state, 'valued');
});

test('after a receipt, the server refuses further changes', async () => {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Closed Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
  const C = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.cToken, body: { type, payload } });
  await J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: JPEG });
  await J('RateRecorded', { ratePaise: 1300000, source: 'reference' });
  const presented = await J('ValuationGenerated', {});
  assert.equal(presented.s, 200, 'the offer is presented: ' + JSON.stringify(presented.b));
  const offer = (await srv.call('GET', `/api/tx/${t.txId}`, { token: t.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1);
  assert.equal((await C('OfferAccepted', { valuationHash: offer.hash })).s, 200);
  assert.equal((await C('ConsentGiven', { version: info.consent.version, textHash: info.consentHash })).s, 200);
  const after = await srv.call('GET', `/api/tx/${t.txId}`, { token: t.cToken });
  assert.equal(after.b.state, 'receipt');
  const r = await J('MeasurementRecorded', { field: 'gross', valueMg: 30000, source: 'manual' });
  assert.equal(r.s, 400, 'a closed exchange accepts no change');
});
