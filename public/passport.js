// Swarna Passport: a book of the receipts this phone holds. Everything shown is checked here, on this phone.
import { valuate, verifyChain, fmt, sha, canon, sourceLabel, RATE_BAND_PCT } from '/shared/core.js';
import { esc } from '/ui.js';

// The 3D scene is optional: if its library cannot load, the page still works without it.
import('/scene.js').then(({ mountScene }) => mountScene(document.getElementById('bg'), { mini: true, backdrop: true })).catch(() => {});
const KEY = 'swarna.passport';
const LABEL = {
  TransactionCreated: 'Exchange opened', ChargesFrozen: 'Shop charges frozen', MeasurementRecorded: 'Measurement recorded',
  RateRecorded: 'Reference rate recorded', DeductionEntered: 'Deduction entered', DeductionFlagged: 'Deduction flagged',
  ValuationGenerated: 'Offer presented', DRSRequested: 'Gold DRS requested', DRSResponded: 'Explanation recorded',
  DRSCustomerDecision: 'You answered a Gold DRS explanation', DRSResolved: 'Gold DRS closed', OfferAccepted: 'You accepted the offer',
  OfferDeclined: 'You declined the offer', ConsentGiven: 'You agreed to keep the receipt', ConsentDeclined: 'You declined to keep the receipt',
  ReceiptIssued: 'Receipt signed',
};
const detail = (e) => e.type === 'DRSResolved' ? ' · ' + esc(String(e.payload.outcome || '')) : e.type === 'MeasurementRecorded' && e.payload.frameHash ? ' · photo kept' : '';
const fingerprint = (pub) => sha(pub).slice(0, 16).match(/.{4}/g).join('-');
const pp = () => JSON.parse(localStorage.getItem(KEY) || '{}');
const save = (p) => localStorage.setItem(KEY, JSON.stringify(p));
const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

