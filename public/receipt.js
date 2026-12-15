import { $, api, fromLink, toast, esc } from '/ui.js';
import { valuate, verifyChain, fmt, sha, canon, SETTLEMENTS } from '/shared/core.js';

// The 3D background reacts to the check (fx.js); without it, nothing else changes.
const scene = { pulse: (kind) => document.dispatchEvent(new CustomEvent('fx:pulse', { detail: kind })) };
// A new QR scanned into an open tab only changes the hash; start over on the new session.
addEventListener('hashchange', () => location.reload());
const { tx: txId, secret: share } = fromLink('s');
const pp = JSON.parse(localStorage.getItem('swarna.passport') || '{}');
let bundle = null; // { events, pub, token? }

async function init() {
  if (txId && pp[txId]?.pub) bundle = pp[txId];
  else if (txId && share) {
    try { const r = await api(`tx/${txId}/receipt`, { headers: { 'x-share': share } }); bundle = { events: r.events, pub: r.pub, expires: r.expires }; }
    catch (e) { $('#load').hidden = false; return toast(e.message, 'err'); }
  }
  if (!bundle) { $('#load').hidden = false; return; }
  show();
}

$('#file').onchange = async (e) => {
  try { const b = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(b.events) || typeof b.pub !== 'string') throw 0; bundle = b; show(); }
  catch { toast('Not a SWARNA receipt file.', 'err'); }
};

function show() {
  const s = valuate(bundle.events), r = s.receipt;
  $('#rc').hidden = $('#vf').hidden = false;
  $('#sh').hidden = !bundle.token;
  $('#rc').innerHTML = `${r && r.shopLogoHash ? `<img class="receipt-logo" src="/api/shop/logo/${esc(r.shopLogoHash)}" alt="${esc(s.shop)} logo">` : ''}<h2>${r ? esc(r.receiptNo) : 'Incomplete record'}</h2>
    <p><b>${esc(s.shop)}</b> ${s.demo ? '<span class="demo-badge">DEMO</span>' : ''}<br><span class="mute small">${r ? new Date(r.ev.ts).toLocaleString() : ''}</span></p>
    ${shopLines(r)}
    <p>Outcome: <b>${r ? (r.outcome === 'accepted' ? 'Offer accepted · ' + fmt(r.offerPaise, 'paise') : 'Offer declined') : '—'}</b></p>
    ${s.settlement ? `<p>Paid by: <b>${esc(SETTLEMENTS[s.settlement.mode])}</b></p>` : ''}
    <table class="kv">${s.lines.map((l) => `<tr><td>${esc(l.label)}</td><td>${esc(fmt(l.value, l.unit))}<br><span class="small mute">${esc(l.source)}</span></td></tr>`).join('')}</table>
    <p class="small mute">Not proof of ownership, identity after melting, or loan eligibility.</p>`;
  if (r && r.receiptNote) $('#rc').insertAdjacentHTML('beforeend', `<p class="small">${esc(r.receiptNote)}</p>`);
  if (bundle.expires) $('#rc').insertAdjacentHTML('beforeend', `<p class="small mute">Shared link valid until ${new Date(bundle.expires).toLocaleString()}.</p>`);
  verify();
  showPhotos();
  checkLogo(r);
  checkConsent();
}

