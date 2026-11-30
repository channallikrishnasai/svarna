// The homepage's 3D section: four gold rings, one for each stage of an exchange, turning around a burgundy stone on black velvet.
// Loaded only when the section nears the screen. Motion stops under reduced motion, and the page works without it.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BLACK = 0x0b0906, GOLD = 0xf2b84b, BURGUNDY = 0x3d0a15, RUBY = 0x7a0f22;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountVault(canvas, section) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(BLACK, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BLACK, 9, 22);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
  camera.position.set(0, 0.4, 10);

  const gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.1 });
  const stone = new THREE.MeshPhysicalMaterial({ color: RUBY, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x2a0008, emissiveIntensity: 0.6 });
  const velvet = new THREE.MeshStandardMaterial({ color: BURGUNDY, roughness: 0.95 });

  const root = new THREE.Group();
  scene.add(root);
  const rings = [];
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6 + i * 0.5, 0.04, 16, 180), gold);
    ring.rotation.set(Math.PI / 2 + i * 0.32, 0, i * 0.8);
    root.add(ring);
    rings.push(ring);
  }
  const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), stone);
  root.add(gem);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, 0.25, 96), velvet);
  plinth.position.y = -3;
  root.add(plinth);

  scene.add(new THREE.AmbientLight(0x3a1420, 0.5));
  const key = new THREE.DirectionalLight(0xffe2a0, 2.2);
  key.position.set(3, 5, 4);
  scene.add(key);
  const rim = new THREE.PointLight(0x9b1a35, 45, 16);
  rim.position.set(-4, 1.5, -3);
  scene.add(rim);

  // Gold dust in the air.
  const n = 240, pos = new Float32Array(n * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = (Math.random() - 0.5) * 16;
  const dust = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)),
    new THREE.PointsMaterial({ color: 0xffd98a, size: 0.035, transparent: true, opacity: 0.6, depthWrite: false }));
  scene.add(dust);

  let progress = 0, shown = 0, pointer = [0, 0], visible = false, raf = 0;
  const t0 = performance.now();

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    const wide = w > 760;
    root.position.x = wide ? 2.6 : 0;
    camera.position.z = wide ? 11 : 13;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  // Scroll turns the rings: 0 when the section enters the bottom of the screen, 1 when it leaves the top.
  const readProgress = () => {
    const r = section.getBoundingClientRect();
    progress = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
  };

  function draw(now) {
    const t = (now - t0) / 1000;
    shown += (progress - shown) * (reduced ? 1 : 0.08);
    root.rotation.y += ((pointer[0] * 0.3) - root.rotation.y) * 0.05;
    root.rotation.x += ((pointer[1] * 0.18) - root.rotation.x) * 0.05;
    rings.forEach((ring, i) => {
      const dir = i % 2 ? -1 : 1;
      ring.rotation.z = i * 0.8 + dir * (reduced ? 0 : t * 0.12 * (1 + i * 0.3)) + dir * shown * (i + 1) * 1.4;
    });
    gem.rotation.y = (reduced ? 0 : t * 0.3) + shown * 2.4;
    gem.scale.setScalar(reduced ? 1 : 1 + Math.sin(t * 1.6) * 0.03);
    dust.rotation.y = reduced ? 0 : t * 0.02;
    renderer.render(scene, camera);
  }

  // Animate only while the section is on screen.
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
