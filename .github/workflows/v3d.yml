import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { openStage } from './browser.mjs';
import { createInterface } from 'node:readline/promises';
import { askJSON, askText } from './gemini.mjs';

const FPS = 24, RATE = 48000;
const style = JSON.parse(await readFile('style.json'));
await mkdir('out', { recursive: true });
const ffmpeg = args => execFileSync('ffmpeg', ['-y', '-nostdin', '-loglevel', 'error', ...args], { timeout: 600000, maxBuffer: 1 << 28 });
const load = file => { const b = ffmpeg(['-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-']);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

let subject = process.env.SUBJECT;
if (!subject) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  subject = await rl.question('What is the story? ');
  rl.close();
}
const voices = {
  narrator: { voice: 'en-US-ChristopherNeural' }, hero: { voice: 'en-US-AndrewNeural' },
  bully: { voice: 'en-US-EricNeural', pitch: '+15Hz' }, girl: { voice: 'en-US-AnaNeural' },
  monster: { voice: 'en-US-SteffanNeural', pitch: '-35Hz', rate: '-15%' }, system: { voice: 'en-US-AriaNeural' },
};

// 1. Gemini writes the story
console.log('Gemini is writing the story');
const { camera: _, ...guide } = style;
const seconds = style.pacing.total_seconds;
const script = await askJSON(`Write an original vertical Roblox-style short film of about ${seconds} seconds, exactly ${style.pacing.scene_count} scenes.
STORY IDEA: ${subject}
STYLE GUIDE: ${JSON.stringify(guide)}
Copy the hook, beats, tone, sentence style and ending of the style guide, but with a new story about the idea.
The first line is spoken by the narrator and follows this formula exactly: ${style.hook.formula}
About ${Math.round(seconds * style.script_rules.words_per_second)} spoken words in total. Start in daylight, turn dark when the danger comes, and end with a glowing reveal.
Speakers allowed: ${Object.keys(voices).join(', ')}.
Sound effects allowed: swing, hit, boom, roar, power, win. "at" is the moment inside the scene from 0 to 1.
"cast" lists every character seen on screen. A character who speaks uses the speaker name. Narrator and system are not characters.
Give every cast member colors that fit the story, as hex strings. "weapon" is "sword" or "none". "isFighter" is true only for characters who wear armor.
Return JSON: {"title": "", "cast": [{"name": "hero", "look": "", "hairColor": "#1a1d2e", "clothColor": "#2b3a67", "armorColor": "#1f2436", "glowColor": "#00f0ff", "eyeColor": "#00f0ff", "weapon": "sword", "isFighter": true}], "scenes": [{"action": "detailed visuals, acting, faces and camera", "lines": [{"who": "", "text": ""}], "sfx": [{"at": 0.5, "name": "hit"}]}]}`);
const scenes = script.scenes;

const lines = scenes.flatMap((s, scene) => s.lines.map(({ who, text }) => ({ scene, who, text, ...(voices[who] ?? voices.narrator) })));
await writeFile('out/lines.json', JSON.stringify(lines));
execFileSync('python3', ['tts.py'], { stdio: 'inherit', timeout: 600000 });
const spoken = JSON.parse(await readFile('out/lines.json'));

// 2. timeline: scene length follows the voices
let start = 0;
const timeline = scenes.map((s, i) => {
  let at = .1;
  const own = spoken.map((l, n) => ({ ...l, n })).filter(l => l.scene === i).map(l => {
    const audio = load(`out/line${l.n}.mp3`), item = { ...l, audio, at, len: audio.length / RATE };
    at += item.len + .15; return item;
  });
  const frames = Math.ceil(Math.max(1.5, at + .2) * FPS), scene = { ...s, lines: own, start, frames, len: frames / FPS };
  start += scene.len; return scene;
});
const total = start;

// 3. sound: voices + effects + music.mp3
const mix = new Float32Array(Math.ceil(total * RATE));
const add = (data, at, vol) => { const o = Math.floor(at * RATE);
  for (let i = 0; i < data.length && o + i < mix.length; i++) mix[o + i] += data[i] * vol; };
