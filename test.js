// Self-check: the pitch's worked example, fairness rule, and tamper detection.
import assert from 'node:assert/strict';
import { valuate, signEvent, verifyChain, newSecret, publicOf, fmt } from './shared/core.js';

const sk = newSecret(), pk = publicOf(sk);
const evs = [];
const add = (type, payload) => {
  const prev = evs.at(-1);
  evs.push(signEvent({ txId: 'T1', seq: evs.length, ts: '2026-12-13T10:42:00Z', type, actor: 'test', payload, prevHash: prev ? prev.hash : 'GENESIS' }, sk));
};
add('TransactionCreated', { shop: 'Demo', demo: true });
add('ChargesFrozen', { refiningPaise: 100000, testingPaise: 50000 });
add('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'scale' });
add('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
add('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark' });
add('RateRecorded', { ratePaise: 1300000, source: 'reference' });

let s = valuate(evs);
assert.equal(s.lines.find((l) => l.key === 'fine').value, 16488000); // 16.488 g
assert.equal(s.goldPaise, 21434400); // ₹2,14,344
assert.equal(s.offerPaise, 21434400 - 150000);
assert.equal(s.flags.length, 0);
assert.equal(fmt(20000, 'mg'), '20.00 g');

add('DeductionEntered', { name: 'refining', amountPaise: 200000, source: 'manual' });
s = valuate(evs);
assert.equal(s.flags.length, 1);
assert.match(s.flags[0].rule, /exceeds/);
add('DeductionEntered', { name: 'refining', amountPaise: 100000, source: 'manual' });
assert.equal(valuate(evs).flags.length, 0);

let v = verifyChain(evs, pk);
assert.ok(v.chainOk && v.sigOk);
const tampered = structuredClone(evs);
tampered[2].payload.valueMg = 21000;
v = verifyChain(tampered, pk);
assert.equal(v.chainOk, false);
assert.equal(v.brokenAt, 2);
assert.equal(verifyChain(evs, publicOf(newSecret())).sigOk, false);
console.log('ok: valuation, fairness, chain and signature checks pass');
