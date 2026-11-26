// The 3D layer: a gold chain and ruby pendant on dark velvet under a glass counter.
// Physically based materials, real shadows, studio environment. Motion is slow and stops under reduced motion.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Velvet: a noisy canvas texture so the cloth catches light unevenly.
function velvetTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), img = x.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 24 + Math.random() * 16;
    img.data[i] = v * 1.3; img.data[i + 1] = v * 0.6; img.data[i + 2] = v * 0.8; img.data[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 3); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function mountScene(canvas, { mini = false, x = 0 } = {}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mini, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mini ? 1.25 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !mini;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  const camera = new THREE.PerspectiveCamera(mini ? 38 : 32, 1, 0.1, 100);
  camera.position.set(0, 1.1, mini ? 8.5 : 9.5);
  camera.lookAt(0, -0.4, 0);

  // Warm key with soft shadows, cool rim for the glass, a red light for flags.
  const key = new THREE.DirectionalLight(0xfff1d6, 2.2);
  key.position.set(3.5, 6, 4.5);
  key.castShadow = !mini;
  if (key.castShadow) {
    key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; key.shadow.bias = -0.0004;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
  }
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fd8ff, 1.1); rim.position.set(-5, 3, -3); scene.add(rim);
  const warn = new THREE.PointLight(0xff3040, 0, 12); warn.position.set(-2.5, 1.5, 3); scene.add(warn);

  // Velvet tray the piece lies on, and the glass counter above it.
  const tray = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.22, 3.0),
    new THREE.MeshStandardMaterial({ map: velvetTexture(), roughness: 0.92, metalness: 0 }));
  tray.position.set(x, -1.95, 0.2); tray.receiveShadow = !mini; scene.add(tray);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.1, 2.7),
    mini ? new THREE.MeshStandardMaterial({ color: 0xcfeeff, transparent: true, opacity: 0.12, roughness: 0.05 })
         : new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, thickness: 0.3, roughness: 0.03, ior: 1.5, transparent: true, opacity: 0.6, clearcoat: 1 }));
  glass.position.set(x, -1.62, 0.2); scene.add(glass);

  // Gold: warm, polished, with a clearcoat so it reads as metal.
  const gold = mini
    ? new THREE.MeshStandardMaterial({ color: 0xf2b84b, metalness: 1, roughness: 0.22 })
    : new THREE.MeshPhysicalMaterial({ color: 0xf5c15c, metalness: 1, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 1.3 });

  const rig = new THREE.Group(); rig.position.x = x; rig.scale.setScalar(mini ? 1 : 0.6); scene.add(rig);
  // Chain: a continuous tube on a hanging curve, with small links along it.
  const pts = [];
  for (let i = 0; i <= 60; i++) { const a = -2.6 + (5.2 * i) / 60; pts.push(new THREE.Vector3(Math.sin(a) * 2.0, -Math.cos(a) * 1.25 + 0.35, Math.cos(a * 0.5) * 0.2)); }
  const curve = new THREE.CatmullRomCurve3(pts);
  const chain = new THREE.Mesh(new THREE.TubeGeometry(curve, mini ? 160 : 320, 0.035, mini ? 8 : 14, false), gold);
  chain.castShadow = !mini; rig.add(chain);
  const N = mini ? 40 : 90;
  const links = new THREE.InstancedMesh(new THREE.TorusGeometry(0.085, 0.02, mini ? 8 : 12, mini ? 14 : 24), gold, N);
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), p = curve.getPointAt(t), tan = curve.getTangentAt(t).normalize();
    const n = new THREE.Vector3().crossVectors(tan, up).normalize(), b = new THREE.Vector3().crossVectors(tan, n);
    m.makeBasis(tan, i % 2 ? n : b, i % 2 ? b : n).scale(new THREE.Vector3(1.4, 1, 1)).setPosition(p);
    links.setMatrixAt(i, m);
  }
  rig.add(links);

  // Pendant: a lathe-turned drop with a bezel-set ruby.
  const prof = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24; prof.push(new THREE.Vector2(Math.sin(Math.PI * t) * 0.42 * (1 - t * 0.5) + 0.02, -t)); }
  const pendant = new THREE.Mesh(new THREE.LatheGeometry(prof, mini ? 24 : 64), gold);
  const low = curve.getPointAt(0.5);
  pendant.position.set(low.x, low.y - 0.2, low.z + 0.1); pendant.scale.set(1, 1, 0.4);
  pendant.castShadow = !mini; rig.add(pendant);
  const ruby = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0),
    new THREE.MeshPhysicalMaterial({ color: 0xc1132f, metalness: 0, roughness: 0.03, ior: 1.77, transmission: mini ? 0 : 0.55, thickness: 0.4, clearcoat: 1, emissive: 0x2a0008, emissiveIntensity: 0.5 }));
  ruby.position.set(0, -0.5, 0.18); ruby.scale.set(1, 1.25, 0.7); pendant.add(ruby);

  // Gold dust catching the light.
  const dustN = mini ? 120 : 420, pos = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN * 3; i++) pos[i] = (Math.random() - 0.5) * (i % 3 === 1 ? 6 : 9);
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffd98a, size: 0.03, transparent: true, opacity: 0.55, depthWrite: false }));
  scene.add(dust);

  let mx = 0, my = 0, spin = 0, flash = 0, red = 0;
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });
  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && canvas.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  }
  const t0 = performance.now();
  function frame() {
    size();
    const t = (performance.now() - t0) / 1000;
    spin *= 0.94; flash *= 0.92; red *= 0.96;
    rig.rotation.y = (still ? 0.35 : Math.sin(t * 0.25) * 0.35) + spin + mx * 0.5;
    rig.rotation.x = my * 0.15;
    rig.position.y = still ? 0 : Math.sin(t * 0.7) * 0.05;
    pendant.rotation.z = still ? 0 : Math.sin(t * 1.2) * 0.06;
    dust.rotation.y = t * 0.015;
    gold.emissive?.setRGB(flash * 0.4, flash * 0.28, 0);
    warn.intensity = red * 40;
    renderer.render(scene, camera);
    if (!still) requestAnimationFrame(frame);
  }
  frame();
  addEventListener('resize', () => still && frame());
  return {
    pulse(kind = 'line') {
      if (kind === 'flag') red = 1; else { flash = 1; spin += kind === 'done' ? Math.PI * 2 : 0.3; }
      if (still) frame();
    },
  };
}
