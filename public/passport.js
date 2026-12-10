// Swarna Passport: a leather-bound book of the receipts this phone holds. Everything shown is checked here, on this phone.
// The book is CSS 3D (no WebGL), so it works on every phone; the long evidence for the open page sits flat below it.
import { valuate, verifyChain, fmt, sha, canon, sourceLabel, RATE_BAND_PCT } from '/shared/core.js';
import { esc, api } from '/ui.js';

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
  for (const req of bundle.events.filter((x) => x.type === 'DRSRequested')) {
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
  for (const e of bundle.events.filter((x) => x.type === 'DRSResolved')) {
    rows.push('<div class="pp-line"><span>Review decision</span><span>' + esc(String(e.payload.outcome || '')) + '<small>' + esc(e.payload.note || 'No note recorded.') + ' Recorded ' + esc(day(e.ts)) + '.</small></span></div>');
  }
  for (const e of bundle.events.filter((x) => x.type === 'MeasurementRecorded' && x.payload.frameHash)) {
    rows.push('<div class="pp-line"><span>Photo kept</span><span>' + esc(FIELD[e.payload.field] || e.payload.field) + ' photo<small>Held by the shop, reference ' + esc(e.payload.frameHash.slice(0, 12)) + '.</small></span></div>');
  }
  return rows.join('');
};

// Consent wording is public, so the phone can check that what it stored is the text the customer agreed to.
// The QR on each page opens the full receipt, with its photos, on any phone that scans it: a read-only link the
// customer's own token creates. It expires after 2 hours; a new one replaces it 15 minutes before that, on opening the
// Passport or while it stays open, so the QR on screen always works and an old screenshot of it stops working.
const RENEW_MS = 15 * 60_000;
async function ensureShare(id, bundle, base) {
  if (!bundle.token || !base) return;
  if (bundle.share && bundle.share.exp - Date.now() > RENEW_MS) return;
  try { const { s, exp } = await api(`tx/${id}/share`, { token: bundle.token, body: {} }); bundle.share = { s, exp }; } catch { /* offline: the page shows the plain QR */ }
}
const qrText = (id, bundle, r, fp, base) => bundle.share && bundle.share.exp > Date.now() && base
  ? `${base}/receipt.html#tx=${id}&s=${bundle.share.s}`
  : 'SWARNA|' + (r?.receiptNo || '') + '|' + id + '|' + fp;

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

// ---- The book's artwork --------------------------------------------------------------------------------------------

// The foil emblem: a sixteen-petal rosette around a cut gem. Drawn here, so cover and watermarks share one source.
const emblem = (cls) => {
  const petals = Array.from({ length: 16 }, (_, i) => `<use href="#pp-petal" transform="rotate(${i * 22.5} 60 60)"/>`).join('');
  const dots = Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return `<circle cx="${(60 + 53 * Math.cos(a)).toFixed(2)}" cy="${(60 + 53 * Math.sin(a)).toFixed(2)}" r="0.9"/>`; }).join('');
  return `<svg class="${cls}" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
    <defs><path id="pp-petal" d="M60 17c5 8 6 15 0 24c-6-9-5-16 0-24z"/></defs>
    <g fill="none" stroke="currentColor" stroke-width="1.1"><circle cx="60" cy="60" r="57"/><circle cx="60" cy="60" r="49"/><circle cx="60" cy="60" r="22"/></g>
    <g fill="currentColor">${dots}</g>
    <g fill="none" stroke="currentColor" stroke-width="1">${petals}</g>
    <g stroke="currentColor" stroke-width="0.9" stroke-linejoin="round">
      <path d="M48 56l6-8h12l6 8-12 18z" fill="currentColor" fill-opacity="0.18"/>
      <path d="M48 56h24M54 48l-2 8 8 18 8-18-2-8M60 48v0" fill="none"/>
    </g>
  </svg>`;
};

