// Transaction workspace: a guided six-step exchange. The live valuation, customer panel and signed timeline
// update from the signed event log; step inputs are queued on this computer first, so nothing is lost offline.
import { $, api, live, toast, esc } from '/ui.js';
import { valuate, fmt, postedText, SETTLEMENTS } from '/shared/core.js';
import { g, rs, timeline } from '/console-common.js';

const KEY = 'swarna.console', QKEY = 'swarna.queue';
let sess = JSON.parse(localStorage.getItem(KEY) || 'null');
let st = null, events = [], connState = 'no exchange open';
let stepIdx = null, frameData = null, proposal = null, stream = null, billHuid = null;
export const STEPS = ['Customer', 'Scale Witness', 'Document Intelligence', 'Gold Analysis', 'Valuation', 'Offer & Receipt'];
const docKey = () => 'swarna.doc.' + sess.txId;

// ---------- offline queue: every entry is saved here first, then sent; retries reuse the same id ----------
const queued = () => JSON.parse(localStorage.getItem(QKEY) || '[]');
export function showQueue() {
  const n = queued().length, el = $('#queue');
  if (!el) return;
  el.textContent = n ? `${n} waiting to sync` : 'all synced';
  el.className = 'status ' + (n ? 'offline' : 'live');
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
  showQueue();
}
export async function send(type, payload) {
  const q = queued(); q.push({ cid: crypto.randomUUID(), type, payload, txId: sess.txId, token: sess.jToken });
  localStorage.setItem(QKEY, JSON.stringify(q));
  showQueue(); await flush();
}
addEventListener('online', flush);
setInterval(flush, 4000);

// Read a number field; refuse blanks and out-of-range values before anything is signed.
function num(id, label, { min = 0 } = {}) {
  const raw = $(id).value.trim(), v = Number(raw);
  if (raw === '' || !Number.isFinite(v) || v < min) { toast(label + (min > 0 ? ' must be more than 0.' : ' is missing.'), 'err'); $(id).focus(); return null; }
  return v;
}
const hundredths = (id) => Math.round(Number($(id).value) * 100);
const rupees = hundredths;
const grams = (id) => Math.round(Number($(id).value) * 1000);

// ---------- session ----------
function onEvents(evs) {
  events = evs;
  st = valuate(evs);
  updatePanels();
}
function startLive() {
  if (!sess) return;
  live(sess.txId, sess.jToken, onEvents, (s, msg) => {
    connState = s === 'live' ? 'live' : s === 'offline' ? 'offline, retrying' : s === 'error' ? msg : s;
    const c = $('#conn'); if (c) { c.textContent = connState; c.className = 'status ' + (s === 'live' ? 'live' : s === 'offline' ? 'offline' : ''); }
    if (s === 'error') { localStorage.removeItem(KEY); sess = null; }
    updatePanels();
  });
}
export function workspaceOpen() { return !!sess; }
export function startLiveIfOpen() { startLive(); }

async function freezeCharges() {
  if (!$('#shop').value.trim()) { toast('Enter the shop name, or set it in Administration, Shop profile.', 'err'); $('#shop').focus(); return; }
  try {
    const r = await api('tx', { body: { shop: $('#shop').value, refiningPaise: rupees('#pRef'), testingPaise: rupees('#pTest'), meltingBp: hundredths('#pMelt'), cashPaisePerGram: rupees('#pCash') } });
    sess = r; localStorage.setItem(KEY, JSON.stringify(r));
    // Stay on step 01: that is where the customer's QR code is, and the customer needs it now.
    stepIdx = 0; st = null; events = [];
    startLive();
    viewWorkspace();
  } catch (e) { toast(e.message, 'err'); }
}
function startNext() {
  localStorage.removeItem(KEY); sess = null; st = null; events = []; stepIdx = 0; connState = 'no exchange open';
  viewWorkspace();
}

// ---------- view ----------
export async function viewWorkspace() {
  const el = $('#view');
  if (stepIdx === null) stepIdx = firstOpen();
  el.innerHTML = `
    <div class="page-head"><div><h1>Transaction workspace</h1>
      <p class="mute">${sess ? 'Exchange open. Steps save as you go, and the offer updates live.' : 'Start a new exchange with step 01.'}</p></div></div>
    <div class="ws">
      <div class="ws-main">
        <ol class="stepper" id="stepper" aria-label="Exchange steps"></ol>
        <section class="panel step-body" id="stepBody" aria-live="polite"></section>
        <div class="ws-nav">
          <button class="ghost" id="prev">Previous</button>
          <span class="saved mute small" id="saved"></span>
          <button class="ghost" id="draft">Save draft</button>
          <button id="next">Continue</button>
        </div>
      </div>
      <aside class="ws-side">
        <section class="panel" id="valuation" aria-live="polite"></section>
        <section class="panel" id="custPanel"></section>
        <section class="panel"><details><summary>Signed event timeline</summary><ol class="chain" id="chain"></ol></details></section>
      </aside>
    </div>`;
  $('#prev').onclick = () => goto(stepIdx - 1);
  $('#next').onclick = () => goto(stepIdx + 1);
  $('#draft').onclick = () => { const n = queued().length; toast(n ? `${n} entries saved on this computer, waiting to sync.` : 'Saved. Everything is synced.'); };
  renderStepper(); renderStep(); updatePanels();
  if (sess && !st) { connState = 'connecting'; }
}

