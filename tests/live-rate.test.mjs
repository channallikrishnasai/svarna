// Live gold rate from GoldAPI: the key stays on the server, and a quote is recorded with the time it was taken.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sourceLabel } from '../shared/core.js';
import { startServer, signedInOwner } from './helpers.mjs';

test('the source label names GoldAPI and the time of the quote', () => {
  const l = sourceLabel({ source: 'goldapi', fetchedAt: '2026-12-02T01:58:58.000Z' });
  assert.match(l, /goldapi\.io/);
  assert.match(l, /2026-12-02 01:58:58 UTC/);
});

let srv;
before(async () => { srv = await signedInOwner(await startServer()); });
after(async () => { if (srv) await srv.stop(); });

test('the live rate is refused to anyone who is not signed in', async () => {
  assert.equal((await fetch(srv.base + '/api/rate/live')).status, 401);
});

test('with no key set, the live rate says so instead of inventing a number', async () => {
  if (process.env.GOLDAPI_KEY) return; // a key is set in this shell: skip rather than spend quota
  const r = await srv.call('GET', '/api/rate/live');
  assert.equal(r.s, 503);
  assert.match(r.b.error, /GOLDAPI_KEY/);
});

test('a live quote is recorded as its own source, with the time it was taken', async () => {
  const t = (await srv.call('POST', '/api/tx', { body: { shop: 'Live Jewellers', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const J = (payload) => srv.call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type: 'RateRecorded', payload } });
  assert.equal((await J({ ratePaise: 1065706, source: 'goldapi' })).s, 400, 'the time of the quote is required');
  assert.equal((await J({ ratePaise: 1065706, source: 'goldapi', fetchedAt: '2999-01-01T00:00:00.000Z' })).s, 400, 'a quote from the future is refused');
  assert.equal((await J({ ratePaise: 1065706, source: 'goldapi', fetchedAt: 'not-a-time' })).s, 400, 'a quote with no time is refused');
  const ok = await J({ ratePaise: 1065706, source: 'goldapi', fetchedAt: '2026-12-02T01:58:58.000Z' });
  assert.equal(ok.s, 200, 'a live quote inside the allowed range is recorded');
  const state = (await srv.call('GET', `/api/tx/${t.txId}`, { token: t.jToken })).b;
  const p = state.events.at(-1).payload;
  assert.equal(p.source, 'goldapi');
  assert.equal(p.publishedBy, 'GoldAPI');
  assert.equal(p.publishedDate, '2026-12-02');
  assert.match(sourceLabel(p), /goldapi\.io/);
});