// Photos the shop kept with each reading. Fetched with this phone's own token or the share link it was opened with,
// then hashed here: a photo only counts if it is the exact one the signed record names.
const PHOTO_OF = { gross: 'Gross weight', stones: 'Non-gold weight', fineness: 'Purity' };
async function showPhotos() {
  const shots = bundle.events.filter((e) => e.type === 'MeasurementRecorded' && e.payload.frameHash);
  $('#ph').hidden = !shots.length;
  if (!shots.length) return;
  const auth = bundle.token ? { 'x-token': bundle.token } : share ? { 'x-share': share } : null;
  $('#phl').innerHTML = shots.map((e, i) => `<figure class="ph" id="ph${i}"><div class="ph-img"><span class="small mute">Loading…</span></div>
    <figcaption><b>${esc(PHOTO_OF[e.payload.field] || e.payload.field)}</b> · ${esc(fmt(e.payload.valueMg ?? e.payload.value, e.payload.valueMg != null ? 'mg' : '‰'))}<br><span class="small mute">${new Date(e.ts).toLocaleString()}</span><br><span class="small" data-state>Checking…</span></figcaption></figure>`).join('');
  await Promise.all(shots.map(async (e, i) => {
    const fig = $('#ph' + i), state = fig.querySelector('[data-state]'), box = fig.querySelector('.ph-img');
    try {
      if (!auth) throw new Error('Open this receipt from your Passport or its QR to see the photo.');
      const res = await fetch('/api/frame/' + e.payload.frameHash, { headers: { 'x-tx': txId || e.txId, ...auth } });
      if (!res.ok) throw new Error(res.status === 401 ? 'This link has expired. Scan the QR in the Passport again.' : 'Photo not available from the shop now.');
      const bytes = new Uint8Array(await res.arrayBuffer());
      const ok = sha(bytes) === e.payload.frameHash;
      box.innerHTML = `<img src="${URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))}" alt="${esc(PHOTO_OF[e.payload.field] || 'Reading')} photo from the counter">`;
      state.innerHTML = ok ? '<span class="ok">Matches the signed record</span>' : '<span class="bad">Does not match the signed record</span>';
    } catch (err) { box.innerHTML = ''; state.innerHTML = `<span class="mute">${esc(err.message)}</span>`; }
  }));
}

// The logo is checked against the hash inside the signed receipt, so a swapped image shows up here.
let logoState = 'Checking…';
async function checkLogo(r) {
  if (!r || !r.shopLogoHash) { logoState = 'None on this receipt'; return verify(); }
  try {
    const res = await fetch(`/api/shop/logo/${r.shopLogoHash}`);
    if (!res.ok) { logoState = 'Not available to check now'; return verify(); }
    const hash = sha(new Uint8Array(await res.arrayBuffer()));
    logoState = hash === r.shopLogoHash ? 'Matches the receipt' : 'Does not match the receipt';
  } catch { logoState = 'Not available to check offline'; }
  verify();
}

// The wording the customer agreed to: looked up by the version on this receipt, and checked against the hash she signed.
let consentState = 'Checking…';
async function checkConsent() {
  const ev = [...bundle.events].reverse().find((e) => e.type === 'ConsentGiven');
  if (!ev) { consentState = 'No consent recorded.'; return verify(); }
  try {
    const r = await fetch(`/api/consent/${encodeURIComponent(ev.payload.version)}`);
    if (!r.ok) { consentState = 'The wording for this version is not available from the server.'; return verify(); }
    const j = await r.json();
    if (sha(canon(j.text)) !== ev.payload.textHash) { consentState = 'The wording does not match the hash the customer agreed to.'; return verify(); }
    const t = j.text;
    consentState = `The wording for ${esc(ev.payload.version)} matches the hash the customer agreed to.
      <details><summary>Show the wording she agreed to</summary>
      <p>${esc(t.purpose)}</p><p class="small">Stored in the receipt: ${t.fields.map(esc).join('; ')}.</p>
      <p class="small">Not collected: ${t.notShared.map(esc).join('; ')}.</p>
      ${t.aiNotice ? `<p class="small"><b>AI:</b> ${esc(t.aiNotice)}</p>` : ''}
      <p class="small">If she declined: ${esc(t.ifDecline)}</p></details>`;
  } catch { consentState = 'Not available to check offline.'; }
  verify();
}

// Address, phone and GST as they were when the receipt was signed. Older receipts simply have none.
function shopLines(r) {
  if (!r) return '';
  const parts = [r.shopAddress, r.shopPhone && `Ph ${r.shopPhone}`, r.shopGstin && `GST ${r.shopGstin}`].filter(Boolean);
  return parts.length ? `<p class="small mute">${parts.map(esc).join(' · ')}</p>` : '';
}

// Short, comparable form of the issuer key: the shop can read it out and compare it with the receipt.
const fingerprint = (pub) => sha(pub).slice(0, 16).match(/.{4}/g).join('-');

