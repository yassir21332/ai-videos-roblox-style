# Paste this into Gemini with your 2-3 reference videos

Watch the attached videos. Extract their STYLE only, never their story, facts, characters or sentences.
Reply with ONLY valid JSON (no markdown), exactly these keys:

{
  "hook": {"formula": "reusable template with [SUBJECT] blanks", "max_seconds": 3, "visual": "what happens on screen in the hook", "caption_style": ""},
  "structure": ["beat 1 purpose", "beat 2 purpose", "..."],
  "script_rules": {"tone": "", "sentence_length": "", "words_per_second": 2.7, "retention_tricks": [], "ending": "", "banned": []},
  "pacing": {"total_seconds": 15, "scene_count": 3},
  "visual": {"background": "#87CEEB", "ground": "#5BA847", "palette": ["#E2231A", "#0D69AC", "#F5CD30", "#4B974B"], "bloom_strength": 0.5, "lighting": ""},
  "camera": {"moves": [], "cut_frequency_seconds": 4},
  "caption": {"font": "Montserrat", "size_px": 52, "color": "#FFFFFF", "stroke": "#000000", "y_percent": 68, "words_per_chunk": 3},
  "voice": {"name": "Puck", "direction": "how the narrator sounds"}
}

Use real hex colors and numbers measured from the videos.