function firstOpen() {
  if (!sess) return 0;
  const d = doneFlags();
  const i = d.findIndex((x) => !x);
  return i === -1 ? 5 : i;
}
function doneFlags() {
  return [
    !!st,
    !!(st && st.m.gross),
    !!sess && localStorage.getItem(docKey()) === '1',
    !!(st && st.m.stones && st.m.fineness),
    !!(st && st.offerPaise !== null),
    !!(st && st.receipt),
  ];
}
function goto(i) {
  if (i < 0 || i > 5) return;
  if (i > 0 && !sess) { toast('Freeze the shop charges first (step 01).', 'err'); return; }
  stepIdx = i; viewWorkspace();
}

function renderStepper() {
  const d = doneFlags();
  $('#stepper').innerHTML = STEPS.map((name, i) => {
    const cls = i === stepIdx ? 'cur' : d[i] ? 'done' : '';
    return `<li><button data-i="${i}" class="${cls}" ${i === stepIdx ? 'aria-current="step"' : ''}>
      <span class="num-s">${String(i + 1).padStart(2, '0')}</span><span>${esc(name)}</span></button></li>`;
  }).join('');
  document.querySelectorAll('#stepper button').forEach((b) => b.onclick = () => goto(+b.dataset.i));
  $('#prev').disabled = stepIdx === 0;
  $('#next').textContent = stepIdx === 5 ? 'Finish' : 'Continue';
  $('#next').disabled = stepIdx === 0 && !sess;
  $('#next').onclick = () => (stepIdx === 5 ? (st && st.receipt ? startNext() : goto(5)) : goto(stepIdx + 1));
}

function renderStep() {
  const b = $('#stepBody');
  if (stepIdx === 0) return stepCustomer(b);
  if (!sess) { b.innerHTML = `<h2>${esc(STEPS[stepIdx])}</h2><p class="mute">Freeze the shop charges in step 01 first.</p>`; return; }
  [null, stepScale, stepDocument, stepAnalysis, stepValuation, stepOffer][stepIdx](b);
}

// Step 01: shop charges, customer connection and consent.
function stepCustomer(b) {
  if (!sess) {
    b.innerHTML = `<h2>01 · Customer and shop charges</h2>
      <p class="mute small">Shop charges are frozen before the customer joins. She sees the freeze time on her phone.</p>
      <label for="shop">Shop name</label><input id="shop" maxlength="60" placeholder="Set in Administration, Shop profile">
      <div class="row"><div><label for="pRef">Refining (₹)</label><input id="pRef" type="number" min="0" value="1000"></div>
        <div><label for="pTest">Testing (₹)</label><input id="pTest" type="number" min="0" value="500"></div></div>
      <div class="row"><div><label for="pMelt">Melting (% of gold value)</label><input id="pMelt" type="number" min="0" max="10" step="0.01" value="0"></div>
        <div><label for="pCash">Less per gram for cash (₹)</label><input id="pCash" type="number" min="0" max="1000" step="0.01" value="0"></div></div>
      <p class="small mute">Leave these two at 0 if the shop does not use them. The customer sees everything posted here.</p>
      <p><button id="start">Freeze charges &amp; open exchange</button></p>`;
    $('#start').onclick = freezeCharges;
    // The shop name comes from Administration, Shop profile, so it matches the receipt.
    api('shop').then((r) => {
      const el = $('#shop'); if (!el) return;
      if (r.profile.name) { el.value = r.profile.name; el.readOnly = true; el.title = 'Set in Administration, Shop profile'; }
      else el.placeholder = 'Ask an owner to set the shop name in Administration, Shop profile';
    }).catch(() => {});
    return;
  }
  b.innerHTML = `<h2>01 · Customer and consent</h2>
    <div class="banner" id="frozen"></div>
    <div class="qr" id="qr" aria-label="QR code for the customer's phone"></div>
    <p class="small mute" style="text-align:center">Scan with the customer's phone (same Wi-Fi or hotspot). <a href="/c.html#tx=${esc(sess.txId)}&t=${esc(sess.cToken)}" target="_blank">Open customer view</a></p>
    <p class="rec" id="rec"></p>`;
  renderQR();
}
async function renderQR() {
  try {
    const info = await api('info');
    const url = `${info.lanUrl}/c.html#tx=${sess.txId}&t=${sess.cToken}`;
    const q = $('#qr'); if (q) q.innerHTML = await (await fetch('/api/qr?d=' + encodeURIComponent(url))).text();
  } catch { const q = $('#qr'); if (q) q.textContent = 'QR unavailable. Use the customer view link.'; }
}