const yes = (ok, a, b) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? a : b}</span>`;
function verify() {
  const v = verifyChain(bundle.events, bundle.pub);
  const good = v.found && v.chainOk && v.sigOk;
  $('#verdict').innerHTML = good
    ? '<div class="verdict ok"><b>Verified on this device.</b> The record has not changed since it was signed, and the signature matches the key inside this receipt. <span class="small">This does not by itself prove that the key belongs to SWARNA. Compare the fingerprint below with the one on the shop\'s Administration page, or use the online check.</span></div>'
    : `<div class="verdict bad"><b>Not verified.</b> ${v.chainOk ? '' : `The record changed at event ${v.brokenAt}. `}${v.sigOk ? '' : `The signature fails at event ${v.badSigAt}.`}</div>`;
  const rows = [
    ['Transaction ID', v.found ? `<code>${esc(v.txId)}</code>` : yes(false, '', 'Not found'), ''],
    ['Receipt integrity', yes(v.chainOk, `Valid · the record has not changed since it was signed (${bundle.events.length} events)`, `Changed at event ${v.brokenAt}`), ''],
    ['Event history', yes(v.chainOk, 'Valid · every event links to the one before', `Broken at event ${v.brokenAt}`), ''],
    ['Digital signature', yes(v.sigOk, 'Valid · made by the shop\'s key inside this receipt', `Invalid at event ${v.badSigAt}`), ''],
    ['Issuer key fingerprint', `<code>${esc(fingerprint(bundle.pub))}</code><br><span class="small mute">Should match the fingerprint on the shop's Administration page.</span>`, ''],
    ['Customer consent', (v.consent ? yes(true, `Recorded · text ${esc(v.consent)}`) : yes(false, '', 'Not recorded')) + `<br><span class="small">${consentState}</span>`, ''],
    ['Transaction timestamp', v.ts ? new Date(v.ts).toLocaleString() : '—', ''],
    ['Measurement source', (v.sources.map((x) => `${esc(x.field)}: ${esc(x.source)}`).join('<br>') || '—') + '<br><span class="small mute">Recorded as shown. A verified signature does not confirm that a measurement was accurate.</span>', ''],
    ['Shop logo', `<span class="${logoState === 'Matches the receipt' || logoState === 'None on this receipt' ? 'ok' : logoState.startsWith('Does') ? 'bad' : 'mute'}">${esc(logoState)}</span>`, ''],
    ['Issuer copy', '<span class="mute">Needs a connection: use Online check</span>', 'rowOnline'],
  ];
  $('#vt').innerHTML = rows.map(([k, val, id]) => `<tr${id ? ` id="${id}"` : ''}><td>${k}</td><td>${val}</td></tr>`).join('');
  if (good) scene.pulse('done'); else scene.pulse('flag');
}
$('#verify').onclick = verify;
$('#print').onclick = () => window.print();
$('#online').onclick = async () => {
  try {
    const r = await api('verify', { body: { events: bundle.events } });
    document.querySelector('#rowOnline td:last-child').innerHTML = yes(r.knownToIssuer && r.matchesIssuerCopy && r.sigOk, 'Issuer holds the identical chain', r.knownToIssuer ? 'Differs from the issuer copy' : 'Unknown to this issuer');
  } catch (e) { toast('Offline: ' + e.message, 'err'); }
};
$('#dl').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ events: bundle.events, pub: bundle.pub }, null, 1)], { type: 'application/json' }));
  a.download = `swarna-receipt-${bundle.events[0].txId.slice(0, 8)}.json`; a.click();
};
$('#share').onclick = async () => {
  try {
    const { s, exp } = await api(`tx/${txId}/share`, { token: bundle.token, body: {} });
    const { lanUrl } = await api('info');
    const url = `${lanUrl}/receipt.html#tx=${txId}&s=${s}`;
    $('#shareOut').innerHTML = `<div class="qr">${await (await fetch('/api/qr?d=' + encodeURIComponent(url))).text()}</div><p class="small mute" style="text-align:center">Expires ${new Date(exp).toLocaleString()}</p>`;
  } catch (e) { toast(e.message, 'err'); }
};
init();