// One page of the book: the receipt, its seal, its facts, and what the customer can do with it.
// Each figure shows where it came from, and only the receipt's own checks are ever called verified.
const FIELD = { gross: 'Gross weight', stones: 'Non-gold weight', fineness: 'Purity', rate: 'Gold rate' };
const evidenceRows = (bundle, receiptOk) => {
  const rows = [];
  const last = new Map();
  for (const e of bundle.events) {
    if (e.type === 'MeasurementRecorded') last.set(e.payload.field, e);
    if (e.type === 'RateRecorded') last.set('rate', e);
  }
  const ref = bundle.events.filter((e) => e.type === 'ReferenceRateRecorded').at(-1);
  const check = valuate(bundle.events).rateCheck;
  for (const [key, e] of last) {
    const label = FIELD[key] || key;
    const src = key === 'rate' ? sourceLabel({ source: e.payload.source, publishedDate: e.payload.publishedDate }) : sourceLabel(e.payload);
    const hallmark = e.payload.source === 'hallmark';
    const check = hallmark ? 'HUID not independently verified' : receiptOk ? 'the receipt signature covers this record' : 'not independently verified';
    rows.push(`<div class="pp-line"><span>${esc(label)}</span><span>${esc(src)}<small>${esc(check)}</small></span></div>`);
  }
  if (ref) {
    const rc = check ? (check.withinBand ? `within ${RATE_BAND_PCT}% of the rate used (${check.differencePct > 0 ? '+' : ''}${check.differencePct}%)` : `differs from the rate used by ${check.differencePct > 0 ? '+' : ''}${check.differencePct}%: check before relying on it`) : '';
    rows.push(`<div class="pp-line"><span>Published reference</span><span>${esc(fmt(ref.payload.ratePaise, 'paise'))} per gram, ${esc(ref.payload.publishedBy)}, published ${esc(ref.payload.publishedDate)}<small>${esc(rc)}</small></span></div>`);
  }
  // Each review as its full sequence: the request and its amounts, the shop's explanation, your answer, and the close.
  const reqs = bundle.events.filter((x) => x.type === 'DRSRequested');
  for (const req of reqs) {
    const steps = [];
    const after = bundle.events.filter((x) => x.seq >= req.seq && x.payload && x.payload.name === req.payload.name);
    const nextReq = after.find((x) => x.type === 'DRSRequested' && x.seq > req.seq);
    for (const e of after) {
      if (nextReq && e.seq >= nextReq.seq) break;
      if (e.type === 'DRSRequested') steps.push('Asked for a review: posted ' + esc(fmt(e.payload.posted ?? 0, 'paise')) + ', entered ' + esc(fmt(e.payload.entered ?? 0, 'paise')) + '.');
      if (e.type === 'DRSResponded') steps.push('Shop explanation: ' + esc(e.payload.text || ''));
      if (e.type === 'DRSCustomerDecision') steps.push('You ' + esc(e.payload.decision) + ' the explanation.');
      if (e.type === 'DRSResolved') steps.push('Closed as ' + esc(String(e.payload.outcome || '')) + (e.payload.note ? ': ' + esc(e.payload.note) : '') + '.');
    }
    rows.push('<div class="pp-line pp-review"><span>Review of ' + esc(req.payload.name) + '</span><span>' + steps.map((t) => '<small>' + t + '</small>').join('<br>') + '</span></div>');
  }
  // A review's outcome and note, and each photo the shop kept with a reading, shown on the page.
  for (const e of bundle.events.filter((x) => x.type === 'DRSResolved')) {
    rows.push('<div class="pp-line"><span>Review decision</span><span>' + esc(String(e.payload.outcome || '')) + '<small>' + esc(e.payload.note || 'No note recorded.') + ' Recorded ' + esc(day(e.ts)) + '.</small></span></div>');
  }
  for (const e of bundle.events.filter((x) => x.type === 'MeasurementRecorded' && x.payload.frameHash)) {
    rows.push('<div class="pp-line"><span>Photo kept</span><span>' + esc(FIELD[e.payload.field] || e.payload.field) + ' photo<small>Held by the shop, reference ' + esc(e.payload.frameHash.slice(0, 12)) + '.</small></span></div>');
  }
  return rows.join('');
};
const page = (id, bundle, wording, n, total) => {
  const s = valuate(bundle.events), r = s.receipt, v = bundle.pub ? verifyChain(bundle.events, bundle.pub) : null;
  const consent = [...bundle.events].reverse().find((e) => e.type === 'ConsentGiven');
  const ok = !!(v && v.chainOk && v.sigOk);
  const accepted = r?.outcome === 'accepted';
  const issued = bundle.events.find((e) => e.type === 'ReceiptIssued');
  const wordingLine = !consent ? 'No consent recorded' : wording === 'match' ? `Wording ${esc(consent.payload.version)} matches what you agreed to`
    : wording === 'mismatch' ? 'The stored wording does not match the hash you agreed to' : 'Wording not checked (offline)';
  return `<article class="pp-page" id="r-${esc(id)}">
    <header class="pp-pagehead"><span>Receipt</span><span>Page ${n} of ${total}</span></header>
    <span class="pp-no">${esc(r?.receiptNo || id.slice(0, 8))}</span>
    <span class="pp-shop">${esc(s.shop || '')}</span>
    <div class="pp-seal ${ok ? 'ok' : 'bad'}" aria-hidden="true">${ok ? 'Verified' : 'Not verified'}<small>${ok ? 'on this phone' : 'check failed'}</small></div>
    <div class="pp-rule"></div>
    <div class="pp-amt">${accepted ? esc(fmt(r.offerPaise, 'paise')) : '<span class="mute">Declined</span>'}</div>
    <p class="small">${issued ? `Signed ${esc(day(issued.ts))}` : 'Not yet signed'} · Kept on this phone since ${esc(day(bundle.savedAt))}</p>
    <div class="pp-lines">
      ${evidenceRows(bundle, ok)}
      <div class="pp-line"><span>Transaction ID</span><span><code>${esc(id)}</code><small>Compare with the shop's register.</small></span></div>
      <div class="pp-qr"><img src="/api/qr?d=${encodeURIComponent('SWARNA|' + (r?.receiptNo || '') + '|' + id + '|' + (bundle.pub ? fingerprint(bundle.pub) : ''))}" width="120" height="120" alt="QR code with the receipt number, transaction ID and key fingerprint"><small>Scan to read the receipt number, transaction ID and key fingerprint.</small></div>
      <div class="pp-line"><span>Issuer key</span><span><code>${bundle.pub ? esc(fingerprint(bundle.pub)) : '—'}</code><small>Compare with the shop's Administration page.</small></span></div>
      <div class="pp-line"><span>Consent</span><span>${esc(wordingLine)}</span></div>
    </div>
    <details class="pp-tl">
      <summary>Entries in this receipt · ${bundle.events.length}</summary>
      <ol class="chain">${bundle.events.map((e) => `<li><span class="seq">#${e.seq}</span><div>${esc(LABEL[e.type] || e.type)}${detail(e)} <span class="mute">${esc(new Date(e.ts).toLocaleString('en-IN'))}</span></div></li>`).join('')}</ol>
    </details>
    <footer class="pp-foot">
      <span>Signed by the shop. Checked by this phone.</span>
      <span class="pp-acts">
        <a class="pp-ink" href="/receipt.html#tx=${esc(id)}">Open and verify</a>
        <button class="pp-ink" data-export="${esc(id)}">Export</button>
        <button class="pp-ink pp-danger" data-del="${esc(id)}">Remove</button>
      </span>
    </footer>
  </article>`;
};

// Consent wording is public, so the phone can check that what it stored is the text the customer agreed to.
async function wordingCheck(bundle) {
  const c = [...bundle.events].reverse().find((e) => e.type === 'ConsentGiven');
  if (!c) return 'none';
  try {
    const r = await fetch(`/api/consent/${encodeURIComponent(c.payload.version)}`);
    if (!r.ok) return 'offline';
    const j = await r.json();
    return sha(canon(j.text)) === c.payload.textHash ? 'match' : 'mismatch';
  } catch { return 'offline'; }
}

async function draw() {
  const p = pp();
  const ids = Object.keys(p).sort((a, b) => p[b].savedAt.localeCompare(p[a].savedAt));
  const receipts = ids.map((id) => ({ id, r: valuate(p[id].events).receipt })).filter((x) => x.r);
  const accepted = receipts.filter((x) => x.r.outcome === 'accepted');
  const issued = ids.flatMap((id) => p[id].events.filter((e) => e.type === 'ReceiptIssued').map((e) => e.ts)).sort();
  document.getElementById('summary').innerHTML = ids.length
    ? `<div class="pp-stats">
        <div><b>${ids.length}</b><span>Receipt${ids.length === 1 ? '' : 's'}</span></div>
        <div><b>${accepted.length}</b><span>Accepted</span></div>
        <div><b>${esc(fmt(accepted.reduce((a, x) => a + x.r.offerPaise, 0), 'paise'))}</b><span>Total accepted</span></div>
      </div>
      ${issued.length ? `<p class="pp-since">First receipt signed ${esc(day(issued[0]))}</p>` : ''}`
    : '';
  document.getElementById('toc').innerHTML = receipts.length
    ? `<div class="pp-toc"><h3>Contents</h3><ol>${receipts.map(({ id, r }) => `<li><a href="#r-${esc(id)}"><span>${esc(r.receiptNo || id.slice(0, 8))}</span><i></i><b>${r.outcome === 'accepted' ? esc(fmt(r.offerPaise, 'paise')) : 'declined'}</b></a></li>`).join('')}</ol></div>`
    : '';
  const wordings = await Promise.all(ids.map((id) => wordingCheck(p[id])));
  document.getElementById('list').innerHTML = ids.length
    ? ids.map((id, i) => page(id, p[id], wordings[i], i + 1, ids.length)).join('')
    : '<p class="pp-empty">The first page is empty. It fills when you agree to keep a receipt at a Glass Counter.</p>';
}

document.getElementById('list').onclick = (e) => {
  const p = pp();
  const exp = e.target.dataset.export, del = e.target.dataset.del;
  if (exp && p[exp]) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ events: p[exp].events, pub: p[exp].pub }, null, 1)], { type: 'application/json' }));
    a.download = `swarna-receipt-${exp.slice(0, 8)}.json`; a.click();
  }
  if (del && confirm('Remove this receipt from this phone? The shop keeps its own signed record.')) { delete p[del]; save(p); draw(); }
};

// The whole passport as one file, so the record outlives this phone.
document.getElementById('backupAll').onclick = () => {
  const p = pp(), n = Object.keys(p).length;
  if (!n) { document.getElementById('backupMsg').textContent = 'Nothing to back up yet.'; return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'swarna-passport', version: 1, exportedAt: new Date().toISOString(), receipts: p }, null, 1)], { type: 'application/json' }));
  a.download = `swarna-passport-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  document.getElementById('backupMsg').textContent = `Saved ${n} receipt${n === 1 ? '' : 's'} to a file.`;
};
draw();
