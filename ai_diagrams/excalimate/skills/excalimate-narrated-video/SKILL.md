---
name: excalimate-narrated-video
description: >
  Turn an animated Excalimate project (.excalimate.json V2) into a narrated video
  with voice-over synchronized to the animation, using the local VoiceBox TTS
  (Chatterbox by default — best Italian/multilingual with a cloned voice —
  Qwen3-TTS available via `engine: "qwen"`) and ffmpeg. Use when the user has an animated
  diagram (or documentation to create one) and wants a narrated video with
  speech timed to reveals and camera movements. Covers script generation
  (auto-synthesis from docs, console input, or a JSON file), TTS via the
  VoiceBox REST API, speech-driven retiming of actions and camera, project
  validation, automatic MP4 export via the local app (Playwright), and
  audio+video mux. Falls back to manual browser export when the local app
  is not installed.
---

# Excalimate → narrated video with synchronized audio

## Overview

This skill closes the three-phase workflow:

1. **`excalidraw-diagram`** — from a topic's documentation creates the Excalidraw diagram (educational lesson/concepts)
2. **`excalimate-animate-excalidraw`** — animates the diagram (standard reveal or cinematic with pan/zoom) and produces the `.excalimate.json` V2 project
3. **this skill** — from the animated project + documentation (or provided text) produces a **narrated MP4 video** with the local cloned voice, synchronized to reveals and camera

Minimum inputs: a valid `.excalimate.json` V2 project + the narration text (AI-generated, asked from the user, or from a file). Optional: the original documentation for automatic synthesis.

## Prerequisites (verify in Phase 0)

### Minimum requirements — the skill works WITHOUT the local build

| Dependency | Requirement | How to verify |
|---|---|---|
| **TTS backend** (one of) | **Local VoiceBox** (recommended: free, cloned voice, offline) **or** OpenAI (`OPENAI_API_KEY` + voice) **or** ElevenLabs (`ELEVENLABS_API_KEY` + `voice_id`) | see Phase 2; for VoiceBox: `GET /health` and `GET /profiles` respond |
| **Voice for the backend** | VoiceBox: profile (often **already present** in the app; otherwise from a sample or preset). OpenAI: voice name (`alloy`, `nova`, ...). ElevenLabs: `voice_id` | VoiceBox: `GET /profiles`; cloud: provider docs |
| **Python ≥ 3.9** | Stdlib only, no installation | `python --version` |
| **ffmpeg** | for the audio+video mux | `ffmpeg -version` |
| **Excalimate project** | valid `.excalimate.json` V2, produced by the `excalimate-animate-excalidraw` skill | validation (see below) |

> **Choose the backend based on hardware**: VoiceBox (Chatterbox or Qwen3-TTS) requires adequate GPU/VRAM; on machines with limited performance use the cloud backends (OpenAI/ElevenLabs) — the pipeline stays identical. API keys must be passed as environment variables, never saved in the project files.

> With only the minimum requirements the pipeline produces everything except the video: `script.json` → TTS → `sections.json` → retime → validation → **manual export** (Phase 5) → mux.

### Optional (each improves one piece of the pipeline)

| Dependency | What it enables | How to verify |
|---|---|---|
| **Node.js** | automatic validation with the official codec (`tools/validate_project.mjs`) — without: manual checks | `node --version` |
| **Skill venv with Playwright + Chromium** | **automatic MP4 export** (local or online) — without: manual export | `.\.venv\Scripts\python.exe -c "import playwright"` |
| **Local app build** (repo `excalimate/excalimate` + `npm install`) | **local** automatic export (pinned version, offline) — without: **online** automatic export (`--base-url https://app.excalimate.com`, requires network) or manual | `Invoke-WebRequest http://localhost:5173` responds (or the script starts it with `--repo`) |

**No optional component is required to install and use the skill.** The export preference order (Phase 5) is: local automatic → online automatic → manual.

## Parameters

