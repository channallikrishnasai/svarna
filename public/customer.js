import { $, api, fromLink, live, toast, renderLines, explain, flagText, speak, hasVoice, esc, loadFrames } from '/ui.js';
import { valuate, fmt, CONSENT, consentHash, DEDUCTIONS, DEDUCTION_RULES, SETTLEMENTS, postedText } from '/shared/core.js';

// A new QR scanned into an open tab only changes the hash; start over on the new session.
addEventListener('hashchange', () => location.reload());
const { tx: txId, secret: token } = fromLink('t');
// Photos on the customer's phone are fetched with this exchange's token in a header; the server shares nothing else.
window.frameAuth = { 'x-tx': txId || '', 'x-token': token || '' };
// The 3D scene is optional: if its library cannot load, the page still works without it.
let scene = { pulse() {} };
import('/scene.js').then(({ mountScene }) => { scene = mountScene($('#mini'), { mini: true, interactive: true }); }).catch(() => {});
let lang = localStorage.getItem('swarna.lang') || 'kn';
let state = null, events = [], alerted = new Set(), lastSeq = -1;

const post = (type, payload = {}) => api(`tx/${txId}/events`, { token, body: { type, payload } }).catch((e) => toast(e.message, 'err'));
async function say(text) {
  $('#speech').textContent = text;
  const warn = speak(text, lang);
  if (!warn) return;
  // No voice on this device for this language: the counter speaks it (Gemini speech), on this exchange's own token.
  if (await serverSpeak(text, lang)) return;
  toast('This device has no voice for this language, and the counter could not speak it. The text is shown.');
}
const audioFor = new Map(); // lang|text -> promise of the spoken clip
// Spoken clips are cached on this phone, so a clip is made once. The speech service has a small daily quota; after a
// quota error, the counter does not ask again for an hour, so visits cannot use the quota up.
const SPEECH_PAUSE_KEY = 'swarna.speechPausedUntil';
const speechPaused = () => Number(localStorage.getItem(SPEECH_PAUSE_KEY) || 0) > Date.now();
function fetchClip(text, lang) {
  const key = lang + '|' + text;
  if (audioFor.has(key)) return audioFor.get(key);
  const saved = localStorage.getItem('swarna.clip:' + key);
  if (saved) { audioFor.set(key, Promise.resolve(JSON.parse(saved))); return audioFor.get(key); }
  if (speechPaused()) return Promise.resolve(null);
  audioFor.set(key, api('speech/speak', { token, body: { txId, lang, text } }).then((r) => {
    if (!r.audio) return null;
    try { localStorage.setItem('swarna.clip:' + key, JSON.stringify(r)); } catch { /* the phone is full: the clip plays this time only */ }
    return r;
  }).catch((e) => {
    if (/429/.test(e.message)) localStorage.setItem(SPEECH_PAUSE_KEY, String(Date.now() + 60 * 60 * 1000));
    return null;
  }));
  return audioFor.get(key);
}
async function serverSpeak(text, lang) {
  try {
    const r = await fetchClip(text, lang);
    if (!r) return false;
    await new Audio(`data:${r.mime};base64,${r.audio}`).play();
    return true;
  } catch { return false; }
}
// Fetch the spoken lines now, for devices with no voice in this language, so a tap on Why? does not wait.
function prefetchSpeech(lines) {
  if (!txId || !token || hasVoice(lang)) return;
  for (const l of lines) fetchClip(explain(l, lang), lang);
}

document.querySelectorAll('.langs button').forEach((b) => {
  b.setAttribute('aria-pressed', b.dataset.l === lang);
  b.onclick = () => { lang = b.dataset.l; localStorage.setItem('swarna.lang', lang); document.querySelectorAll('.langs button').forEach((x) => x.setAttribute('aria-pressed', x === b)); paintExplanations(); };
});
$('#lines').onclick = (e) => {
  const b = e.target.closest('.why'); if (!b) return;
  say(explain(state.lines.find((l) => l.key === b.dataset.key), lang));
};