// Step 02: scale photo or camera, operator confirms the display value.
function stepScale(b) {
  b.innerHTML = `<h2>02 · Scale Witness</h2>
    <p class="mute small">Capture the scale display. The camera frame is stored with its hash and time. A reader may propose a value; you confirm it.</p>
    <video id="video" autoplay playsinline muted hidden></video>
    <canvas id="frame" class="preview" width="320" height="240" hidden></canvas>
    <div class="row"><button class="ghost" id="cam">Start camera</button>
      <label class="btn ghost" style="margin:0">Photo<input id="photo" type="file" accept="image/*" capture="environment" hidden></label>
      <button id="snap" disabled>Capture reading</button></div>
    <p id="vision" class="small mute"></p>
    <div class="row"><div><label for="gross">Scale display (g)</label><input id="gross" type="number" step="0.001" min="0" placeholder="20.00"></div>
      <div><button id="recGross">Record gross weight</button></div></div>
    <p class="small"><button class="ghost" id="recGrossManual">Record without camera (hand entry)</button></p>
    <p class="rec" id="rec"></p>`;
  if (stream) { $('#video').srcObject = stream; $('#video').hidden = false; $('#snap').disabled = false; }
  $('#cam').onclick = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      $('#video').srcObject = stream; $('#video').hidden = false; $('#snap').disabled = false;
    } catch { toast('Camera unavailable here (needs localhost or HTTPS). Use Photo or hand entry.', 'err'); }
  };
  $('#snap').onclick = () => grab($('#video'), $('#video').videoWidth, $('#video').videoHeight);
  $('#photo').onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    const img = new Image(); img.onload = () => { grab(img, img.width, img.height); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f);
  };
  $('#recGross').onclick = () => {
    if (!frameData) return toast('Capture a scale frame first, or use hand entry.', 'err');
    if (num('#gross', 'Gross weight', { min: 0.001 }) === null) return;
    const valueMg = grams('#gross');
    const byHand = !proposal || proposal.valueMg !== valueMg;
    send('MeasurementRecorded', { field: 'gross', valueMg, source: 'scale', frame: frameData, byHand, confidencePct: proposal ? Math.round(proposal.confidence * 100) : undefined });
  };
  $('#recGrossManual').onclick = () => num('#gross', 'Gross weight', { min: 0.001 }) !== null && send('MeasurementRecorded', { field: 'gross', valueMg: grams('#gross'), source: 'manual' });
  if (frameData) $('#vision').textContent = 'Frame captured. Confirm the display value below.';
  updatePanels();
}
function grab(src, w, h) {
  const c = $('#frame'), ctx = c.getContext('2d');
  // Fit the whole picture (no cropping): a cropped scale display can lose its digits.
  const s = Math.min(320 / w, 240 / h);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 320, 240);
  ctx.drawImage(src, (320 - w * s) / 2, (240 - h * s) / 2, w * s, h * s);
  c.hidden = false; frameData = c.toDataURL('image/jpeg', 0.75);
  // The reader gets a larger copy: at 320x240 the digits of a real scale are too small to read.
  const k = Math.min(1, 1280 / Math.max(w, h)), big = document.createElement('canvas');
  big.width = Math.round(w * k); big.height = Math.round(h * k);
  big.getContext('2d').drawImage(src, 0, 0, big.width, big.height);
  propose(big.toDataURL('image/jpeg', 0.85));
}
async function propose(photo) {
  // The last photo's weight must not stay in the box if this one cannot be read.
  if (proposal && Number($('#gross').value) === proposal.valueMg / 1000) $('#gross').value = '';
  proposal = null;
  const mine = frameData, typed = $('#gross').value;
  $('#vision').textContent = 'Reading the display…';
  const { reading } = await api('scale-read', { body: { frame: photo } }).catch(() => ({}));
  // A newer photo, another step, or a weight typed meanwhile wins over a late reading.
  if (mine !== frameData || !$('#gross')) return;
  if ($('#gross').value !== typed) { $('#vision').textContent = 'Frame captured. Your typed value is kept; it will be marked "confirmed by hand".'; return; }
  if (reading && reading.confidence >= 0.9) {
    proposal = reading; $('#gross').value = reading.valueMg / 1000;
    $('#vision').textContent = `Vision read ${reading.valueMg / 1000} g at ${Math.round(reading.confidence * 100)}% confidence. Confirm it.`;
  } else {
    $('#vision').textContent = reading ? `Low confidence (${Math.round(reading.confidence * 100)}%). Type the display value; it will be marked "confirmed by hand".` : 'Frame captured. Type the display value; it will be marked "confirmed by hand".';
  }
}