let seed = 7; const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823 - 1;
const synth = (len, fn) => Float32Array.from({ length: len * RATE }, (_, i) => fn(i / RATE, i / RATE / len));
let low = 0;
const sfx = {
  swing: synth(.28, (t, p) => (low += (noise() - low) * (.05 + .5 * p)) * Math.sin(Math.PI * p) * 1.6),
  hit: synth(.3, (t, p) => (Math.sin(6.28 * (140 - 90 * p) * t) + noise() * .6) * (1 - p) ** 3),
  boom: synth(1.2, (t, p) => (Math.sin(6.28 * (70 - 35 * p) * t) + noise() * .35) * (1 - p) ** 2),
  roar: synth(1.1, (t, p) => (Math.sin(6.28 * 65 * t + 4 * Math.sin(6.28 * 23 * t)) + noise() * .5) * Math.sin(Math.PI * p)),
  power: synth(1.4, (t, p) => (Math.sin(6.28 * (120 + 450 * p) * t) + Math.sin(6.28 * (181 + 675 * p) * t)) * .5 * Math.sin(Math.PI * p)),
  win: synth(1.5, (t, p) => [523, 659, 784].reduce((v, f, i) => v + (t > i * .15 ? Math.sin(6.28 * f * t) : 0), 0) / 3 * (1 - p)),
};
for (const s of timeline) {
  for (const l of s.lines) add(l.audio, s.start + l.at, l.who === 'monster' ? 1.2 : 1);
  for (const e of s.sfx ?? []) if (sfx[e.name]) add(sfx[e.name], s.start + e.at * s.len, .4);
}
if (existsSync('music.mp3')) {
  const music = load('music.mp3');
  for (let at = 0; at < total; at += music.length / RATE) add(music, at, .15);
} else console.log('::warning::no music.mp3 found, video has no music');
for (let i = 0; i < mix.length; i++) mix[i] = Math.tanh(mix[i]);
await writeFile('out/mix.f32', Buffer.from(mix.buffer));

// 4. Gemini writes the characters, then the scenes
const plan = timeline.map((s, i) => ({ scene: i + 1, start: +s.start.toFixed(2), end: +(s.start + s.len).toFixed(2),
  action: s.action, lines: s.lines.map(l => ({ who: l.who, from: +(s.start + l.at).toFixed(2), to: +(s.start + l.at + l.len).toFixed(2), text: l.text })),
  sfx: (s.sfx ?? []).map(e => ({ name: e.name, time: +(s.start + e.at * s.len).toFixed(2) })) }));
const { version } = JSON.parse(await readFile('node_modules/three/package.json'));
const names = script.cast.map(c => c.name);

const { browser, page } = await openStage(style);
const pageErrors = [];
page.on?.('console', m => m.type() === 'error' && pageErrors.push(m.text()));

async function writeCode(label, prompt, wrap, times) {
  console.log(`Gemini is writing the ${label}`);
  let code = await askText(prompt);
  for (let attempt = 1; attempt <= 4; attempt++) {
    pageErrors.length = 0;
    let error;
    try {
      await page.evaluate((code, times) => { window.loadFilm(code); for (const t of times) window.frame(t, ''); }, wrap(code), times);
      error = pageErrors[0];
    } catch (e) { error = e.message; }
    if (!error) return code;
    console.log(`${label} crashed (try ${attempt}): ${error}`);
    if (attempt === 4) break;
    code = await askText(`${prompt}

Your previous code failed with: ${error}
Previous code:
${code}
Reply with the complete fixed JavaScript only.`);
  }
  throw new Error(`Gemini could not write working ${label}, run again`);
}

const RULES = `- No Math.random or Date. The same input must always give the same picture.
- No import, no fetch, no external files. Canvas textures are fine.`;

// fixed characters: taken from characters.html, the same in every story
const html = await readFile('characters.html', 'utf8');
const first = html.indexOf('function makeCharacter(name)'), last = html.indexOf('// 2. THREE.JS SCENE');
if (first < 0 || last < first) throw new Error('makeCharacter not found in characters.html');
const builder = html.slice(first, last).replace('const map = new THREE.CanvasTexture(cCanvas);',
  'const map = new THREE.CanvasTexture(cCanvas);\n        map.colorSpace = THREE.SRGBColorSpace;');
const characterCode = `const script = ${JSON.stringify({ cast: script.cast })};
${builder}`;

// fixed beveled boxes and modular buildings
const KIT = `
const geos = new Map(), mats = new Map();
function bevelBox(w, h, d, color, glow = 0) {
  const b = Math.min(.12, w / 4, h / 4, d / 4), k = [w, h, d].join(), m = color + ':' + glow;
  if (!geos.has(k)) {
    const x = w / 2 - b, y = h / 2 - b;
    const s = new THREE.Shape([[-x, -y], [x, -y], [x, y], [-x, y]].map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: 2 });
    g.center();
    geos.set(k, g);
  }
  if (!mats.has(m)) mats.set(m, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: .7 }));
  const mesh = new THREE.Mesh(geos.get(k), mats.get(m));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function makeBuilding({ floors = 3, bays = 3, wall = '#8a8f9e', trim = '#d8d2c4', roof = '#D93829', windowColor = '#F5C43D' } = {}) {
  const g = new THREE.Group(), W = bays * 3;
  const put = (w, h, d, c, x, y, z, glow) => {
    const m = bevelBox(w, h, d, c, glow);
    m.position.set(x, y, z);
    g.add(m);
  };
  for (let f = 0; f < floors; f++) {
    const y = f * 3;
    put(W, 3, 3, wall, 0, y + 1.5, 0);
    put(W + .5, .3, 3.5, trim, 0, y + 3, 0);
    for (let i = 0; i <= bays; i++) put(.4, 3, .4, trim, i * 3 - W / 2, y + 1.5, 1.5);
    for (let i = 0; i < bays; i++) {
      const x = i * 3 - W / 2 + 1.5;
      put(1.5, 1.6, .2, trim, x, y + 1.6, 1.55);
      put(1.15, 1.25, .2, windowColor, x, y + 1.6, 1.63, .2);
    }
  }
  put(W + 1, .6, 4, roof, 0, floors * 3 + .45, 0);
  return g;
}
`;