if (!txId || !token) $('#frozen').textContent = 'Scan the counter QR code to join.';
else live(txId, token, render, (s, msg) => { $('#status').textContent = s === 'error' ? msg : s === 'offline' ? 'offline, retrying' : s; $('#status').className = 'status ' + s; });

// A melting charge is posted as a percentage, so its rupee amount is shown with the percentage beside it.
function share(pct) { return pct === undefined ? '' : ` (${pct}% of the gold value)`; }

function render(evs) {
  events = evs; state = valuate(evs);
  $('#shop').textContent = state.shop || '';
  if (state.posted) $('#frozen').innerHTML = `Shop charges frozen at <b>${new Date(state.frozenAt).toLocaleTimeString()}</b>: ${esc(postedText(state))}.`;
  renderLines($('#lines'), state.lines);
  paintExplanations();
  prefetchSpeech(state.lines);
  loadFrames($('#lines'));
  const newest = evs.at(-1);
  if (lastSeq >= 0 && newest.seq > lastSeq) scene.pulse(newest.type === 'ReceiptIssued' ? 'done' : 'line');
  lastSeq = newest.seq;

  for (const f of state.flags) {
    const k = f.ev.seq;
    if (alerted.has(k)) continue;
    alerted.add(k);
    if (state.drs.some((d) => d.seq > k)) continue; // already reviewed
    if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([220, 120, 220]); scene.pulse('flag');
    $('#fBody').innerHTML = `${esc(DEDUCTIONS[f.name] || f.name)}: entered <b>${fmt(f.entered, 'paise')}</b>${share(f.enteredPct)}, posted <b>${fmt(f.posted, 'paise')}</b>${share(f.postedPct)}.`;
    $('#fYes').onclick = async () => { $('#flagModal').hidden = true; await post('DRSRequested', { name: f.name }); replay(f); };
    $('#flagModal').hidden = false;
    say(flagText(lang));
  }
  renderDrs(); renderOffer(); renderConsent();
}

// Gold DRS on the customer's phone: the customer sees the jeweller's explanation and decides on it.
function renderDrs() {
  const el = $('#drsPanel');
  const last = state.drs.at(-1);
  if (!last) { el.hidden = true; return; }
  const name = last.payload.name, label = DEDUCTIONS[name] || name;
  const after = events.filter((e) => e.seq > last.seq);
  const resp = after.find((e) => e.type === 'DRSResponded' && e.payload.name === name);
  const dec = after.find((e) => e.type === 'DRSCustomerDecision' && e.payload.name === name);
  const res = after.find((e) => e.type === 'DRSResolved' && e.payload.name === name);
  el.hidden = false;
  if (res) {
    el.innerHTML = `<h2>Review closed</h2><p>The jeweller resolved the review of the ${esc(label)}: <b>${esc(res.payload.outcome === 'corrected' ? 'corrected' : 'explained')}</b>.</p>${res.payload.note ? `<p class="small">${esc(res.payload.note)}</p>` : ''}`;
  } else if (dec?.payload.decision === 'accepted') {
    el.innerHTML = `<h2>Review closed</h2><p class="ok">You accepted the jeweller's explanation of the ${esc(label)}.</p>`;
  } else if (dec?.payload.decision === 'disputed') {
    el.innerHTML = `<h2>Disputed</h2><p>You disputed the explanation of the ${esc(label)}. The jeweller will review it with you.</p>`;
  } else if (resp) {
    el.innerHTML = `<h2>The jeweller explains the ${esc(label)}</h2>
      <p class="explain-text">${esc(resp.payload.text)}</p>
      <p class="small mute">Does this explanation settle your concern?</p>
      <div class="row"><button id="drsAccept">I accept this explanation</button><button class="ghost" id="drsDispute">I dispute it</button></div>`;
    $('#drsAccept').onclick = () => post('DRSCustomerDecision', { name, decision: 'accepted' });
    $('#drsDispute').onclick = () => post('DRSCustomerDecision', { name, decision: 'disputed' });
  } else {
    el.innerHTML = `<h2>Review requested</h2><p>Your request about the ${esc(label)} was sent. The jeweller will explain it here.</p>`;
  }
}
$('#fNo').onclick = () => { $('#flagModal').hidden = true; };

