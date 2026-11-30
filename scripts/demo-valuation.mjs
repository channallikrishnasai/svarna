// Worked example for the homepage: the figures come from valuate() in shared/core.js, not from typed numbers.
//   node scripts/demo-valuation.mjs
// The inputs are sample figures and a DEMO rate. Nothing here is a live rate or a purchase offer.
import { valuate, fmt } from '../shared/core.js';

const ev = (seq, type, payload) => ({ txId: 'demo', seq, ts: '2026-01-01T00:00:00.000Z', type, actor: 'demo', payload, hash: 'demo' + seq });
const events = [
  ev(0, 'TransactionCreated', { shop: 'Sample Jewellers', demo: true }),
  ev(1, 'ChargesFrozen', { refiningPaise: 100000, testingPaise: 50000 }),
  ev(2, 'MeasurementRecorded', { field: 'gross', valueMg: 20120, source: 'manual' }),
  ev(3, 'MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' }),
  ev(4, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234' }),
  ev(5, 'RateRecorded', { ratePaise: 1263000, source: 'reference', asOf: '2026-01-01T00:00:00.000Z' }),
];
const s = valuate(events);
const rows = [
  ['Gross weight', `${(s.m.gross.valueMg / 1000).toFixed(3)} g`],
  ['Stones and non-gold parts', `${(s.m.stones.valueMg / 1000).toFixed(3)} g`],
  ['Net weight', `${(s.lines.find((l) => l.key === 'net').value / 1000).toFixed(3)} g`],
  ['Purity (hallmark as entered)', `${s.m.fineness.value} / 1000`],
  ['DEMO rate per gram', fmt(s.rate.ratePaise, 'paise') + ' (DEMO)'],
  ['Posted charges (refining and testing)', fmt(s.posted.refining + s.posted.testing, 'paise')],
  ['Estimate', fmt(s.offerPaise, 'paise') + ' (DEMO)'],
];
for (const [k, v] of rows) console.log(`${k}\t${v}`);