| Parameter | Values | Default |
|---|---|---|
| **narration_level** | `brief` / `normal` / `detailed` | `normal` — decides how much text per section (shorter or longer video) |
| **narration_source** | `auto` (from the documentation) / `console` (user text) / `file` (JSON) | `auto` |
| **language** | VoiceBox language code (`it`, `en`, ...) | `it` |
| **voice_profile** | profile name (resolved via `/profiles`) or id | the generation queue's default |
| **tts_backend** | `voicebox` / `openai` / `elevenlabs` | `voicebox` (local; cloud for limited hardware or no VoiceBox) |
| **engine / model_size** | `chatterbox` (default), `qwen` + `1.7B`/`0.6B`, `qwen_custom_voice`, `luxtts`, `chatterbox_turbo`, `tada`, `kokoro` | `chatterbox` — **Chatterbox Multilingual is the recommended default**: 23 languages (best natural Italian with a cloned voice), no `model_size`. Set `engine: "qwen"` (with `model_size`) to switch back; details in `references/tts-backends.md` §2.3 |
| **pause_between_sections_ms** | 200-800 | 400 |
| **output_dir** | folder for audio, script and video | next to the project, `voce/` subfolder |

## Phase 0 — Preflight

Run, in order. **Mandatory** (stop at the first failure):

```powershell
# 1. VoiceBox API (mandatory: without it, TTS won't start)
Invoke-RestMethod http://127.0.0.1:17493/profiles          # lists the voice profiles
# 2. ffmpeg (mandatory for the mux)
ffmpeg -version | Select-Object -First 1
# 3. python (mandatory for the scripts)
python --version
```

**Optional** (verify and note; each enables a piece, none blocks the pipeline):

```powershell
# 4. validation with the official codec (if node is available; otherwise manual checks)
cd tools && npm install   # one-time
node tools/validate_project.mjs <project>.excalimate.json
# 5. automatic export (if the playwright venv is present)
.\.venv\Scripts\python.exe -c "import playwright"
# 6. local app for local automatic export (if the repo is installed)
Invoke-WebRequest http://localhost:5173 -UseBasicParsing
```

At the end of the preflight, declare the resulting configuration, e.g.:
"Export: online automatic (no local build, venv OK) · Validation: official codec".

For the input project, read `authoring.actions` and note: **the id of each action**, the logical reveal groups (a narration section = one or more consecutive action groups), and the presentation order. The narration sections MUST follow the same order as the reveals.

## Phase 1 — script.json (narrated text)

Canonical format (`script.json`), written by the agent or provided by the user:

```json
{
  "title": "Video title",
  "language": "it",
  "voice_profile": "My Voice (Gennaro)",
  "engine": "chatterbox",
  "pause_between_sections_ms": 400,
  "sections": [
    {
      "id": "title",
      "text": "This is the overview of the Excalidraw Diagram skill.",
      "suggested_duration_ms": 4000,
      "action_ids": ["reveal-title"]
    },
    {
      "id": "philosophy",
      "text": "The central philosophy is: ARGUE, not DISPLAY...",
      "action_ids": ["s1-header", "s1-argue", "s1-detail", "s1-compare"]
    }
  ]
}
```

- `voice_profile`: profile name (recommended) or `voice_profile_id` (uuid) — **voicebox backend only**. If missing, `tts_generate.py` fails with a clear message.
- `engine`: VoiceBox engine, default **`chatterbox`** (best Italian/multilingual). Switch with `"engine": "qwen"` when a timbre closer to the reference voice is preferred.
- `model_size`: **only** for the size-variant engines — `qwen` (`1.7B`/`0.6B`) and `tada` (`1B`/`3B`). Ignored by `chatterbox` and the others; `tts_generate.py` sends it only when the engine needs it.
- `tts_backend`: `voicebox` (default) / `openai` / `elevenlabs` — also chosen via CLI with `--backend`.
- `voice`: OpenAI voice name (`alloy`, `nova`, `shimmer`, ...) or ElevenLabs `voice_id` — **cloud backends only**.
- `openai_model` / `elevenlabs_model`: cloud models (default `tts-1-hd` / `eleven_multilingual_v2`).
- **`action_ids`**: required in practice — lists the project's actions that belong to that section, in reveal order. Every project action must appear in **exactly one** section. Supported fallback: `action_id_prefixes` (e.g. `["s1-"]`) instead of explicit ids.
- `suggested_duration_ms`: estimate, ignored by the pipeline (the real duration is measured from the audio).
- The FIRST section is the intro/title: the camera stays on the full view during its narration (behavior handled automatically by the retime).