// Step 03: old bill or test report. OCR proposes; nothing is recorded until the operator picks each value.
function stepDocument(b) {
  b.innerHTML = `<h2>03 · Document Intelligence</h2>
    <p class="mute small">Read a previous bill or test report. The reader proposes values; you check each one against the paper before it is recorded.</p>
    <div class="row"><label class="btn ghost" style="margin:0">Choose bill photo<input id="docFile" type="file" accept="image/*" hidden></label>
      <div id="docPrev"></div></div>
    <div id="docOut" class="small" style="margin-top:.6rem"></div>
    <p><button class="ghost" id="docDone">Mark done (values used, or no bill)</button></p>
    <p class="rec" id="rec"></p>`;
  $('#docDone').onclick = () => { localStorage.setItem(docKey(), '1'); goto(3); };
  $('#docFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#docPrev').innerHTML = `<img class="thumb" alt="Preview of the chosen bill" src="${URL.createObjectURL(f)}">`;
    const image = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
    $('#docOut').textContent = 'Reading the document…';
    try {
      const d = await api('doc-read', { body: { image } });
      const rows = Object.entries(d.fields);
      if (!rows.length) { $('#docOut').textContent = `No weight, purity, HUID or date found (OCR confidence ${Math.round(d.confidence * 100)}%). Type values by hand.`; return; }
      const LABEL = { grossG: 'Gross weight (g)', fineness: 'Purity (per 1000)', huid: 'HUID', date: 'Date' };
      const who = d.reader === 'gemini' ? 'Read by the AI service (Gemini). SWARNA checked each value.' : 'Read on this computer (OCR).';
      const extra = d.details && Object.keys(d.details).length ? `<p class="small mute">${Object.entries(d.details).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(' · ')}</p>` : '';
      $('#docOut').innerHTML = `<p>${esc(who)} Confidence ${Math.round(d.confidence * 100)}%. Check each value against the bill before using it.</p>${extra}` + rows.map(([k, v]) =>
        `<div class="row" style="align-items:center"><span style="flex:2">${esc(LABEL[k] || k)}: <b>${esc(v.value)}</b><br><span class="mute">"${esc(v.line)}"</span></span>
         <button class="ghost" data-k="${esc(k)}" data-v="${esc(v.value)}">Use</button></div>`).join('');
      $('#docOut').onclick = (ev) => {
        const btn = ev.target.closest('button[data-k]'); if (!btn) return;
        const k = btn.dataset.k, v = btn.dataset.v;
        if (k === 'grossG') send('MeasurementRecorded', { field: 'gross', valueMg: Math.round(Number(v) * 1000), source: 'document', docHash: d.docHash });
        else if (k === 'fineness') send('MeasurementRecorded', { field: 'fineness', value: Number(v), source: 'document', docHash: d.docHash });
        // The HUID field is on the analysis step, which may not be open yet: keep the value and pre-fill it there.
        else if (k === 'huid') { billHuid = v; const h = document.getElementById('huid'); if (h) h.value = v; }
        btn.textContent = 'Used'; btn.disabled = true;
      };
    } catch (err) { $('#docOut').textContent = 'Document reader failed: ' + err.message; }
  };
  updatePanels();
}

