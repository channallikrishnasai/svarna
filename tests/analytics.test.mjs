// The analytics summary counts flagged deductions and disputes from the signed ledger. DEMO data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedInOwner } from './helpers.mjs';

let srv;
before(async () => { srv = await signedInOwner(await startServer()); });
after(async () => { if (srv) await srv.stop(); });

test('the analytics summary reports disputes, zero before any review', async () => {
  const r = await srv.call('GET', '/api/analytics?days=3');
  assert.equal(r.s, 200);
  assert.deepEqual(r.b.disputes, { flaggedExchanges: 0, requested: 0, resolved: 0, outcomes: {} });
});

test('an exchange with a flagged deduction is counted once', async () => {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Analytics Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
  assert.equal((await J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' })).s, 200);
  assert.equal((await J('DeductionEntered', { name: 'refining', amountPaise: 900000 })).s, 200);
  const r = await srv.call('GET', '/api/analytics?days=3');
  assert.equal(r.b.disputes.flaggedExchanges, 1);
});