// Gold DRS: walk the evidence step by step. Evidence, never an accusation.
function replay(f) {
  const posted = events.find((e) => e.type === 'ChargesFrozen');
  const g = state.m.gross;
  const steps = [
    `<h3>1 · Posted charge</h3><p>${esc(DEDUCTIONS[f.name] || f.name)} posted at <b>${fmt(f.posted, 'paise')}</b>${share(f.postedPct)}, frozen at <b>${new Date(posted.ts).toLocaleTimeString()}</b>, before testing started.</p><p class="small mute">Event #${posted.seq} · ${posted.hash.slice(0, 24)}…</p>`,
    `<h3>2 · Entered deduction</h3><p>Entered <b>${fmt(f.entered, 'paise')}</b>${share(f.enteredPct)} at <b>${new Date(f.ev.ts).toLocaleTimeString()}</b>, entered by hand.</p><p class="small mute">Event #${f.ev.seq} · ${f.ev.hash.slice(0, 24)}…</p>`,
    g ? `<h3>3 · Scale evidence</h3>${g.frameHash ? `<img data-frame="${esc(g.frameHash)}" alt="Scale frame">` : '<p class="mute">No camera frame for this reading.</p>'}<p>${fmt(g.valueMg, 'mg')}, ${esc(state.lines[0].source)}, at ${new Date(g.ev.ts).toLocaleTimeString()}.</p>${g.frameHash ? `<p class="small mute">Frame SHA-256 ${g.frameHash.slice(0, 24)}…</p>` : ''}` : '<h3>3 · Scale evidence</h3><p class="mute">No scale reading recorded yet.</p>',
    `<h3>4 · Every input's source</h3><table class="kv">${state.lines.filter((l) => l.ev).map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(fmt(l.value, l.unit))}<br><span class="small mute">${esc(l.source)}</span></td></tr>`).join('')}</table>`,
    `<h3>5 · The rule that fired</h3><p><b>${esc(f.rule)}</b></p><p class="mute">Deterministic rule: compare each entered deduction with the frozen posted charge. No AI was involved.</p>`,
    `<h3>6 · A person decides</h3><p>This shows the evidence. It does not accuse anyone. The jeweller can correct the deduction or explain it, and you decide whether to accept the offer.</p>`,
  ];
  let i = 0;
  const show = () => {
    $('#drsStep').innerHTML = `<div class="drs-step">${steps[i]}</div>`;
    loadFrames($('#drsStep'));
    $('#dots').innerHTML = steps.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('');
    $('#dBack').disabled = i === 0; $('#dNext').textContent = i === steps.length - 1 ? 'Close' : 'Next';
  };
  $('#dBack').onclick = () => { i--; show(); };
  $('#dNext').onclick = () => { if (i === steps.length - 1) $('#drsModal').hidden = true; else { i++; show(); } };
  show(); $('#drsModal').hidden = false;
}

function renderOffer() {
  const el = $('#offer');
  // An earlier decision on a valuation that has since changed does not count: she must accept the new offer.
  if (state.decision && !state.stale) {
    el.innerHTML = state.decision.type === 'OfferAccepted' ? `<p class="ok">You accepted ${fmt(state.offer.offerPaise, 'paise')}.</p>` : '<p>You declined the offer. The evidence above stays on your screen.</p>';
    return;
  }
  if (!state.offer) { el.innerHTML = '<p class="mute">Waiting for the jeweller to present the offer.</p>'; return; }
  if (state.stale) { el.innerHTML = '<p class="mute">The jeweller changed an input after presenting. Waiting for an updated offer.</p>'; return; }
  el.innerHTML = `<p style="font-size:1.8rem;margin:.2rem 0" class="l-val">${fmt(state.offer.offerPaise, 'paise')}</p>
    ${state.settlement ? `<p>How you are paid: <b>${esc(SETTLEMENTS[state.settlement.mode])}</b>.</p>` : ''}
    ${state.offer.openFlags ? `<p class="bad">${state.offer.openFlags} deduction(s) are above the posted charges.</p>` : '<p class="ok">All deductions are within posted charges.</p>'}
    <details class="small"><summary>How each deduction works</summary>
      ${Object.keys(DEDUCTIONS).map((k) => `<p><b>${esc(DEDUCTION_RULES[k].label)}:</b> ${esc(DEDUCTION_RULES[k].text)}</p>`).join('')}
      <p>${esc(DEDUCTION_RULES.howValueIsCalculated)}</p>
      <p class="mute">Rules ${esc(DEDUCTION_RULES.version)}</p>
    </details>
    <p class="small mute">Check every line above before deciding. Declining keeps the evidence you've already seen.</p>
    <div class="row"><button id="acc">Accept offer</button><button class="ghost" id="dec">Decline</button></div>`;
  $('#acc').onclick = () => post('OfferAccepted', { valuationHash: state.offer.ev.hash });
  $('#dec').onclick = () => post('OfferDeclined');
}

function renderConsent() {
  const el = $('#consentPanel');
  el.hidden = !state.decision || state.stale;
  if (!state.decision || state.stale) return;
  // Consent is asked only after an accepted offer: a declined offer has no receipt to keep.
  if (state.decision.type !== 'OfferAccepted' && !state.receipt) { el.innerHTML = '<h2>No receipt for a declined offer</h2><p class="mute">Nothing is kept on this phone for an offer you declined.</p>'; return; }
  if (state.receipt) {
    const pp = JSON.parse(localStorage.getItem('swarna.passport') || '{}');
    pp[txId] = { events, pub: null, token, savedAt: pp[txId]?.savedAt || new Date().toISOString() };
    api(`tx/${txId}`, { token }).then((r) => { pp[txId].pub = r.pub; pp[txId].events = r.events; localStorage.setItem('swarna.passport', JSON.stringify(pp)); });
    el.innerHTML = `<h2>Signed receipt</h2><p class="ok">Receipt ${esc(state.receipt.receiptNo)} is in your Swarna Passport on this phone.</p>
      <div class="row"><a class="btn" href="/receipt.html#tx=${txId}">Open receipt &amp; verify</a><a class="btn ghost" href="/passport.html">Passport</a></div>`;
    return;
  }
  if (state.consent?.type === 'ConsentDeclined') { el.innerHTML = '<h2>No receipt stored</h2><p class="mute">' + esc(CONSENT.ifDecline) + '</p>'; return; }
  el.innerHTML = `<h2>Keep the proof?</h2><p>${esc(CONSENT.purpose)}</p>
    <p class="small mute">Fields stored in the receipt:</p><ul class="small">${CONSENT.fields.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    <p class="small mute">Not collected: ${esc(CONSENT.notShared.join('; '))}</p>
    <p class="small"><b>AI:</b> ${esc(CONSENT.aiNotice)}</p>
    <p class="small"><b>If you decline:</b> ${esc(CONSENT.ifDecline)}</p>
    <p class="small mute">Consent text version ${esc(CONSENT.version)} · ${consentHash().slice(0, 16)}…</p>
    <div class="row"><button id="cYes">I consent: create my receipt</button><button class="ghost" id="cNo">No thanks</button></div>`;
  $('#cYes').onclick = () => post('ConsentGiven', { version: CONSENT.version, textHash: consentHash() });
  $('#cNo').onclick = () => post('ConsentDeclined');
}

// Each line's explanation is shown on the page in the language the customer chose, as well as spoken.
// The wording comes from the explanation table in ui.js; the Kannada and Hindi wording still needs a native-speaker review.
function paintExplanations() {
  const items = [...$('#lines').children];
  items.forEach((li, i) => {
    const line = state.lines[i];
    if (!line) return;
    let p = li.querySelector('.line-explain');
    if (!p) { p = document.createElement('small'); p.className = 'line-explain'; li.appendChild(p); }
    try { p.textContent = explain(line, lang); } catch { p.textContent = ''; }
  });
}