// Step 04: stones and fineness.
function stepAnalysis(b) {
  b.innerHTML = `<h2>04 · Gold Analysis</h2>
    <div class="row"><div><label for="stones">Stones / non-gold (g)</label><input id="stones" type="number" step="0.001" min="0" value="2"></div><div><button id="recStones">Record</button></div></div>
    <div class="row"><div><label for="fine">Fineness</label><select id="fine"><option>916</option><option>750</option><option>585</option><option>999</option><option>875</option></select></div>
      <div><label for="huid">HUID (as entered, required)</label><input id="huid" maxlength="6" pattern="[A-Za-z0-9]{6}" title="The HUID is 6 letters or digits" placeholder="6 characters" required value="${esc(billHuid || '')}"></div></div>
    <div class="row"><div><label for="hallFile">Photo of the hallmark or certificate (required)</label><input id="hallFile" type="file" accept="image/*"></div><div><button id="recFine">Record from hallmark</button></div></div>
    <p class="rec" id="rec"></p>`;
  $('#recStones').onclick = () => num('#stones', 'Stones weight') !== null && send('MeasurementRecorded', { field: 'stones', valueMg: grams('#stones'), source: 'manual' });
  $('#recFine').onclick = async () => {
    const f = $('#hallFile').files[0];
    if (!f) return toast('Choose the photo of the hallmark or certificate first.', 'err');
    try { send('MeasurementRecorded', { field: 'fineness', value: +$('#fine').value, source: 'hallmark', huid: $('#huid').value || undefined, frame: await toJpeg(f) }); }
    catch { toast('That photo could not be read. Choose another.', 'err'); }
  };
  // Purity from an instrument or the operator's touchstone judgement: each is labelled as what it is.
  const opts = PURITY.map((v) => `<option value="${v}">${v}</option>`).join('');
  b.insertAdjacentHTML('beforeend', `<h3>Purity reading (optional)</h3>
    <p class="small mute">A karat meter reading is stored with its photo. A touchstone is recorded as your judgement, not as an instrument reading.</p>
    <div class="row"><div><label for="meterFile">Karat meter photo</label><input id="meterFile" type="file" accept="image/*"></div>
      <div><label for="meterVal">Meter reading</label><select id="meterVal">${opts}</select></div><div><button id="recMeter">Record meter reading</button></div></div>
    <div class="row"><div><label for="tsVal">Touchstone judgement</label><select id="tsVal">${opts}</select></div><div><button class="ghost" id="recTouch">Record touchstone judgement</button></div></div>`);
  $('#recMeter').onclick = async () => {
    const f = $('#meterFile').files[0];
    if (!f) return toast('Choose the meter photo first.', 'err');
    try { send('MeasurementRecorded', { field: 'fineness', value: +$('#meterVal').value, source: 'meter', frame: await toJpeg(f), meter: 'Karat meter' }); }
    catch { toast('That file is not an image the browser can read.', 'err'); }
  };
  // A touchstone is recorded from this signed-in account, so the record shows who made the judgement.
  $('#recTouch').onclick = async () => {
    try { await api(`tx/${sess.txId}/touchstone`, { body: { value: +$('#tsVal').value } }); toast('Touchstone judgement recorded.'); }
    catch (e) { toast(e.message, 'err'); }
  };
  // Simulated instruments (SIMULATED_INSTRUMENTS=1 on the server): a stand-in XRF meter, and the HUIDs the stand-in hallmarking centre knows.
  api('info').then((info) => {
    if (!info.simulated || !document.getElementById('recMeter')) return;
    const known = Object.entries(info.simHallmarks || {}).map(([h, f]) => `<code>${esc(h)}</code> ${f}`).join(', ');
    $('#recMeter').closest('.row').insertAdjacentHTML('afterend', `<div class="sim-box"><p class="small"><b>SIMULATED</b> · demo instruments, not real tests. Every reading is labelled simulated on the receipt.</p>
      <div class="row"><div><label for="simSample">Demo sample placed in the meter</label><select id="simSample">${PURITY.map((v) => `<option value="${v}"${v === 916 ? ' selected' : ''}>${v} sample</option>`).join('')}</select></div>
      <div><button class="ghost" id="recSim">Take simulated XRF reading</button></div></div>
      <p class="small mute">HUIDs the simulated hallmarking centre knows: ${known}. Any other HUID is refused as not found.</p></div>`);
    $('#recSim').onclick = () => send('MeasurementRecorded', { field: 'fineness', value: +$('#simSample').value, source: 'meter', simulated: true });
  }).catch(() => {});
  // A touchstone is a judgement, not an instrument reading: it cannot price the offer. Say so where the operator records it.
  b.insertAdjacentHTML('beforeend', `<div id="tsConfirm" class="small"></div>`);
  if (st && st.m.fineness && st.m.fineness.source === 'touchstone') {
    $('#tsConfirm').innerHTML = `<p class="warn">A touchstone judgement cannot set the offer. Add a hallmark record or a karat meter reading for the purity.</p>`;
  }
  updatePanels();
}

