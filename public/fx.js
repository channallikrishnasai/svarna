// Loads the 3D background field behind the page. Optional: if WebGL or three.js is unavailable, nothing changes.
// Pages signal it with document.dispatchEvent(new CustomEvent('fx:pulse', { detail: 'line' | 'done' | 'flag' })).
const body = document.body;
const quiet = body.classList.contains('app-body');               // console and administration: fewer, dimmer pieces
const narrow = matchMedia('(max-width: 700px)').matches;
const saveData = navigator.connection?.saveData;
// WebGL2 on a real graphics chip only: a software renderer (SwiftShader, llvmpipe, Microsoft Basic Render) draws on the
// CPU, and a moving background would slow the page that matters.
const gl = (() => {
  try {
    const c = document.createElement('canvas').getContext('webgl2');
    if (!c) return false;
    const info = c.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(info ? c.getParameter(info.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER));
    c.getExtension('WEBGL_lose_context')?.loseContext();
    return !/swiftshader|llvmpipe|software|basic render/i.test(renderer);
  } catch { return false; }
})();

// The customer's phone page already draws its own 3D piece (#mini): a second WebGL scene there would slow a low-end phone.
const ownScene = !!document.getElementById('mini');
if (gl && !saveData && !ownScene) {
  const canvas = document.createElement('canvas');
  canvas.id = 'fx3d';
  canvas.setAttribute('aria-hidden', 'true');
  body.prepend(canvas);
  import('/field.js')
    .then(({ mountField }) => {
      const field = mountField(canvas, { count: quiet ? 12 : narrow ? 12 : 24, quiet });
      body.classList.add('fx-on');
      requestAnimationFrame(() => canvas.classList.add('on'));
      document.addEventListener('fx:pulse', (e) => field.pulse(e.detail));
    })
    .catch(() => canvas.remove());
}
