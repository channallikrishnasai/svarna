// Homepage: the scroll-scrubbed hero, the overlays that appear at set points, the navigation and the live counter figures.
// Nothing here calculates a valuation. Figures come from the server (/api/stats) or are labelled DEMO in the page.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);

// ---- Navigation: transparent over the hero, solid once the page scrolls ----
const nav = $('nav');
const onScrollNav = () => nav.classList.toggle('solid', scrollY > 40);
addEventListener('scroll', onScrollNav, { passive: true });
onScrollNav();

// ---- Mobile menu ----
const menuBtn = $('menuBtn'), menu = $('mobileMenu');
const setMenu = (open) => {
  menu.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  if (open) menu.querySelector('a').focus();
};
menuBtn.addEventListener('click', () => setMenu(menu.hidden));
menu.addEventListener('click', (e) => { if (e.target.tagName === 'A') setMenu(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); menuBtn.focus(); } });
addEventListener('resize', () => { if (innerWidth > 900) setMenu(false); });

// ---- Hero: scrub the video with the scroll ----
const hero = document.querySelector('.hero');
const video = $('heroVideo');
const stages = [...document.querySelectorAll('[data-stage]')];
const bar = $('scrubBar');
let target = 0, shown = 0, videoReady = false, raf = 0, wantT = 0;
// A seek skipped while another was in flight is retried when that seek lands, so the last position always shows.
video.addEventListener('seeked', () => { if (Math.abs(video.currentTime - wantT) > 0.04) video.currentTime = wantT; });

const progress = () => {
  const r = hero.getBoundingClientRect();
  const range = hero.offsetHeight - innerHeight;
  return range > 0 ? Math.min(1, Math.max(0, -r.top / range)) : 0;
};

function paint(p) {
  // Overlays: each is on only inside its own range of the scrub.
  for (const el of stages) {
    const a = Number(el.dataset.from ?? 0), b = Number(el.dataset.to ?? 1);
    el.classList.toggle('is-on', p >= a && p < b);
  }
  bar.style.transform = `scaleX(${p})`;
  // The video seeks to the same point; keyframes are every 6 frames, so seeks stay quick.
  // Skip while a seek is still in flight: queued seeks are what made the scrub stutter.
  if (videoReady && video.duration) {
    wantT = p * video.duration;
    if (!video.seeking && Math.abs(video.currentTime - wantT) > 0.04) video.currentTime = wantT;
  }
}

// Smooth the scroll progress over frames so the scrub never jumps, then stop the loop when it settles.
function tick() {
  target = progress();
  shown += (target - shown) * 0.18;
  paint(shown);
  if (Math.abs(target - shown) > 0.0005) raf = requestAnimationFrame(tick);
  else { raf = 0; paint(target); }
}
const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
// A seek skipped while one was in flight would leave the frame stale: repaint once each seek settles.
video.addEventListener('seeked', () => paint(shown));
addEventListener('scroll', kick, { passive: true });
addEventListener('resize', kick);

// The video loads after the headline and buttons are usable, so the page is never held up by it.
// The server sends the file without byte ranges, so a browser cannot seek into an unloaded part of it. The whole file is
// therefore fetched once (about 6 MB) and scrubbed from memory. It starts after the page is usable.
async function loadVideo() {
  if (reduced) return;
  try {
    const res = await fetch('/hero-scrub.mp4');
    if (!res.ok) return;
    const url = URL.createObjectURL(await res.blob());
    video.preload = 'auto';
    video.addEventListener('loadeddata', () => { videoReady = true; video.classList.add('ready'); kick(); }, { once: true });
    video.src = url;
    video.load();
  } catch { /* the first frame stays; the page works without the scrub */ }
}
if (!reduced) {
  if (document.readyState === 'complete') setTimeout(loadVideo, 400);
  else addEventListener('load', () => setTimeout(loadVideo, 400));
}
paint(progress());

// ---- Hero entrance: once, on load. Sections below are always visible; nothing waits for the scroll to show. ----
requestAnimationFrame(() => document.body.classList.add('entered'));

// ---- Valuation: a 3D piece to turn, and the estimate worked out once when the section first comes into view ----
const piece = $('piece');
if (piece) {
  let scene = null;
  const estCell = document.querySelector('#valTable tr:last-child td:last-child');
  const finalText = estCell?.textContent || '';
  const m = finalText.match(/₹([\d,]+(?:\.\d+)?)/);
  const target = m ? Number(m[1].replace(/,/g, '')) : 0;
  const fmtINR = (v) => '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const play = () => {
    scene?.pulse('done');
    if (reduced || !target || !estCell) return;
    const t0 = performance.now(), dur = 1400, suffix = finalText.slice(finalText.indexOf(m[0]) + m[0].length);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      estCell.textContent = k < 1 ? fmtINR(target * e) + suffix : finalText;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // Load three.js only as the section nears the screen; the table reads the same without it.
  const near = new IntersectionObserver(async (es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    near.disconnect();
    try { scene = (await import('/scene.js')).mountScene(piece, { interactive: true }); }
    catch { piece.closest('.val-stage')?.classList.add('no-3d'); }
  }, { rootMargin: '600px 0px' });
  near.observe(piece);
  const seen = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    setTimeout(play, 250);
  }, { threshold: 0.5 });
  seen.observe($('valuation'));
}