// Machine-readable lines in the style of a travel document, with ICAO 7-3-1 check digits over each field.
const mrzClean = (s, n) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '<').slice(0, n);
const mrzDigit = (s) => String([...s].reduce((sum, ch, i) => {
  const v = ch === '<' ? 0 : /\d/.test(ch) ? +ch : ch.charCodeAt(0) - 55;
  return sum + v * [7, 3, 1][i % 3];
}, 0) % 10);
const mrzPad = (s, n) => (s + '<'.repeat(n)).slice(0, n);
const mrz = (no, shop, id, ts, fp) => {
  const d = ts ? new Date(ts) : null;
  const ymd = d ? `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}` : '000000';
  const doc = mrzClean(no, 12), tx = mrzClean(id, 14), key = mrzClean(fp, 12);
  return [mrzPad(`RS<SWR<${mrzClean(shop, 16)}<<${doc}`, 36),
    mrzPad(`${tx}${mrzDigit(tx)}<${ymd}${mrzDigit(ymd)}<${key}`, 35) + mrzDigit(tx + ymd + key)];
};

const coverFront = () => `<div class="pp-face pp-front pp-leather">
  <div class="pp-stitch" aria-hidden="true"></div>
  <p class="pp-foil pp-foil-top">SWARNA</p>
  ${emblem('pp-emblem pp-foilsvg')}
  <p class="pp-foil pp-foil-title">Gold Passport</p>
  <p class="pp-foil pp-foil-sub">Signed receipts · kept on this phone</p>
  <span class="pp-chip" aria-hidden="true"><i></i></span>
  <span class="pp-sheen" aria-hidden="true"></span>
</div>`;

const insideCover = (stats) => `<div class="pp-face pp-back pp-velvet">
  <div class="pp-velvet-card">
    ${emblem('pp-emblem-sm')}
    <p class="pp-kicker">This passport belongs to</p>
    <p class="pp-holder">The family who kept these receipts</p>
    <dl class="pp-facts">
      <div><dt>Pages</dt><dd>${stats.count}</dd></div>
      <div><dt>Accepted</dt><dd>${stats.accepted}</dd></div>
      <div><dt>First signed</dt><dd>${stats.first ? esc(day(stats.first)) : '—'}</dd></div>
    </dl>
    <p class="pp-velvet-note">Issued by no one. Each page carries the shop's own signature, checked on this phone.</p>
  </div>
</div>`;

const contentsPage = (receipts) => `<div class="pp-face pp-front pp-paper">
  <header class="pp-pagehead"><span>Contents</span><span>Page 1</span></header>
  <h2 class="pp-h">Receipts in this book</h2>
  ${receipts.length
    ? `<ol class="pp-toc">${receipts.map(({ id, r }, i) => `<li><a href="#r-${esc(id)}" data-go="${i + 1}"><span>${esc(r.receiptNo || id.slice(0, 8))}</span><i></i><b>${r.outcome === 'accepted' ? esc(fmt(r.offerPaise, 'paise')) : 'declined'}</b></a></li>`).join('')}</ol>`
    : '<p class="pp-empty">The first page is empty. It fills when you agree to keep a receipt at a Glass Counter.</p>'}
  ${emblem('pp-water')}
</div>`;

const verso = (n) => `<div class="pp-face pp-back pp-paper pp-verso">
  ${emblem('pp-water pp-water-big')}
  <p class="pp-micro" aria-hidden="true">${'SWARNA · SIGNED · CHECKED · '.repeat(8)}</p>
  <span class="pp-folio">${n}</span>
</div>`;

