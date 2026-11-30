// The homepage's 3D section: a burgundy stone in a gold setting, with four gold beads on the setting, one for each stage of an exchange.
// As the page scrolls, the beads light up in turn. Loaded only when the section nears the screen; motion stops under reduced motion.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BLACK = 0x0b0906, GOLD = 0xf2b84b, BURGUNDY = 0x3d0a15, RUBY = 0x4a0816;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountVault(canvas, section) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(BLACK, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BLACK, 10, 22);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(0, 0.6, 11);

  const root = new THREE.Group();
  scene.add(root);

  // The stone: faceted, deep burgundy, with a little internal glow.
  const stone = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.25, 0),
    new THREE.MeshPhysicalMaterial({ color: RUBY, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
      emissive: 0x20030a, emissiveIntensity: 0.8, flatShading: true }));
  root.add(stone);

  // The setting: a gold band round the stone's middle, tilted so it reads as a jewel, not a flat ring.
  const gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.2, clearcoat: 0.7, clearcoatRoughness: 0.08 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.07, 24, 200), gold);
  band.rotation.x = Math.PI / 2.6;
  root.add(band);

  // A thin halo above the band.
  const halo = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.02, 12, 220), gold);
  halo.rotation.set(Math.PI / 2.3, 0.2, 0);
  root.add(halo);

  // Four beads on the band, one for each stage. Each lights up as the scroll reaches its stage.
  const beadMat = [];
  const beads = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.15, emissive: 0xffc04a, emissiveIntensity: 0.05 });
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 24), m);
    const a = (i / 4) * Math.PI * 2;
    bead.position.set(Math.cos(a) * 1.85, Math.sin(a) * 1.85, 0);
    band.add(bead); // moves with the band
    beads.push(bead);
    beadMat.push(m);
  }

  scene.add(new THREE.AmbientLight(0x3a1420, 0.5));
  const key = new THREE.DirectionalLight(0xffe2a0, 2.4);
  key.position.set(3, 5, 4);
  scene.add(key);
  const rim = new THREE.PointLight(0x9b1a35, 50, 18);
  rim.position.set(-4, 1.5, -3);
  scene.add(rim);

  // Gold dust in the air.
  const n = 220, pos = new Float32Array(n * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = (Math.random() - 0.5) * 18;
  const dust = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)),
    new THREE.PointsMaterial({ color: 0xffd98a, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(dust);

  let progress = 0, shown = 0, pointer = [0, 0], visible = false, raf = 0;
  const t0 = performance.now();

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    const wide = w > 760;
    root.position.x = wide ? 2.8 : 0;
    camera.position.z = wide ? 11 : 13;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  // 0 when the section enters the bottom of the screen, 1 when it leaves the top.
  const readProgress = () => {
    const r = section.getBoundingClientRect();
    progress = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
  };

  function draw(now) {
    const t = (now - t0) / 1000;
    shown += (progress - shown) * (reduced ? 1 : 0.08);
    root.rotation.y += ((pointer[0] * 0.35) - root.rotation.y) * 0.05;
    root.rotation.x += ((pointer[1] * 0.2) - root.rotation.x) * 0.05;
    stone.rotation.y = (reduced ? 0 : t * 0.2) + shown * 1.2;
    stone.scale.setScalar(reduced ? 1 : 1 + Math.sin(t * 1.4) * 0.015);
    band.rotation.y = (reduced ? 0 : t * 0.12) + shown * 2.4;
    halo.rotation.z = reduced ? 0 : -t * 0.06;
    dust.rotation.y = reduced ? 0 : t * 0.02;
    // Stage i lights up once the scroll passes its share of the section.
    beadMat.forEach((m, i) => {
      const on = Math.min(1, Math.max(0, shown * 4 - i));
      m.emissiveIntensity = 0.05 + on * 0.9;
    });
    renderer.render(scene, camera);
  }

  function loop(now) {
    if (!visible) { raf = 0; return; }
    readProgress();
    draw(now);
    raf = reduced ? 0 : requestAnimationFrame(loop);
  }
  const start = () => { if (!raf) raf = requestAnimationFrame(loop); };

  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) start();
  }, { threshold: 0 }).observe(section);

  section.addEventListener('pointermove', (e) => {
    const r = section.getBoundingClientRect();
    pointer = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
  }, { passive: true });
  addEventListener('scroll', () => { readProgress(); if (reduced) draw(performance.now()); }, { passive: true });
  addEventListener('resize', () => { resize(); if (reduced) draw(performance.now()); });

  resize();
  readProgress();
  draw(performance.now());
  start();
}
