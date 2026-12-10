// The 3D layer: an interlocking gold chain with a bezel-set ruby pendant, lit in a studio.
// Drag to turn it (where the canvas takes the pointer). It turns slowly on its own, glints when a line is recorded,
// glows red on a flag and makes one full turn when the receipt is signed. Rendering pauses off-screen and stops under reduced motion.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// A soft round shadow under the piece: a canvas gradient, cheaper than a shadow map and the same on every device.
function contactShadow() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

// A cut stone: a lathe with few sides and flat shading gives the facets a brilliant cut shows.
function cutStone(material, sides) {
  const p = [[0, -0.34], [0.2, -0.12], [0.26, 0], [0.18, 0.08], [0, 0.1]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(p, sides);
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

// backdrop: a full-window background behind a page's panels; the piece sits to the right, further back.
export function mountScene(canvas, { mini = false, interactive = false, backdrop = false } = {}) {
  const dist = backdrop ? 13 : 7.2, side = backdrop ? 3.6 : 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Phones and backdrops draw at 30 fps and a lower pixel ratio: the piece moves slowly, and the page's own work comes first.
  const minGap = mini ? 1000 / 30 - 2 : 0;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mini || devicePixelRatio < 2, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mini ? 1.25 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0.35, dist);
  camera.lookAt(0, -0.25, 0);

  const key = new THREE.DirectionalLight(0xfff0d0, 2.4); key.position.set(3, 5, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffd7a0, 1.6); rim.position.set(-4, 2, -3); scene.add(rim);
  const warn = new THREE.PointLight(0xff2a3a, 0, 10); warn.position.set(0, 0.5, 2.5); scene.add(warn);

  const gold = mini
    ? new THREE.MeshStandardMaterial({ color: 0xf2bd55, metalness: 1, roughness: 0.2, envMapIntensity: 1.4 })
    : new THREE.MeshPhysicalMaterial({ color: 0xf4c15a, metalness: 1, roughness: 0.16, clearcoat: 0.5, clearcoatRoughness: 0.1, envMapIntensity: 1.5 });

  const rig = new THREE.Group(); rig.position.x = side; scene.add(rig);

  // Chain: oval links laid along a hanging curve, each turned a quarter from the last so they interlock.
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const s = -1 + (2 * i) / 40;                       // -1 … 1 across the chain
    pts.push(new THREE.Vector3(s * 1.55, 1.15 - (1 - s * s) * 1.25 - Math.abs(s) * 0.05, Math.sin(s * Math.PI) * 0.18));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const pitch = 0.105, N = Math.floor(curve.getLength() / pitch);
  const linkGeo = new THREE.TorusGeometry(0.07, 0.018, mini ? 10 : 14, mini ? 20 : 28);
  linkGeo.scale(1.45, 1, 1);                          // oval, long along the chain
  const links = new THREE.InstancedMesh(linkGeo, gold, N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), turn = new THREE.Quaternion(), xAxis = new THREE.Vector3(1, 0, 0), one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N, p = curve.getPointAt(t), tan = curve.getTangentAt(t);
    q.setFromUnitVectors(xAxis, tan);
    if (i % 2) q.multiply(turn.setFromAxisAngle(xAxis, Math.PI / 2));
    links.setMatrixAt(i, m.compose(p, q, one));
  }
  rig.add(links);

  // Pendant: a bail on the chain, a gold drop with a raised bezel, and a cut ruby set in it.
  const low = curve.getPointAt(0.5);
  const pendant = new THREE.Group(); pendant.position.copy(low); rig.add(pendant);
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.022, 12, 24), gold);
  bail.rotation.y = Math.PI / 2; bail.position.y = -0.06; pendant.add(bail);
  const drop = new THREE.Shape();
  drop.moveTo(0, 0); drop.bezierCurveTo(0.42, -0.08, 0.42, -0.62, 0, -0.78); drop.bezierCurveTo(-0.42, -0.62, -0.42, -0.08, 0, 0);
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(drop, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: mini ? 3 : 6, curveSegments: mini ? 18 : 36 }), gold);
  plate.position.set(0, -0.12, -0.03); pendant.add(plate);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.03, 12, 40), gold);
  bezel.position.set(0, -0.54, 0.07); bezel.scale.set(1, 1.18, 1); pendant.add(bezel);
  const rubyMat = mini
    ? new THREE.MeshStandardMaterial({ color: 0xa50d27, roughness: 0.04, metalness: 0.15, flatShading: true, emissive: 0x2a000a, emissiveIntensity: 0.3, envMapIntensity: 2.4 })
    : new THREE.MeshPhysicalMaterial({ color: 0x9a0a22, roughness: 0.03, metalness: 0.1, flatShading: true, transmission: 0.12, thickness: 0.6, ior: 1.77, clearcoat: 1, emissive: 0x220006, emissiveIntensity: 0.35, envMapIntensity: 2.2 });
  const ruby = cutStone(rubyMat, 10);
  ruby.rotation.x = Math.PI / 2; ruby.position.set(0, -0.54, 0.1); ruby.scale.set(0.9, 0.9, 1.05); pendant.add(ruby);

  const shadow = contactShadow(); shadow.scale.set(3.6, 1.4, 1); shadow.position.set(side, -1.15, 0); scene.add(shadow);

  // A few motes of gold dust drifting in the light.
  const dustN = mini ? 60 : 160, pos = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) { pos[i * 3] = (Math.random() - 0.5) * 6; pos[i * 3 + 1] = (Math.random() - 0.5) * 3.5; pos[i * 3 + 2] = (Math.random() - 0.5) * 3; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffd98a, size: 0.022, transparent: true, opacity: 0.6, depthWrite: false }));
  scene.add(dust);

  // Pointer: the page-wide pointer tilts it a little; on an interactive canvas a drag turns it, with momentum.
  let mx = 0, my = 0, yaw = 0.35, vel = 0, dragging = false, lastX = 0, flash = 0, red = 0, extra = 0;
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; }, { passive: true });
  if (interactive) {
    canvas.style.touchAction = 'pan-y';
    canvas.style.cursor = 'grab';
    canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; vel = 0; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; wake(); });
    canvas.addEventListener('pointermove', (e) => { if (!dragging) return; const dx = (e.clientX - lastX) / canvas.clientWidth; lastX = e.clientX; yaw += dx * 4; vel = dx * 4; wake(); });
    const end = () => { dragging = false; canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }

  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio()))) {
      renderer.setSize(w, h, false); camera.aspect = w / h;
      // Keep the whole piece in frame on narrow canvases.
      camera.position.z = w / h < 1 ? dist / Math.max(0.55, w / h) : dist;
      camera.updateProjectionMatrix();
    }
  }

  let raf = 0, visible = true, last = performance.now(), t = 0;
  function frame(now = performance.now()) {
    raf = 0;
    if (now - last < minGap) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    size();
    if (!dragging) { yaw += vel; vel *= 0.92; if (!still) yaw += dt * 0.18; }
    extra *= 0.94; flash *= 0.9; red *= 0.95;
    rig.rotation.y = yaw + extra + mx * 0.35;
    rig.rotation.x = 0.06 + my * 0.12;
    rig.position.y = still ? 0 : Math.sin(t * 0.8) * 0.04;
    pendant.rotation.x = still ? 0 : Math.sin(t * 1.1) * 0.05;
    dust.rotation.y = t * 0.02;
    key.intensity = 2.4 + flash * 3;
    warn.intensity = red * 30;
    renderer.render(scene, camera);
    if (visible && !document.hidden && (!still || dragging || Math.abs(vel) > 1e-4 || flash > 0.01 || red > 0.01 || Math.abs(extra) > 1e-3)) raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  // Stop drawing while the canvas is off-screen or the tab is hidden; start again when it returns.
  new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); if (visible) wake(); }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  addEventListener('resize', wake);
  frame();

  return {
    pulse(kind = 'line') {
      if (kind === 'flag') red = 1;
      // Move the resting angle forward and ease toward it, so the piece turns forward from where it is.
      else { const a = kind === 'done' ? Math.PI * 2 : 0.4; flash = 1; yaw += a; extra -= a; }
      wake();
    },
  };
}
