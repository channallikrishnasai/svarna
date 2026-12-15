// Small shared browser helpers: API calls, live socket, voice templates, line rendering.
import { fmt, spoken } from '/shared/core.js';

export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function api(path, { token, body, method, headers } = {}) {
  const r = await fetch('/api/' + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}), ...headers }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'request failed');
  return j;
}

// A link's secret (the customer token t, or a share token s) arrives in the fragment, which browsers never send to a
// server. It is read once, kept for this tab only (so a reload still works), and wiped from the address bar and the
// back/forward list straight away, leaving only #tx=… there.
export function fromLink(key) {
  const h = new URLSearchParams(location.hash.slice(1)), tx = h.get('tx');
  if (!tx) return { tx: null, secret: null };
  const slot = `swarna.link.${key}.${tx}`;
  let secret = h.get(key);
  if (secret) {
    sessionStorage.setItem(slot, secret);
    h.delete(key);
    history.replaceState(history.state, '', location.pathname + location.search + '#' + h.toString());
  } else secret = sessionStorage.getItem(slot);
  return { tx, secret };
}

// Live session: pushes each new signed event; reconnects and refetches on drop (no duplicates: keyed by seq).
export function live(txId, token, onEvents, onStatus = () => {}) {
  let events = [];
  const merge = (evs) => { let changed = false; for (const e of evs) if (!events[e.seq]) { events[e.seq] = e; changed = true; } if (changed) onEvents(events.filter(Boolean)); };
  async function connect() {
    try { merge((await api('tx/' + txId, { token })).events); }
    catch (e) {
      // fetch throws TypeError only when the server can't be reached: stay offline and keep retrying.
      // Anything else is the server refusing (expired or invalid link): stop and say so.
      if (e instanceof TypeError) { onStatus('offline'); setTimeout(connect, 2000); } else onStatus('error', e.message);
      return;
    }
    // The token goes in the socket's first message, not its address, so no server or proxy log can record it.
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { ws.send(JSON.stringify({ tx: txId, t: token })); onStatus('live'); };
    ws.onmessage = (m) => merge([JSON.parse(m.data).event]);
    ws.onclose = (e) => { onStatus('offline'); if (e.code !== 4003) setTimeout(connect, 1500); };
  }
  connect();
}

export function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.append(t); setTimeout(() => t.remove(), 3500);
}

