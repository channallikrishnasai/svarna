// A shop's own pricing terms: a 22K board rate, a melting percentage, and a lower price for cash. DEMO figures only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { valuate, sourceLabel, postedText } from '../shared/core.js';
import { startServer, signedInOwner } from './helpers.mjs';

const ev = (seq, type, payload) => ({ txId: 'demo', seq, ts: '2026-01-01T09:00:00.000Z', type, actor: 'demo', payload, hash: 'h' + seq });
const fold = ({ charges = {}, rate = { ratePaise: 1263000 }, fineness = 916, more = [] } = {}) => valuate([
  ['TransactionCreated', { shop: 'Demo', demo: true }],
  ['ChargesFrozen', { refiningPaise: 100000, testingPaise: 50000, ...charges }],
  ['MeasurementRecorded', { field: 'gross', valueMg: 20120, source: 'manual' }],
  ['MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' }],
  ['MeasurementRecorded', { field: 'fineness', value: fineness, source: 'hallmark', huid: 'HM1234' }],
  ['RateRecorded', { source: 'reference', ...rate }],
  ...more,
].map(([type, payload], i) => ev(i, type, payload)));

test('a 22K rate prices a 916 piece at exactly net weight × rate, not at purity twice over', () => {
  assert.equal(fold({ rate: { ratePaise: 1157000, basis: 916 } }).goldPaise, 18120 * 1157000 / 1000);
});
test('a 22K rate prices a purer or lower piece in proportion to its purity', () => {
  assert.equal(fold({ rate: { ratePaise: 1157000, basis: 916 }, fineness: 750 }).goldPaise, Math.round(18.12 * 1157000 * 750 / 916));
});
test('a rate with no basis, as in older receipts, is still a 24K rate and nothing else changes', () => {
  const s = fold();
  assert.equal(s.goldPaise, 20963173);
  assert.equal(s.offerPaise, 20813173);
  assert.deepEqual(s.lines.map((l) => l.key), ['gross', 'stones', 'net', 'fineness', 'fine', 'rate', 'value', 'ded:refining', 'ded:testing', 'offer']);
});
test('a 22K rate is compared with a 24K reference on the same footing, and is labelled', () => {
  const s = fold({ rate: { ratePaise: 1156908, basis: 916 }, more: [['ReferenceRateRecorded', { ratePaise: 1263000, publishedBy: 'IBJA', publishedDate: '2026-11-27' }]] });
  assert.equal(s.rateCheck.differencePct, 0);
  assert.match(sourceLabel({ source: 'reference', basis: 916 }), /^22K \(916\) rate entered by the shop/);
});

test('the posted melting percentage is taken from the gold value without a flag', () => {
  const s = fold({ charges: { meltingBp: 200 } });
  assert.equal(s.ded.melting.amountPaise, 419263); // 2% of ₹2,09,631.73
  assert.equal(s.flags.length, 0);
  assert.equal(s.offerPaise, 20963173 - 150000 - 419263);
  assert.match(postedText(s), /melting 2% of the gold value/);
});
test('a melting percentage above the posted one is flagged, at the posted one it is not', () => {
  const over = fold({ charges: { meltingBp: 200 }, more: [['DeductionEntered', { name: 'melting', bp: 250, source: 'manual' }]] });
  assert.equal(over.flags.length, 1);
  assert.deepEqual([over.flags[0].posted, over.flags[0].entered, over.flags[0].postedPct, over.flags[0].enteredPct], [419263, 524079, 2, 2.5]);
  assert.equal(fold({ charges: { meltingBp: 200 }, more: [['DeductionEntered', { name: 'melting', bp: 200, source: 'manual' }]] }).flags.length, 0);
});
test('melting that was never posted is flagged', () => {
  assert.match(fold({ more: [['DeductionEntered', { name: 'melting', bp: 100, source: 'manual' }]] }).flags[0].rule, /^R2/);
});
test('a melting charge follows the gold value when the rate changes', () => {
  assert.equal(fold({ charges: { meltingBp: 200 }, more: [['RateRecorded', { ratePaise: 1000000, source: 'reference' }]] }).ded.melting.amountPaise, 331958);
});

test('with a cash difference posted, no offer is shown until cash or exchange is recorded', () => {
  const s = fold({ charges: { cashPaisePerGram: 20000 } });
  assert.equal(s.offerPaise, null);
  assert.equal(s.needsSettlement, true);
  assert.ok(!s.lines.some((l) => l.key === 'offer'));
});
test('cash takes the posted difference off the net weight; exchange does not; changing back removes it', () => {
  const charges = { cashPaisePerGram: 20000 };
  const cash = ['SettlementRecorded', { mode: 'cash' }], exchange = ['SettlementRecorded', { mode: 'exchange' }];
  const c = fold({ charges, more: [cash] });
  assert.equal(c.lines.find((l) => l.key === 'ded:cash').value, -362400); // ₹200 × 18.120 g
  assert.equal(c.offerPaise, 20813173 - 362400);
  assert.equal(c.flags.length, 0);
  assert.equal(fold({ charges, more: [exchange] }).offerPaise, 20813173);
  assert.equal(fold({ charges, more: [cash, exchange] }).offerPaise, 20813173);
});

