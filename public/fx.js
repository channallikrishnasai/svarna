// Loads the 3D background field behind the page. Optional: if WebGL or three.js is unavailable, nothing changes.
// Pages signal it with document.dispatchEvent(new CustomEvent('fx:pulse', { detail: 'line' | 'done' | 'flag' })).
const body = document.body;
const quiet = body.classList.contains('app-body');               // console and administration: fewer, dimmer pieces
const narrow = matchMedia('(max-width: 700px)').matches;
const saveData = navigator.connection?.saveData;
const gl = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();

if (gl && !saveData) {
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
