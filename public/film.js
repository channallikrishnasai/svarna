// Scroll film: maps scroll position to a prerendered frame, draws it on a canvas,
// and shows each stage of the copy while its part of the film is on screen.
(() => {
  const ALL = Number(document.documentElement.dataset.frames || 60);
  const section = document.getElementById('film-section');
  const canvas = document.getElementById('film');
  const bar = document.getElementById('film-bar');
  if (!section || !canvas) return;
  const ctx = canvas.getContext('2d');
  // Small screens take every other frame: half the download, and the turn still reads smoothly.
  const STEP = matchMedia('(max-width: 900px)').matches ? 2 : 1;
  const N = Math.ceil(ALL / STEP);
  const frames = [];
  let shown = -1;

  // The first frame loads at once. The rest wait for the demo video to be ready (or 4 seconds),
  // so the demo, which is small, is not held up behind 240 frames on a slow connection.
  const load = (i) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { if (i === 0 || shown < 0) draw(0); };
    im.src = `/film/f${String(i * STEP).padStart(3, '0')}.webp`;
    frames[i] = im;
  };
  frames.length = N;
  load(0);
  let started = false;
  const start = () => { if (!started) { started = true; setTimeout(() => { for (let i = 1; i < N; i++) load(i); }, 0); } };
  const video = document.querySelector('.film-demo video');
  if (video) video.addEventListener('canplaythrough', start, { once: true });
  setTimeout(start, 4000);

  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    shown = -1;
  }

  const ready = (i) => { const im = frames[i]; return !!im && im.complete && im.naturalWidth > 0; };
  function draw(f) {
    if (!ready(f)) { // not loaded yet: show the nearest frame that is
      let near = -1;
      for (let d = 1; d < N && near < 0; d++) { if (ready(f - d)) near = f - d; else if (ready(f + d)) near = f + d; }
      if (near < 0) return;
      f = near;
    }
    const im = frames[f];
    if (f === shown) return;
    shown = f;
    const cw = canvas.width, ch = canvas.height;
    // Cover the screen; on tall phones the sides crop, on wide screens the top and bottom do.
    const s = Math.max(cw / im.naturalWidth, ch / im.naturalHeight);
    const w = im.naturalWidth * s, h = im.naturalHeight * s;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(im, (cw - w) / 2, (ch - h) / 2, w, h);
  }

  function onScroll() {
    const r = section.getBoundingClientRect();
    const range = section.offsetHeight - innerHeight;
    const p = Math.min(1, Math.max(0, -r.top / range));
    draw(Math.round(p * (N - 1)));
    document.querySelectorAll('.stage').forEach((el) => {
      const a = Number(el.dataset.at), b = Number(el.dataset.to);
      el.classList.toggle('on', p >= a && p < b);
    });
    if (bar) bar.style.transform = `scaleX(${p})`;
  }

  let ticking = false;
  addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { onScroll(); ticking = false; });
  }, { passive: true });
  addEventListener('resize', () => { size(); onScroll(); });
  size();
  onScroll();
})();
