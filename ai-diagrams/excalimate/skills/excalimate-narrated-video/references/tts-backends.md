# TTS backends: local VoiceBox, OpenAI, ElevenLabs

Reference for the Phase 2 backends (`tts_generate.py`). Consult when choosing/configuring speech synthesis.

## 1. Choosing the backend

| Criterion | VoiceBox (local) | OpenAI | ElevenLabs |
|---|---|---|---|
| Hardware required | GPU/CUDA recommended (~4+ GB VRAM for Qwen3-TTS 1.7B) | none (cloud) | none (cloud) |
| Cost | free | per character | per credits/plan |
| Voice | cloned (free) or preset | fixed voices (`alloy`, `nova`, ...) | library or API-cloned (paid) |
| Privacy | total (local) | text goes to the cloud | text goes to the cloud |
| Offline | yes | no | no |
| When | adequate hardware | limited hardware / no VoiceBox | limited hardware / no VoiceBox |

> The cloud backends are for those who **cannot or do not want to** run VoiceBox locally. The downstream pipeline (retime, validation, export, mux) is identical: it only consumes `narration.wav` + `sections.json`.

## 2. VoiceBox (backend `voicebox`, default)

### 2.1 Setup

- App from [github.com/jamiepine/voicebox](https://github.com/jamiepine/voicebox), launched and running.
- FastAPI backend at `http://127.0.0.1:17493` — **the same backend serves the MCP server** (`/mcp`) and the REST API (`/docs` for the OpenAPI schema).
- **Voice profile**: VoiceBox may already contain one (test config: "My Voice (Gennaro)", cloned, `it`). `GET /profiles` lists them. If empty, create one:
  - **cloning** from an audio sample (30-60 s of varied speech) — the final quality depends on the sample;
  - **preset voice** (Kokoro: 50+ curated voices; Qwen CustomVoice: 9 voices with natural delivery control) — no recording.
- **Model**: **Chatterbox Multilingual** is the default engine (no model download size variants); Qwen3-TTS (e.g. 1.7B) is the alternative for a timbre closer to the reference sample. VoiceBox manages the models on its own; the HF cache (`~/.cache/huggingface/hub`) is only the source.

### 2.2 Flow used by `tts_generate.py`

1. **Profile resolution**: `voice_profile_id` if it's a uuid, otherwise name lookup in `GET /profiles` (case-insensitive; clear error if not found).
2. **`POST /generate`** (default engine `chatterbox`; `model_size` is sent only for `qwen`/`tada`):
   ```json
   {
     "profile_id": "<uuid>",
     "text": "<section text>",
     "language": "it",
     "engine": "chatterbox"
   }
   ```
   → immediate response with `id` and `status: "generating"`.
3. **Polling** of `GET /generate/{id}/status` (SSE, `data: {...}` lines) every 4 s until `completed`/`failed`; 30-minute timeout. States: `loading_model` (first use: 1-2 min with CUDA), `generating`, `completed`, `failed`.
4. **`GET /audio/{id}`** → WAV (24 kHz mono 16-bit PCM).
5. Measure the real duration from the PCM samples.

### 2.3 VoiceBox engines

| Engine | `engine` value | Languages | Notes |
|---|---|---|---|
| **Chatterbox Multilingual** | `chatterbox` | 23 | **default and recommended**: widest coverage (Arabic, Danish, Finnish, Greek, Hebrew, Hindi, Malay, Norwegian, Polish, Swedish, Swahili, Turkish, ...) and the best natural Italian with a cloned voice; no `model_size` |
| **Qwen3-TTS** (0.6B / 1.7B) | `qwen` | 10 | alternative for a timbre closer to the reference voice; multilingual cloning, delivery directives ("speak slowly", "whisper"); 24 kHz mono output |
| Qwen CustomVoice | `qwen_custom_voice` | 10 | preset voices, natural delivery, no reference audio |
| LuxTTS | `luxtts` | English only | lightweight (~1 GB VRAM), 48 kHz, very fast on CPU |
| Chatterbox Turbo | `chatterbox_turbo` | English only | fast 350M, paralinguistic tags (`[laugh]`, `[sigh]`, ...) |
| TADA (1B / 3B) | `tada` | 10 | HumeAI speech-language model |
| Kokoro | `kokoro` | 8 | 50 preset voices, 82M, fast CPU inference |

**Limits**:
- Language: `POST /generate` regex = `^(zh|en|ja|ko|de|fr|ru|pt|es|it|he|ar|da|el|fi|hi|ms|nl|no|pl|sv|sw|tr)$`; the engine must support the language (table above).
- Paralinguistic tags: interpreted **only** by Chatterbox Turbo; Qwen3-TTS reads them as literal text.
- Sample rate: the script adopts the generated WAV's (Qwen: 24 kHz); all sections must use the same engine (coherence assert).
- `model_size`: regex `^(1\.7B|0\.6B|1B|3B)$` (valid for `qwen` and `tada`).

### 2.4 Operational notes

- Long texts: auto-chunking at 800 characters with 50 ms crossfade (VoiceBox `generation_settings`) — handled by the app.
- Serial queue: VoiceBox runs generations in a queue (no GPU contention).
- Encoding: explicit UTF-8 JSON; Italian text (accents, apostrophes) is preserved.

## 3. Cloud backends

### 3.1 OpenAI (backend `openai`)

- Key: `OPENAI_API_KEY` (environment variable).
- `script.json`: `voice` required (`alloy`, `ash`, `ballad`, `coral`, `echo`, `fable`, `nova`, `onyx`, `sage`, `shimmer`); `openai_model` optional (default `tts-1-hd`; alternatives `tts-1`, `gpt-4o-mini-tts`).
- Call: `POST https://api.openai.com/v1/audio/speech`, header `Authorization: Bearer $OPENAI_API_KEY`, body `{model, voice, input, response_format: "pcm"}` → **synchronous** response PCM 24 kHz 16-bit mono, wrapped in WAV by the script (`pcm_to_wav`).
- Cost per character; the narrated text goes to OpenAI servers.

### 3.2 ElevenLabs (backend `elevenlabs`)

- Key: `ELEVENLABS_API_KEY`.
- `script.json`: `voice` required (a `voice_id` from the library or an API-cloned profile); `elevenlabs_model` optional (default `eleven_multilingual_v2`).
- Call: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}`, header `xi-api-key`, body `{text, model_id, output_format: "pcm_24000"}` → synchronous response PCM 24 kHz wrapped in WAV.
- Cost per credits/plan; the narrated text goes to ElevenLabs servers.

### 3.3 Common notes

- The multilingual cloud models detect the language from the text: the `language` field of script.json is not used (still required for VoiceBox).
- Keys are passed as environment variables, **never** in project files.
- Implemented but **not tested live** (real API keys are needed): the VoiceBox flow is the only one tested end-to-end.

## 4. TTS troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| `Connection refused` on 17493 | VoiceBox not started / backend loading | start the app; the backend (FastAPI) starts with a delay; re-test `/health` |
| `profile 'X' not found in /profiles` | wrong name or deleted profile | `GET /profiles`, use the exact name or uuid |
| `openai/elevenlabs backend: set the ... variable` | missing key | set `OPENAI_API_KEY` / `ELEVENLABS_API_KEY` |
| `openai/elevenlabs backend: script.json must have 'voice'` | missing `voice` field | add it to `script.json` |
| HTTPError 401/403 | invalid/expired key | check the key; ElevenLabs uses `xi-api-key` |
| HTTPError 429 | rate limit / out of credits | wait; reduce sections; check the plan |
| `loading_model` for minutes | first model use (CUDA) | wait; free VRAM if other models are loaded |
| `status: failed` | wrong language for the engine, insufficient VRAM, unsupported text | read the payload's `error`; align `language` with the profile |
| noisy/artifacted audio | short or low-quality cloning sample | redo the sample (30-60 s); try `engine: chatterbox` |
