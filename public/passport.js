// Swarna Passport: the receipts this phone holds. Everything shown is checked here, on this phone.
import { mountScene } from '/scene.js';
import { valuate, verifyChain, fmt, sha, canon } from '/shared/core.js';
import { esc } from '/ui.js';

mountScene(document.getElementById('bg'), { mini: true });
const KEY = 'swarna.passport';
const LABEL = {
  TransactionCreated: 'Exchange opened', ChargesFrozen: 'Shop charges frozen', MeasurementRecorded: 'Measurement recorded',
  RateRecorded: 'Reference rate recorded', DeductionEntered: 'Deduction entered', DeductionFlagged: 'Deduction flagged',
  ValuationGenerated: 'Offer presented', DRSRequested: 'Gold DRS requested', DRSResponded: 'Explanation recorded',
  DRSCustomerDecision: 'You answered a Gold DRS explanation', DRSResolved: 'Gold DRS closed', OfferAccepted: 'You accepted the offer',
  OfferDeclined: 'You declined the offer', ConsentGiven: 'You agreed to keep the receipt', ConsentDeclined: 'You declined to keep the receipt',
  ReceiptIssued: 'Receipt signed',
};
const fingerprint = (pub) => sha(pub).slice(0, 16).match(/.{4}/g).join('-');
const pp = () => JSON.parse(localStorage.getItem(KEY) || '{}');
const save = (p) => localStorage.setItem(KEY, JSON.stringify(p));
const card = (id, bundle, wording) => {
  const s = valuate(bundle.events), r = s.receipt, v = bundle.pub ? verifyChain(bundle.events, bundle.pub) : null;
  const consent = [...bundle.events].reverse().find((e) => e.type === 'ConsentGiven');
  const ok = v && v.chainOk && v.sigOk;
  const accepted = r?.outcome === 'accepted';
  const wordingLine = !consent ? 'No consent recorded' : wording === 'match' ? `Wording ${esc(consent.payload.version)} matches what you agreed to`
    : wording === 'mismatch' ? 'The stored wording does not match the hash you agreed to' : 'Wording not checked (offline)';
  return `<article class="pp-card${ok ? '' : ' pp-bad'}">
    <header class="pp-head">
      <div><span class="pp-no">${esc(r?.receiptNo || id.slice(0, 8))}</span><span class="pp-shop">${esc(s.shop || '')}</span></div>
      <span class="pp-pill ${ok ? 'ok' : 'bad'}">${ok ? '✓ Verified on this phone' : '✗ Check failed'}</span>
    </header>
    <div class="pp-amt">${accepted ? esc(fmt(r.offerPaise, 'paise')) : '<span class="mute">Declined</span>'}</div>
    <p class="small mute">Saved ${esc(new Date(bundle.savedAt).toLocaleString())}</p>
    <dl class="pp-facts">
      <div><dt>Issuer key</dt><dd><code>${bundle.pub ? esc(fingerprint(bundle.pub)) : '—'}</code><small>Compare with the shop's Administration page.</small></dd></div>
      <div><dt>Consent</dt><dd>${esc(wordingLine)}</dd></div>
    </dl>
    <details class="pp-tl">
      <summary>Timeline · ${bundle.events.length} signed events</summary>
      <ol class="chain">${bundle.events.map((e) => `<li><span class="seq">#${e.seq}</span><div>${esc(LABEL[e.type] || e.type)} <span class="mute">${esc(new Date(e.ts).toLocaleString())}</span></div></li>`).join('')}</ol>
    </details>
    <footer class="pp-acts">
      <a class="btn" href="/receipt.html#tx=${esc(id)}">Open and verify</a>
      <button class="ghost" data-export="${esc(id)}">Export file</button>
      <button class="ghost pp-danger" data-del="${esc(id)}">Remove</button>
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
  const accepted = ids.map((id) => valuate(p[id].events).receipt).filter((r) => r && r.outcome === 'accepted');
  document.getElementById('summary').innerHTML = ids.length
    ? `<div class="pp-stats">
        <div><b>${ids.length}</b><span>Receipt${ids.length === 1 ? '' : 's'}</span></div>
        <div><b>${accepted.length}</b><span>Accepted</span></div>
        <div><b>${esc(fmt(accepted.reduce((a, r) => a + r.offerPaise, 0), 'paise'))}</b><span>Total accepted</span></div>
      </div>`
    : '';
  const wordings = await Promise.all(ids.map((id) => wordingCheck(p[id])));
  document.getElementById('list').innerHTML = ids.length
    ? ids.map((id, i) => card(id, p[id], wordings[i])).join('')
    : '<p class="pp-empty">No receipts yet. They appear here after you agree to keep one at a Glass Counter.</p>';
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
draw();