// The page's data block, in the spirit of a passport's personal-data page. Sources and checks live in the evidence below.
const DATA = [['gross', 'Gross'], ['net', 'Net metal'], ['fineness', 'Fineness'], ['fine', 'Fine gold'], ['rate', 'Rate per gram']];
const visaPage = (id, bundle, n, total, base) => {
  const s = valuate(bundle.events), r = s.receipt, v = bundle.pub ? verifyChain(bundle.events, bundle.pub) : null;
  const ok = !!(v && v.chainOk && v.sigOk);
  const accepted = r?.outcome === 'accepted';
  const issued = bundle.events.find((e) => e.type === 'ReceiptIssued');
  const fp = bundle.pub ? fingerprint(bundle.pub) : '';
  const [m1, m2] = mrz(r?.receiptNo || id, s.shop, id, issued?.ts, fp);
  return `<div class="pp-face pp-front pp-paper pp-visa" id="r-${esc(id)}">
    <header class="pp-pagehead"><span>Receipt ${n} of ${total}</span><span>Page ${2 * n + 1}</span></header>
    <p class="pp-no">${esc(r?.receiptNo || id.slice(0, 8))}</p>
    <p class="pp-shop">${esc(s.shop || '')}</p>
    <div class="pp-rule"></div>
    <div class="pp-amt">${accepted ? esc(fmt(r.offerPaise, 'paise')) : '<span>Declined</span>'}</div>
    <p class="pp-signed">${issued ? `Signed ${esc(day(issued.ts))}` : 'Not yet signed'}<br>On this phone since ${esc(day(bundle.savedAt))}</p>
    <dl class="pp-data">${DATA.map(([k, label]) => { const l = s.lines.find((x) => x.key === k); return l ? `<div><dt>${label}</dt><dd>${esc(fmt(l.value, l.unit))}</dd></div>` : ''; }).join('')}</dl>
    <div class="pp-seal ${ok ? 'ok' : 'bad'}" aria-label="${ok ? 'Verified on this phone' : 'Not verified: check failed'}"><span>${ok ? 'Verified' : 'Not verified'}</span><small>${ok ? 'on this phone' : 'check failed'}</small></div>
    <img class="pp-qr" src="/api/qr?d=${encodeURIComponent(qrText(id, bundle, r, fp, base))}" width="84" height="84" alt="${bundle.share ? 'QR code: scan to open this receipt with all its values and photos' : 'QR code with the receipt number, transaction ID and key fingerprint'}">
    ${bundle.share ? `<span class="pp-qrnote">Scan for the full receipt and photos · renews ${esc(new Date(bundle.share.exp - RENEW_MS).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }))}</span>` : ''}
    <div class="pp-mrz" aria-hidden="true"><span>${esc(m1)}</span><span>${esc(m2)}</span></div>
  </div>`;
};

