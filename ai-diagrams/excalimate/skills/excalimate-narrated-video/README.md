# excalimate-narrated-video

Skill for OpenCode/Claude Code: transforms an animated **Excalimate V2** project (`.excalimate.json`) into a **narrated MP4 video**, with the local cloned VoiceBox voice (Qwen3-TTS) synchronized to reveals and camera.

It closes the three-phase workflow:

```
documentation ──▶ excalidraw-diagram ──▶ .excalidraw
                     (educational diagram)
.excalidraw ──▶ excalimate-animate-excalidraw ──▶ .excalimate.json
                   (standard or cinematic animation)
.excalimate.json + documentation ──▶ THIS SKILL ──▶ final.mp4
                (synchronized narrated video)
```

## Prerequisites

| Dependency | Note |
|---|---|
| **TTS backend** (one of) | **Local VoiceBox** (recommended: free, cloned voice, offline — requires a decent GPU) **or** **OpenAI** (`OPENAI_API_KEY`) **or** **ElevenLabs** (`ELEVENLABS_API_KEY`) for those who cannot run VoiceBox locally |
| **Python ≥ 3.9** | the TTS/retime scripts only use the stdlib |
| **ffmpeg** | for the audio+video mux |
| **Node.js** *(optional)* | local validation with the official `@excalimate/project-schema` codec |
| **Playwright in the skill venv** *(optional)* | automatic MP4 export (local or online) |
| **Local Excalimate app build** *(optional)* | local automatic export (pinned and offline); without it, the export uses app.excalimate.com (automatic) or the browser (manual) |

### Minimum installation (the local build is NOT mandatory)

The skill works with **VoiceBox + Python + ffmpeg** alone: the whole pipeline (script, TTS, retime, validation, mux) is operational; the only difference is the video export:

1. **Online automatic export** (recommended): venv with Playwright + Chromium
   ```powershell
   cd .claude\skills\excalimate-narrated-video
   uv venv .venv && uv pip install --python .venv playwright
   .\.venv\Scripts\python.exe -m playwright install chromium
   # then: scripts\export_video.py --base-url https://app.excalimate.com ...
   ```
2. **Manual export**: no extra installation — File → Import → Play → Export in the browser.
3. **Local automatic export**: only if you also clone the excalimate repo (see SKILL.md Phase 5).

## Pipeline in one shot

```powershell
# 0. one-time: validator dependencies + export venv
cd tools && npm install
cd .. && uv venv .venv && uv pip install --python .venv playwright
.\.venv\Scripts\python.exe -m playwright install chromium

# 1. narrated script (written by the agent; see SKILL.md for format and levels)
#    script.json in output_dir

# 2. TTS + measured timestamps (choose ONE backend)
python scripts\tts_generate.py --script script.json --outdir <output_dir>          # local VoiceBox
# or, for limited hardware / no VoiceBox:
#   $env:OPENAI_API_KEY = "sk-..." ; python scripts\tts_generate.py --script script.json --outdir <output_dir> --backend openai
#   $env:ELEVENLABS_API_KEY = "..." ; python scripts\tts_generate.py --script script.json --outdir <output_dir> --backend elevenlabs

# 3. animation retime on the speech timestamps
python scripts\retime_project.py --project <project>.excalimate.json `
    --sections <output_dir>\sections.json `
    --out <project>_narrated.excalimate.json

# 4. validation with the official codec
node tools\validate_project.mjs <project>_narrated.excalimate.json

# 5. MP4 EXPORT — automatic (local build, starts npm run dev if needed)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --repo C:\path\to\excalimate
#    online variant (no local build):
#      --base-url https://app.excalimate.com
#    manual fallback: local app or https://app.excalimate.com → Import → Play → Export

# 6. audio+video mux
ffmpeg -y -i <output_dir>\animation.mp4 -i <output_dir>\narration.wav `
    -c:v copy -c:a aac -b:a 192k -movflags +faststart <output_dir>\final.mp4
```

## Structure

```
SKILL.md                  complete instructions for the agent (workflow, essential formats, troubleshooting)
README.md                 this quick guide
references/               reference documents for the agent (standard skill style):
  script-format.md          full specification of script.json and sections.json + narration levels
  tts-backends.md           VoiceBox/OpenAI/ElevenLabs: API, engines, profiles, troubleshooting
  retime-algorithms.md      retime constants, formulas and camera rules + troubleshooting
  export-and-mux.md         local build, automatic/manual export, ffmpeg mux, verification + troubleshooting
scripts/tts_generate.py   per-section TTS generation (interchangeable backends) + sections.json (stdlib)
scripts/retime_project.py retime of actions+camera on the speech timestamps (stdlib)
scripts/export_video.py   automatic MP4 export (local app or online, via Playwright)
tools/validate_project.mjs V2 validation with the official codec
tools/package.json        validator dependencies (zod, @excalimate/project-schema)
.venv/                    venv with playwright (for scripts/export_video.py)
```

## Known limitations

- **Automatic export**: prefers the local app build (repo + `npm install`, ~1-2 GB; pinned and deterministic version). Without a local build it also works against app.excalimate.com (`--base-url`), with the network and online-version caveats. A desktop session is required (headless can crash during the H.264 WebCodecs encode).
- The retime assumes that **the narration sections' order matches the project's camera shot order**.
- No subtitles (SRT) and no post-generation effects: out of scope for v1.

## Reference test

Pipeline validated end-to-end on `ai-diagrams/excalimate/esempi/`:
`skill_overview_catppuccin_cinematic_fhd.excalimate.json` → `skill_overview_catppuccin_narrato.excalimate.json`
→ **automatic export** (`scripts/export_video.py` + local build) → `final.mp4`
(63.3s, 1920×1080, cloned voice "My Voice (Gennaro)", Qwen3-TTS 1.7B).
