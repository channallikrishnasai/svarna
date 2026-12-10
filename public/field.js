// The background field: gold coins, rings, small bars and cut stones floating behind every page.
// They drift slowly, the whole field leans toward the pointer, pieces near the cursor are pushed aside and spin,
// and a press on an empty part of the page sends a ripple through them. Decorative only: the canvas takes no pointer
// events and is hidden from assistive technology. Pauses off-screen; under reduced motion it draws one still frame.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function mountField(canvas, { count = 22, quiet = false } = {}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dense = devicePixelRatio >= 2;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !dense, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = quiet ? 0.85 : 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.fog = new THREE.Fog(0x0b0906, 9, 18);                 // far pieces sink into the dark
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 40);
  camera.position.set(0, 0, 9);
  const key = new THREE.DirectionalLight(0xfff0d0, 1.8); key.position.set(4, 6, 6); scene.add(key);
  const glow = new THREE.PointLight(0xffc870, 0, 6, 1.6); scene.add(glow);   // follows the cursor
  const warn = new THREE.PointLight(0xff2a3a, 0, 14); warn.position.set(0, 0, 4); scene.add(warn);

  const metal = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.24, envMapIntensity: 1.3 });
  const stone = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.15, roughness: 0.05, flatShading: true, envMapIntensity: 2.2, emissive: 0x1a0006, emissiveIntensity: 0.4 });
  const cut = (() => {
    const g = new THREE.LatheGeometry([[0, -0.3], [0.2, -0.1], [0.24, 0], [0.16, 0.07], [0, 0.09]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
    g.computeVertexNormals(); return g;
  })();
  const coin = new THREE.CylinderGeometry(0.3, 0.3, 0.045, 40, 1); coin.rotateX(Math.PI / 2);
  const kinds = [
    { geo: coin, mat: metal, share: 0.34, scale: [0.8, 1.2], tones: [0xf2c35c, 0xe9b04a, 0xf6d27e] },
    { geo: new THREE.TorusGeometry(0.24, 0.06, 16, 40), mat: metal, share: 0.28, scale: [0.8, 1.15], tones: [0xf2c35c, 0xe8a98a, 0xe6dcc8] },
    { geo: new RoundedBoxGeometry(0.62, 0.2, 0.3, 3, 0.05), mat: metal, share: 0.14, scale: [0.8, 1.05], tones: [0xf0bf55, 0xe9b04a] },
    { geo: cut, mat: stone, share: 0.24, scale: [0.7, 1.1], tones: [0xa50d27, 0x8c0b3a, 0x0f6b4a] },
  ];

  // Bounds of the visible box at the middle depth, so pieces fill the window at any aspect.
  let halfW = 6, halfH = 4;
  const pieces = [];
  const meshes = kinds.map((k) => {
    const n = Math.max(1, Math.round(count * k.share));
    const mesh = new THREE.InstancedMesh(k.geo, k.mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      mesh.setColorAt(i, c.setHex(k.tones[i % k.tones.length]));
      pieces.push({
        mesh, i,
        nx: Math.random() * 2 - 1,                               // across the window, as a share of its half-width
        home: new THREE.Vector3(0, (Math.random() * 2 - 1) * 5, -1 - Math.random() * 6),
        off: new THREE.Vector3(), vel: new THREE.Vector3(),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.3),
        kick: 0, rise: 0.05 + Math.random() * 0.1, phase: Math.random() * 6.28,
        s: k.scale[0] + Math.random() * (k.scale[1] - k.scale[0]),
      });
    }
    scene.add(mesh);
    return mesh;
  });

  // Pointer, in normalised device coordinates; the cursor ray meets each piece's depth plane.
  const ndc = new THREE.Vector2(9, 9), lean = new THREE.Vector2(), zero = new THREE.Vector2(), glowPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -2), ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();
  let pointerIn = false;
  addEventListener('pointermove', (e) => { ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); pointerIn = true; wake(); }, { passive: true });
  document.addEventListener('pointerleave', () => { pointerIn = false; ndc.set(9, 9); });
  // A press on the page itself (not on a control or text field) sends a ripple out from that point.
  addEventListener('pointerdown', (e) => {
    if (e.target.closest('a, button, input, select, textarea, label, summary, [role="button"], canvas#piece, canvas#mini')) return;
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    for (const p of pieces) {
      plane.constant = -(p.home.z + p.off.z);
      if (!ray.ray.intersectPlane(plane, hit)) continue;
      const pos = p.home.clone().add(p.off), d = pos.sub(hit), dist = Math.max(0.4, d.length());
      if (dist < 6) { p.vel.addScaledVector(d.normalize(), (6 - dist) * 0.05); p.kick += (6 - dist) * 0.5; }
    }
    wake();
  }, { passive: true });

  let scrollShift = 0;
  addEventListener('scroll', () => { scrollShift = scrollY * 0.0018; wake(); }, { passive: true });

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  function size() {
    const w = innerWidth, h = innerHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h;
      camera.position.z = w / h < 1 ? 13 : 9;                    // portrait: further back, so pieces stay small behind text
      camera.updateProjectionMatrix();
      scene.fog.near = camera.position.z; scene.fog.far = camera.position.z + 9;
      halfH = Math.tan((camera.fov * Math.PI) / 360) * (camera.position.z + 3.5); halfW = halfH * camera.aspect;
    }
  }

  let raf = 0, last = performance.now(), t = 0, energy = 1, flash = 0, red = 0;
  const gap = 1000 / 30 - 2;
  function frame(now = performance.now()) {
    raf = 0;
    if (now - last < gap) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    size();
    lean.lerp(pointerIn ? ndc : zero, 0.05);
    scene.rotation.y = lean.x * 0.12; scene.rotation.x = -lean.y * 0.08;
    ray.setFromCamera(ndc, camera);
    if (pointerIn && ray.ray.intersectPlane(glowPlane, hit)) { glow.position.set(hit.x, hit.y, 2); glow.intensity = quiet ? 4 : 8; } else glow.intensity *= 0.9;
    flash *= 0.92; red *= 0.95; key.intensity = 1.8 + flash * 2.5; warn.intensity = red * 25;
    energy = 0;
    for (const p of pieces) {
      // Drift upward and wrap, sway a little, spring back toward the drift path.
      if (!still) { p.home.y += p.rise * dt; if (p.home.y > halfH + 1) { p.home.y = -halfH - 1; p.nx = Math.random() * 2 - 1; } }
      p.home.x = p.nx * halfW;
      const z = p.home.z + p.off.z;
      if (pointerIn) {
        plane.constant = -z;
        if (ray.ray.intersectPlane(plane, hit)) {
          v.copy(p.home).add(p.off).sub(hit); v.z = 0;
          const d = v.length(), r = 1.6;
          if (d < r) { p.vel.addScaledVector(v.normalize(), (r - d) * 0.012); p.kick += (r - d) * 0.08; }
        }
      }
      p.vel.addScaledVector(p.off, -0.02); p.vel.multiplyScalar(0.9); p.off.add(p.vel);
      p.kick *= 0.95;
      const sp = 1 + p.kick * 4;
      p.rot.x += p.spin.x * dt * sp; p.rot.y += p.spin.y * dt * sp; p.rot.z += p.spin.z * dt * sp;
      v.copy(p.home).add(p.off); v.y += still ? 0 : Math.sin(t * 0.6 + p.phase) * 0.08; v.y += scrollShift;
      p.mesh.setMatrixAt(p.i, m.compose(v, q.setFromEuler(p.rot), sc.setScalar(p.s)));
      energy += p.vel.lengthSq() + p.kick;
    }
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
    if (!document.hidden && (!still || energy > 1e-4 || flash > 0.01 || red > 0.01)) raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf && !document.hidden) { last = performance.now() - gap; raf = requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', wake);
  addEventListener('resize', wake);
  wake();

  return {
    // 'line' and 'done' flash the light (a receipt checked sends a ripple); 'flag' warms the field red.
    pulse(kind = 'line') {
      if (kind === 'flag') red = 1;
      else { flash = 1; if (kind === 'done') for (const p of pieces) p.kick += 1.5; }
      wake();
    },
  };
}