### Text input modes

**A) `auto` (default)** — the agent writes the text by synthesizing the user-provided documentation, one section at a time, following the guidelines below. Requires the user to provide the documentation (file or text) used for the diagram.

**B) `console`** — the agent asks the user, section by section, for the text to use. Show the list of sections (with their `action_ids` and what they represent) and collect the texts before writing `script.json`.

**C) `file`** — the user provides a JSON in the same format as `script.json`. Validate it (present `sections[].id`, `text`, `action_ids`; existing action ids; full coverage) before proceeding.

### Narration writing guidelines (level)

| Level | Length per section | Resulting video |
|---|---|---|
| `brief` | 1 sentence (~20-40 words) | short: ~8-12s per section |
| `normal` | 1-2 sentences (~40-80 words) | medium (default) |
| `detailed` | 2-4 sentences, with examples and details (~80-160 words) | long |

Rules:
- **Summarize, never copy-paste** whole paragraphs of the documentation.
- Use the diagram's **exact terminology** (the text talks about what is seen).
- Short, simple sentences: TTS renders better; avoid long parentheticals and ambiguous acronyms (write names in full or as a native speaker would read them, e.g. "Qwen" → "Cuen").
- Each section's reading time must be compatible with the revealed elements (the narration must not "run" ahead of the reveals — when in doubt, use shorter sentences).
- Language: the same as the diagram, unless requested otherwise. `language` in script.json must match the profile's.

> Full specification of the formats and levels: [`references/script-format.md`](references/script-format.md).

## Phase 2 — TTS (backend: local VoiceBox, OpenAI or ElevenLabs)

Generates one audio per section, concatenates with pauses and measures the absolute timestamps. **The rest of the pipeline does not depend on the backend** (it only consumes `narration.wav` + `sections.json`).

```powershell
# Local VoiceBox (default; cloned voice, free, offline)
python scripts\tts_generate.py --script script.json --outdir . --skip-existing

# OpenAI (for those who cannot run VoiceBox locally, e.g. limited hardware)
$env:OPENAI_API_KEY = "sk-..."     # required; never commit it
python scripts\tts_generate.py --script script.json --outdir . --backend openai

# ElevenLabs
$env:ELEVENLABS_API_KEY = "..."    # required; never commit it
python scripts\tts_generate.py --script script.json --outdir . --backend elevenlabs
```

Output (identical for all backends):
- `<section_id>.wav` — per-section audio (16-bit mono PCM WAV)
- `narration.wav` — concatenated with `pause_between_sections_ms` of silence + 300ms lead-in and 500ms tail
- `sections.json` — `{sections: [{id, text, duration_ms, start_ms, end_ms, action_ids}], total_ms, sample_rate, lead_in_ms, tail_ms, tts_backend}`

Per-backend details:
- **voicebox**: `POST /generate` (`profile_id`, `text`, `language`, `engine`; `model_size` only for `qwen`/`tada`), polling of `/generate/{id}/status` (SSE) until `completed`, `GET /audio/{id}`. Auto-chunking at 800 characters with 50ms crossfade for long texts (handled by VoiceBox). Default engine: **chatterbox**.
- **openai**: `POST https://api.openai.com/v1/audio/speech` (synchronous) with `model` (default `tts-1-hd`), `voice`, `input`, `response_format: "pcm"` — the script wraps the 24 kHz PCM in WAV. Cost per character; the narrated text goes to the cloud.
- **elevenlabs**: `POST /v1/text-to-speech/{voice_id}` (synchronous) with `model_id` (default `eleven_multilingual_v2`), `output_format: "pcm_24000"`. Cost per credits/plan; the narrated text goes to the cloud.

