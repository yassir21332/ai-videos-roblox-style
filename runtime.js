// Only a stage: Gemini's code builds everything on it.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const W = 720, H = 1280;
let renderer, composer, update;

window.loadFilm = code => {
  renderer?.dispose(); renderer?.domElement.remove();
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, W / H, .1, 500);
  update = new Function('THREE', 'scene', 'camera', 'renderer', code)(THREE, scene, camera, renderer);
  if (typeof update !== 'function') throw new Error('the code must end with: return function update(t) {...}');
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), .7, .5, .75));
  composer.addPass(new OutputPass());
};
window.frame = (t, caption) => { update(t); document.getElementById('cap').textContent = caption; composer.render(); };
window.ready = true;
