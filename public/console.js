import { mountScene } from '/scene.js';
import { $, api, live, toast, renderLines, esc } from '/ui.js';
import { valuate, fmt } from '/shared/core.js';

const scene = mountScene($('#bg'));
const KEY = 'swarna.console';
let sess = JSON.parse(localStorage.getItem(KEY) || 'null');
let state = null, lastSeq = -1, frameData = null;
const rupees = (id) => Math.round(Number($(id).value) * 100);
const grams = (id) => Math.round(Number($(id).value) * 1000);

$('#start').onclick = async () => {
  try {
    const r = await api('tx', { body: { shop: $('#shop').value, refiningPaise: rupees('#pRef'), testingPaise: rupees('#pTest') } });
    sess = r; localStorage.setItem(KEY, JSON.stringify(r)); open();
  } catch (e) { toast(e.message, 'err'); }
};
$('#newTx').onclick = () => { localStorage.removeItem(KEY); location.reload(); };

async function send(type, payload) {
  try { await api(`tx/${sess.txId}/events`, { token: sess.jToken, body: { type, payload } }); }
  catch (e) { toast(e.message, 'err'); }
}

async function open() {
  $('#setup').hidden = true;
  for (const id of ['#session', '#inputs', '#logPanel']) $(id).hidden = false;
  const info = await api('info');
  const url = `${info.lanUrl}/c.html#tx=${sess.txId}&t=${sess.cToken}`;
  $('#qr').innerHTML = await (await fetch('/api/qr?d=' + encodeURIComponent(url))).text();
  $('#custLink').href = `/c.html#tx=${sess.txId}&t=${sess.cToken}`;
  if (info.scaleReader) $('#vision').textContent = 'Vision reader connected: captured frames are read automatically.';
  live(sess.txId, sess.jToken, render, (s, msg) => {
    $('#status').textContent = s === 'error' ? msg : s; $('#status').className = 'status ' + s;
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
  const s = Math.max(320 / w, 240 / h);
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
  const valueMg = grams('#gross');
  const byHand = !proposal || proposal.valueMg !== valueMg;
  send('MeasurementRecorded', { field: 'gross', valueMg, source: 'scale', frame: frameData, byHand, confidencePct: proposal ? Math.round(proposal.confidence * 100) : undefined });
};
$('#recGrossManual').onclick = () => send('MeasurementRecorded', { field: 'gross', valueMg: grams('#gross'), source: 'manual' });
$('#recStones').onclick = () => send('MeasurementRecorded', { field: 'stones', valueMg: grams('#stones'), source: 'manual' });
$('#recFine').onclick = () => send('MeasurementRecorded', { field: 'fineness', value: +$('#fine').value, source: 'hallmark', huid: $('#huid').value || undefined });
$('#recRate').onclick = () => send('RateRecorded', { ratePaise: rupees('#rate') });
$('#recRef').onclick = () => send('DeductionEntered', { name: 'refining', amountPaise: rupees('#dRef') });
$('#recTest').onclick = () => send('DeductionEntered', { name: 'testing', amountPaise: rupees('#dTest') });
$('#present').onclick = () => send('ValuationGenerated', {});

if (sess) open();