`--skip-existing` reuses the already-present WAVs (useful to iterate on the retime without regenerating the voice). The cloud backends return synchronous responses (no polling).

> API details, profiles, VoiceBox engines and cloud backend configuration: [`references/tts-backends.md`](references/tts-backends.md).

> The timestamps are **exact by construction** (per-section generation + measured duration), so the word-level Whisper alignment planned in other pipeline variants is not needed.

## Phase 3 — Animation retime

```powershell
python scripts\retime_project.py --project <project>.excalimate.json --sections sections.json --out <project>_narrated.excalimate.json
```

What it does:
- **Actions**: for each section, the time span of its actions (including stagger) is rescaled proportionally to the spoken duration; `startMode` forced to `absolute`; opacity keyframes regenerated (2 per element) with ownership/parameters valid for the schema.
- **Camera**: keyframes are grouped per shot (constant position) and mapped in order to the sections: arrival 250ms before the content, hold until 300ms before the speech ends, full-view opening during the intro, final hold 1s after the last word + slow pullback until `total_ms + 3000` (clip end). Shots that collide with the opening (e.g. the title zoom) are absorbed. The opening hold ends 400ms **before** the first shot's arrival so no two keyframes share the same time (same-time keyframes with different values make the renderer drift during the intro).
- `clipEnd = total_ms + 3000`, `timeline.duration = clipEnd + 1000`.

Retime constraint: **the order of the `script.json` sections must match the order of the camera shots** (the camera follows the reveals). If the project has more shots than sections or a non-sequential structure, the agent must fix the script (or the sections) before proceeding; the retime warns with `WARNING` in case of extra shots.

> Constants, formulas and camera segmentation rules: [`references/retime-algorithms.md`](references/retime-algorithms.md).

## Phase 4 — Validation

```powershell
cd tools && npm install          # one-time
node tools\validate_project.mjs <project>_narrated.excalimate.json
```

It must print `VALID`. The validator uses the official `@excalimate/project-schema` codec. If Node is not available, run the structural checks by hand (version `"2.0.0"` string, scene object, playback clipStart/clipEnd, sorted keyframes, ownership coherence).

## Phase 5 — Video export (automatic; the local build is NOT mandatory)

MP4 export uses WebCodecs (browser only). Decision tree:

```
1. Playwright venv available?
   ├─ yes → local app reachable (localhost:5173)?
   │        ├─ yes → LOCAL AUTOMATIC EXPORT (recommended: pinned, offline)
   │        └─ no → ONLINE AUTOMATIC EXPORT (--base-url https://app.excalimate.com,
   │                requires network; same client, identical output)
   └─ no → MANUAL EXPORT in the browser (local app if present, otherwise
            app.excalimate.com)
```

**Prerequisites for the automatic export** (only the Playwright venv; the local build is an extra option):
- skill venv with Playwright + Chromium:
  ```powershell
  cd .claude\skills\excalimate-narrated-video
  uv venv .venv
  uv pip install --python .venv playwright
  .\.venv\Scripts\python.exe -m playwright install chromium
  ```
- (optional, for local mode) repo `excalimate/excalimate` cloned (e.g. `C:\Users\genna\source\repos\excalimate`) with `npm install` run.

**Automatic export** (the script runs `npm run dev` if `--repo` is passed and the server is not active):
```powershell
# local mode (recommended)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --repo C:\Users\genna\source\repos\excalimate

# online mode (no local build)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --base-url https://app.excalimate.com
```

The script: loads the project in the app, opens Export → Video → Export MP4 (high quality, 1920×1080 for 16:9 projects), captures the download and saves `animation.mp4`. It requires a desktop session (headless mode can crash during the H.264 WebCodecs encode; `--headless` remains available). In online use: Cloudflare only serves static assets, import/export stay client-side (the content never leaves the machine; analytics declined via consent), but it requires network and the selectors can break if the site changes.

