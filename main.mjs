import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { askJSON, speak } from './gemini.mjs';
import { openStage } from './browser.mjs';
import { checkScene } from './check.mjs';

const FPS = 24;
const SECONDS = 52;

const run = args => execFileSync('ffmpeg', ['-y', '-nostdin', '-loglevel', 'error', ...args], { stdio: 'inherit', timeout: 180000 });
const duration = file => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 30000 }));
const count = t => t.trim().split(/\s+/).length;

let subject = process.env.SUBJECT;
if (!subject) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  subject = await rl.question('What is the video about? ');
  rl.close();
}
const style = JSON.parse(await readFile('style.json'));
const rules = await readFile('CODING_RULES.md', 'utf8');
await mkdir('out', { recursive: true });

console.log('writing script');
const prompt = `You make vertical Roblox-style shorts.
SUBJECT: ${subject}
STYLE (follow the hook formula, structure and tone exactly, with a new story): ${JSON.stringify(style)}
Facts must be true. Scene 1 is the hook.
The video lasts ${SECONDS} seconds: exactly 8 scenes (the last 2 are the final battle), about 115 words of narration in total (this overrides STYLE). Tell the complete story in order: weakness, mockery, hidden power, leveling up, transformation, final battle, victory. Keep the hero's colors identical in every scene. Move the camera in every scene.
${rules}
Return JSON: {"title": "", "description": "", "scenes": [{"narration": "", "code": ""}]}`;

let plan, allWords;
for (let tries = 0; tries < 3; tries++) {
  plan = await askJSON(prompt);
  allWords = plan.scenes.reduce((n, s) => n + count(s.narration), 0);
  console.log(`narration: ${allWords} words`);
  if (plan.scenes.length === 8 && allWords <= 130) break;
}

console.log('voice');
const audio = await speak(plan.scenes.map(s => s.narration).join(' '), style.voice);
const raw = /pcm|L16/i.test(audio.mime);
await writeFile('out/voice.raw', audio.data);
run([...(raw ? ['-f', 's16le', '-ar', '24000', '-ac', '1'] : []), '-i', 'out/voice.raw', 'out/voice.wav']);
const total = duration('out/voice.wav');
console.log(`voice: ${total.toFixed(1)}s`);

const { browser, page } = await openStage(style);
const fallback = `const c = R.character(); return (t, p) => { R.walk(c, t); R.camera.position.z = R.tween(18, 14, p); };`;
const clips = [];

for (const [i, s] of plan.scenes.entries()) {
  let error = await checkScene(page, s.code, style);
  for (let tries = 0; error && tries < 3; tries++) {
    console.log(`scene ${i + 1} crashed: ${error}`);
    s.code = (await askJSON(`${rules}\nNarration: ${s.narration}\nThis code failed with: ${error}\nCode:\n${s.code}\nReturn JSON {"code": "fixed code"}`)).code;
    error = await checkScene(page, s.code, style);
  }
  if (error) { console.log(`::warning::scene ${i + 1} uses fallback: ${error}`); s.code = fallback; }

  const seconds = total * count(s.narration) / allWords;
  const frames = Math.ceil(seconds * FPS);
  const clip = `out/s${i}.mp4`;
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-vf', 'scale=1080:1920', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(ff, 'close');

  await page.evaluate((code, style) => window.loadScene(code, style), s.code, style);
  const words = s.narration.trim().split(/\s+/), size = style.caption.words_per_chunk;
  for (let f = 0; f < frames; f++) {
    const p = f / Math.max(1, frames - 1);
    const at = Math.floor(Math.floor(p * (words.length - 1)) / size) * size;
    await page.evaluate((t, p, c) => window.frame(t, p, c), f / FPS, p, words.slice(at, at + size).join(' '));
    if (f % 50 === 0) console.log(`scene ${i + 1}: frame ${f}/${frames}`);
    if (!ff.stdin.write(await page.screenshot({ type: 'jpeg', quality: 90 }))) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  const [exit] = await closed;
  if (exit) throw new Error('ffmpeg failed on scene ' + (i + 1));
  clips.push(clip);
  console.log(`scene ${i + 1}/${plan.scenes.length} done (${seconds.toFixed(1)}s)`);
}

console.log('closing browser');
await Promise.race([browser.close(), new Promise(r => setTimeout(r, 10000))]);

console.log('concat');
await writeFile('out/list.txt', clips.map(c => `file '${c.slice(4)}'`).join('\n'));
run(['-f', 'concat', '-safe', '0', '-i', 'out/list.txt', '-c', 'copy', 'out/full.mp4']);

console.log('final encode');
// stretch or speed up to exactly SECONDS
const speed = Math.max(0.5, total / SECONDS);
run(['-i', 'out/full.mp4', '-i', 'out/voice.wav', '-map', '0:v', '-map', '1:a',
  '-vf', `setpts=PTS/${speed},fps=${FPS},tpad=stop_mode=clone:stop_duration=${SECONDS}`,
  '-af', `atempo=${speed},apad=whole_dur=${SECONDS}`,
  '-t', String(SECONDS), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'out/video.mp4']);

await writeFile('out/plan.json', JSON.stringify({ subject, ...plan }, null, 2));
console.log('out/video.mp4 ready');
process.exit(0);
