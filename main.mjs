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
About ${Math.round(seconds * style.script_rules.words_per_second)} spoken words in total. Every scene is in bright daytime, even if the style guide says dark.
Speakers allowed: ${Object.keys(voices).join(', ')}.
Sound effects allowed: swing, hit, boom, roar, power, win. "at" is the moment inside the scene from 0 to 1.
Return JSON: {"title": "", "characters": "look of each character", "scenes": [{"action": "detailed visuals, acting, faces and camera", "lines": [{"who": "", "text": ""}], "sfx": [{"at": 0.5, "name": "hit"}]}]}`);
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

// 4. Gemini writes the whole animation, knowing the exact timing of every line
console.log('Gemini is writing the animation');
const plan = timeline.map((s, i) => ({ scene: i + 1, start: +s.start.toFixed(2), end: +(s.start + s.len).toFixed(2),
  action: s.action, lines: s.lines.map(l => ({ who: l.who, from: +(s.start + l.at).toFixed(2), to: +(s.start + l.at + l.len).toFixed(2), text: l.text })),
  sfx: (s.sfx ?? []).map(e => ({ name: e.name, time: +(s.start + e.at * s.len).toFixed(2) })) }));
const { version } = JSON.parse(await readFile('node_modules/three/package.json'));
const brief = `You are a top Three.js animator. Write the complete animation of this Roblox-style 3D short film.
TITLE: ${script.title}
CHARACTERS: ${script.characters}
TIMELINE in seconds: ${JSON.stringify(plan)}

Your code is the body of function(THREE, scene, camera, renderer). Three.js ${version}, already imported.
It builds everything once, then ends with: return function update(t) {...}  where t is the time in seconds of the whole film.
You create the sky, lights, shadows, world, characters, faces, effects and camera yourself, as rich and detailed as you can.

CAMERA:
- Vertical 9:16, fov 45. Characters are 5 units tall, feet at y=0, head centre at y=4.4.
- One planned shot per scene: hard cut between scenes, only a slow eased push inside a scene. No orbiting, no spinning.
- Stand in front of the speaker's face, at most 30 degrees to the side. Never film from behind.
- Close-up: distance 6, look at y=4. Medium: distance 10, look at y=3. Wide: distance 18, look at y=3.
- The visible width is about 0.47 x distance: move back until every important character fits.
- Nothing may block the face. Keep faces above the bottom third, where the captions are.

CHARACTERS:
- Roblox R6 proportions with spiky anime hair, sharp brows, glowing irises, and arms with shoulders, elbows, forearms and curled hands.
- Faces change with emotion (sad, angry, shocked, happy) and mouths move during their lines.
- Action: anticipation crouch, strain tremor, violent peak, recoil hold, heavy recovery.

ATTACKS (at the sfx times):
- A glowing slash trail with thin torn strands, a white hit flash, a light burst and an expanding ring of light on the ground. Characters react.
- No ground cracks, no debris, no camera shake.

WORLD:
- Always bright daytime with a blue sky. Colors: ${JSON.stringify(style.visual.palette)}. No trees, no grass.
- Procedural buildings with tiers, pillars, windows and roofs; paths, stairs, props, distant low-poly shapes, instanced pebbles.
- Canvas textures with color, bump and roughness for stone, wood, cloth and roof tiles.
- Domain-warped noise for the moving clouds and the attack energy.

TECHNICAL:
- update(t) must give the same picture for the same t: no Math.random or Date in update, no state carried between frames.
- No import, no fetch, no external files. Canvas textures are fine. Do not draw subtitles. The renderer has no GPU: keep it under 1500 meshes and shadow maps at 1024.
Reply with JavaScript only.`;

const { browser, page } = await openStage(style);
const pageErrors = [];
page.on?.('console', m => m.type() === 'error' && pageErrors.push(m.text()));
let code = await askText(brief), error;
for (let attempt = 1; attempt <= 4; attempt++) {
  pageErrors.length = 0;
  try {
    await page.evaluate((code, times) => { window.loadFilm(code); for (const t of times) window.frame(t, ''); },
      code, plan.flatMap(s => [s.start, (s.start + s.end) / 2, s.end - .05]));
    error = pageErrors[0];
  } catch (e) { error = e.message; }
  if (!error) break;
  console.log(`animation crashed (try ${attempt}): ${error}`);
  if (attempt === 4) throw new Error('Gemini could not write working code, run again');
  code = await askText(`${brief}

Your previous code failed with: ${error}
Previous code:
${code}
Reply with the complete fixed JavaScript only.`);
}
await writeFile('out/film.js', code);
await page.evaluate(code => window.loadFilm(code), code);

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