// Step 05: reference rate and deductions. The valuation panel recalculates as each one is recorded.
function stepValuation(b) {
  b.innerHTML = `<h2>05 · Valuation</h2>
    <div class="row"><div><label for="rate">IBJA fine gold (999) rate, ₹/g, from ibja.co</label><input id="rate" type="number" min="1" step="0.01"></div><div><label for="rateDate">Date IBJA published it</label><input id="rateDate" type="date"></div><div><button id="recRate">Record IBJA rate</button></div></div>
    <p class="small mute">Copy the day's fine gold (999) figure from <a href="https://ibja.co/" target="_blank" rel="noopener">ibja.co</a>. It is recorded with the date IBJA published it, and the customer sees the source.</p>
    <div class="row"><div><label for="liveVal">Live spot rate, ₹/g (GoldAPI, XAU/INR)</label><input id="liveVal" type="number" min="1" step="0.01" readonly></div><div><button id="fetchLive">Fetch live rate</button></div><div><button id="recLive">Record live rate</button></div></div>
    <p class="small mute" id="liveMeta">The counter computer fetches the spot quote from GoldAPI; the key stays on the server. It is recorded with the time the quote was taken, and the customer sees that source.</p>
    <div class="row"><div><label for="refRate">Published reference rate, ₹/g (second source, recorded separately)</label><input id="refRate" type="number" min="1" step="0.01"></div><div><label for="refBy">Published by</label><input id="refBy" maxlength="40" placeholder="e.g. IBJA"></div><div><label for="refDate">Date published</label><input id="refDate" type="date"></div><div><button id="recRef2">Record reference</button></div></div>
    <div class="row"><div><label for="shopRate">Shop's own rate, ₹/g</label><input id="shopRate" type="number" min="1" step="0.01"></div><div><label for="shopBasis">This rate is for</label><select id="shopBasis"><option value="">Choose 22K or 24K</option><option value="916">22K (916) gold</option><option value="999">24K (999) fine gold</option></select></div><div><button id="recShopRate">Record shop rate</button></div></div>
    <p class="small mute">For a board rate that is not published. The customer sees it labelled as the shop's own. A 22K rate already allows for purity, so it is priced differently from a 24K rate.</p>
    <h3>How is the customer paid?</h3>
    <div class="row" id="settle">${Object.entries(SETTLEMENTS).map(([k, t]) => `<button class="ghost" data-mode="${k}" aria-pressed="false">${esc(t)}</button>`).join('')}</div>
    <p class="small mute" id="settleNote"></p>
    <h3>Deductions</h3>
    <div class="row"><div><label for="dRef">Refining (₹)</label><input id="dRef" type="number" min="0"></div><div><button id="recRef">Enter</button></div></div>
    <div class="row"><div><label for="dTest">Testing (₹)</label><input id="dTest" type="number" min="0"></div><div><button id="recTest">Enter</button></div></div>
    <div class="row"><div><label for="dMelt">Melting (% of gold value)</label><input id="dMelt" type="number" min="0" max="10" step="0.01"></div><div><button id="recMelt">Enter</button></div></div>
    <p class="mute small">Deductions above the posted charge are flagged. A person decides what happens next.</p>
    <p class="rec" id="rec"></p>`;
  $('#recRef2').onclick = () => num('#refRate', 'Reference rate', { min: 1 }) !== null && send('ReferenceRateRecorded', { ratePaise: rupees('#refRate'), publishedBy: $('#refBy').value, publishedDate: $('#refDate').value });
  $('#recRate').onclick = () => num('#rate', 'IBJA rate', { min: 1 }) !== null && send('RateRecorded', { ratePaise: rupees('#rate'), source: 'ibja', publishedDate: $('#rateDate').value });
  $('#recShopRate').onclick = () => {
    if (num('#shopRate', 'Shop rate', { min: 1 }) === null) return;
    if (!$('#shopBasis').value) { toast('Choose whether the rate is for 22K or 24K gold.', 'err'); $('#shopBasis').focus(); return; }
    send('RateRecorded', { ratePaise: rupees('#shopRate'), basis: +$('#shopBasis').value });
  };
  document.querySelectorAll('#settle button').forEach((x) => x.onclick = () => send('SettlementRecorded', { mode: x.dataset.mode }));
  $('#recMelt').onclick = () => num('#dMelt', 'Melting percentage') !== null && send('DeductionEntered', { name: 'melting', bp: hundredths('#dMelt') });
  // Live spot quote: fetched by the server from GoldAPI (the key never reaches this page), then recorded with the time it was taken.
  let liveQuote = null;
  $('#fetchLive').onclick = async () => {
    const btn = $('#fetchLive'); btn.disabled = true; btn.textContent = 'Fetching…';
    try {
      const r = await fetch('/api/rate/live');
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error || 'Could not fetch the live rate.');
      liveQuote = b;
      $('#liveVal').value = (b.ratePaise / 100).toFixed(2);
      $('#liveMeta').textContent = `Quote from ${b.provider} at ${b.fetchedAt.replace('T', ' ').replace(/\.?\d+Z$/, ' UTC')}${b.exchange ? ` · ${b.exchange}` : ''} · ${fmt(b.ratePaise, 'paise')} per gram. Record it to use it in this valuation.`;
    } catch (e) { $('#liveMeta').textContent = e.message; }
    btn.disabled = false; btn.textContent = 'Fetch live rate';
  };
  $('#recLive').onclick = () => {
    if (!liveQuote) { $('#liveMeta').textContent = 'Fetch the live rate first, then record it.'; return; }
    send('RateRecorded', { ratePaise: liveQuote.ratePaise, source: 'goldapi', fetchedAt: liveQuote.fetchedAt });
  };
  $('#recRef').onclick = () => num('#dRef', 'Refining charge') !== null && send('DeductionEntered', { name: 'refining', amountPaise: rupees('#dRef') });
  $('#recTest').onclick = () => num('#dTest', 'Testing charge') !== null && send('DeductionEntered', { name: 'testing', amountPaise: rupees('#dTest') });
  if (st) for (const [id, name] of [['#dRef', 'refining'], ['#dTest', 'testing']]) $(id).value = (st.ded[name]?.amountPaise ?? 0) / 100;
  if (st) $('#dMelt').value = (st.ded.melting?.bp ?? 0) / 100;
  updatePanels();
}

