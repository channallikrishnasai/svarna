import { mountScene } from '/scene.js';
import { wireLogout } from '/ui.js';
wireLogout(document.getElementById('logout'));
// The register is for owners only, so staff never see its link.
fetch('/api/me').then((r) => r.json()).then((m) => { document.getElementById('registerLink').hidden = m.role !== 'owner'; document.getElementById('who').textContent = m.user ? 'Signed in: ' + m.user + ' (' + m.role + ')' : ''; }).catch(() => {});
import { $, api, live, toast, renderLines, esc } from '/ui.js';
import { valuate, fmt } from '/shared/core.js';

const scene = mountScene($('#bg'));
mountScene($('#mini3d'), { mini: true });
const KEY = 'swarna.console';
let sess = JSON.parse(localStorage.getItem(KEY) || 'null');
let state = null, lastSeq = -1, frameData = null;
const rupees = (id) => Math.round(Number($(id).value) * 100);
const grams = (id) => Math.round(Number($(id).value) * 1000);
// Read a number field; refuse blanks and out-of-range values before anything is signed.
function num(id, label, { min = 0 } = {}) {
  const raw = $(id).value.trim(), v = Number(raw);
  if (raw === '' || !Number.isFinite(v) || v < min) { toast(label + (min > 0 ? ' must be more than 0.' : ' is missing.'), 'err'); $(id).focus(); return null; }
  return v;
}

$('#start').onclick = async () => {
  try {
    const r = await api('tx', { body: { shop: $('#shop').value, refiningPaise: rupees('#pRef'), testingPaise: rupees('#pTest') } });
    sess = r; localStorage.setItem(KEY, JSON.stringify(r)); open();
  } catch (e) { toast(e.message, 'err'); }
};
$('#newTx').onclick = () => { localStorage.removeItem(KEY); location.reload(); };