let srv;
before(async () => { srv = await signedInOwner(await startServer()); });
after(async () => { if (srv) await srv.stop(); });
const open = async (extra) => {
  const r = await srv.call('POST', '/api/tx', { body: { shop: 'Terms Jewellers', refiningPaise: 100000, testingPaise: 50000, ...extra } });
  const send = (token) => (type, payload) => srv.call('POST', `/api/tx/${r.b.txId}/events`, { token, body: { type, payload } });
  return { r, J: send(r.b.jToken), C: send(r.b.cToken), state: async () => valuate((await srv.call('GET', `/api/tx/${r.b.txId}`, { token: r.b.jToken })).b.events) };
};
const measure = async (J) => {
  await J('MeasurementRecorded', { field: 'gross', valueMg: 20120, source: 'manual' });
  await J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
};

test('the server refuses terms outside their limits', async () => {
  for (const bad of [{ meltingBp: 1001 }, { meltingBp: -1 }, { meltingBp: 2.5 }, { cashPaisePerGram: 100001 }, { cashPaisePerGram: 'x' }]) assert.equal((await open(bad)).r.s, 400, JSON.stringify(bad));
});

test('a whole exchange on a 22K rate, melting percentage and cash, through review to a signed receipt', async () => {
  const x = await open({ meltingBp: 200, cashPaisePerGram: 20000 });
  assert.equal(x.r.s, 200);
  assert.equal((await x.J('DeductionEntered', { name: 'melting', bp: 250 })).s, 400, 'a percentage needs a gold value first');
  await measure(x.J);
  assert.equal((await x.J('RateRecorded', { ratePaise: 1157000, basis: 22 })).s, 400, 'an unknown basis');
  assert.equal((await x.J('RateRecorded', { ratePaise: 1157000, basis: 916 })).s, 200);
  const early = await x.J('ValuationGenerated', {});
  assert.equal(early.s, 400); assert.match(early.b.error, /exchanging or taking cash/);
  assert.equal((await x.J('SettlementRecorded', { mode: 'toString' })).s, 400);
  assert.equal((await x.C('SettlementRecorded', { mode: 'cash' })).s, 400, 'only the counter records it');
  assert.equal((await x.J('SettlementRecorded', { mode: 'cash' })).s, 200);
  assert.equal((await x.J('DeductionEntered', { name: 'cash', amountPaise: 900000 })).s, 400, 'the cash difference cannot be typed over');
  assert.equal((await x.J('DeductionEntered', { name: 'melting', amountPaise: 100 })).s, 400, 'melting is a percentage');
  assert.equal((await x.J('DeductionEntered', { name: 'melting', bp: 1001 })).s, 400);
  assert.equal((await x.J('DeductionEntered', { name: 'melting', bp: 250 })).s, 200);
  assert.equal((await x.state()).flags.length, 1, 'above the posted 2%');
  assert.equal((await x.C('DRSRequested', { name: 'melting' })).s, 200);
  const req = (await srv.call('GET', '/api/drs/cases')).b.cases[0];
  assert.deepEqual([req.name, req.posted, req.entered], ['melting', 419297, 524121]);
  assert.equal((await srv.call('POST', `/api/drs/${x.r.b.txId}/respond`, { body: { name: 'melting', text: 'Corrected to the posted percentage.' } })).s, 200);
  assert.equal((await x.C('DRSCustomerDecision', { name: 'melting', decision: 'accepted' })).s, 200);
  assert.equal((await x.J('DeductionEntered', { name: 'melting', bp: 200 })).s, 200);
  assert.equal((await x.J('ValuationGenerated', {})).s, 200);
  let s = await x.state();
  assert.equal(s.flags.length, 0);
  assert.equal(s.offer.offerPaise, 20964840 - 150000 - 419297 - 362400);
  // Changing how she is paid after the offer makes it stale, so she must decide on a new one.
  await x.J('SettlementRecorded', { mode: 'exchange' });
  s = await x.state();
  assert.equal(s.stale, true);
  assert.equal((await x.J('ValuationGenerated', {})).s, 200);
  s = await x.state();
  assert.equal(s.offer.offerPaise, 20964840 - 150000 - 419297);
  assert.equal((await x.C('OfferAccepted', { valuationHash: s.offer.ev.hash })).s, 200);
  const { consentHash, CONSENT } = await import('../shared/core.js');
  assert.equal((await x.C('ConsentGiven', { version: CONSENT.version, textHash: consentHash() })).s, 200);
  assert.ok((await x.state()).receipt, 'the receipt is signed');
  const stats = (await srv.call('GET', '/api/stats')).b;
  assert.equal(stats.rate24kPerGramPaise, 1263100, 'the homepage shows the 24K equivalent of a 22K rate');
});
