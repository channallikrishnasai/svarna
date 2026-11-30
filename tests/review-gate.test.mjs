// While a Gold DRS review is open, the offer cannot be accepted or declined, and consent waits for it. DEMO data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, signedInOwner } from './helpers.mjs';

const PHOTO = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures', 'hallmark-sample.jpg')).toString('base64');

let srv;
before(async () => { srv = await signedInOwner(await startServer()); });
after(async () => { if (srv) await srv.stop(); });

test('an open review holds the offer: the customer cannot accept it until the review is answered', async () => {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Gate Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
  const C = (type, payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.cToken, body: { type, payload } });
  assert.equal((await J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' })).s, 200);
  // A deduction above the posted refining charge is flagged, so the customer can ask for a review.
  assert.equal((await J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' })).s, 200);
  assert.equal((await J('RateRecorded', { ratePaise: 1263000, source: 'ibja', publishedDate: '2026-11-30' })).s, 200);
  assert.equal((await J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'AB12CD', frame: PHOTO })).s, 200);
  assert.equal((await J('DeductionEntered', { name: 'refining', amountPaise: 150000 })).s, 200);
  assert.equal((await J('ValuationGenerated', {})).s, 200, 'the offer is presented');
  assert.equal((await C('DRSRequested', { name: 'refining' })).s, 200, 'the review is requested');
  const refused = await C('OfferAccepted', { valuationHash: 'anything' });
  assert.equal(refused.s, 400);
  assert.match(refused.b.error, /review is open/);
  const declined = await C('OfferDeclined', {});
  assert.equal(declined.s, 400, 'declining is held too');
  assert.match(declined.b.error, /review is open/);
});