// Offline drafts: every entry is saved on this computer first, then sent. A retry carries the same id,
// so the server never writes it twice. Entries the server rejects are dropped with the reason shown.
const QKEY = 'swarna.queue';
const queued = () => JSON.parse(localStorage.getItem(QKEY) || '[]');
function showPending() {
  const n = queued().length;
  $('#pending').textContent = n ? `${n} waiting to sync` : 'all synced';
  $('#pending').className = 'status ' + (n ? 'offline' : 'live');
}
async function flush() {
  const rest = [];
  for (const it of queued()) {
    try {
      const r = await fetch(`/api/tx/${it.txId}/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': it.token }, body: JSON.stringify({ type: it.type, payload: it.payload, cid: it.cid }) });
      if (r.status >= 500) rest.push(it);
      else if (!r.ok) toast((await r.json().catch(() => ({}))).error || 'entry rejected', 'err');
    } catch { rest.push(it); }
  }
  localStorage.setItem(QKEY, JSON.stringify(rest));
  showPending();
}
async function send(type, payload) {
  const q = queued(); q.push({ cid: crypto.randomUUID(), type, payload, txId: sess.txId, token: sess.jToken });
  localStorage.setItem(QKEY, JSON.stringify(q));
  showPending(); await flush();
}
addEventListener('online', flush);
setInterval(flush, 4000);

async function open() {
  $('#setup').hidden = true;
  for (const id of ['#session', '#inputs', '#logPanel']) $(id).hidden = false;
  const info = await api('info');
  const url = `${info.lanUrl}/c.html#tx=${sess.txId}&t=${sess.cToken}`;
  $('#qr').innerHTML = await (await fetch('/api/qr?d=' + encodeURIComponent(url))).text();
  $('#custLink').href = `/c.html#tx=${sess.txId}&t=${sess.cToken}`;
  if (info.scaleReader) $('#vision').textContent = 'Vision reader connected: captured frames are read automatically.';
  live(sess.txId, sess.jToken, render, (s, msg) => {
    $('#status').textContent = s === 'error' ? msg : s === 'offline' ? 'offline, retrying' : s; $('#status').className = 'status ' + s;
    if (s === 'error') { localStorage.removeItem(KEY); }
  });
}

function render(events) {
  state = valuate(events);
  $('#frozen').innerHTML = `Shop charges frozen at <b>${new Date(state.frozenAt).toLocaleTimeString()}</b>: refining ${fmt(state.posted.refining, 'paise')}, testing ${fmt(state.posted.testing, 'paise')}.`;
  renderLines($('#lines'), state.lines, { why: false });
  for (const [id, name] of [['#dRef', 'refining'], ['#dTest', 'testing']]) if (document.activeElement !== $(id)) $(id).value = (state.ded[name]?.amountPaise ?? 0) / 100;
  $('#present').disabled = state.offerPaise === null || !!state.receipt;
  $('#present').textContent = state.offer && !state.stale ? 'Offer presented ✓ (re-present after changes)' : 'Present offer to customer';
  $('#chain').innerHTML = events.slice().reverse().map((e) => `<li><span class="seq">#${e.seq}</span><div><b>${esc(e.type)}</b> <span class="mute">${esc(e.actor)} · ${new Date(e.ts).toLocaleTimeString()}</span><br><code>hash ${e.hash.slice(0, 20)}… prev ${e.prevHash.slice(0, 12)}…</code></div></li>`).join('');
  const c = [];
  if (state.flags.length) c.push(`<span class="bad">⚠ ${state.flags.length} deduction(s) above posted charges.</span>`);
  if (state.drs.length) c.push(`<b>Customer requested a Gold DRS review</b> of ${esc(state.drs.at(-1).payload.name)}. Review the evidence and correct or explain.`);
  if (state.decision) c.push(state.decision.type === 'OfferAccepted' ? '<span class="ok">Customer accepted the offer.</span>' : 'Customer declined the offer.');
  if (state.consent) c.push(state.consent.type === 'ConsentGiven' ? 'Consent recorded (' + esc(state.consent.ev.payload.version) + ').' : 'Customer declined receipt storage.');
  if (state.receipt) c.push(`<span class="ok">Receipt ${esc(state.receipt.receiptNo)} issued.</span>`);
  $('#cust').innerHTML = c.join('<br>') || 'Customer is watching the Live Mirror.';
  const newest = events.at(-1);
  if (newest.seq > lastSeq && lastSeq >= 0) scene.pulse(newest.type === 'DeductionFlagged' ? 'flag' : newest.type === 'ReceiptIssued' ? 'done' : 'line');
  lastSeq = newest.seq;
}

// Scale Witness: camera frame + hash + timestamp; the vision reader (if any) only proposes, the operator confirms.
let stream;
$('#cam').onclick = async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    $('#video').srcObject = stream; $('#video').hidden = false; $('#snap').disabled = false;
  } catch { toast('Camera unavailable here (needs localhost or HTTPS). Use Photo or hand entry.', 'err'); }
};
function grab(src, w, h) {
  const c = $('#frame'), ctx = c.getContext('2d');
  // Fit the whole picture (no cropping): a cropped scale display can lose its digits.
  const s = Math.min(320 / w, 240 / h);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 320, 240);
  ctx.drawImage(src, (320 - w * s) / 2, (240 - h * s) / 2, w * s, h * s);
  c.hidden = false; frameData = c.toDataURL('image/jpeg', 0.75);
  propose();
}
$('#snap').onclick = () => grab($('#video'), $('#video').videoWidth, $('#video').videoHeight);
$('#photo').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image(); img.onload = () => { grab(img, img.width, img.height); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f);
};
let proposal = null;
async function propose() {
  proposal = null;
  const { reading } = await api('scale-read', { body: { frame: frameData } }).catch(() => ({}));
  if (reading && reading.confidence >= 0.9) {
    proposal = reading; $('#gross').value = reading.valueMg / 1000;
    $('#vision').textContent = `Vision read ${reading.valueMg / 1000} g at ${Math.round(reading.confidence * 100)}% confidence.`;
  } else {
    $('#vision').textContent = reading ? `Low confidence (${Math.round(reading.confidence * 100)}%). Operator: type the display value; it will be marked "confirmed by hand".` : 'Frame captured. Type the display value; it will be marked "confirmed by hand".';
  }
}
$('#recGross').onclick = () => {
  if (!frameData) return toast('Capture a scale frame first, or use hand entry.', 'err');
  if (num('#gross', 'Gross weight', { min: 0.001 }) === null) return;
  const valueMg = grams('#gross');
  const byHand = !proposal || proposal.valueMg !== valueMg;
  send('MeasurementRecorded', { field: 'gross', valueMg, source: 'scale', frame: frameData, byHand, confidencePct: proposal ? Math.round(proposal.confidence * 100) : undefined });
};
$('#recGrossManual').onclick = () => num('#gross', 'Gross weight', { min: 0.001 }) !== null && send('MeasurementRecorded', { field: 'gross', valueMg: grams('#gross'), source: 'manual' });
$('#recStones').onclick = () => num('#stones', 'Stones weight') !== null && send('MeasurementRecorded', { field: 'stones', valueMg: grams('#stones'), source: 'manual' });
$('#recFine').onclick = () => send('MeasurementRecorded', { field: 'fineness', value: +$('#fine').value, source: 'hallmark', huid: $('#huid').value || undefined });
$('#recRate').onclick = () => num('#rate', 'Reference rate', { min: 1 }) !== null && send('RateRecorded', { ratePaise: rupees('#rate') });
$('#recRef').onclick = () => num('#dRef', 'Refining charge') !== null && send('DeductionEntered', { name: 'refining', amountPaise: rupees('#dRef') });
$('#recTest').onclick = () => num('#dTest', 'Testing charge') !== null && send('DeductionEntered', { name: 'testing', amountPaise: rupees('#dTest') });
$('#present').onclick = () => send('ValuationGenerated', {});

// Document reader: OCR proposes, the operator picks each value. Nothing is recorded until confirmed.
$('#docFile').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const image = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
  $('#docOut').textContent = 'Reading the document on this computer…';
  try {
    const d = await api('doc-read', { body: { image } });
    const rows = Object.entries(d.fields);
    if (!rows.length) { $('#docOut').textContent = `No weight, purity, HUID or date found (OCR confidence ${Math.round(d.confidence * 100)}%). Type values by hand.`; return; }
    $('#docOut').innerHTML = `<p>OCR confidence ${Math.round(d.confidence * 100)}%. Check each value against the bill:</p>` + rows.map(([k, v]) =>
      `<div class="row" style="align-items:center"><span style="flex:2">${esc(k)}: <b>${esc(v.value)}</b><br><span class="mute">"${esc(v.line)}"</span></span>
       <button class="ghost" data-k="${esc(k)}" data-v="${esc(v.value)}">Use</button></div>`).join('');
    $('#docOut').onclick = (ev) => {
      const b = ev.target.closest('button[data-k]'); if (!b) return;
      const k = b.dataset.k, v = b.dataset.v;
      if (k === 'grossG') send('MeasurementRecorded', { field: 'gross', valueMg: Math.round(Number(v) * 1000), source: 'document', docHash: d.docHash });
      else if (k === 'fineness') send('MeasurementRecorded', { field: 'fineness', value: Number(v), source: 'hallmark', huid: undefined });
      else if (k === 'huid') $('#huid').value = v;
      b.textContent = 'Used'; b.disabled = true;
    };
  } catch (err) { $('#docOut').textContent = 'Document reader failed: ' + err.message; }
};

if (sess) open();