// Human-reviewed templates go here; numbers are filled from the ledger only. Kannada needs native-speaker review before pilot.
const T = {
  kn: {
    gross: 'ಒಟ್ಟು ತೂಕ {v} ಗ್ರಾಂ. {src}.', stones: 'ಕಲ್ಲು ಮತ್ತು ಚಿನ್ನವಲ್ಲದ ಭಾಗಗಳ ತೂಕ {v} ಗ್ರಾಂ. ಇದನ್ನು ಒಟ್ಟು ತೂಕದಿಂದ ಕಳೆಯಲಾಗುತ್ತದೆ.',
    net: 'ನಿವ್ವಳ ಲೋಹದ ತೂಕ {v} ಗ್ರಾಂ.', fineness: 'ಶುದ್ಧತೆ ಸಾವಿರಕ್ಕೆ {v}. ಇದು ಹಾಲ್‌ಮಾರ್ಕ್ ಮಾಹಿತಿಯಿಂದ ದಾಖಲಾಗಿದೆ, ಸ್ವತಂತ್ರವಾಗಿ ಪರೀಕ್ಷಿಸಲಾಗಿಲ್ಲ.',
    fine: 'ಶುದ್ಧ ಚಿನ್ನಕ್ಕೆ ಸಮಾನವಾದ ತೂಕ {v} ಗ್ರಾಂ.', rate22: '22 ಕ್ಯಾರೆಟ್ ಚಿನ್ನಕ್ಕೆ ಅಂಗಡಿಯ ದರ ಪ್ರತಿ ಗ್ರಾಂಗೆ {v} ರೂಪಾಯಿ. ಇದು ಪ್ರಕಟಿತ ದರವಲ್ಲ.', rate: 'ಉಲ್ಲೇಖ ದರ ಪ್ರತಿ ಗ್ರಾಂಗೆ {v} ರೂಪಾಯಿ. ಇದು ಡೆಮೊ ದರ.',
    value: 'ಚಿನ್ನದ ಮೌಲ್ಯ {v} ರೂಪಾಯಿ.', ded: '{name}: {v} ರೂಪಾಯಿ ಕಡಿತ. ಅಂಗಡಿ ಪ್ರಕಟಿಸಿದ ಶುಲ್ಕ {posted} ರೂಪಾಯಿ.',
    offer: 'ಅಂತಿಮ ಕೊಡುಗೆ {v} ರೂಪಾಯಿ.', flag: 'ಅಸಾಮಾನ್ಯ ಕಡಿತ. ನೀವು ಗೋಲ್ಡ್ ಡಿ ಆರ್ ಎಸ್ ಪರಿಶೀಲನೆ ಕೇಳಬಹುದು.',
    names: { refining: 'ಶುದ್ಧೀಕರಣ ಶುಲ್ಕ', testing: 'ಪರೀಕ್ಷಾ ಶುಲ್ಕ', melting: 'ಕರಗಿಸುವ ಶುಲ್ಕ', cash: 'ನಗದು ಪಾವತಿಯ ವ್ಯತ್ಯಾಸ' }, scale: 'ಇದನ್ನು ತಕ್ಕಡಿಯಿಂದ ಓದಲಾಗಿದೆ', hand: 'ಇದನ್ನು ಕೈಯಿಂದ ನಮೂದಿಸಲಾಗಿದೆ',
  },
  hi: {
    gross: 'कुल वज़न {v} ग्राम. {src}.', stones: 'पत्थर और गैर-सोने के हिस्सों का वज़न {v} ग्राम. इसे कुल वज़न से घटाया जाता है.',
    net: 'शुद्ध धातु वज़न {v} ग्राम.', fineness: 'शुद्धता हज़ार में {v}. यह हॉलमार्क जानकारी से दर्ज है, अलग से जाँचा नहीं गया.',
    fine: 'शुद्ध सोने के बराबर वज़न {v} ग्राम.', rate22: '22 कैरेट सोने के लिए दुकान की दर {v} रुपये प्रति ग्राम. यह प्रकाशित दर नहीं है.', rate: 'संदर्भ दर {v} रुपये प्रति ग्राम. यह डेमो दर है.',
    value: 'सोने का मूल्य {v} रुपये.', ded: '{name}: {v} रुपये की कटौती. दुकान का घोषित शुल्क {posted} रुपये.',
    offer: 'अंतिम ऑफ़र {v} रुपये.', flag: 'असामान्य कटौती. आप गोल्ड डी आर एस समीक्षा माँग सकती हैं.',
    names: { refining: 'रिफ़ाइनिंग शुल्क', testing: 'टेस्टिंग शुल्क', melting: 'पिघलाई शुल्क', cash: 'नकद भुगतान का अंतर' }, scale: 'यह तराज़ू से पढ़ा गया', hand: 'यह हाथ से दर्ज किया गया',
  },
  en: {
    gross: 'Gross weight {v} grams. {src}.', stones: 'Stones and non-gold parts weigh {v} grams. This is subtracted from the gross weight.',
    net: 'Net metal weight {v} grams.', fineness: 'Fineness {v} parts per thousand, recorded from hallmark information, not independently tested.',
    fine: 'Fine gold equivalent {v} grams.', rate22: 'The shop\'s rate for 22 karat gold is {v} rupees per gram. It is not a published rate.', rate: 'Reference rate {v} rupees per gram. This is a demo rate.',
    value: 'Gold value {v} rupees.', ded: '{name}: {v} rupees deducted. The shop posted {posted} rupees.',
    offer: 'Final offer {v} rupees.', flag: 'Unusual deduction. You can request a Gold DRS review.',
    names: { refining: 'Refining charge', testing: 'Testing charge', melting: 'Melting charge', cash: 'Cash payment difference' }, scale: 'Read from the scale', hand: 'Entered by hand',
  },
};
const LANG = { kn: 'kn-IN', hi: 'hi-IN', en: 'en-IN' };

