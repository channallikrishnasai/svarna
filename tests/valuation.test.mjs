// Valuation edge cases, checked against valuate() and checkDeduction() in shared/core.js. DEMO figures only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valuate, checkDeduction } from '../shared/core.js';

let seq = 0;
const ev = (type, payload) => ({ txId: 'demo', seq: seq++, ts: '2026-01-01T09:00:00.000Z', type, actor: 'demo', payload, hash: 'h' + seq });
const base = ({ grossMg = 10000, stonesMg = 0, fineness = 1000, ratePaise = 700000, refining = 100000, testing = 50000 } = {}) => {
  seq = 0;
  return [
    ev('TransactionCreated', { shop: 'Demo Jewellers', demo: true }),
    ev('ChargesFrozen', { refiningPaise: refining, testingPaise: testing }),
    ev('MeasurementRecorded', { field: 'gross', valueMg: grossMg, source: 'manual' }),
    ev('MeasurementRecorded', { field: 'stones', valueMg: stonesMg, source: 'manual' }),
    ev('MeasurementRecorded', { field: 'fineness', value: fineness, source: 'hallmark', huid: 'HM1234' }),
    ev('RateRecorded', { ratePaise, source: 'reference' }),
  ];
};

test('a basic value is exact: 10 g at 100% purity and ₹7,000 per gram is ₹70,000', () => {
  const s = valuate(base());
  assert.equal(s.goldPaise, 7000000, '₹70,000.00 in paise');
  assert.equal(s.offerPaise, 7000000 - 100000 - 50000, 'the offer takes off the posted charges');
});

test('zero gross weight gives no gold value (the server also refuses a zero gross)', () => {
  const s = valuate(base({ grossMg: 0 }));
  assert.equal(s.goldPaise, null, 'no value is worked out from zero weight');
});

test('non-gold weight is taken off the gross and is not paid for', () => {
  const s = valuate(base({ grossMg: 10000, stonesMg: 2000, fineness: 1000 }));
  const net = s.lines.find((l) => l.key === 'net');
  assert.equal(net.value, 8000, 'net is gross minus stones, in milligrams');
  assert.equal(s.goldPaise, 8000 * 700000 / 1000, 'value is on the net weight only');
});

test('a 100% fineness keeps the full net weight in the fine-gold line', () => {
  const s = valuate(base({ grossMg: 5000, fineness: 1000 }));
  const fine = s.lines.find((l) => l.key === 'fine');
  assert.equal(fine.value, 5000 * 1000 * 1000 / 1000 * 1000 / 1000, 'fine gold equals the net weight');
});

test('a deduction exactly at the posted charge is not flagged', () => {
  const posted = { refining: 100000, testing: 50000 };
  assert.equal(checkDeduction(posted, 'refining', 100000), null);
});

test('a deduction above the posted charge is flagged with the evidence it needs', () => {
  const posted = { refining: 100000, testing: 50000 };
  const flag = checkDeduction(posted, 'refining', 150000);
  assert.ok(flag, 'a flag is raised');
  assert.equal(flag.posted, 100000, 'the flag shows the posted charge');
  assert.equal(flag.entered, 150000, 'the flag shows the amount entered');
});

test('a deduction entered before any charge is posted is flagged', () => {
  const evs = base().filter((e) => e.type !== 'ChargesFrozen');
  evs.push(ev('DeductionEntered', { name: 'refining', amountPaise: 150000 }));
  const s = valuate(evs);
  assert.equal(s.flags.length, 1, 'nothing was posted, so the deduction must be flagged for review');
});

test('the latest posting of a charge is the one used', () => {
  const evs = base();
  evs.splice(2, 0, ev('ChargesFrozen', { refiningPaise: 120000, testingPaise: 50000 }));
  const s = valuate(evs);
  assert.equal(s.posted.refining, 120000);
});

test('a deduction in the state is recorded with its amount', () => {
  const evs = base();
  evs.push(ev('DeductionEntered', { name: 'refining', amountPaise: 150000 }));
  const s = valuate(evs);
  assert.equal(s.ded.refining.amountPaise, 150000);
  assert.equal(s.flags.length, 1, 'the flag is in the state for the customer to review');
});

test('an offer is not made while the rate is missing', () => {
  const evs = base().filter((e) => e.type !== 'RateRecorded');
  const s = valuate(evs);
  assert.equal(s.goldPaise, null, 'no gold value without a rate');
});

test('deductions larger than the gold value give a negative offer, which the server refuses to issue', () => {
  const s = valuate(base({ grossMg: 1000, refining: 5000000, testing: 5000000 }));
  assert.ok(s.offerPaise < 0, 'the offer computes as negative, so the server must refuse it');
});
