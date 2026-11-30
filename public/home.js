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
let target = 0, shown = 0, videoReady = false, raf = 0;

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
  if (videoReady && video.duration) {
    const t = p * video.duration;
    if (Math.abs(video.currentTime - t) > 0.04) video.currentTime = t;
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

// ---- Sections below the hero reveal as they arrive ----
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}, { threshold: 0.12 });
document.querySelectorAll('.block, .vault').forEach((el) => io.observe(el));

// ---- Live figures from the counter server ----
fetch('/api/stats').then((r) => (r.ok ? r.json() : Promise.reject())).then((s) => {
  $('stEx').textContent = s.exchanges.toLocaleString('en-IN');
  $('stRc').textContent = s.receipts.toLocaleString('en-IN');
  if (s.rate24kPerGramPaise) {
    const ibja = s.rateSource === 'ibja';
    $('stRateK').textContent = ibja ? 'IBJA fine gold rate, copied by the shop' : 'Shop rate, not from a published source';
    $('stRate').textContent = '₹ ' + (s.rate24kPerGramPaise / 100).toLocaleString('en-IN') + ' / g';
    const [y, m, d] = (s.rateDate || '').split('-');
    $('stRateAt').textContent = ibja && s.rateDate ? `IBJA published ${d}/${m}/${y}` : '';
  } else {
    $('stRate').textContent = 'Not recorded yet';
  }
}).catch(() => {
  $('stEx').textContent = 'Unavailable';
  $('stRc').textContent = 'Unavailable';
  $('stRate').textContent = 'Unavailable';
});


// ---- The jewel after the film: it turns with the scroll, leans toward the pointer, and its four beads light in turn ----
const vaultEl = $('vault'), jewel = $('jewel');
if (vaultEl && jewel) {
  const beads = [...vaultEl.querySelectorAll('.bead')];
  const paintJewel = () => {
    const r = vaultEl.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
    jewel.style.setProperty('--p', p.toFixed(4));
    beads.forEach((b, i) => b.style.setProperty('--lit', Math.min(1, Math.max(0, p * 4 - i)).toFixed(3)));
  };
  addEventListener('scroll', paintJewel, { passive: true });
  addEventListener('resize', paintJewel);
  paintJewel();
  vaultEl.addEventListener('pointermove', (e) => {
    const r = vaultEl.getBoundingClientRect();
    vaultEl.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 2 - 1).toFixed(3));
    vaultEl.style.setProperty('--my', ((e.clientY - r.top) / r.height * 2 - 1).toFixed(3));
  }, { passive: true });
}