export function explain(line, lang) {
  const t = T[lang], key = line.key.startsWith('ded:') ? 'ded' : line.basis === 916 ? 'rate22' : line.key;
  return t[key].replace('{v}', spoken(line.value, line.unit)).replace('{name}', t.names[line.name] || line.name || '')
    .replace('{posted}', line.posted != null ? String(line.posted / 100) : '—')
    .replace('{src}', /scale/.test(line.source) ? t.scale : t.hand);
}
export const flagText = (lang) => T[lang].flag;

// True when this device has a voice for the language, so the browser can speak it at once.
export function hasVoice(lang) {
  if (!('speechSynthesis' in window)) return false;
  return speechSynthesis.getVoices().some((x) => x.lang.replace('_', '-').startsWith(LANG[lang].slice(0, 2)));
}
export function speak(text, lang) {
  if (!('speechSynthesis' in window)) return 'This browser has no speech output.';
  // Without a voice for this language on the device, nothing is spoken with the wrong voice: the caller falls back to the counter's speech.
  const v = speechSynthesis.getVoices().find((x) => x.lang.replace('_', '-').startsWith(LANG[lang].slice(0, 2)));
  if (!v) return `No ${lang === 'kn' ? 'Kannada' : lang === 'hi' ? 'Hindi' : 'English'} voice installed on this device.`;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANG[lang];
  u.voice = v;
  u.rate = 0.92;
  speechSynthesis.speak(u);
  return '';
}

export function lineHTML(l, { why = true } = {}) {
  const tag = /scale/.test(l.source) ? 'scale' : /hallmark/.test(l.source) ? 'hallmark' : /posted/.test(l.source) ? 'posted' : /calculated/.test(l.source) ? 'calc' : /reference/.test(l.source) ? 'ref' : 'hand';
  return `<li class="line ${l.flag ? 'flagged' : ''} ${l.key === 'offer' ? 'offer' : ''}" data-key="${esc(l.key)}">
    <div class="l-main"><span class="l-label">${esc(l.label)}</span><span class="l-val">${esc(fmt(l.value, l.unit))}</span></div>
    <div class="l-meta"><span class="src src-${tag}">${esc(l.source)}</span>${l.ev ? `<span class="ts">${new Date(l.ev.ts).toLocaleTimeString()}</span>` : ''}
    ${l.frameHash ? `<img class="thumb" data-frame="${esc(l.frameHash)}" alt="Scale frame for this reading">` : ''}
    ${why ? `<button class="why" data-key="${esc(l.key)}">Why?</button>` : ''}</div>
    ${l.flag ? `<div class="flagnote">Posted ${esc(fmt(l.posted ?? 0, 'paise'))} · entered ${esc(fmt(-l.value, 'paise'))}</div>` : ''}
  </li>`;
}

// Photos are fetched with the request headers (never a token in the URL) and shown as local image addresses.
export async function loadFrames(root = document) {
  for (const img of root.querySelectorAll('img[data-frame]')) {
    if (img.dataset.loaded) continue;
    img.dataset.loaded = '1';
    try {
      const r = await fetch(`/api/frame/${img.dataset.frame}`, { headers: window.frameAuth || {} });
      if (!r.ok) throw new Error('no photo');
      img.src = URL.createObjectURL(await r.blob());
    } catch { img.alt = 'Photo unavailable'; }
  }
}

// Animate only lines that are new or changed since the last render.
export function renderLines(ul, lines, opts) {
  const seen = new Map([...ul.children].map((li) => [li.dataset.key, li.dataset.sig]));
  ul.innerHTML = lines.map((l) => lineHTML(l, opts)).join('');
  [...ul.children].forEach((li, i) => {
    const sig = lines[i].value + '|' + lines[i].source + '|' + !!lines[i].flag;
    li.dataset.sig = sig;
    if (seen.get(li.dataset.key) !== sig) { li.classList.add('arrive'); li.style.animationDelay = (i * 40) + 'ms'; }
  });
}


// Sign out from any shop page; the server forgets the session.
export function wireLogout(btn) {
  btn?.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.href = '/login.html';
  });
}
