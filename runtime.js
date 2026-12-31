import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const W = 720, H = 1280;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H);
document.body.prepend(renderer.domElement);
let composer, update, seed;

const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
const EASE = {
  Linear: p => p,
  Sine: p => Math.sin(p * Math.PI / 2),
  Quad: p => 1 - (1 - p) ** 2,
  Back: p => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2,
  Bounce: p => { const n = 7.5625, d = 2.75;
    if (p < 1 / d) return n * p * p;
    if (p < 2 / d) return n * (p -= 1.5 / d) * p + .75;
    if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + .9375;
    return n * (p -= 2.625 / d) * p + .984375; },
  Elastic: p => p === 0 || p === 1 ? p : 2 ** (-10 * p) * Math.sin((p * 10 - .75) * 2.0944) + 1
};

function makeR(scene, camera) {
  const R = { scene, camera };
  R.rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  R.block = (w, h, d, color, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m;
  };
  R.neon = (color, x, y, z, size = .5) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2 }));
    m.position.set(x, y, z); scene.add(m); return m;
  };
  R.character = ({ shirt = '#0D69AC', pants = '#4B974B', skin = '#F5CD30', x = 0, z = 0 } = {}) => {
    const group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group);
    const bone = (parent, bx, by, w, h, d, color, offset) => {
      const b = new THREE.Bone(); b.position.set(bx, by, 0); parent.add(b);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
      m.position.y = offset; m.castShadow = true; b.add(m); return b;
    };
    const torso = bone(group, 0, 2, 2, 2, 1, shirt, 1);
    const head = bone(torso, 0, 2, 1.2, 1.2, 1.2, skin, .6);
    for (const ex of [-.25, .25]) {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(.14, .2, .05), lambert('#111111'));
      eye.position.set(ex, .72, .62); head.add(eye);
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(.5, .1, .05), lambert('#111111'));
    mouth.position.set(0, .35, .62); head.add(mouth);
    return { group, bones: { torso, head,
      armL: bone(torso, -1.5, 1.9, 1, 2, 1, skin, -.9), armR: bone(torso, 1.5, 1.9, 1, 2, 1, skin, -.9),
      legL: bone(group, -.5, 2, 1, 2, 1, pants, -1), legR: bone(group, .5, 2, 1, 2, 1, pants, -1) } };
  };
  R.walk = (c, t, speed = 6) => {
    const a = Math.sin(t * speed) * .7;
    c.bones.armL.rotation.x = c.bones.legR.rotation.x = a;
    c.bones.armR.rotation.x = c.bones.legL.rotation.x = -a;
  };
  R.editMesh = (mesh, fn) => {
    const g = mesh.geometry, a = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); fn(v, i); a.setXYZ(i, v.x, v.y, v.z); }
    a.needsUpdate = true; g.computeVertexNormals(); return mesh;
  };
  R.terrain = (size = 40, height = 1, low = '#4B974B', high = '#F5CD30') => {
    const g = new THREE.PlaneGeometry(size, size, 30, 30); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, lambert('#ffffff', { vertexColors: true, flatShading: true }));
    const colors = [], a = new THREE.Color(low), b = new THREE.Color(high), c = new THREE.Color();
    R.editMesh(m, v => {
      const far = Math.min(1, Math.max(0, Math.max(-v.z - 6, Math.abs(v.x) - 8) / 8));
      v.y = R.rand() * height * far;
      c.lerpColors(a, b, height ? v.y / height : 0); colors.push(c.r, c.g, c.b);
    });
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    m.position.y = .01; m.receiveShadow = true; scene.add(m); return m;
  };
  R.cloth = (w = 3, h = 2, color = '#E2231A', x = 0, y = 5, z = 0, wind = 1) => {
    const n = 12, g = new THREE.PlaneGeometry(w, h, n, n), a = g.attributes.position;
    const mesh = new THREE.Mesh(g, lambert(color, { side: THREE.DoubleSide }));
    mesh.position.set(x, y, z); scene.add(mesh);
    const pts = Array.from({ length: a.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(a, i));
    const old = pts.map(p => p.clone()), links = [];
    for (let i = 0; i < a.count; i++) for (const j of [i % (n + 1) < n ? i + 1 : -1, i + n + 1])
      if (j >= 0 && j < a.count) links.push([i, j, pts[i].distanceTo(pts[j])]);
    let time = 0;
    const d = new THREE.Vector3();
    const step = t => {
      while (time < t) {
        time += 1 / 60;
        for (let i = n + 1; i < a.count; i++) {
          d.copy(pts[i]).sub(old[i]).multiplyScalar(.98); old[i].copy(pts[i]); pts[i].add(d);
          pts[i].y -= .003; pts[i].z += wind * .002 * (1 + Math.sin(time * 3 + pts[i].x * 2));
        }
        for (let k = 0; k < 4; k++) for (const [i, j, len] of links) {
          d.copy(pts[j]).sub(pts[i]); d.multiplyScalar(.5 * (1 - len / (d.length() || len)));
          if (i > n) pts[i].add(d);
          if (j > n) pts[j].sub(d);
        }
      }
      pts.forEach((p, i) => a.setXYZ(i, p.x, p.y, p.z)); a.needsUpdate = true; g.computeVertexNormals();
    };
    return { mesh, step };
  };
  R.mirror = (w = 10, d = 10, x = 0, y = .05, z = 0) => {
    const m = new Reflector(new THREE.PlaneGeometry(w, d), { textureWidth: 512, textureHeight: 512, color: 0x99aabb });
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m;
  };
  R.CFrame = (x = 0, y = 0, z = 0) => {
    const pos = new THREE.Vector3(x, y, z), rot = new THREE.Euler();
    return { angles(rx, ry, rz) { rot.set(rx, ry, rz); return this; },
      apply(o) { o.position.copy(pos); o.rotation.copy(rot); return o; } };
  };
  R.point = (x, y, z) => new THREE.Vector3(x, y, z);
  R.pointLight = (color, i = 20, x = 0, y = 5, z = 3) => {
    const l = new THREE.PointLight(color, i); l.position.set(x, y, z); scene.add(l); return l;
  };
  R.lookAt = (o, target) => o.lookAt(target.position || target);
  R.ease = (p, style = 'Sine') => (EASE[style] || EASE.Linear)(Math.min(1, Math.max(0, p)));
  R.tween = (a, b, p, style) => a + (b - a) * R.ease(p, style);
  return R;
}

window.loadScene = (code, style) => {
  seed = 12345;
  const v = style.visual, scene = new THREE.Scene();
  scene.background = new THREE.Color(v.background);
  const camera = new THREE.PerspectiveCamera(45, W / H, .1, 200);
  camera.position.set(0, 5, 18); camera.lookAt(0, 3.5, 0);
  scene.add(new THREE.HemisphereLight('#ffffff', v.ground, 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.5);
  sun.position.set(6, 12, 8); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
  scene.add(sun);
  renderer.shadowMap.enabled = true;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), lambert(v.ground));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  update = new Function('R', 'THREE', code)(makeR(scene, camera), THREE);
  if (typeof update !== 'function') throw new Error('scene code must return an update function');
  composer?.dispose();
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), v.bloom_strength, .4, .9));
  composer.addPass(new OutputPass());
};

window.frame = (t, p, caption) => {
  update(t, p);
  document.getElementById('cap').textContent = caption;
  composer.render();
};
window.ready = true;
