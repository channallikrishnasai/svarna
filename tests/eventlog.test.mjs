// Event log: each event links to the one before it, and each signature checks against the counter's key. DEMO data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSecret, signEvent, publicOf, verifyChain } from '../shared/core.js';

const secret = newSecret();
const pub = publicOf(secret);
const TX = 'demo-tx-1';

// Build a valid chain of three events, the way the server appends them.
function chain() {
  const e0 = signEvent({ txId: TX, seq: 0, ts: '2026-01-01T09:00:00.000Z', type: 'TransactionCreated', actor: 'jeweller', payload: { shop: 'Demo Jewellers', demo: true }, prevHash: 'GENESIS' }, secret);
  const e1 = signEvent({ txId: TX, seq: 1, ts: '2026-01-01T09:01:00.000Z', type: 'ChargesFrozen', actor: 'jeweller', payload: { refiningPaise: 100000, testingPaise: 50000 }, prevHash: e0.hash }, secret);
  const e2 = signEvent({ txId: TX, seq: 2, ts: '2026-01-01T09:02:00.000Z', type: 'MeasurementRecorded', actor: 'jeweller', payload: { field: 'gross', valueMg: 20000, source: 'manual' }, prevHash: e1.hash }, secret);
  return [e0, e1, e2];
}
const clone = (x) => JSON.parse(JSON.stringify(x));

test('a valid chain passes the chain and signature checks', () => {
  const r = verifyChain(chain(), pub);
  assert.equal(r.found, true);
  assert.equal(r.chainOk, true);
  assert.equal(r.sigOk, true);
  assert.equal(r.brokenAt, null);
  assert.equal(r.badSigAt, null);
});

test('changing a payload breaks the chain at that event', () => {
  const evs = chain();
  evs[2].payload.valueMg = 25000; // the gross weight is changed after signing
  const r = verifyChain(evs, pub);
  assert.equal(r.chainOk, false);
  assert.equal(r.brokenAt, 2);
});

test('a signature that does not match the key fails at that event', () => {
  const evs = chain();
  const other = publicOf(newSecret());
  const r = verifyChain(evs, other);
  assert.equal(r.sigOk, false);
  assert.equal(r.badSigAt, 0, 'the first event is the first that fails under another key');
});

test('a corrupted signature fails at its event but the links still hold', () => {
  const evs = chain();
  evs[1].sig = evs[1].sig.slice(0, -2) + (evs[1].sig.endsWith('00') ? '11' : '00');
  const r = verifyChain(evs, pub);
  assert.equal(r.chainOk, true, 'the hashes are unchanged');
  assert.equal(r.sigOk, false);
  assert.equal(r.badSigAt, 1);
});

test('removing an event breaks the sequence', () => {
  const evs = chain();
  evs.splice(1, 1);
  const r = verifyChain(evs, pub);
  assert.equal(r.chainOk, false);
});

test('reordering events breaks the chain', () => {
  const evs = chain();
  [evs[1], evs[2]] = [evs[2], evs[1]];
  const r = verifyChain(evs, pub);
  assert.equal(r.chainOk, false);
});

test('a copy with a rewritten previous-hash link is caught', () => {
  const evs = clone(chain());
  evs[2].prevHash = 'GENESIS';
  const r = verifyChain(evs, pub);
  assert.equal(r.chainOk, false);
  assert.equal(r.brokenAt, 2);
});

test('an empty list is reported as not found, not as valid', () => {
  const r = verifyChain([], pub);
  assert.equal(r.found, false);
});
