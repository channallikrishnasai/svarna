// Partner Console views over HTTP on a throwaway data folder: one exchange, one flagged deduction,
// one Gold DRS case worked to resolution, then every dashboard view is checked against it.
//   node scripts/business-smoke.mjs
import sharp from 'sharp';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'swarna-biz-'));
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;

// A local stand-in for the Gemini service: the server is pointed at it, so the tests never reach the internet.
const AI_PORT = await freePort();
const aiKeysSeen = [];
let reconcileAnswer = null;
let drsStub = 'good';
let emailStub = 'good';
let verifyMode = 'normal';
let lastSpeechBody = ''; // 'down' makes the second check unavailable, to test that its absence is labelled // which adversarial draft the stand-in writes for the email tests // 'digit' makes the stand-in write a figure of its own, to test the refusal
const aiStub = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    aiKeysSeen.push(req.headers['x-goog-api-key']);
    const reply = (parts) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ candidates: [{ content: { parts } }] })); };
    // Speech stand-ins: a spoken clip for text-to-speech, and a transcript for a recording.
    if (raw.includes('responseModalities')) { lastSpeechBody = raw; return reply([{ inlineData: { mimeType: 'audio/wav', data: 'UklGRg==' } }]); }
    if (raw.includes('Transcribe this')) return reply([{ text: 'twenty grams' }]);
    if (raw.includes('TASK:AGENT')) {
      // Agent stand-in: asks for one tool, then answers from the tool result it is given back.
      if (raw.includes('functionResponse')) {
        const todayCount = /"todayCount":(\d+)/.exec(raw);
        const err = /"error":"([^"]+)"/.exec(raw);
        if (todayCount) return reply([{ text: `There ${todayCount[1] === '1' ? 'is' : 'are'} ${todayCount[1]} exchange${todayCount[1] === '1' ? '' : 's'} today.` }]);
        return reply([{ text: `I could not do that: ${err ? err[1] : 'no answer'}.` }]);
      }
      if (raw.includes('STOCK_TEST')) return reply([{ functionCall: { name: 'get_stock_summary', args: {} } }]);
      if (raw.includes('RECEIPTS_TEST')) return reply([{ functionCall: { name: 'list_receipts', args: {} } }]);
      if (raw.includes('FLAGS_TEST')) return reply([{ functionCall: { name: 'list_flags', args: {} } }]);
      if (raw.includes('RULES_TEST')) return reply([{ functionCall: { name: 'get_deduction_rules', args: {} } }]);
      if (raw.includes('UNVERIFIED_TEST')) return reply([{ text: 'The total is 987,654 rupees.' }]);
    if (raw.includes('VERIFYDOWN_TEST') && !raw.includes('functionResponse')) return reply([{ text: 'You have 2 exchanges today.' }]);
    if (raw.includes('SEMANTIC_TEST') && !raw.includes('functionResponse')) return reply([{ text: 'You have 2 exchanges today, all in progress.' }]);
      if (raw.includes('RATES_TEST')) return reply([{ functionCall: { name: 'get_rates', args: {} } }]);
      if (raw.includes('WRITE_TEST')) return reply([{ functionCall: { name: 'record_drs_resolution', args: { txId: 'x' } } }]);
      if (raw.includes('OWNER_TEST')) return reply([{ functionCall: { name: 'get_karigar_balances', args: {} } }]);
      if (raw.includes('BACKUP_TEST')) return reply([{ functionCall: { name: 'list_backups', args: {} } }]);
      return reply([{ functionCall: { name: 'get_dashboard_summary', args: {} } }]);
    }
    if (raw.includes('TASK:VERIFY')) {
      // Second check stand-in: an answer that says 'all in progress' is not supported by these records.
      if (verifyMode === 'down') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{}'); }
      return reply([{ text: JSON.stringify({ supported: !raw.includes('all in progress'), unsupportedClaims: raw.includes('all in progress') ? ['all in progress is not in the records'] : [] }) }]);
    }
    if (raw.includes('TASK:EMAIL')) {
      const bodies = { good: 'Dear customer, {{shop}} has explained the {{item}} charge: {{explanation}} The charge was {{entered}} against {{posted}} posted.', digit: 'Dear customer, you were charged 500 rupees more.', link: 'Dear customer, see https://example.com/pay to settle.', secret: 'Dear customer, please reply with your OTP and password.', accuse: 'Dear customer, this looks like fraud by the shop.', placeholder: 'Dear customer, {{secret}} applies.', phone: 'Dear customer, call +91 98450 12345 about it.' };
      return reply([{ text: JSON.stringify({ subject: 'Your deduction review', body: bodies[emailStub === 'good' && drsStub === 'digit' ? 'digit' : emailStub] || bodies.good }) }]);
    }
    if (raw.includes('TASK:DRS_DRAFT')) return reply([{ text: JSON.stringify({ explanation: drsStub === 'digit' ? 'The charge was 500 rupees more than posted.' : 'The {{item}} charge was {{entered}} against {{posted}} posted, {{excess}} more. {{reason}}' }) }]);
    if (raw.includes('TASK:SCALE')) return reply([{ text: JSON.stringify({ digits: '20.120', unit: 'g', confidence: 0.97 }) }]);
    const sent = raw.includes('TASK:DOCUMENT') ? 'doc' : raw.includes('TASK:RECONCILE') ? 'rec' : 'other';
    const answer = sent === 'doc'
      ? { grossGrams: 20.12, grossQuote: 'NET WT 20.120 g', fineness: 47, finenessQuote: '47', huid: 'ab12cd', huidQuote: 'HUID AB12CD', date: '2026-11-01', jeweller: 'Ravi Jewellers', item: 'Necklace', confidence: 0.82 }
      : sent === 'rec' ? reconcileAnswer : {};
    reply([{ text: JSON.stringify(answer) }]);
  });
});
await new Promise((ok) => aiStub.listen(AI_PORT, '127.0.0.1', ok));

const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR, LENDER_KEY: 'x', GEMINI_API_KEY: 'test-key-not-real', GEMINI_BASE_URL: `http://127.0.0.1:${AI_PORT}` }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
let cookie = '';
async function call(method, p, { body, token } = {}) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(token ? { 'x-token': token } : {}) }, body: body && JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set && set.startsWith('swarna=') && !set.startsWith('swarna=;')) cookie = set.split(';')[0];
  const text = r.headers.get('content-type')?.includes('json') ? null : await r.text();
  return { s: r.status, b: text === null ? await r.json().catch(() => ({})) : text };
}
const step = (name) => console.log('  ✓ ' + name);

