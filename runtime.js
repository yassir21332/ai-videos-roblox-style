import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const W = 720, H = 1280;
const AO = true; // set false to render much faster
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
document.body.prepend(renderer.domElement);
let composer, update, seed, current, envMap;

// ---------- noise textures ----------
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y, per = 1e9) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const h = (a, b) => hash(((a % per) + per) % per, ((b % per) + per) % per);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(h(xi, yi), h(xi + 1, yi), u),
    THREE.MathUtils.lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
};
const fbm = (x, y, per) => noise(x, y, per) * .6 + noise(x * 2, y * 2, per && per * 2) * .3 + noise(x * 4, y * 4, per && per * 4) * .1;
function texture(fn) {
  const n = 256, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([...fn(x / n * 8, y / n * 8), 255], (y * n + x) * 4);
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const grain = texture((x, y) => { const c = 90 + fbm(x, y, 8) * 165; return [c, c, c]; });
const bumps = texture((x, y) => {
  const e = .1, dx = fbm(x + e, y, 8) - fbm(x - e, y, 8), dy = fbm(x, y + e, 8) - fbm(x, y - e, 8);
  const v = new THREE.Vector3(-dx * 3, -dy * 3, 1).normalize();
  return [v.x * 127 + 128, v.y * 127 + 128, v.z * 127 + 128];
});

// flame-shaped spike for the aura
const spike = (() => {
  const w = 64, h = 256, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / (h - 1), half = Math.sin(Math.PI * Math.min(1, v * .75 + .12)) * (1 - v * v);
    const e = Math.max(0, 1 - Math.abs(x / (w - 1) * 2 - 1) / Math.max(.001, half));
    d.set([255, 255, 255, 255 * Math.min(1, e * 1.4) * Math.min(1, v * 5)], (y * w + x) * 4);
  }
  const t = new THREE.DataTexture(d, w, h);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();

// ---------- PBR materials ----------
const pbr = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .45, metalness: .05, ...extra });
const stone = color => pbr(color, { roughness: .9, map: grain, normalMap: bumps });
const glow = (color, k = 2.5) => pbr(color, { emissive: color, emissiveIntensity: k });

