const KEY = process.env.GEMINI_API_KEY;
if (!KEY) throw new Error('GEMINI_API_KEY is missing');

// best first
const TEXT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function withFallback(models, body, read) {
  let last;
  for (const model of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      let status = 0;
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(600000),
        });
        status = res.status;
        if (!res.ok) throw new Error(`${status} ${(await res.text()).slice(0, 200)}`);
        const out = read(await res.json());
        console.log(`used ${model}`);
        return out;
      } catch (e) {
        last = e;
        console.log(`${model} failed: ${e.message}`);
        if (status === 401 || status === 403) throw e;
        if (status >= 400 && status < 500) break; // quota or unavailable: next model
        if (attempt < 2) await sleep(5000);
      }
    }
  }
  throw new Error(`all models failed: ${last?.message}`);
}

const parts = j => j.candidates?.[0]?.content?.parts ?? [];

export function askJSON(prompt) {
  return withFallback(TEXT_MODELS, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' },
  }, j => JSON.parse(parts(j).filter(p => !p.thought).map(p => p.text ?? '').join('')));
}

export function speak(text, voice) {
  const voiceName = (typeof voice === 'string' ? voice : voice?.name) || 'Kore';
  return withFallback(TTS_MODELS, {
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
    },
  }, j => {
    const audio = parts(j).find(p => p.inlineData)?.inlineData;
    if (!audio) throw new Error('no audio returned');
    return { data: Buffer.from(audio.data, 'base64'), mime: audio.mimeType };
  });
}

export function askText(prompt) {
  return withFallback(TEXT_MODELS, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 60000 },
  }, j => {
    if (j.candidates?.[0]?.finishReason === 'MAX_TOKENS') throw new Error('answer was cut off');
    const text = parts(j).filter(p => !p.thought).map(p => p.text ?? '').join('');
    if (!text) throw new Error('empty answer');
    return text.replace(/^[\s\S]*?```(?:javascript|js)?\n/, '').replace(/```[\s\S]*$/, '');
  });
}
