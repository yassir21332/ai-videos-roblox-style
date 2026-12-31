# v3d: Roblox-style shorts (Gemini + three.js)

subject → Gemini (script + one three.js scene per line) → crash check → Gemini fixes (3x) → voice → render → `video.mp4`

## Setup
1. Copy `v3d/` and `.github/workflows/v3d.yml` into your repo (on the default branch).
2. Repo Settings → Secrets and variables → Actions: add `GEMINI_API_KEY`.
3. Actions → v3d-video → Run workflow → type the subject.
4. Download the `video` artifact.

## Your style
Give `STYLE_PROMPT.md` + 2-3 videos to Gemini. Paste its JSON into `style.json`.

## Files
- `main.mjs` pipeline
- `runtime.js` characters and effects
- `check.mjs` crash check
- `CODING_RULES.md` rules Gemini must follow
- `browser.mjs`, `gemini.mjs` helpers

## Local run (Node 22, ffmpeg)
`cd v3d && npm install && GEMINI_API_KEY=... node main.mjs`

Models can be changed with `GEMINI_MODEL` and `GEMINI_TTS_MODEL`.
