// Scroll film: maps scroll position to a prerendered frame, draws it on a canvas,
// and shows each stage of the copy while its part of the film is on screen.
(() => {
  const N = Number(document.documentElement.dataset.frames || 60);
  const section = document.getElementById('film-section');
  const canvas = document.getElementById('film');
  const bar = document.getElementById('film-bar');
  if (!section || !canvas) return;
  const ctx = canvas.getContext('2d');
  const frames = [];
  let shown = -1, loaded = 0;

  // The first frame loads at once; the rest load after the page has painted, so a slow connection shows the copy first.
  const load = (i) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { loaded++; if (i === 0 || shown < 0) draw(0); };
    im.src = `/film/f${String(i).padStart(3, '0')}.webp`;
    frames[i] = im;
  };
  frames.length = N;
  load(0);
  const rest = () => { for (let i = 1; i < N; i++) load(i); };
  if (document.readyState === 'complete') setTimeout(rest, 0);
  else addEventListener('load', () => setTimeout(rest, 0));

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
