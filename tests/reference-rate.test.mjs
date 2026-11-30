// The published reference rate: recorded separately, compared with the rate used, and never changing the offer. DEMO data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { valuate, rateCheck, RATE_BAND_PCT } from '../shared/core.js';
import { startServer, signedInOwner } from './helpers.mjs';

const ev = (seq, type, payload) => ({ txId: 'demo', seq, ts: '2026-01-01T00:00:00.000Z', type, actor: 'demo', payload, hash: 'h' + seq });

test('the shop rate is compared with the published reference, as a percentage', () => {
  const s = valuate([ev(0, 'RateRecorded', { ratePaise: 1270000, source: 'ibja' }), ev(1, 'ReferenceRateRecorded', { ratePaise: 1263000, publishedBy: 'IBJA', publishedDate: '2026-11-27' })]);
  assert.equal(s.rateCheck.differencePct, 0.6, 'the shop rate is 0.6% above the reference');
  assert.equal(s.rateCheck.withinBand, true, 'within the DEMO band of ' + RATE_BAND_PCT + '%');
});

test('a difference above the band is shown for a person to check', () => {
  const c = rateCheck({ rate: { ratePaise: 1300000 }, reference: { ratePaise: 1263000, publishedBy: 'IBJA', publishedDate: '2026-11-27' } });
  assert.equal(c.differencePct, 2.9);
  assert.equal(c.withinBand, false);
});

test('without a reference there is no comparison', () => {
  assert.equal(valuate([ev(0, 'RateRecorded', { ratePaise: 1263000, source: 'ibja' })]).rateCheck, null);
});

test('recording a reference does not make an offer stale', () => {
  const s = valuate([
    ev(0, 'RateRecorded', { ratePaise: 1263000, source: 'ibja' }),
    ev(1, 'ValuationGenerated', { offerPaise: 100 }),
    ev(2, 'ReferenceRateRecorded', { ratePaise: 1263000, publishedBy: 'IBJA', publishedDate: '2026-11-27' }),
  ]);
  assert.equal(s.stale, false);
});

let srv;
before(async () => { srv = await signedInOwner(await startServer()); });
after(async () => { if (srv) await srv.stop(); });

test('the server refuses a reference without a publisher, or with a future or missing date', async () => {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Ref Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type: 'ReferenceRateRecorded', payload } });
  assert.equal((await J({ ratePaise: 1263000, publishedBy: '', publishedDate: '2026-11-27' })).s, 400, 'no publisher');
  assert.equal((await J({ ratePaise: 1263000, publishedBy: 'IBJA' })).s, 400, 'no date');
  assert.equal((await J({ ratePaise: 1263000, publishedBy: 'IBJA', publishedDate: '2999-01-01' })).s, 400, 'a future date');
  assert.equal((await J({ ratePaise: 12630, publishedBy: 'IBJA', publishedDate: '2026-11-27' })).s, 400, 'a per-10-gram or per-kg figure');
  const ok = await J({ ratePaise: 1263000, publishedBy: 'IBJA', publishedDate: '2026-11-27' });
  assert.equal(ok.s, 200, 'a valid reference is recorded');
  const state = (await srv.call('GET', `/api/tx/${t.txId}`, { token: t.jToken })).b;
  assert.equal(state.events.at(-1).payload.publishedBy, 'IBJA');
});