// What sits flat below the book: the open page's full evidence, readable at any size.
const receiptDetail = (id, bundle, wording, n, total) => {
  const s = valuate(bundle.events), r = s.receipt, v = bundle.pub ? verifyChain(bundle.events, bundle.pub) : null;
  const ok = !!(v && v.chainOk && v.sigOk);
  const consent = [...bundle.events].reverse().find((e) => e.type === 'ConsentGiven');
  const wordingLine = !consent ? 'No consent recorded' : wording === 'match' ? `Wording ${esc(consent.payload.version)} matches what you agreed to`
    : wording === 'mismatch' ? 'The stored wording does not match the hash you agreed to' : 'Wording not checked (offline)';
  return `<article class="pp-sheet">
    <header class="pp-pagehead"><span>Receipt ${n} of ${total} · the evidence</span><span class="${ok ? 'ok' : 'bad'}">${ok ? 'Signature and chain check out' : 'Check failed'}</span></header>
    <h2 class="pp-h">${esc(r?.receiptNo || id.slice(0, 8))}</h2>
    <div class="pp-lines">
      ${evidenceRows(bundle, ok)}
      <div class="pp-line"><span>Transaction ID</span><span><code>${esc(id)}</code><small>Compare with the shop's register.</small></span></div>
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

const summaryDetail = (stats) => stats.count
  ? `<article class="pp-sheet pp-sum">
      <div><b>${stats.count}</b><span>Receipt${stats.count === 1 ? '' : 's'}</span></div>
      <div><b>${stats.accepted}</b><span>Accepted</span></div>
      <div><b>${esc(fmt(stats.total, 'paise'))}</b><span>Total accepted</span></div>
    </article>`
  : '';

// ---- The book itself -----------------------------------------------------------------------------------------------

const book = document.getElementById('book'), tilt = document.getElementById('tilt'), stage = document.getElementById('stage');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TURN_MS = reduce ? 0 : 950;
let leaves = [], spread = -1, maxSpread = 0, data = null, first = true;

function where() {
  const n = data.ids.length;
  return spread < 0 ? 'Closed' : spread === 0 ? 'Contents' : `Receipt ${spread} of ${n}`;
}

function showDetail() {
  const el = document.getElementById('detail');
  if (spread >= 1) {
    const id = data.ids[spread - 1];
    el.innerHTML = receiptDetail(id, data.p[id], data.wordings[spread - 1], spread, data.ids.length);
  } else el.innerHTML = summaryDetail(data.stats);
}

// spread -1 is the closed book; spread 0 is the inside cover and contents; spread k shows receipt k on the right.
function setSpread(s) {
  s = Math.max(-1, Math.min(maxSpread, s));
  const changed = s !== spread;
  spread = s;
  leaves.forEach((leaf, j) => leaf.classList.toggle('flipped', j <= s));
  book.classList.toggle('is-open', s >= 0);
  // Only the two faces you can see take focus and clicks.
  leaves.forEach((leaf, j) => {
    leaf.querySelector('.pp-front').inert = j !== s + 1;
    leaf.querySelector('.pp-back').inert = j !== s;
  });
  document.getElementById('where').textContent = where();
  document.getElementById('prev').disabled = s <= -1;
  document.getElementById('next').disabled = s >= maxSpread;
  if (changed) showDetail();
  // The seal is pressed onto the page once it has landed.
  const seal = s >= 1 && leaves[s + 1]?.querySelector('.pp-seal');
  if (seal && !seal.classList.contains('stamped')) setTimeout(() => seal.classList.add('stamped'), TURN_MS * 0.8);
}

async function draw() {
  const p = pp();
  const ids = Object.keys(p).sort((a, b) => p[b].savedAt.localeCompare(p[a].savedAt));
  const receipts = ids.map((id) => ({ id, r: valuate(p[id].events).receipt })).filter((x) => x.r);
  const accepted = receipts.filter((x) => x.r.outcome === 'accepted');
  const issued = ids.flatMap((id) => p[id].events.filter((e) => e.type === 'ReceiptIssued').map((e) => e.ts)).sort();
  const stats = { count: ids.length, accepted: accepted.length, total: accepted.reduce((a, x) => a + x.r.offerPaise, 0), first: issued[0] };
  const base = await api('info').then((i) => i.lanUrl).catch(() => '');
  const [wordings] = await Promise.all([Promise.all(ids.map((id) => wordingCheck(p[id]))), Promise.all(ids.map((id) => ensureShare(id, p[id], base)))]);
  save(p);
  scheduleRenew(ids.map((id) => p[id].share?.exp).filter(Boolean));
  data = { p, ids, wordings, stats };

  const faces = [[coverFront(), insideCover(stats)], [contentsPage(ids.map((id) => ({ id, r: valuate(p[id].events).receipt || {} }))), verso(2)]];
  ids.forEach((id, i) => faces.push([visaPage(id, p[id], i + 1, ids.length, base), verso(2 * i + 4)]));
  // Pages are thicker the more the book holds.
  const thick = Math.min(18, 7 + ids.length * 1.5);
  book.innerHTML = `<div class="pp-board" aria-hidden="true"><span class="pp-edge"></span></div>` +
    faces.map(([f, b], j) => `<div class="pp-leaf${j === 0 ? ' pp-cover' : ''}">${f}${b}</div>`).join('');
  book.style.setProperty('--thick', thick + 'px');
  leaves = [...book.querySelectorAll('.pp-leaf')];
  leaves.forEach((leaf, j) => { leaf.style.setProperty('--j', j); leaf.style.setProperty('--L', leaves.length); });
  maxSpread = ids.length;

  const keep = spread;
  spread = -2; // force the detail panel to redraw
  if (!first) { setSpread(Math.min(keep, maxSpread)); return; }
  first = false;
  const hashId = decodeURIComponent((location.hash.match(/^#r-(.+)$/) || [])[1] || '');
  const target = hashId && ids.includes(hashId) ? ids.indexOf(hashId) + 1 : ids.length ? 1 : 0;
  if (reduce) { setSpread(target); return; }
  setSpread(-1);
  tilt.classList.add('arriving');
  tilt.addEventListener('animationend', () => tilt.classList.remove('arriving'), { once: true });
  // The book lands, the light runs across the foil, the cover opens, then it turns to your latest receipt.
  setTimeout(() => setSpread(0), 1500);
  if (target > 0) setTimeout(() => setSpread(target), 1500 + TURN_MS + 150);
}

// While the Passport stays open, swap each QR for a fresh link before the old one expires.
let renewTimer = 0;
function scheduleRenew(exps) {
  clearTimeout(renewTimer);
  if (!exps.length) return;
  renewTimer = setTimeout(async () => {
    const p = pp(), base = await api('info').then((i) => i.lanUrl).catch(() => '');
    await Promise.all(Object.keys(p).map((id) => ensureShare(id, p[id], base)));
    save(p);
    for (const id of Object.keys(p)) {
      const face = document.getElementById('r-' + id), b = p[id];
      if (!face || !b.share) continue;
      const fp = b.pub ? fingerprint(b.pub) : '';
      face.querySelector('.pp-qr').src = '/api/qr?d=' + encodeURIComponent(qrText(id, b, valuate(b.events).receipt, fp, base));
      const note = face.querySelector('.pp-qrnote');
      if (note) note.textContent = 'Scan for the full receipt and photos · renews ' + new Date(b.share.exp - RENEW_MS).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    }
    scheduleRenew(Object.values(p).map((b) => b.share?.exp).filter(Boolean));
  }, Math.max(60_000, Math.min(...exps) - RENEW_MS - Date.now()));
}

// ---- Turning pages: buttons, keys, taps and a page that follows your finger -----------------------------------------

document.getElementById('prev').onclick = () => setSpread(spread - 1);
document.getElementById('next').onclick = () => setSpread(spread + 1);
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select') || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'ArrowRight') { setSpread(spread + 1); e.preventDefault(); }
  if (e.key === 'ArrowLeft') { setSpread(spread - 1); e.preventDefault(); }
});

book.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { e.preventDefault(); setSpread(+go.dataset.go); return; }
});

let drag = null;
book.addEventListener('pointerdown', (e) => {
  if (e.button || e.target.closest('a, button, summary, img')) return;
  drag = { x: e.clientX, id: e.pointerId, leaf: null, dir: 0, a: 0 };
});
book.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  if (!drag.leaf) {
    if (Math.abs(dx) < 10) return;
    drag.dir = dx < 0 ? 1 : -1;
    drag.leaf = drag.dir > 0 ? (spread < maxSpread ? leaves[spread + 1] : null) : (spread >= 0 ? leaves[spread] : null);
    if (!drag.leaf) { drag = null; return; }
    book.setPointerCapture(e.pointerId);
    drag.leaf.classList.add('dragging');
  }
  const w = book.offsetWidth;
  drag.a = Math.max(-180, Math.min(0, (drag.dir > 0 ? 0 : -180) + (dx / w) * 180));
  drag.leaf.style.transform = `rotateY(${drag.a}deg) translateZ(${leaves.length}px)`;
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (!d.leaf) {
    // A tap: the right half turns forward, the left half turns back.
    if (e.type !== 'pointerup') return;
    const r = book.getBoundingClientRect();
    const open = book.classList.contains('is-open') && innerWidth >= 760;
    const mid = open ? r.left : r.left + r.width / 2;
    setSpread(spread < 0 ? 0 : e.clientX >= mid ? spread + 1 : spread - 1);
    return;
  }
  d.leaf.classList.remove('dragging');
  d.leaf.style.transform = '';
  setSpread(d.dir > 0 ? (d.a < -60 ? spread + 1 : spread) : (d.a > -120 ? spread - 1 : spread));
};
book.addEventListener('pointerup', endDrag);
book.addEventListener('pointercancel', endDrag);

// The book leans toward the pointer and the foil catches the light. Mouse only; phones get a slow sway.
if (!reduce) {
  let raf = 0;
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || drag?.leaf) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const r = stage.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      stage.style.setProperty('--ry', ((x - 0.5) * 12).toFixed(2) + 'deg');
      stage.style.setProperty('--rx', ((0.5 - y) * 9).toFixed(2) + 'deg');
      stage.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
      stage.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      stage.style.setProperty('--hx', (x * 100).toFixed(1));
    });
  });
  stage.addEventListener('pointerleave', () => { for (const k of ['--ry', '--rx', '--mx', '--my', '--hx']) stage.style.removeProperty(k); });
}

// ---- Export, remove, back up ------------------------------------------------------------------------------------------

document.getElementById('detail').onclick = (e) => {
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