const makeLibrary = code => `${KIT}
const makeCharacter = (() => {
${code}
return makeCharacter;
})();
`;

const scenePrompt = `You are a top Three.js animator. Write ALL the scenes of this 3D short film as one animation.
TITLE: ${script.title}
CAST: ${JSON.stringify(script.cast)}
TIMELINE in seconds: ${JSON.stringify(plan)}

Your code is the body of function(THREE, scene, camera, renderer). Three.js ${version}, already imported.
It builds everything once, then ends with: return function update(t) {...}  where t is the time in seconds of the whole film.

CHARACTERS ARE ALREADY MADE. Do not model characters and do not redefine makeCharacter.
const c = makeCharacter(name); names: ${names.join(', ')}. Then scene.add(c.group).
Move and turn c.group. Every frame call c.setPose(action, p), c.setFace(emotion) and c.setMouth(open).
Actions: idle, walk, run, attack, power, hurt, fall. Emotions: neutral, happy, sad, angry, shocked. open and p: 0 to 1.
Characters are 5 units tall, feet at y=0, head centre at y=4.4, facing +z.

CAMERA:
- Vertical 9:16, fov 45. One planned shot per scene: hard cut between scenes, only a slow eased push inside a scene. No orbiting, no spinning.
- Stand in front of the speaker's face, at most 30 degrees to the side. Never film from behind.
- Close-up: distance 6, look at y=4. Medium: distance 10, look at y=3. Wide: distance 18, look at y=3.
- The visible width is about 0.47 x distance: move back until every important character fits.
- Nothing may block the face. Keep faces above the bottom third, where the captions are.

ATTACKS (at the sfx times):
- Time each attack so p = 0.5 falls on the sfx time. The slash trail follows the object named 'swordTip'.
- A glowing slash trail with thin torn strands, a white hit flash, a light burst and an expanding ring of light on the ground. Characters react.
- No ground cracks, no debris, no camera shake.

WORLD (normal 3D, not anime):
- Follow the mood of each scene: bright blue sky for calm scenes, dark sky with fog and colored rim lights for danger, strong emissive glow for powers. Faces must stay well lit. Colors: ${JSON.stringify(style.visual.palette)}. No trees, no grass.
- BUILDINGS ARE ALREADY MADE. Do not model or redefine them. scene.add(makeBuilding({floors, bays, wall, trim, roof, windowColor})); each floor and bay is 3 units, base at y=0, front faces +z. Vary the sizes and colors and keep them behind the characters.
- Use bevelBox(w, h, d, color, glow) for every other box (stairs, props, platforms, pillars), never THREE.BoxGeometry.
- Add paths, distant low-poly shapes and instanced pebbles.
- Domain-warped noise for the moving clouds and the attack energy.

TECHNICAL:
${RULES}
- No state carried between frames. Do not draw subtitles.
- The renderer has no GPU: keep it under 1500 meshes and shadow maps at 1024.
Reply with JavaScript only.`;

const fullFilm = sceneCode => makeLibrary(characterCode) + sceneCode;
const sceneCode = await writeCode('scenes', scenePrompt, fullFilm,
  plan.flatMap(s => [s.start, (s.start + s.end) / 2, s.end - .05]));

const code = fullFilm(sceneCode);
await writeFile('out/film.js', code);
await page.evaluate(code => window.loadFilm(code), code);

// 5. render the video
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'out/mix.f32', '-vf', 'scale=1080:1920',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'out/video.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
const closed = once(ff, 'close');
const size = style.caption.words_per_chunk;
for (const [i, s] of timeline.entries()) {
  for (let f = 0; f < s.frames; f++) {
    const t = f / FPS, line = s.lines.find(l => t >= l.at && t < l.at + l.len + .1);
    let caption = '';
    if (line) {
      const words = line.words.length ? line.words : line.text.split(' ').map((w, n, a) => ({ w, t: n / a.length * line.len }));
      const now = Math.max(0, words.filter(w => w.t <= t - line.at).length - 1), first = Math.floor(now / size) * size;
      caption = words.slice(first, first + size).map(w => w.w).join(' ');
    }
    await page.evaluate((t, c) => window.frame(t, c), s.start + t, caption);
    if (!ff.stdin.write(await page.screenshot({ type: 'jpeg', quality: 90 }))) await once(ff.stdin, 'drain');
    if (f % 50 === 0) console.log(`scene ${i + 1}/${timeline.length}: frame ${f}/${s.frames}`);
  }
}
ff.stdin.end();
const [exit] = await closed;
if (exit) throw new Error('ffmpeg failed');
await Promise.race([browser.close(), new Promise(r => setTimeout(r, 10000))]);
console.log(`out/video.mp4 ready (${total.toFixed(0)}s)`);
process.exit(0);