**Manual export** (without the Playwright venv):
1. Local app (if installed, `http://localhost:5173`) or [app.excalimate.com](https://app.excalimate.com)
2. File → Import → retimed project → Play → Export → MP4 1920×1080 → save `animation.mp4` in the `output_dir`

> In all cases, the ear-check of the sync happens after the mux (the export is silent).

> Local build setup, commands and export/mux troubleshooting: [`references/export-and-mux.md`](references/export-and-mux.md).

## Phase 6 — Audio+video mux

```powershell
# WITHOUT -shortest: the video (clipEnd) is longer than the audio (total_ms+tail)
# and must continue silent with the final pullback.
ffmpeg -y -i animation.mp4 -i narration.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart final.mp4
```

Verification:
```powershell
ffprobe -v error -show_entries format=duration -show_entries stream=codec_type,codec_name final.mp4
```
- video ≥ audio (otherwise extend the clip range and re-export)
- two streams: video + AAC audio

Final deliverable: `final.mp4` (synchronized narrated video). The user verifies the sync; if the pacing is wrong, iterate from Phase 1 (text) or Phase 3 (pauses/retime constants) without regenerating the audio (`--skip-existing`).

## Troubleshooting

| Problem | Cause | Solution |
|---|---|---|
| `POST /generate` refuses the connection | VoiceBox not started / backend not ready | Start the app; wait for loading (the backend starts late); `GET /health` |
| `openai backend: set the ... variable` | `OPENAI_API_KEY`/`ELEVENLABS_API_KEY` not set | Set the environment variable before running the script (never in files) |
| HTTP 401/403 error from cloud backends | invalid or expired key | Check the key; ElevenLabs uses the `xi-api-key` header |
| HTTP 429 error from cloud backends | rate limit / out of credits | Wait or reduce the number of sections; check the provider plan |
| `profile 'X' not found` | wrong name or not-yet-created profile | `GET /profiles` and use the exact id or name |
| `actions not assigned to any section` | missing or incomplete `action_ids` in script.json | Add/extend `action_ids` covering ALL actions |
| `INVALID: ... time: Number must be >= 0` | camera keyframe with a negative time | Shot arriving before the start: fix by restructuring the sections or removing the extra shots in the project |
| Video ends while the audio continues | clipEnd < audio duration | `total_ms` in sections.json must include pauses and tail; regenerate sections.json |
| `Page crashed` during the automatic export | H.264 WebCodecs encode unstable in headless | use headed mode (the script's default) or reduce the project resolution |
| `Export MP4 not enabled` | preflight failed (WebCodecs/resources) | the script saves a `.debug.png` debug screenshot; check the preflight messages in the UI |
| `local app unreachable` | dev server off | the script starts it with `--repo <excalimate repo folder>`; verify `npm install` was run in the repo |
| Out-of-sync (voice late/early) | action timing not aligned with speech | Regenerate sections.json (without TTS, `--skip-existing`) and re-retime; check the sections' `start_ms` |
| No audio in the video | opened `animation.mp4` (silent export) instead of `final.mp4` | The mux (Phase 6) produces `final.mp4` with the AAC track |
| `node: cannot find package @excalimate/project-schema` | tools dependencies not installed | `cd tools && npm install` |

## References

- **Formats** (`script.json`, `sections.json`, narration levels): [`references/script-format.md`](references/script-format.md)
- **TTS backends** (VoiceBox, OpenAI, ElevenLabs; engines, profiles, API): [`references/tts-backends.md`](references/tts-backends.md)
- **Retime algorithms** (constants, formulas, camera rules, troubleshooting): [`references/retime-algorithms.md`](references/retime-algorithms.md)
- **Export and mux** (local build, automatic/manual export, ffmpeg, verification): [`references/export-and-mux.md`](references/export-and-mux.md)
- Full pipeline (concepts, proposal, guide): `ai_diagrams/excalimate/README.md` (sections 6-7)
- Animation/camera mechanics: skill `excalimate-animate-excalidraw` + `ai_diagrams/excalimate/README.md` (section 5)
- Local app/export: `ai_diagrams/excalimate/README.md` (section 8)
- VoiceBox: [github.com/jamiepine/voicebox](https://github.com/jamiepine/voicebox) — REST API at `127.0.0.1:17493` (`/docs` for the OpenAPI schema)
