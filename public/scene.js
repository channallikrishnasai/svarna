// The 3D layer: a gold necklace hanging over a glass counter, gold dust, reactive light.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function mountScene(canvas, { mini = false, x = 0 } = {}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mini, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mini ? 1.25 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(mini ? 40 : 35, 1, 0.1, 100);
  camera.position.set(0, 0.2, mini ? 7 : 8);

  const gold = new THREE.MeshStandardMaterial({ color: 0xffc35a, metalness: 1, roughness: 0.2, emissive: 0x000000 });
  const rig = new THREE.Group();
  scene.add(rig);
  rig.position.x = x;

  // Necklace: interlocking oval links following an open hanging curve.
  const pts = [];
  for (let i = 0; i <= 40; i++) { const a = -2.5 + (5 * i) / 40; pts.push(new THREE.Vector3(Math.sin(a) * 1.7, -Math.cos(a) * 1.5 + 0.6, Math.cos(a * 0.5) * 0.25)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const N = mini ? 70 : 110;
  const links = new THREE.InstancedMesh(new THREE.TorusGeometry(0.075, 0.022, mini ? 8 : 12, mini ? 16 : 28), gold, N);
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), p = curve.getPointAt(t), tan = curve.getTangentAt(t).normalize();
    const n = new THREE.Vector3().crossVectors(tan, up).normalize(), b = new THREE.Vector3().crossVectors(tan, n);
    m.makeBasis(tan, i % 2 ? n : b, i % 2 ? b : n).scale(new THREE.Vector3(1.5, 1, 1)).setPosition(p);
    links.setMatrixAt(i, m);
  }
  rig.add(links);

  // Pendant: a lathe-turned drop with a ruby.
  const prof = [];
  for (let i = 0; i <= 20; i++) { const t = i / 20; prof.push(new THREE.Vector2(Math.sin(Math.PI * t) * 0.32 * (1 - t * 0.45), -t * 0.9)); }
  const pendant = new THREE.Mesh(new THREE.LatheGeometry(prof, mini ? 24 : 48), gold);
  const low = curve.getPointAt(0.5);
  pendant.position.set(low.x, low.y - 0.05, low.z + 0.05);
  pendant.scale.set(1, 1, 0.35);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), new THREE.MeshPhysicalMaterial({ color: 0xd01f3c, metalness: 0, roughness: 0.05, transmission: mini ? 0 : 0.6, thickness: 0.3, ior: 2.4, emissive: 0x3a0010 }));
  gem.position.set(0, -0.38, 0.12); gem.scale.set(1, 1.3, 0.6);
  pendant.add(gem);
  rig.add(pendant);

  // Glass counter slab.
  const glass = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.08, 2.4),
    mini ? new THREE.MeshStandardMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.12, metalness: 0.1, roughness: 0.05 })
         : new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.4, roughness: 0.04, ior: 1.5, transparent: true }));
  glass.position.set(x, -1.7, 0); glass.rotation.x = 0.15;
  scene.add(glass);

  // Gold dust.
  const dustN = mini ? 250 : 700, pos = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN * 3; i++) pos[i] = (Math.random() - 0.5) * (i % 3 === 2 ? 6 : 10);
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffd98a, size: 0.025, transparent: true, opacity: 0.7, depthWrite: false }));
  scene.add(dust);

  const key = new THREE.PointLight(0xfff0d0, 30, 20); key.position.set(3, 3, 4); scene.add(key);
  const alarm = new THREE.PointLight(0xff3040, 0, 15); alarm.position.set(-3, 1, 3); scene.add(alarm);

  let mx = 0, my = 0, spin = 0, flash = 0, red = 0;
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  }
  const clock = new THREE.Clock();
  function frame() {
    size();
    const t = clock.getElapsedTime();
    spin *= 0.94; flash *= 0.92; red *= 0.96;
    rig.rotation.y = (still ? 0.4 : Math.sin(t * 0.3) * 0.5) + spin + mx * 0.6;
    rig.rotation.x = my * 0.25;
    rig.position.y = still ? 0 : Math.sin(t * 0.8) * 0.06;
    pendant.rotation.z = still ? 0 : Math.sin(t * 1.3) * 0.08;
    dust.rotation.y = t * 0.02; dust.position.y = still ? 0 : (t * 0.05) % 1;
    gold.emissive.setRGB(flash * 0.5, flash * 0.33, 0);
    alarm.intensity = red * 60;
    renderer.render(scene, camera);
    if (!still) requestAnimationFrame(frame);
  }
  frame();
  addEventListener('resize', () => still && frame());
  return {
    pulse(kind = 'line') {
      if (kind === 'flag') red = 1; else { flash = 1; spin += kind === 'done' ? Math.PI * 2 : 0.35; }
      if (still) frame();
    },
  };
}