// triplanar mapping + triplanar normal mapping + slope blending
function terrainMaterial(flat, steep) {
  const m = new THREE.MeshStandardMaterial({ roughness: .92 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tGrain: { value: grain }, tBump: { value: bumps },
      cFlat: { value: new THREE.Color(flat) }, cSteep: { value: new THREE.Color(steep) } });
    s.vertexShader = 'varying vec3 vW; varying vec3 vN;\n' + s.vertexShader.replace('#include <fog_vertex>',
      '#include <fog_vertex>\nvW = (modelMatrix * vec4(transformed,1.)).xyz; vN = normalize(mat3(modelMatrix) * objectNormal);');
    s.fragmentShader = `varying vec3 vW; varying vec3 vN;
uniform sampler2D tGrain, tBump; uniform vec3 cFlat, cSteep;
vec3 tw(){ vec3 b = pow(abs(normalize(vN)), vec3(4.)); return b / (b.x + b.y + b.z); }
float tri(float k){ vec3 b = tw(); return texture2D(tGrain, vW.zy*k).r*b.x + texture2D(tGrain, vW.xz*k).r*b.y + texture2D(tGrain, vW.xy*k).r*b.z; }
` + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
float slope = smoothstep(.78, .95, normalize(vN).y + (tri(.05) - .6) * .25);
diffuseColor.rgb = mix(cSteep, cFlat, slope) * (.35 + tri(.22)) * (.6 + .6 * tri(.04));`)
      .replace('#include <normal_fragment_maps>', `
vec3 b = tw(), n = normalize(vN);
vec2 x = texture2D(tBump, vW.zy*.25).xy*2.-1., y = texture2D(tBump, vW.xz*.25).xy*2.-1., z = texture2D(tBump, vW.xy*.25).xy*2.-1.;
n = normalize(n + vec3(0., x.y, x.x)*b.x + vec3(y.x, 0., y.y)*b.y + vec3(z.x, z.y, 0.)*b.z);
normal = normalize(mat3(viewMatrix) * n);`);
  };
  return m;
}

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

const mesh = (parent, geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true; parent.add(m); return m;
};
const box = (p, w, h, d, mat, x, y, z) => mesh(p, new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * .12), mat, x, y, z);

function makeR(scene, camera) {
  const R = { scene, camera };
  R.rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  R.block = (w, h, d, color, x = 0, y = 0, z = 0) => box(scene, w, h, d, pbr(color), x, y, z);
  R.neon = (color, x, y, z, size = .5) => mesh(scene, new THREE.IcosahedronGeometry(size / 2, 1), glow(color), x, y, z);

  R.character = ({ shirt = '#0D69AC', pants = '#2b2f3a', skin = '#F5CD30', hair = '#14141c', x = 0, z = 0 } = {}) => {
    const group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group);
    const top = pbr(shirt), leg = pbr(pants), sk = pbr(skin), hr = pbr(hair, { roughness: .6 });
    const dark = pbr('#0c0c10'), white = pbr('#ffffff'), trim = pbr('#c9a24a', { metalness: .8, roughness: .3 });
    const bone = (parent, bx, by) => { const b = new THREE.Bone(); b.position.set(bx, by, 0); parent.add(b); return b; };
    const torso = bone(group, 0, 2);
    box(torso, 2, 1.45, 1, top, 0, 1.28); box(torso, 1.9, .5, .95, top, 0, .3);
    box(torso, 2.04, .18, 1.04, dark, 0, .55); box(torso, .28, .22, .1, trim, 0, .55, .53);
    box(torso, .08, 1.3, .05, dark, 0, 1.3, .51);
    for (const s of [-1, 1]) box(torso, .65, .2, .12, dark, s * .35, 1.9, .5).rotation.z = s * .45;

    const head = bone(torso, 0, 2);
    mesh(head, new THREE.CylinderGeometry(.66, .66, 1, 32), sk, 0, .62);
    for (const y of [.12, 1.12]) mesh(head, new THREE.CylinderGeometry(.54, .54, .14, 32), sk, 0, y);
    for (const s of [-1, 1]) {
      const eye = mesh(head, new THREE.SphereGeometry(.1, 16, 12), dark, s * .24, .7, .64); eye.scale.set(1, 1.5, .5);
      mesh(head, new THREE.SphereGeometry(.03, 8, 8), white, s * .24 + .03, .76, .7);
      box(head, .28, .06, .06, dark, s * .25, .93, .65).rotation.z = s * .18;
    }
    mesh(head, new THREE.TorusGeometry(.18, .03, 8, 20, Math.PI), dark, 0, .46, .65).rotation.z = Math.PI;
    box(head, 1.4, .38, 1.4, hr, 0, 1.25); box(head, 1.4, .8, .35, hr, 0, .85, -.56);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2, spike = mesh(head, new THREE.ConeGeometry(.24, .7, 4), hr, Math.sin(a) * .45, 1.5, Math.cos(a) * .4);
      spike.rotation.set(Math.cos(a) * .7, 0, -Math.sin(a) * .7);
    }
    for (let i = -2; i <= 2; i++) mesh(head, new THREE.ConeGeometry(.15, .42, 4), hr, i * .24, 1.07, .65).rotation.set(Math.PI, 0, i * .15);

    const arm = s => { const b = bone(torso, s * 1.5, 1.9);
      box(b, .95, 1.1, .95, top, 0, -.4); box(b, .9, .55, .9, sk, 0, -1.24); box(b, 1, .2, 1, dark, 0, -.95);
      box(b, .92, .34, .92, dark, 0, -1.7); return b; };
    const foot = s => { const b = bone(group, s * .5, 2);
      box(b, .95, 1.05, .95, leg, 0, -.52); box(b, .92, .6, .92, leg, 0, -1.32);
      box(b, 1.02, .4, 1.2, dark, 0, -1.8, .1); return b; };
    return { group, bones: { torso, head, armL: arm(-1), armR: arm(1), legL: foot(-1), legR: foot(1) } };
  };

  R.sword = (c, color = '#00ccff') => {
    const g = new THREE.Group(); g.position.set(0, -1.7, .4); g.rotation.x = Math.PI / 2.3; c.bones.armR.add(g);
    box(g, .18, .7, .18, pbr('#20202a'), 0, 0); box(g, .9, .18, .28, pbr('#c9a24a', { metalness: .8 }), 0, .42);
    box(g, .28, 2.6, .08, glow(color, 2), 0, 1.8);
    mesh(g, new THREE.ConeGeometry(.2, .45, 4), glow(color, 2), 0, 3.3);
    return g;
  };

  R.monster = ({ color = '#241016', eyes = '#ff1133', x = 0, z = -6, scale = 1 } = {}) => {
    const group = new THREE.Group(); group.position.set(x, 0, z); group.scale.setScalar(scale); scene.add(group);
    const skin = stone(color), bone = stone('#b9ab90'), eye = glow(eyes, 4);
    const part = (p, bx, by, bz = 0) => { const b = new THREE.Group(); b.position.set(bx, by, bz); p.add(b); return b; };
    for (const s of [-1, 1]) { box(group, 1.4, 2.8, 1.5, skin, s * 1.1, 1.4); box(group, 1.7, .6, 2.1, skin, s * 1.1, .3, .3); }
    const torso = part(group, 0, 2.7);
    box(torso, 3, 1.4, 2, skin, 0, .7); box(torso, 4.6, 2.6, 2.6, skin, 0, 2.6);
    mesh(torso, new THREE.IcosahedronGeometry(.55, 0), eye, 0, 2.6, 1.35);
    for (let i = 0; i < 5; i++) mesh(torso, new THREE.ConeGeometry(.35, 1.5, 6), bone, (i - 2) * .9, 4.3, -.8).rotation.x = -.6;
    const head = part(torso, 0, 4.3, .5);
    box(head, 2.2, 1.8, 2, skin, 0, .4);
    for (const s of [-1, 1]) {
      box(head, .55, .2, .15, eye, s * .5, .65, 1.02).rotation.z = s * .35;
      mesh(head, new THREE.ConeGeometry(.35, 2, 8), bone, s * 1.3, 1.5).rotation.z = -s * .7;
    }
    box(head, 1.4, .4, .1, pbr('#050002'), 0, -.1, 1.02);
    for (let i = 0; i < 6; i++) mesh(head, new THREE.ConeGeometry(.09, .3, 4), bone, -.55 + i * .22, i % 2 ? .02 : -.2, 1.1).rotation.x = i % 2 ? Math.PI : 0;
    const arm = s => { const b = part(torso, s * 2.9, 3.4);
      box(b, 1.3, 2.4, 1.3, skin, s * .2, -.9); box(b, 1.6, 2, 1.6, skin, s * .3, -2.9);
      for (let i = -1; i <= 1; i++) mesh(b, new THREE.ConeGeometry(.18, .9, 6), bone, s * .3 + i * .5, -4.3, .4).rotation.x = Math.PI;
      return b; };
    const l = new THREE.PointLight(eyes, 25); l.position.set(0, 6, 3); group.add(l);
    return { group, bones: { torso, head, armL: arm(-1), armR: arm(1) } };
  };

  R.aura = (c, color = '#ff1a2e') => {
    const add = (o, x = 0, y = 0, z = 0) => { o.userData.fx = true; o.position.set(x, y, z); c.group.add(o); return o; };
    const blend = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const flames = Array.from({ length: 110 }, (_, i) => {
      const m = new THREE.SpriteMaterial({ map: spike, color, ...blend, blending: i % 3 ? THREE.NormalBlending : THREE.AdditiveBlending });
      const side = R.rand() * 2 - 1;
      return { s: add(new THREE.Sprite(m)), side, z: i % 6 ? -.9 - R.rand() : .7,
        phase: R.rand(), speed: .9 + R.rand(), front: i % 6 === 0 };
    });
    const white = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.8, 1.8), opacity: .75, ...blend });
    const rings = Array.from({ length: 6 }, (_, i) => add(new THREE.Mesh(
      new THREE.TorusGeometry(1.9 + R.rand() * .9, .018 + R.rand() * .02, 4, 64, Math.PI * (1 + R.rand() * .7)), white()), 0, .5 + i * .7));
    const sparks = Array.from({ length: 30 }, () => ({ m: add(new THREE.Mesh(new THREE.BoxGeometry(.035, .5, .035), white())),
      a: R.rand() * 6.28, r: 1.3 + R.rand() * 1.8, y: R.rand() * 6, s: 2 + R.rand() * 3 }));
    const light = add(new THREE.PointLight(color, 40), 0, 3, 1.5);
    const step = t => {
      for (const f of flames) {
        const k = (f.phase + t * f.speed) % 1, edge = Math.abs(f.side);
        f.s.position.set(f.side * (2.9 - k * .5), (f.front ? .2 : 1.2) + k * (f.front ? 2 : 6.5 - edge * 2), f.z);
        f.s.scale.set((f.front ? .5 : 1.3) * (1 - k * .5), (f.front ? 1.4 : 4.2) * (1 - k * .35), 1);
        f.s.material.rotation = -f.side * .55;
        f.s.material.opacity = Math.min(1, Math.sin(k * Math.PI) * 1.4) * (f.front ? .4 : .9);
      }
      rings.forEach((r, i) => {
        r.rotation.set(Math.PI / 2 + Math.sin(t * 2 + i) * .35, Math.cos(t * 3 + i * 2) * .3, t * (5 + i) * (i % 2 ? 1 : -1));
      });
      for (const p of sparks) {
        const y = (p.y + t * p.s) % 6.5;
        p.m.position.set(Math.cos(p.a) * p.r, y, Math.sin(p.a) * p.r * .6);
        p.m.rotation.z = -Math.cos(p.a) * .5; p.m.scale.setScalar(Math.max(.05, 1 - y / 6.5));
      }
      light.intensity = 40 + 14 * Math.sin(t * 17);
    };
    step(0); return { step, light };
  };

  R.say = (c, text) => {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 160;
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.beginPath(); g.roundRect(8, 8, 496, 144, 40); g.fill();
    g.fillStyle = '#111'; g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 80, 460);
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, toneMapped: false }));
    s.scale.set(3.2, 1, 1); s.position.y = 6.8; s.userData.fx = true; c.group.add(s); return s;
  };

  R.walk = (c, t, speed = 6) => {
    const a = Math.sin(t * speed) * .7;
    c.bones.armL.rotation.x = c.bones.legR.rotation.x = a;
    c.bones.armR.rotation.x = c.bones.legL.rotation.x = -a;
  };
  R.editMesh = (m, fn) => {
    const g = m.geometry, a = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); fn(v, i); a.setXYZ(i, v.x, v.y, v.z); }
    a.needsUpdate = true; g.computeVertexNormals(); return m;
  };
  R.terrain = (size = 40, height = 1, low = '#2f4a2c', high = '#5b5560') => {
    const g = new THREE.PlaneGeometry(size, size, 60, 60); g.rotateX(-Math.PI / 2);
    const m = mesh(scene, g, terrainMaterial(low, high), 0, .02);
    return R.editMesh(m, v => {
      const far = Math.min(1, Math.max(0, Math.max(-v.z - 6, Math.abs(v.x) - 8) / 8));
      v.y = fbm(v.x * .2 + 20, v.z * .2 + 20) * height * 2 * far;
    });
  };
  R.cloth = (w = 3, h = 2, color = '#E2231A', x = 0, y = 5, z = 0, wind = 1) => {
    const n = 12, g = new THREE.PlaneGeometry(w, h, n, n), a = g.attributes.position;
    const cloth = mesh(scene, g, pbr(color, { side: THREE.DoubleSide, roughness: .8, normalMap: bumps }), x, y, z);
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
    return { mesh: cloth, step };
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
  R.pointLight = (color, i = 30, x = 0, y = 5, z = 3) => {
    const l = new THREE.PointLight(color, i); l.position.set(x, y, z); scene.add(l); return l;
  };
  R.lookAt = (o, target) => o.lookAt(target.position || target);
  R.ease = (p, style = 'Sine') => (EASE[style] || EASE.Linear)(Math.min(1, Math.max(0, p)));
  R.tween = (a, b, p, style) => a + (b - a) * R.ease(p, style);
  return R;
}

// ---------- world: sky, sun, terrain, trees, rocks, ruins ----------
function world(scene, v) {
  const sunDir = new THREE.Vector3(-.13, .17, -1).normalize();
  const sky = new Sky(); sky.scale.setScalar(1000);
  sky.material.fragmentShader = sky.material.fragmentShader.replace('#include <tonemapping_fragment>',
    'gl_FragColor.rgb = min(gl_FragColor.rgb * .22, vec3(1.2));\n#include <tonemapping_fragment>');
  const u = sky.material.uniforms;
  u.turbidity.value = 6; u.rayleigh.value = 2.8; u.mieCoefficient.value = .003; u.mieDirectionalG.value = .8;
  u.sunPosition.value.copy(sunDir);
  if (!envMap) {
    const s = new THREE.Scene(); s.add(sky);
    envMap = new THREE.PMREMGenerator(renderer).fromScene(s).texture;
  }
  scene.add(sky);
  scene.environment = envMap; scene.environmentIntensity = .35;
  scene.fog = new THREE.FogExp2(v.fog || '#4a3b55', .012);
  mesh(scene, new THREE.SphereGeometry(6, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.9, .7), fog: false }))
    .position.copy(sunDir).multiplyScalar(190);

  scene.add(new THREE.HemisphereLight('#8fa6ff', '#2a2018', .8));
  const key = new THREE.DirectionalLight('#ffd7a8', 2.4);
  key.position.set(-8, 14, 9); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0005; key.shadow.normalBias = .03;
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 });
  const rim = new THREE.DirectionalLight('#ff8844', 2); rim.position.copy(sunDir).multiplyScalar(30);
  scene.add(key, rim);

  const g = new THREE.PlaneGeometry(220, 220, 150, 150); g.rotateX(-Math.PI / 2);
  const height = (x, z) => {
    const far = THREE.MathUtils.smoothstep(Math.max(-z - 12, Math.abs(x) - 9), 0, 18);
    const valley = THREE.MathUtils.smoothstep(Math.abs(x + 8), 3, 30) * .9 + .1; // gap for the sun
    return far * valley * fbm(x * .07 + 40, z * .07 + 40) ** 2 * 24;
  };
  const a = g.attributes.position;
  for (let i = 0; i < a.count; i++) a.setY(i, height(a.getX(i), a.getZ(i)));
  g.computeVertexNormals();
  mesh(scene, g, terrainMaterial('#34502f', '#564c58')).castShadow = false;

  let s = 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const rockM = stone('#6a6472'), wood = stone('#4a3326'), leaf = pbr('#1f4a38', { roughness: .8, flatShading: true });
  const spot = () => {
    const x = (rnd() < .5 ? -1 : 1) * (5 + rnd() * 16), z = 6 - rnd() * 40;
    return [x, height(x, z), z];
  };
  for (let i = 0; i < 45; i++) {
    const r = mesh(scene, new THREE.DodecahedronGeometry(.2 + rnd() ** 3 * 1.3), rockM, ...spot());
    r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); r.scale.y = .7;
  }
  for (let i = 0; i < 28; i++) {
    const [x, y, z] = spot(), k = .7 + rnd() * .8;
    const t = new THREE.Group(); t.position.set(x, y, z); t.scale.setScalar(k); scene.add(t);
    mesh(t, new THREE.CylinderGeometry(.25, .4, 2, 8), wood, 0, 1);
    for (let j = 0; j < 3; j++) mesh(t, new THREE.ConeGeometry(1.7 - j * .4, 1.8, 8), leaf, 0, 2.4 + j);
  }
  for (const [x, z, h] of [[-5.5, -9, 6], [6, -11, 8], [-7, -18, 4], [7.5, -3, 3]]) {
    box(scene, 1.2, h, 1.2, rockM, x, h / 2, z); box(scene, 1.8, .5, 1.8, rockM, x, .25, z);
    box(scene, 1.7, .4, 1.7, rockM, x, h + .1, z).rotation.z = .12;
  }
  const grass = new THREE.InstancedMesh(new THREE.ConeGeometry(.07, .45, 3), pbr('#4f7a3c', { roughness: .9 }), 1800);
  const o = new THREE.Object3D();
  for (let i = 0; i < grass.count; i++) {
    const x = (rnd() - .5) * 30, z = 12 - rnd() * 34;
    o.position.set(x, height(x, z) + .18, z); o.scale.setScalar(.5 + rnd()); o.rotation.set((rnd() - .5) * .5, rnd() * 3, (rnd() - .5) * .5);
    o.updateMatrix(); grass.setMatrixAt(i, o.matrix);
  }
  grass.receiveShadow = true; scene.add(grass);
}

window.loadScene = (code, style) => {
  seed = 12345;
  const v = style.visual, scene = new THREE.Scene();
  current?.traverse(o => o.geometry?.dispose());
  current = scene;
  const camera = new THREE.PerspectiveCamera(45, W / H, .1, 2000);
  camera.position.set(0, 5, 18); camera.lookAt(0, 3.5, 0);
  world(scene, v);
  update = new Function('R', 'THREE', code)(makeR(scene, camera), THREE);
  if (typeof update !== 'function') throw new Error('scene code must return an update function');
  composer?.passes.forEach(p => p.dispose?.());
  composer?.dispose();
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (AO) {
    // hide see-through effects while ambient occlusion is computed
    const fx = show => { const pass = new Pass(); pass.needsSwap = false;
      pass.render = () => scene.traverse(o => { if (o.userData.fx && !o.isLight) o.visible = show; }); return pass; };
    composer.addPass(fx(false));
    const ao = new GTAOPass(scene, camera, W / 2, H / 2);
    composer.addPass(ao);
    ao.setSize(W / 2, H / 2);
    ao.updateGtaoMaterial({ radius: .6, samples: 8 });
    composer.addPass(fx(true));
  }
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), Math.min(v.bloom_strength ?? .5, .6), .4, 1.3));
  composer.addPass(new OutputPass());
};

window.frame = (t, p, caption) => {
  update(t, p);
  document.getElementById('cap').textContent = caption;
  composer.render();
};
window.ready = true;