// ---- Live figures from the counter server ----
fetch('/api/stats').then((r) => (r.ok ? r.json() : Promise.reject())).then((s) => {
  $('stEx').textContent = s.exchanges.toLocaleString('en-IN');
  $('stRc').textContent = s.receipts.toLocaleString('en-IN');
  if (s.rate24kPerGramPaise) {
    const ibja = s.rateSource === 'ibja', live = s.rateSource === 'goldapi';
    $('stRateK').textContent = ibja ? 'IBJA fine gold rate, copied by the shop' : live ? 'Live spot rate fetched from GoldAPI' : 'Shop rate, not from a published source';
    $('stRate').textContent = '₹ ' + (s.rate24kPerGramPaise / 100).toLocaleString('en-IN') + ' / g';
    const [y, m, d] = (s.rateDate || '').split('-');
    $('stRateAt').textContent = ibja && s.rateDate ? `IBJA published ${d}/${m}/${y}` : live && s.rateDate ? `Fetched ${d}/${m}/${y}` : '';
  } else {
    $('stRate').textContent = 'Not recorded yet';
  }
}).catch(() => {
  $('stEx').textContent = 'Unavailable';
  $('stRc').textContent = 'Unavailable';
  $('stRate').textContent = 'Unavailable';
});


// ---- The ring film after the hero: loads when the section nears the screen, then scrubs with the scroll ----
const vaultEl = $('vault'), jewelVideo = $('jewelVideo');
if (vaultEl && jewelVideo && !reduced) {
  let ready = false, wantT = 0;
  const paintRing = () => {
    if (!ready || !jewelVideo.duration) return;
    const r = vaultEl.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
    wantT = Math.min(jewelVideo.duration - 0.04, p * jewelVideo.duration);
    if (!jewelVideo.seeking && Math.abs(jewelVideo.currentTime - wantT) > 0.03) jewelVideo.currentTime = wantT;
  };
  jewelVideo.addEventListener('seeked', () => { if (Math.abs(jewelVideo.currentTime - wantT) > 0.03) jewelVideo.currentTime = wantT; });
  jewelVideo.addEventListener('seeked', paintRing);
  const near = new IntersectionObserver(async (entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    near.disconnect();
    try {
      const res = await fetch('/jewel-scrub.mp4');
      if (!res.ok) return;
      jewelVideo.addEventListener('loadeddata', () => { ready = true; jewelVideo.classList.add('ready'); paintRing(); }, { once: true });
      jewelVideo.src = URL.createObjectURL(await res.blob());
      jewelVideo.load();
    } catch { /* the poster stays; the page works without the film */ }
  }, { rootMargin: '400px 0px' });
  near.observe(vaultEl);
  addEventListener('scroll', paintRing, { passive: true });
  addEventListener('resize', paintRing);
}

// ---- A light gold glow trailing the pointer ----
// Desktop, motion-welcome visitors only. The glow lags a little behind the cursor (lerp 0.16 per frame),
// which is what makes it read as light rather than a sticker. The loop stops the moment it settles.
if (!reduced && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const glow = document.createElement('div');
  glow.className = 'cursor-glow';
  glow.setAttribute('aria-hidden', 'true');
  document.body.appendChild(glow);
  let tx = innerWidth / 2, ty = innerHeight / 2, gx = tx, gy = ty, shown = false, raf = 0;
  const tick = () => {
    gx += (tx - gx) * 0.16;
    gy += (ty - gy) * 0.16;
    glow.style.transform = `translate3d(${gx.toFixed(1)}px, ${gy.toFixed(1)}px, 0)`;
    raf = Math.abs(tx - gx) + Math.abs(ty - gy) > 0.3 ? requestAnimationFrame(tick) : 0;
  };
  addEventListener('pointermove', (e) => {
    tx = e.clientX; ty = e.clientY;
    if (!shown) { shown = true; gx = tx; gy = ty; glow.style.transform = `translate3d(${gx}px, ${gy}px, 0)`; glow.classList.add('on'); }
    if (!raf) raf = requestAnimationFrame(tick);
  }, { passive: true });
  document.addEventListener('pointerleave', () => { shown = false; glow.classList.remove('on'); });
}