// Step 06: present the offer; the customer accepts or declines on her phone; then the receipt is signed.
function stepOffer(b) {
  b.innerHTML = `<h2>06 · Offer &amp; Receipt</h2>
    <div class="offer-big" id="offerBig"></div>
    <p><button id="present">Present offer to customer</button></p>
    <div id="custState" class="small"></div>
    <p class="rec" id="rec"></p>`;
  $('#present').onclick = () => send('ValuationGenerated', {});
  updatePanels();
}

const PURITY = [999, 995, 958, 916, 875, 850, 750, 585, 375];

// Any picked image becomes a JPEG no wider than 1024 px, the format the server stores for readings.
function toJpeg(file) {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1024 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => bad(new Error('not an image'));
    img.src = URL.createObjectURL(file);
  });
}

// ---------- live panels ----------
export function valuationHTML() {
  if (!st) return '<h2>Live valuation</h2><p class="mute">No exchange open yet.</p>';
  const L = Object.fromEntries(st.lines.map((l) => [l.key, l]));
  const v = (k, f) => (L[k] ? f(L[k]) : '<span class="mute">—</span>');
  const row = (label, val, cls = '') => `<tr class="${cls}"><th scope="row">${esc(label)}</th><td>${val}</td></tr>`;
  const dedRows = st.lines.filter((l) => l.key.startsWith('ded:')).map((l) =>
    row(l.label, `${esc(rs(-l.value))}${l.flag ? ` <span class="bad small">above posted ${esc(rs(l.posted ?? 0))}</span>` : ''}`, l.flag ? 'flagged-row' : '')).join('');
  return `<h2>Live valuation</h2>
    <table class="val">
      ${row('Gross weight', v('gross', (l) => g(l.value)))}
      ${row('Stones', v('stones', (l) => g(l.value)))}
      ${row('Net weight', v('net', (l) => g(l.value)))}
      ${row('Fineness', v('fineness', (l) => l.value + '/1000'))}
      ${row('Fine gold', v('fine', (l) => fmt(l.value, 'ug')))}
      ${row('Reference rate', v('rate', (l) => rs(l.value) + ' per g' + (/IBJA/.test(l.source || '') ? ', IBJA fine gold 999' : l.basis === 916 ? ', shop 22K rate' : ', shop rate')))}
      ${row('Gold value', v('value', (l) => rs(l.value)))}
      ${st.settlement ? row('Customer is paid by', esc(SETTLEMENTS[st.settlement.mode])) : ''}
      ${dedRows}
    </table>
    <div class="offer-box ${st.stale ? 'stale' : ''}"><span>Final offer</span><b>${st.offerPaise !== null ? esc(rs(st.offerPaise)) : st.needsSettlement ? 'Choose cash or exchange' : 'Waiting for inputs'}</b></div>
    ${st.stale ? '<p class="small warn">Inputs changed since the offer was presented. Present it again.</p>' : ''}
    ${st.flags.length ? `<p class="small bad">⚠ ${st.flags.length} deduction(s) above posted charges. See Gold DRS if the customer asks.</p>` : ''}`;
}
function custHTML() {
  if (!st) return '<h2>Customer connection</h2><p class="mute">Opens with the exchange.</p>';
  const c = [`<b>Connection:</b> ${esc(connState)}`];
  if (st.flags.length) c.push(`<span class="bad">⚠ ${st.flags.length} deduction(s) above posted charges.</span>`);
  if (st.drs.length) c.push(`<b>Customer requested a Gold DRS review</b> of ${esc(st.drs.at(-1).payload.name)}.`);
  if (st.decision) c.push(st.decision.type === 'OfferAccepted' ? '<span class="ok">Customer accepted the offer.</span>' : 'Customer declined the offer.');
  if (st.consent) c.push(st.consent.type === 'ConsentGiven' ? 'Consent recorded (' + esc(st.consent.ev.payload.version) + ').' : 'Customer declined receipt storage.');
  if (st.receipt) c.push(`<span class="ok">Receipt ${esc(st.receipt.receiptNo)} issued.</span>`);
  if (!c.length || c.length === 1) c.push('Customer is watching the Live Mirror.');
  return `<h2>Customer connection</h2>${c.map((x) => `<p class="cust-line">${x}</p>`).join('')}`;
}
// Recorded values for the current step, so the operator sees what is already in the ledger.
function recordedFor(i) {
  if (!st) return '';
  const L = Object.fromEntries(st.lines.map((l) => [l.key, l]));
  const bits = {
    1: L.gross ? `Recorded gross: ${g(L.gross.value)} (${esc(L.gross.source)})` : 'No gross weight recorded yet.',
    3: st.m.stones && st.m.fineness ? `Stones ${g(st.m.stones.valueMg)} · fineness ${st.m.fineness.value}/1000 recorded.` : 'Stones and fineness not recorded yet.',
    4: L.rate ? `Rate ${rs(L.rate.value)}/g recorded.` : 'No reference rate recorded yet.',
    5: st.offerPaise !== null ? `Offer ${rs(st.offerPaise)} ${st.stale ? '(inputs changed since)' : 'presented'}.` : '',
  };
  return bits[i] || '';
}
function offerHTML() {
  if (!st) return '';
  const big = st.offerPaise !== null ? `<span>Final offer</span><b>${esc(rs(st.offerPaise))}</b>` : '<span>Final offer</span><b class="mute">Complete the valuation first</b>';
  const states = [];
  if (st.offer && !st.stale) states.push('Offer presented. The customer sees it on her phone.');
  if (st.decision) states.push(st.decision.type === 'OfferAccepted' ? '<span class="ok">Customer accepted.</span>' : 'Customer declined.');
  if (st.consent) states.push(st.consent.type === 'ConsentGiven' ? 'Consent recorded.' : 'Customer declined receipt storage.');
  if (st.receipt) states.push(`<span class="ok">Receipt ${esc(st.receipt.receiptNo)} signed.</span> <button id="startNext">Start next exchange</button>`);
  return { big, states: states.join('<br>') };
}