try {
  for (let i = 0; i < 50 && !log.includes('SWARNA running'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(log.includes('SWARNA running'), 'server did not start:\n' + log);

  // Owner, sign-in, one exchange (charges posted: refining ₹1,000, testing ₹500).
  assert.equal((await call('POST', '/api/setup', { body: { username: 'owner1', password: 'biz-owner-pass' } })).s, 200);
  assert.equal((await call('POST', '/api/login', { body: { username: 'owner1', password: 'biz-owner-pass' } })).s, 200);
  const tx = await call('POST', '/api/tx', { body: { shop: 'Test Jewellers', refiningPaise: 100000, testingPaise: 50000 } });
  assert.equal(tx.s, 200); const { txId, jToken, cToken } = tx.b;
  const J = (type, payload) => call('POST', `/api/tx/${txId}/events`, { token: jToken, body: { type, payload } });
  const C = (type, payload) => call('POST', `/api/tx/${txId}/events`, { token: cToken, body: { type, payload } });
  assert.equal((await J('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' })).s, 200);
  assert.equal((await J('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' })).s, 200);
  assert.equal((await J('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' })).s, 200);
  assert.equal((await J('RateRecorded', { ratePaise: 1300000 })).s, 200);
  assert.equal((await J('DeductionEntered', { name: 'refining', amountPaise: 150000 })).s, 200); // above posted → flag
  assert.equal((await J('DeductionEntered', { name: 'testing', amountPaise: 40000 })).s, 200);
  assert.equal((await J('ValuationGenerated', {})).s, 200);
  assert.equal((await C('DRSRequested', { name: 'refining' })).s, 200);
  step('one exchange with a flagged deduction and a customer DRS request');

  // Views before any response: one case awaiting the jeweller.
  let sum = (await call('GET', '/api/dashboard/summary')).b;
  assert.equal(sum.totalCount, 1); assert.equal(sum.pendingReviews, 1); assert.equal(sum.recent[0].status, 'Review');
  let cases = (await call('GET', '/api/drs/cases')).b.cases;
  assert.equal(cases.length, 1); assert.equal(cases[0].status, 'awaiting_jeweller');
  assert.equal(cases[0].posted, 100000); assert.equal(cases[0].entered, 150000); assert.equal(cases[0].differencePaise, 50000);
  step('dashboard and DRS cases show the request with posted, entered and difference');

  // Lifecycle: explanation first; the customer then accepts or disputes; only a disputed case is closed by the jeweller.
  assert.equal((await call('POST', `/api/drs/${txId}/resolve`, { body: { name: 'refining', outcome: 'explained' } })).s, 400);
  // AI draft: every amount comes from the case, the reason is left as a gap, and the gap blocks saving.
  const draft = await call('POST', `/api/drs/${txId}/draft`, { body: { name: 'refining' } });
  assert.equal(draft.b.aiStatus, 'ok', `DRS draft: ${draft.b.error || JSON.stringify(draft.b)}`);
  assert.ok(draft.b.draft.includes('₹1,500') && draft.b.draft.includes('₹1,000') && draft.b.draft.includes('₹500'), 'the draft carries the amounts from the case');
  assert.equal(draft.b.needsReason, true);
  assert.ok(draft.b.draft.includes('[state the reason]'));
  assert.equal((await call('POST', `/api/drs/${txId}/respond`, { body: { name: 'refining', text: draft.b.draft } })).s, 400, 'a draft with the reason gap cannot be saved');
  drsStub = 'digit';
  const refused = await call('POST', `/api/drs/${txId}/draft`, { body: { name: 'refining' } });
  assert.equal(refused.b.aiStatus, 'refused', 'a draft with a figure of its own is refused');
  drsStub = 'good';
  step('AI draft: amounts come from the case, the reason gap blocks saving, a draft with its own figure is refused');
  assert.equal((await call('POST', `/api/drs/${txId}/respond`, { body: { name: 'refining', text: 'x' } })).s, 400);
  assert.equal((await call('POST', `/api/drs/${txId}/respond`, { body: { name: 'refining', text: 'Refining rate per the bill, customer agreed.' } })).s, 200);
  assert.equal((await call('POST', `/api/drs/${txId}/respond`, { body: { name: 'refining', text: 'Again' } })).s, 400);
  // Customer email draft: built from the recorded explanation and amounts; nothing is sent.
  const mail = (await call('POST', `/api/email/${txId}/draft`, { body: { kind: 'drs_status', name: 'refining' } })).b;
  assert.equal(mail.aiStatus, 'ok'); assert.equal(mail.notSent, true); assert.equal(mail.needsRecipient, true);
  assert.ok(mail.body.includes('Refining rate per the bill, customer agreed.'), 'the recorded explanation is reproduced exactly');
  assert.ok(mail.body.includes('₹1,500') && mail.body.includes('₹1,000'), 'amounts come from the case');
  drsStub = 'digit';
  const mailRefused = (await call('POST', `/api/email/${txId}/draft`, { body: { kind: 'drs_status', name: 'refining' } })).b;
  assert.equal(mailRefused.aiStatus, 'refused', 'an email with a figure of its own is refused');
  drsStub = 'good';
  assert.equal((await call('POST', `/api/email/${txId}/draft`, { body: { kind: 'unknown' } })).s, 400, 'only known kinds are drafted');
  // Adversarial drafts: each is refused, and none reaches the screen.
  for (const kind of ['digit', 'link', 'secret', 'accuse', 'placeholder', 'phone']) {
    emailStub = kind;
    const bad = (await call('POST', `/api/email/${txId}/draft`, { body: { kind: 'drs_status', name: 'refining' } })).b;
    assert.equal(bad.aiStatus, 'refused', `a ${kind} draft must be refused`);
    assert.equal(bad.draft, null);
  }
  emailStub = 'good';
  step('adversarial email drafts: figures, links, phone numbers, requests for secrets, accusations and unknown placeholders are refused');
  step('customer email draft: built from the record, nothing sent, a figure of its own refused');

  assert.equal((await call('POST', `/api/drs/${txId}/resolve`, { body: { name: 'refining', outcome: 'corrected' } })).s, 400); // customer has not disputed
  assert.equal((await call('POST', `/api/tx/${txId}/events`, { token: cToken, body: { type: 'DRSCustomerDecision', payload: { name: 'refining', decision: 'accepted' } } })).s, 200);
  step('DRS: explanation, then the customer accepts');

  cases = (await call('GET', '/api/drs/cases?status=resolved')).b.cases;
  assert.equal(cases.length, 1); assert.equal(cases[0].outcome, 'accepted');
  assert.equal(cases[0].history.at(-1).type, 'DRSCustomerDecision'); // immutable history ends with the decision
  assert.equal((await call('POST', `/api/drs/${txId}/resolve`, { body: { name: 'refining', outcome: 'explained' } })).s, 400);
  step('closed case cannot be changed; history is kept');

  // Dispute path: the customer disputes the explanation, the case escalates, and only then can the jeweller close it.
  const t7 = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const W7 = (token, type, payload) => call('POST', `/api/tx/${t7.txId}/events`, { token, body: { type, payload } });
  await W7(t7.jToken, 'MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await W7(t7.jToken, 'MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await W7(t7.jToken, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  await W7(t7.jToken, 'RateRecorded', { ratePaise: 1300000 });
  await W7(t7.jToken, 'DeductionEntered', { name: 'refining', amountPaise: 150000 });
  assert.equal((await W7(t7.cToken, 'DRSRequested', { name: 'refining' })).s, 200);
  assert.equal((await call('POST', `/api/drs/${t7.txId}/respond`, { body: { name: 'refining', text: 'Bill rate applied.' } })).s, 200);
  assert.equal((await W7(t7.cToken, 'DRSCustomerDecision', { name: 'refining', decision: 'disputed' })).s, 200);
  assert.ok((await call('GET', '/api/drs/cases?status=escalated')).b.cases.some((c) => c.txId === t7.txId));
  assert.equal((await call('POST', `/api/drs/${t7.txId}/resolve`, { body: { name: 'refining', outcome: 'corrected', note: 'Charge corrected in the workspace.' } })).s, 200);
  step('DRS: a disputed case escalates, and only then can the jeweller close it');

  // Transaction detail: lines, reconciliation across sources.
  const det = (await call('GET', `/api/transactions/${txId}`)).b;
  assert.equal(det.lines.find((l) => l.key === 'gross').value, 20000);
  assert.equal(det.reconciliation.status, 'single source');
  assert.equal((await call('GET', '/api/transactions/nope')).s, 400); // not found, same as other tx routes
  step('transaction detail returns valuation lines and reconciliation');

  // Analytics, notifications, intelligence, reports.
  const an = (await call('GET', '/api/analytics?days=7')).b;
  // Two exchanges in this run have flagged deductions (the disputed one is still under Review, flagged).
  assert.equal(an.buckets.length, 7); assert.equal(an.buckets.at(-1).count, 2); assert.equal(an.byStatus.Review, 2);
  assert.ok(an.avgDeductionPct > 0);
  assert.ok(an.totals.netMg > 0 && an.totals.netMg <= an.totals.grossMg); // net is gross minus stones, never more than gross
  assert.equal(an.totals.exchanges, Object.values(an.byStatus).reduce((a, b) => a + b, 0));
  assert.ok(an.totals.drsReviewRatePct > 0 && an.totals.drsReviewRatePct <= 100);
  const notes = (await call('GET', '/api/notifications')).b.rows;
  assert.ok(notes.some((n) => n.type === 'DRSResolved'));
  const intel = (await call('GET', '/api/intelligence')).b;
  assert.ok(intel.items.some((i) => i.kind === 'deduction'));
  const csv = await call('GET', '/api/reports/export?type=transactions');
  assert.ok(String(csv.b).startsWith('txId,shop,'));
  assert.ok(String(csv.b).includes('Test Jewellers'));
  assert.equal((await call('GET', '/api/reports/export?type=bogus')).s, 400);
  step('analytics, notifications, intelligence and CSV report agree with the ledger');

  // Shop profile: owner saves, bad values refused, staff can read but not change.
  assert.equal((await call('POST', '/api/staff', { body: { username: 'clerk1', password: 'clerk-pass-123', role: 'staff' } })).s, 200);
  assert.equal((await call('POST', '/api/shop', { body: { name: 'Test Jewellers', address: 'MG Road', city: 'Mysuru', phone: '+91 98450 12345', gstin: '29abcde1234f1z5', receiptNote: 'Thank you' } })).s, 200);
  assert.equal((await call('POST', '/api/shop', { body: { name: 'A' } })).s, 400);
  assert.equal((await call('POST', '/api/shop', { body: { name: 'Test Jewellers', gstin: 'BAD' } })).s, 400);
  assert.equal((await call('POST', '/api/shop', { body: { name: 'Test Jewellers', phone: 'call me' } })).s, 400);
  cookie = '';
  assert.equal((await call('POST', '/api/login', { body: { username: 'clerk1', password: 'clerk-pass-123' } })).s, 200);
  const clerkRead = await call('GET', '/api/shop');
  assert.equal(clerkRead.b.profile.name, 'Test Jewellers'); assert.equal(clerkRead.b.canEdit, false);
  assert.equal((await call('POST', '/api/shop', { body: { name: 'Changed by clerk' } })).s, 403);
  assert.equal((await call('POST', '/api/login', { body: { username: 'owner1', password: 'biz-owner-pass' } })).s, 200);
  assert.equal((await call('GET', '/api/shop')).b.profile.gstin, '29ABCDE1234F1Z5');
  step('shop profile: owner saves, values checked, staff read-only');

  // Receipt: the profile name wins over a typed name, and the details are written into the signed receipt.
  const t2 = (await call('POST', '/api/tx', { body: { shop: 'Typed Name Ltd', refiningPaise: 100000, testingPaise: 50000 } })).b;
  const E2 = (token, type, payload) => call('POST', `/api/tx/${t2.txId}/events`, { token, body: { type, payload } });
  await E2(t2.jToken, 'MeasurementRecorded', { field: 'gross', valueMg: 10000, source: 'manual' });
  await E2(t2.jToken, 'MeasurementRecorded', { field: 'stones', valueMg: 0, source: 'manual' });
  await E2(t2.jToken, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  await E2(t2.jToken, 'RateRecorded', { ratePaise: 1300000 });
  await E2(t2.jToken, 'ValuationGenerated', {});
  const offerHash = (await call('GET', `/api/tx/${t2.txId}`, { token: t2.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1).hash;
  assert.equal((await E2(t2.cToken, 'OfferAccepted', { valuationHash: offerHash })).s, 200);
  const consentHash = (await call('GET', '/api/info')).b.consentHash;
  const infoRules = (await call('GET', '/api/info')).b.deductionRules;
  assert.equal(infoRules.version, 'deductions-v2');
  assert.ok(infoRules.refining.text.length > 40 && infoRules.testing.text.length > 40 && infoRules.howValueIsCalculated.length > 40); // every deduction has a written rule
  step('deduction rules: published for each deduction type');
  const consentVersion = (await call('GET', '/api/info')).b.consent.version;
  assert.equal((await E2(t2.cToken, 'ConsentGiven', { version: consentVersion, textHash: consentHash })).s, 200);
  assert.equal(consentVersion, 'consent-v4'); // the AI disclosure is in the text the customer agrees to
  // Every version ever shown stays retrievable. consent-v1's hash is the one recorded on the first receipts.
  const v1 = (await call('GET', '/api/consent/consent-v1')).b;
  assert.equal(v1.hash, '29066e5fe39d004c82e32ce6ce123911cef6940f7e5d9891e1492fc60e00f61b');
  assert.equal(v1.current, false);
  assert.equal((await call('GET', '/api/consent/consent-v2')).b.hash.length, 64);
  assert.equal((await call('GET', '/api/consent/consent-v9')).s, 404);
  const evs = (await call('GET', `/api/tx/${t2.txId}`, { token: t2.cToken })).b.events;
  const receipt = evs.find((e) => e.type === 'ReceiptIssued').payload;
  assert.equal(evs[0].payload.shop, 'Test Jewellers');
  assert.equal(receipt.shop, 'Test Jewellers');
  assert.equal(receipt.shopGstin, '29ABCDE1234F1Z5');
  assert.equal(receipt.shopAddress, 'MG Road, Mysuru');
  assert.equal(receipt.receiptNote, 'Thank you');
  step('receipt carries the profile name and details, not the typed name');

  // Logo: a real PNG is stored by hash and served without sign-in; a file with the wrong bytes is refused.
  const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const up = await call('POST', '/api/shop/logo', { body: { image: PNG1 } });
  assert.equal(up.s, 200); const logoHash = up.b.logoHash;
  assert.equal((await call('POST', '/api/shop/logo', { body: { image: 'data:image/png;base64,AAAA' } })).s, 400);
  // Image readers need a signed-in shop user.
  { const saved = cookie; cookie = ''; assert.equal((await call('POST', '/api/scale-read', { body: { frame: 'data:image/jpeg;base64,/9j/' } })).s, 401); assert.equal((await call('POST', '/api/doc-read', { body: { image: 'data:image/png;base64,AAAA' } })).s, 401); cookie = saved; }
  assert.equal((await call('POST', '/api/shop/logo', { body: { image: 'data:image/jpeg;base64,iVBORw0KGgo=' } })).s, 400);
  assert.equal((await call('GET', '/api/shop')).b.profile.logoHash, logoHash);
  cookie = '';
  const served = await fetch(BASE + `/api/shop/logo/${logoHash}`);
  assert.equal(served.status, 200); assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(BASE + '/api/shop/logo/' + '0'.repeat(64))).status, 404);
  assert.equal((await call('POST', '/api/login', { body: { username: 'owner1', password: 'biz-owner-pass' } })).s, 200);
  step('logo: stored by hash, served publicly, bad bytes refused');

  // Weights: net gold-bearing weight must stay above zero, whichever order the values are entered.
  const t3 = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const W = (type, payload, token = t3.jToken) => call('POST', `/api/tx/${t3.txId}/events`, { token, body: { type, payload } });
  assert.equal((await W('MeasurementRecorded', { field: 'stones', valueMg: 10000, source: 'manual' })).s, 200);
  assert.equal((await W('MeasurementRecorded', { field: 'gross', valueMg: 5000, source: 'manual' })).s, 400); // stones first: gross too small
  assert.equal((await W('MeasurementRecorded', { field: 'gross', valueMg: 10000, source: 'manual' })).s, 400); // equal leaves zero net
  assert.equal((await W('MeasurementRecorded', { field: 'gross', valueMg: 12000, source: 'manual' })).s, 200);
  assert.equal((await W('MeasurementRecorded', { field: 'stones', valueMg: 12000, source: 'manual' })).s, 400);
  assert.equal((await W('MeasurementRecorded', { field: 'gross', valueMg: 9000, source: 'document', docHash: 'a'.repeat(64) })).s, 400); // bill path is checked too
  const t4 = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const W2 = (type, payload) => call('POST', `/api/tx/${t4.txId}/events`, { token: t4.jToken, body: { type, payload } });
  assert.equal((await W2('MeasurementRecorded', { field: 'gross', valueMg: 5000, source: 'manual' })).s, 200);
  assert.equal((await W2('MeasurementRecorded', { field: 'stones', valueMg: 10000, source: 'manual' })).s, 400); // gross first: stones too big
  step('weights: stones and gross checked in both orders and on the bill path');

  // Deductions: cannot push the offer below zero, and no offer is made in that case.
  const t5 = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const W5 = (type, payload) => call('POST', `/api/tx/${t5.txId}/events`, { token: t5.jToken, body: { type, payload } });
  await W5('MeasurementRecorded', { field: 'gross', valueMg: 1000, source: 'manual' });
  await W5('MeasurementRecorded', { field: 'stones', valueMg: 0, source: 'manual' });
  await W5('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  assert.equal((await W5('RateRecorded', { ratePaise: 12630_00 * 10 })).s, 400); // a per-10-gram figure is refused: the rate is per gram
  await W5('RateRecorded', { ratePaise: 100000 }); // gold value ₹915.60 is below the posted charges of ₹1,500
  assert.equal((await W5('ValuationGenerated', {})).s, 400);
  assert.equal((await W5('DeductionEntered', { name: 'refining', amountPaise: 200000 })).s, 400);
  step('deductions cannot exceed the gold value; no negative offer is issued');

  // Stale offer: changing an input after an offer is presented moves the exchange to "Recalculation required"
  // and leaves its offer out of the totals.
  const t6 = (await call('POST', '/api/tx', { body: { refiningPaise: 10000, testingPaise: 5000 } })).b;
  const W6 = (type, payload) => call('POST', `/api/tx/${t6.txId}/events`, { token: t6.jToken, body: { type, payload } });
  await W6('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await W6('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await W6('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  await W6('RateRecorded', { ratePaise: 1300000 });
  assert.equal((await W6('ValuationGenerated', {})).s, 200);
  const before = (await call('GET', '/api/dashboard/summary')).b.offersPaise;
  await W6('RateRecorded', { ratePaise: 1250000 }); // input changed after the offer
  const row = (await call('GET', '/api/transactions?q=' + t6.txId.slice(0, 8))).b.rows.find((r) => r.txId === t6.txId);
  assert.equal(row.status, 'Recalculation required');
  assert.equal((await call('GET', '/api/dashboard/summary')).b.offersPaise, before - row.offerPaise);
  step('stale offer: marked for recalculation and excluded from offer totals');

  // Fineness: only standard purities are accepted, from any source.
  for (const bad of [1, 47, 123, 1000]) assert.equal((await W5('MeasurementRecorded', { field: 'fineness', value: bad, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' })).s, 400);
  // A hallmark purity needs a well-formed HUID; without one it is refused, so it cannot price an offer.
  assert.equal((await W5('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark' })).s, 400);
  assert.equal((await W5('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'XY' })).s, 400);
  assert.equal((await W5('MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234' })).s, 400); // a hallmark needs its photo too
  assert.equal((await W5('MeasurementRecorded', { field: 'fineness', value: 916, source: 'document', docHash: 'b'.repeat(64) })).s, 200); // a bill's purity is a document reading
  assert.equal((await call('GET', `/api/tx/${t5.txId}`, { token: t5.jToken })).b.events.filter((e) => e.type === 'MeasurementRecorded' && e.payload.field === 'fineness').at(-1).payload.source, 'document');
  assert.equal((await W5('MeasurementRecorded', { field: 'fineness', value: 750, source: 'manual' })).s, 200);
  step('fineness: only standard purities are accepted');

  // Register: a HUID stays unique after the item is sold; karigar returns cannot exceed what is outstanding.
  const reg = (await call('GET', '/api/register/session')).b.token;
  const R = (type, payload) => call('POST', '/api/register/events', { token: reg, body: { type, payload, cid: crypto.randomUUID() } });
  assert.equal((await R('StockAdded', { huid: 'AB12CD', item: 'Necklace 22K', mg: 12000, fineness: 916 })).s, 200);
  assert.equal((await R('StockAdded', { huid: 'AB12CD', item: 'Ring', mg: 3000, fineness: 916 })).s, 400);
  assert.equal((await R('StockSold', { huid: 'AB12CD' })).s, 200);
  assert.equal((await R('StockAdded', { huid: 'AB12CD', item: 'Necklace again', mg: 12000, fineness: 916 })).s, 400); // sold, still unique
  assert.equal((await R('StockAdded', { huid: 'EF34GH', item: 'Ring 22K', mg: 3000, fineness: 916 })).s, 200);
  step('register: HUID stays unique after the item is sold');

  // HUID checks: recorded as what someone found; nothing is verified without a check; no service here means "not connected".
  assert.equal((await R('HUIDChecked', { huid: 'EF34GH', result: 'matches', method: 'portal' })).s, 200);
  assert.equal((await R('HUIDChecked', { huid: 'EF34GH', result: 'maybe', method: 'portal' })).s, 400);
  assert.equal((await R('HUIDChecked', { huid: 'ZZ99ZZ', result: 'matches', method: 'portal' })).s, 400);
  const led2 = (await call('GET', '/api/register/session')).b.token;
  const ledger = (await call('GET', '/api/register/ledger', { token: led2 })).b;
  assert.equal(ledger.stock.find((s) => s.huid === 'EF34GH').lastCheck.result, 'matches');
  assert.equal(ledger.stock.find((s) => s.huid === 'EF34GH').lastCheck.by, 'owner1'); // who checked is kept
  assert.equal((await call('POST', '/api/huid/check', { body: { huid: 'EF34GH' } })).b.status, 'not connected');
  step('HUID: checks are recorded; nothing is verified until a check exists');

  // Karigar: returns (finished plus scrap) cannot exceed the gold still outstanding.
  assert.equal((await R('KarigarIssued', { karigar: 'Ravi', mg: 10000 })).s, 200);
  assert.equal((await R('KarigarReturned', { karigar: 'Ravi', mg: 8000, scrapMg: 500 })).s, 200); // outstanding 1500 left
  assert.equal((await R('KarigarReturned', { karigar: 'Ravi', mg: 1000, scrapMg: 600 })).s, 400); // 1600 > 1500
  assert.equal((await R('KarigarReturned', { karigar: 'Ravi', mg: 10000, scrapMg: 0 })).s, 400); // more than issued
  assert.equal((await R('KarigarReturned', { karigar: 'Ravi', mg: 1000, scrapMg: 400 })).s, 200); // exactly 1400 leaves 100
  assert.equal((await R('KarigarReturned', { karigar: 'Ravi', mg: 150, scrapMg: 0 })).s, 400); // only 100 outstanding
  assert.equal((await R('KarigarReturned', { karigar: 'Ravi', mg: 100, scrapMg: 0 })).s, 200); // exactly zero outstanding
  step('karigar: returns cannot exceed the outstanding balance, across partial returns');

  // Two issues out with one karigar: a return must name its issue, and loss is counted only on settled issues.
  assert.equal((await R('KarigarIssued', { karigar: 'Anil', mg: 10000 })).s, 200);
  assert.equal((await R('KarigarIssued', { karigar: 'Anil', mg: 20000 })).s, 200);
  assert.equal((await R('KarigarReturned', { karigar: 'Anil', mg: 9000 })).s, 400); // which issue?
  let anil = (await call('GET', '/api/register/ledger', { token: reg })).b.karigars.find((k) => k.karigar === 'Anil');
  const [i1, i2] = anil.issues.map((i) => i.id);
  assert.equal((await R('KarigarReturned', { karigar: 'Anil', issue: i1, mg: 9800, scrapMg: 0, settles: true })).s, 200);
  assert.equal((await R('KarigarReturned', { karigar: 'Anil', issue: i1, mg: 100 })).s, 400); // settled issues take no more
  assert.equal((await R('KarigarReturned', { karigar: 'Anil', issue: i2, mg: 20001 })).s, 400); // more than that issue
  anil = (await call('GET', '/api/register/ledger', { token: reg })).b.karigars.find((k) => k.karigar === 'Anil');
  assert.equal(anil.lossMg, 200); assert.equal(anil.lossPct, 2); assert.equal(anil.openMg, 20000);
  step('karigar: returns are linked to an issue; a second batch at the bench is open, not lost');

  // Purity instruments: a karat meter reading needs its photo; a touchstone is recorded by a named shop user,
  // and never over a hallmark or meter value already on record.
  const t9 = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const W9 = (type, payload) => call('POST', `/api/tx/${t9.txId}/events`, { token: t9.jToken, body: { type, payload } });
  assert.equal((await W9('MeasurementRecorded', { field: 'fineness', value: 916, source: 'meter' })).s, 400); // no photo
  assert.equal((await W9('MeasurementRecorded', { field: 'fineness', value: 916, source: 'meter', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', meter: 'Karat meter A' })).s, 200);
  let t9ev = (await call('GET', `/api/tx/${t9.txId}`, { token: t9.jToken })).b.events;
  assert.ok(t9ev.at(-1).payload.frameHash && t9ev.at(-1).payload.source === 'meter');
  assert.equal((await W9('MeasurementRecorded', { field: 'fineness', value: 750, source: 'touchstone' })).s, 400); // token path refused for touchstone
  assert.equal((await call('POST', `/api/tx/${t9.txId}/touchstone`, { body: { value: 750 } })).s, 400); // meter already on record
  assert.equal((await W9('MeasurementRecorded', { field: 'fineness', value: 916, source: 'bogus' })).s, 400);
  step('purity: meter keeps its photo; a touchstone cannot replace an instrument reading or come from a counter token');

  // Only a hallmark record or a karat meter reading can price an offer. Manual, bill and touchstone purity are recorded but never price.
  const priced = async (source, extra = {}) => {
    const t = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
    const W = (type, payload) => call('POST', `/api/tx/${t.txId}/events`, { token: t.jToken, body: { type, payload } });
    await W('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
    await W('MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
    await W('RateRecorded', { ratePaise: 1300000 });
    if (source === 'touchstone') assert.equal((await call('POST', `/api/tx/${t.txId}/touchstone`, { body: { value: 750 } })).s, 200);
    else await W('MeasurementRecorded', { field: 'fineness', value: 916, source, ...extra });
    return (await W('ValuationGenerated', {})).s;
  };
  assert.equal(await priced('manual'), 400);
  assert.equal(await priced('touchstone'), 400);
  assert.equal(await priced('document', { docHash: 'c'.repeat(64) }), 400);
  assert.equal(await priced('hallmark', { huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }), 200);
  assert.equal(await priced('meter', { frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }), 200);
  step('pricing: only hallmark or meter purity sets the offer; manual, bill and touchstone do not');

  // AI: a bill is read by the AI service; its values are checked (an invalid purity is dropped, never corrected).
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  assert.equal((await call('GET', '/api/ai/status')).b.enabled, true);
  const jpeg = 'data:image/jpeg;base64,' + (await sharp({ create: { width: 64, height: 48, channels: 3, background: '#123' } }).jpeg().toBuffer()).toString('base64');
  assert.deepEqual((await call('POST', '/api/scale-read', { body: { frame: jpeg } })).b.reading, { valueMg: 20120, confidence: 0.97, engine: 'gemini' });
  const doc = await call('POST', '/api/doc-read', { body: { image: PNG } });
  assert.equal(doc.s, 200); assert.equal(doc.b.reader, 'gemini');
  assert.equal(doc.b.fields.grossG.value, 20.12);
  assert.equal(doc.b.fields.fineness, undefined); // 47 is not a standard purity, so it is dropped
  assert.equal(doc.b.fields.huid.value, 'AB12CD');
  assert.equal(doc.b.fields.date.value, '2026-11-01');
  assert.equal(doc.b.details.jeweller, 'Ravi Jewellers');
  assert.ok(aiKeysSeen.includes('test-key-not-real'));
  step('bill read by AI: values checked, invalid purity dropped, key sent from the server only');

  // Evidence reconciliation: the explanation may use only recorded numbers and may not accuse.
  const t8 = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const W8 = (type, payload) => call('POST', `/api/tx/${t8.txId}/events`, { token: t8.jToken, body: { type, payload } });
  await W8('MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'scale', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', byHand: false, confidencePct: 95 });
  await W8('MeasurementRecorded', { field: 'gross', valueMg: 20450, source: 'document', docHash: 'a'.repeat(64) });
  await W8('MeasurementRecorded', { field: 'gross', valueMg: 19800, source: 'manual' });
  reconcileAnswer = { summary: '{{source1_name}} reads {{source1_g}} g, {{source2_name}} {{source2_g}} g and {{source3_name}} {{source3_g}} g. The largest difference is {{diff_g}} g.', disagreements: ['{{source2_name}} and {{source3_name}} differ by {{diff_g}} g.'], missingEvidence: [] };
  const ok = await call('POST', '/api/ai/reconcile', { body: { txId: t8.txId } });
  assert.equal(ok.b.aiStatus, 'ok'); assert.equal(ok.b.deterministic.status, 'review');
  assert.ok(ok.b.explanation.summary.includes('0.650') && ok.b.explanation.summary.includes('Previous bill') && ok.b.explanation.summary.includes('20.450'));
  // The model may not write its own numbers, or use a placeholder the record does not have.
  reconcileAnswer = { summary: 'About 10 sources were compared; the difference is {{diff_g}} g.', disagreements: [], missingEvidence: [] };
  assert.equal((await call('POST', '/api/ai/reconcile', { body: { txId: t8.txId } })).b.aiStatus, 'refused');
  reconcileAnswer = { summary: 'The difference is {{source9_g}} g.', disagreements: [], missingEvidence: [] };
  assert.equal((await call('POST', '/api/ai/reconcile', { body: { txId: t8.txId } })).b.aiStatus, 'refused');
  reconcileAnswer = { summary: 'This looks like fraud: 20.000 g recorded.', disagreements: [], missingEvidence: [] };
  const accused = await call('POST', '/api/ai/reconcile', { body: { txId: t8.txId } });
  assert.equal(accused.b.aiStatus, 'refused'); assert.equal(accused.b.explanation, null);
  assert.equal(accused.b.deterministic.status, 'review'); // the comparison itself is still shown
  reconcileAnswer = { summary: 'The operator entry is 21.000 g.', disagreements: [], missingEvidence: [] };
  assert.equal((await call('POST', '/api/ai/reconcile', { body: { txId: t8.txId } })).b.aiStatus, 'refused'); // a number not in the record
  cookie = '';
  assert.equal((await call('GET', '/api/ai/status')).s, 401);
  cookie = (await (async () => { await call('POST', '/api/login', { body: { username: 'owner1', password: 'biz-owner-pass' } }); return cookie; })());
  step('evidence reconciliation: the AI explains the comparison; accusations and invented numbers are refused');

  // Regression: an accepted offer that changes before consent cannot become a receipt; the new offer needs its own acceptance.
  const tS = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const WS = (token, type, payload) => call('POST', `/api/tx/${tS.txId}/events`, { token, body: { type, payload } });
  await WS(tS.jToken, 'MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await WS(tS.jToken, 'MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await WS(tS.jToken, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  await WS(tS.jToken, 'RateRecorded', { ratePaise: 1300000 });
  await WS(tS.jToken, 'ValuationGenerated', {});
  const offer1 = (await call('GET', `/api/tx/${tS.txId}`, { token: tS.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1).hash;
  assert.equal((await WS(tS.cToken, 'OfferAccepted', { valuationHash: offer1 })).s, 200);
  await WS(tS.jToken, 'RateRecorded', { ratePaise: 1250000 }); // the jeweller changes an input after acceptance
  const consentInfo = (await call('GET', '/api/info')).b;
  const consentOk = { version: consentInfo.consent.version, textHash: consentInfo.consentHash };
  assert.equal((await WS(tS.cToken, 'ConsentGiven', consentOk)).s, 400); // no receipt for the stale acceptance
  await WS(tS.jToken, 'ValuationGenerated', {});
  assert.equal((await WS(tS.cToken, 'ConsentGiven', consentOk)).s, 400); // the new offer is not accepted yet
  const offer2 = (await call('GET', `/api/tx/${tS.txId}`, { token: tS.jToken })).b.events.filter((e) => e.type === 'ValuationGenerated').at(-1).hash;
  assert.equal((await WS(tS.cToken, 'OfferAccepted', { valuationHash: offer2 })).s, 200);
  assert.equal((await WS(tS.cToken, 'ConsentGiven', consentOk)).s, 200);
  const evsS = (await call('GET', `/api/tx/${tS.txId}`, { token: tS.cToken })).b.events;
  const receiptS = evsS.find((e) => e.type === 'ReceiptIssued').payload;
  assert.equal(receiptS.offerPaise, evsS.find((e) => e.hash === offer2).payload.offerPaise); // the receipt carries the offer accepted last
  step('stale acceptance: no receipt until the new offer is accepted, and the receipt carries that offer');

  // Regression: two Gold DRS dcases on the same deduction keep their own amounts and their own history.
  const tD = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const WD = (token, type, payload) => call('POST', `/api/tx/${tD.txId}/events`, { token, body: { type, payload } });
  await WD(tD.jToken, 'MeasurementRecorded', { field: 'gross', valueMg: 20000, source: 'manual' });
  await WD(tD.jToken, 'MeasurementRecorded', { field: 'stones', valueMg: 2000, source: 'manual' });
  await WD(tD.jToken, 'MeasurementRecorded', { field: 'fineness', value: 916, source: 'hallmark', huid: 'HM1234', frame: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' });
  await WD(tD.jToken, 'RateRecorded', { ratePaise: 1300000 });
  await WD(tD.jToken, 'DeductionEntered', { name: 'refining', amountPaise: 150000 });
  await WD(tD.cToken, 'DRSRequested', { name: 'refining' });
  await call('POST', `/api/drs/${tD.txId}/respond`, { body: { name: 'refining', text: 'First explanation.' } });
  await WD(tD.cToken, 'DRSCustomerDecision', { name: 'refining', decision: 'accepted' });
  await WD(tD.jToken, 'DeductionEntered', { name: 'refining', amountPaise: 180000 }); // a second, larger deduction
  await WD(tD.cToken, 'DRSRequested', { name: 'refining' });
  const dcases = (await call('GET', '/api/drs/cases')).b.cases.filter((c) => c.txId === tD.txId).sort((a, b) => a.seq - b.seq);
  assert.equal(dcases.length, 2);
  assert.equal(dcases[0].entered, 150000); assert.equal(dcases[1].entered, 180000); // each case keeps the amount it was raised on
  assert.equal(dcases[0].posted, 100000); assert.equal(dcases[1].posted, 100000);
  assert.ok(dcases[0].history.every((h) => h.seq < dcases[1].seq)); // the first case's history does not include the second request
  assert.ok(!dcases[0].history.some((h) => h.type === 'DeductionEntered' && h.payload.amountPaise === 180000));
  assert.ok(dcases[0].resolvedAt, 'accepted case has a resolution time');
  step('Gold DRS: each case keeps its own amounts and history; an accepted case has its resolution time');

  // Scale photos: shop sign-in, or the exchange's own token in a header only. Nobody else can fetch them by hash.
  const frameHash = (await call('GET', `/api/tx/${t8.txId}`, { token: t8.jToken })).b.events.find((e) => e.payload && e.payload.frameHash).payload.frameHash;
  const savedCookie = cookie; cookie = '';
  assert.equal((await fetch(`${BASE}/api/frame/${frameHash}`)).status, 401);
  assert.equal((await fetch(`${BASE}/api/frame/${frameHash}`, { headers: { 'x-tx': t8.txId, 'x-token': '0'.repeat(32) } })).status, 401);
  assert.equal((await fetch(`${BASE}/api/frame/${frameHash}?tx=${t8.txId}&t=${t8.cToken}`)).status, 401); // tokens in the URL are not accepted
  assert.equal((await fetch(`${BASE}/api/frame/${frameHash}`, { headers: { 'x-tx': t8.txId, 'x-token': t8.cToken } })).status, 200);
  cookie = savedCookie;
  assert.equal((await fetch(`${BASE}/api/frame/${frameHash}`, { headers: { cookie } })).status, 200);
  step('scale photos: shop sign-in or the exchange token only');

  // Agent: reads tool results and answers; it cannot call a write tool; owner-only tools are refused for staff.
  const ask = (question) => call('POST', '/api/ai/ask', { body: { question } });
  const a1 = (await ask('How many exchanges today?')).b;
  assert.equal(a1.status, 'ok'); assert.equal(a1.calls[0].name, 'get_dashboard_summary'); assert.equal(a1.calls[0].ok, true);
  assert.match(a1.answer, /exchanges? today/);
  const a2 = (await ask('WRITE_TEST resolve the DRS case')).b;
  assert.equal(a2.calls[0].name, 'record_drs_resolution'); assert.equal(a2.calls[0].ok, false); // not on the tool list
  assert.match(a2.answer, /could not/);
  const a3 = (await ask('OWNER_TEST what do karigars owe?')).b;
  assert.equal(a3.calls[0].name, 'get_karigar_balances'); assert.equal(a3.calls[0].ok, true); // owner signed in
  assert.equal((await call('POST', '/api/ai/ask', { body: { question: 'hi' } })).s, 400); // too short
  // A figure no tool returned is withheld, not shown as a verified answer.
  const unv = (await ask('UNVERIFIED_TEST what is the total?')).b;
  assert.equal(unv.status, 'unverified'); assert.equal(unv.answer, null);
  assert.ok(unv.unmatched.includes('987654'), 'the unmatched figure is listed');
  // Second check: an answer its records do not support is withheld; if the second check cannot run, the answer is shown and labelled.
  const sem = (await ask('SEMANTIC_TEST how many today?')).b;
  assert.equal(sem.status, 'unverified'); assert.equal(sem.answer, null); assert.equal(sem.semantic, 'unsupported');
  assert.ok(sem.claims.length >= 1, 'the unsupported claim is reported');
  verifyMode = 'down';
  const down = (await ask('VERIFYDOWN_TEST how many today?')).b;
  verifyMode = 'normal';
  assert.equal(down.status, 'ok'); assert.match(down.answer, /2 exchanges today/); assert.equal(down.semantic, 'not run');
  const upAgain = (await ask('VERIFYDOWN_TEST how many today?')).b;
  assert.equal(upAgain.semantic, 'supported');
  step('second check: unsupported answers withheld; an unavailable check is labelled, not hidden');
  // Speech: the shop speaks and transcribes; the customer may hear their own exchange; bad input is refused.
  const spShop = (await call('POST', '/api/speech/speak', { body: { lang: 'kn', text: 'ಒಟ್ಟು ತೂಕ 20 ಗ್ರಾಂ.' } })).b;
  assert.equal(spShop.aiStatus, 'ok'); assert.ok(spShop.audio, 'the shop hears the Kannada line');
  // Text is sent as written (letters such as s are not stripped), and the language code is sent with it.
  await call('POST', '/api/speech/speak', { body: { lang: 'en', text: 'gross status scale' } });
  assert.ok(lastSpeechBody.includes('gross status scale'), 'the spoken text reaches the model unchanged');
  assert.ok(lastSpeechBody.includes('en-IN'), 'the language code is sent with the speech request');
  const spCust = (await call('POST', '/api/speech/speak', { token: cToken, body: { txId, lang: 'kn', text: 'ಒಟ್ಟು ತೂಕ 20 ಗ್ರಾಂ.' } })).b;
  assert.equal(spCust.aiStatus, 'ok'); assert.ok(spCust.audio, 'the customer hears their own exchange with its token');
  assert.equal((await call('POST', '/api/speech/speak', { token: 'not-a-token', body: { txId, lang: 'kn', text: 'x' } })).s, 400, 'a wrong token is refused');
  assert.equal((await call('POST', '/api/speech/speak', { body: { lang: 'xx', text: 'x' } })).b.aiStatus, 'refused', 'a language not set up is refused');
  const tr = (await call('POST', '/api/speech/transcribe', { body: { audio: 'UklGRg==', mime: 'audio/wav', lang: 'en' } })).b;
  assert.equal(tr.aiStatus, 'ok'); assert.equal(tr.text, 'twenty grams');
  assert.equal((await call('POST', '/api/speech/transcribe', { body: { audio: 'UklGRg==', mime: 'text/plain', lang: 'en' } })).b.aiStatus, 'refused', 'a non-audio file is refused');
  step('speech: the shop and the customer can hear; transcription returns text; wrong tokens and bad files are refused');
  const a5 = (await ask('RATES_TEST what rate is recorded?')).b;
  assert.equal(a5.calls[0].name, 'get_rates'); assert.equal(a5.calls[0].ok, true); // the rates tool runs and returns figures
  const a6 = (await ask('FLAGS_TEST which deductions are flagged?')).b;
  assert.equal(a6.calls[0].name, 'list_flags'); assert.equal(a6.calls[0].ok, true);
  const a7 = (await ask('RULES_TEST what are the deduction rules?')).b;
  assert.equal(a7.calls[0].name, 'get_deduction_rules'); assert.equal(a7.calls[0].ok, true);
  const a8 = (await ask('STOCK_TEST how much gold is in stock?')).b;
  assert.equal(a8.calls[0].name, 'get_stock_summary'); assert.equal(a8.calls[0].ok, true);
  const a9 = (await ask('RECEIPTS_TEST how many receipts?')).b;
  assert.equal(a9.calls[0].name, 'list_receipts'); assert.equal(a9.calls[0].ok, true);
  const a4 = (await ask('BACKUP_TEST which backups exist?')).b;
  assert.equal(a4.calls[0].name, 'list_backups'); assert.equal(a4.calls[0].ok, true); // the owner may see backups
  step('agent: read-only tools, a refused write tool, and a clear answer from tool results');

  // IBJA rate: recorded with its source and the date IBJA published it; a missing or future date is refused.
  const tI = (await call('POST', '/api/tx', { body: { refiningPaise: 100000, testingPaise: 50000 } })).b;
  const WI = (payload) => call('POST', `/api/tx/${tI.txId}/events`, { token: tI.jToken, body: { type: 'RateRecorded', payload } });
  assert.equal((await WI({ ratePaise: 1263000, source: 'ibja' })).s, 400); // no date
  assert.equal((await WI({ ratePaise: 1263000, source: 'ibja', publishedDate: '2999-01-01' })).s, 400); // future
  assert.equal((await WI({ ratePaise: 1263000, source: 'ibja', publishedDate: '2026-11-27' })).s, 200);
  const rateEv = (await call('GET', `/api/tx/${tI.txId}`, { token: tI.jToken })).b.events.filter((e) => e.type === 'RateRecorded').at(-1).payload;
  assert.equal(rateEv.source, 'ibja'); assert.equal(rateEv.publishedBy, 'IBJA'); assert.equal(rateEv.publishedDate, '2026-11-27');
  step('IBJA rate: recorded with its publisher and date; a missing or future date is refused');

  // Backup: an owner takes a consistent copy while the server runs; staff cannot.
  const bk = await call('POST', '/api/admin/backup', {});
  assert.equal(bk.s, 200); assert.ok(bk.b.events >= 1);
  assert.ok(fs.existsSync(path.join(DATA_DIR, 'backups', bk.b.file)));
  const bl = await call('GET', '/api/admin/backups');
  assert.equal(bl.s, 200); assert.ok(bl.b.backups.some((b) => b.name === bk.b.file));
  { const saved = cookie; cookie = ''; assert.equal((await call('POST', '/api/admin/backup', {})).s, 401); cookie = saved; }
  step('backup: owner takes a consistent copy while running; signed-out requests are refused');

  // Signed out: business routes refuse.
  assert.equal((await call('GET', '/api/dashboard/summary', { token: 'x' })).s, 200); // cookie still valid here
  cookie = '';
  assert.equal((await call('GET', '/api/dashboard/summary')).s, 401);
  step('business views require a signed-in shop user');

  console.log('\nbusiness views: all passed');
} catch (e) {
  console.error('FAILED:', e.message); console.error('--- server log ---\n' + log); process.exitCode = 1;
} finally {
  srv.kill(); aiStub.close(); fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // Windows keeps the database file locked for a moment
}
