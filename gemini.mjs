const KEY = process.env.GEMINI_API_KEY;
const TEXT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts';

async function call(model, body) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body)
    });
    if (r.ok) return (await r.json()).candidates[0].content.parts;
    const text = await r.text();
    if (r.status !== 429 && r.status < 500) throw new Error(`${model} ${r.status}: ${text}`);
    console.log(`${model} ${r.status}, retrying`);
    await new Promise(ok => setTimeout(ok, 30000 * (i + 1)));
  }
  throw new Error(model + ' failed 5 times');
}

export async function askJSON(prompt) {
  const parts = await call(TEXT_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' }
  });
  return JSON.parse(parts.map(p => p.text || '').join(''));
}

export async function speak(text, voice) {
  const parts = await call(TTS_MODEL, {
    contents: [{ parts: [{ text: `${voice.direction}: ${text}` }] }],
    generationConfig: { responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.name } } } }
  });
  const a = parts.find(p => p.inlineData).inlineData;
  return { data: Buffer.from(a.data, 'base64'), mime: a.mimeType };
}