export function updatePanels() {
  const v = $('#valuation'); if (v) v.innerHTML = valuationHTML();
  const c = $('#custPanel'); if (c) c.innerHTML = custHTML();
  const ch = $('#chain'); if (ch) ch.innerHTML = timeline(events);
  const rec = $('#rec'); if (rec && stepIdx !== null) rec.textContent = recordedFor(stepIdx);
  const fr = $('#frozen'); if (fr && st) fr.innerHTML = `Shop charges frozen at <b>${new Date(st.frozenAt).toLocaleTimeString('en-IN')}</b>: ${esc(postedText(st))}.`;
  const sn = $('#settleNote');
  if (sn && st) {
    document.querySelectorAll('#settle button').forEach((x) => { const on = st.settlement?.mode === x.dataset.mode; x.setAttribute('aria-pressed', on); x.classList.toggle('ghost', !on); });
    sn.textContent = st.terms.cashPaisePerGram ? `Posted difference for cash: ${rs(st.terms.cashPaisePerGram)} less per gram. ${st.settlement ? '' : 'Choose one before presenting the offer.'}` : 'This shop posted no cash difference, so the offer is the same either way.';
  }
  const ob = $('#offerBig');
  if (ob) { const o = offerHTML(); ob.innerHTML = o.big; $('#custState').innerHTML = o.states; const p = $('#present'); if (p) { p.disabled = st.offerPaise === null || !!st.receipt; p.textContent = st.offer && !st.stale ? 'Offer presented ✓ (present again after changes)' : 'Present offer to customer'; } const sn = $('#startNext'); if (sn) sn.onclick = startNext; }
  const sb = $('#stepper'); if (sb && st) renderStepperState();
  const hdr = $('#conn'); if (hdr && sess) { hdr.textContent = connState; }
  showQueue();
}
function renderStepperState() {
  const d = doneFlags();
  document.querySelectorAll('#stepper button').forEach((b) => {
    const i = +b.dataset.i;
    b.classList.toggle('done', d[i] && i !== stepIdx);
  });
}

// Used by the header and the sidebar: "New Gold Exchange" opens step 01 and keeps any open exchange.
export function newExchange() { location.hash = '#workspace'; }
