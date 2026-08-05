#!/usr/bin/env python3
"""Generate the narrated audio per section via a TTS backend, concatenate the
segments with pauses and produce sections.json with the absolute timestamps.

Supported backends (--backend, default "voicebox"):
  voicebox     local VoiceBox (REST at 127.0.0.1:17493; Chatterbox by default,
               or Qwen3-TTS via "engine": "qwen" + cloned voice)
               requires: script.json with voice_profile or voice_profile_id
  openai       OpenAI Audio Speech API (synchronous)
               requires: env OPENAI_API_KEY + script.json with "voice"
  elevenlabs   ElevenLabs TTS API (synchronous)
               requires: env ELEVENLABS_API_KEY + script.json with "voice"

The rest of the pipeline (retime, validation, export, mux) does not depend on
the backend: it only consumes narration.wav + sections.json.

Usage:
    python tts_generate.py --script script.json --outdir out [--backend voicebox] [--skip-existing]

Output:
    out/<section_id>.wav          per-section audio (16-bit mono PCM WAV)
    out/narration.wav             concatenated audio
    out/sections.json             section_id -> start_ms/end_ms mapping
"""

import argparse
import io
import json
import os
import sys
import time
import urllib.request
import wave
from pathlib import Path

VOICEBOX_BASE = "http://127.0.0.1:17493"
OPENAI_TTS_URL = "https://api.openai.com/v1/audio/speech"
ELEVENLABS_TTS_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"

# sample rate of the cloud services' PCM formats (16-bit signed, mono)
OPENAI_PCM_RATE = 24000
ELEVENLABS_PCM_FORMAT = "pcm_24000"


def log(msg):
    print(msg, file=sys.stderr)


def api_post(url, payload, headers=None, timeout=600):
    req = urllib.request.Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", **(headers or {})},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def api_get(url, timeout=60):
    with urllib.request.urlopen(url, timeout=timeout) as resp:
        return resp.read()


def pcm_to_wav(pcm_bytes, sample_rate):
    """Wrap 16-bit mono PCM into a WAV (no external dependencies)."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm_bytes)
    return buf.getvalue()


# ── backend: VoiceBox locale ─────────────────────────────────────────

def resolve_profile(script):
    """Return the profile_id: from 'voice_profile_id' (uuid) or 'voice_profile'
    (name, resolved via GET /profiles)."""
    pid = script.get("voice_profile_id")
    name = script.get("voice_profile")
    if not pid and not name:
        raise SystemExit("script.json: missing 'voice_profile_id' or 'voice_profile'")
    if pid and "-" in pid:
        return pid
    profiles = json.loads(api_get(f"{VOICEBOX_BASE}/profiles").decode("utf-8"))
    for p in profiles:
        if p["name"].lower() == name.lower() or p["id"] == name:
            return p["id"]
    raise SystemExit(f"profile '{name}' not found in /profiles")


def wait_generation(generation_id, poll_interval=4.0, timeout_s=1800):
    """Poll /generate/{id}/status (SSE) until completed/failed."""
    url = f"{VOICEBOX_BASE}/generate/{generation_id}/status"
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        raw = api_get(url).decode("utf-8")
        last = None
        for line in raw.splitlines():
            line = line.strip()
            if line.startswith("data:"):
                last = json.loads(line[len("data:"):].strip())
        if last:
            status = last.get("status")
            log(f"  [{generation_id[:8]}] {status} (duration={last.get('duration')})")
            if status in ("completed", "failed"):
                return last
        time.sleep(poll_interval)
    raise TimeoutError(f"generation {generation_id} not completed in {timeout_s}s")


def tts_voicebox(script, text):
    engine = script.get("engine", "chatterbox")
    payload = {
        "profile_id": resolve_profile(script),
        "text": text,
        "language": script.get("language", "it"),
        "engine": engine,
    }
    # model_size applies only to the size-variant engines (qwen / tada); the
    # others (chatterbox, luxtts, kokoro, ...) must NOT receive it.
    if engine in ("qwen", "tada"):
        payload["model_size"] = script.get("model_size") or ("1.7B" if engine == "qwen" else "1B")
    gen = json.loads(api_post(f"{VOICEBOX_BASE}/generate", payload).decode("utf-8"))
    if gen.get("status") == "failed":
        raise RuntimeError(f"generation failed: {gen.get('error')}")
    result = wait_generation(gen["id"])
    if result.get("status") != "completed":
        raise RuntimeError(f"generation {gen['id']} failed: {result.get('error')}")
    return api_get(f"{VOICEBOX_BASE}/audio/{gen['id']}")


# ── backend: OpenAI Audio Speech ─────────────────────────────────────

def tts_openai(script, text):
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise SystemExit("openai backend: set the OPENAI_API_KEY environment variable")
    voice = script.get("voice")
    if not voice:
        raise SystemExit("openai backend: script.json must have the 'voice' field "
                         "(alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer)")
    payload = {
        "model": script.get("openai_model", "tts-1-hd"),
        "voice": voice,
        "input": text,
        "response_format": "pcm",   # PCM 24 kHz 16-bit mono: we wrap it into WAV ourselves
    }
    pcm = api_post(OPENAI_TTS_URL, payload, headers={"Authorization": f"Bearer {key}"})
    return pcm_to_wav(pcm, OPENAI_PCM_RATE)


# ── backend: ElevenLabs TTS ──────────────────────────────────────────

def tts_elevenlabs(script, text):
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key:
        raise SystemExit("elevenlabs backend: set the ELEVENLABS_API_KEY environment variable")
    voice = script.get("voice")
    if not voice:
        raise SystemExit("elevenlabs backend: script.json must have the 'voice' field "
                         "(voice_id of a profile or a library voice)")
    payload = {
        "text": text,
        "model_id": script.get("elevenlabs_model", "eleven_multilingual_v2"),
        "output_format": ELEVENLABS_PCM_FORMAT,   # PCM 24 kHz 16-bit mono
    }
    pcm = api_post(ELEVENLABS_TTS_URL.format(voice_id=voice), payload,
                   headers={"xi-api-key": key})
    return pcm_to_wav(pcm, OPENAI_PCM_RATE)


BACKENDS = {
    "voicebox": tts_voicebox,
    "openai": tts_openai,
    "elevenlabs": tts_elevenlabs,
}


def load_wav_bytes(data):
    """Validate/read a WAV: returns (sample_rate, n_channels, pcm bytes)."""
    buf = io.BytesIO(data)
    with wave.open(buf, "rb") as w:
        assert w.getsampwidth() == 2, "16-bit PCM only"
        assert w.getnchannels() == 1, "mono only"
        return w.getframerate(), w.getnchannels(), w.readframes(w.getnframes())


def concat_wavs(segments, pauses_ms, out_path, lead_in_ms=300, tail_ms=500):
    """Concatenate 16-bit mono segments at the same sample rate with silences."""
    sr = segments[0][0]
    silence = lambda ms: bytes(2 * sr * ms // 1000)

    with wave.open(str(out_path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(sr)
        out.writeframes(silence(lead_in_ms))
        for i, (r, _ch, pcm) in enumerate(segments):
            assert r == sr, "mismatched sample rates"
            out.writeframes(pcm)
            pause = tail_ms if i == len(segments) - 1 else pauses_ms
            if pause > 0:
                out.writeframes(silence(pause))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", required=True, help="script.json (narrated sections)")
    ap.add_argument("--outdir", required=True, help="output folder")
    ap.add_argument("--backend", choices=sorted(BACKENDS), default=None,
                    help="TTS backend (default: from script.json or 'voicebox')")
    ap.add_argument("--skip-existing", action="store_true",
                    help="do not regenerate sections already on disk")
    args = ap.parse_args()

    script = json.loads(Path(args.script).read_text(encoding="utf-8"))
    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)

    backend = args.backend or script.get("tts_backend", "voicebox")
    if backend not in BACKENDS:
        sys.exit(f"unknown backend: {backend} (available: {', '.join(sorted(BACKENDS))})")
    tts_fn = BACKENDS[backend]
    log(f"backend TTS: {backend}")

    pause_ms = script.get("pause_between_sections_ms", 400)

    sections_out = []
    segments = []

    for i, sec in enumerate(script["sections"]):
        sec_id = sec["id"]
        wav_path = outdir / f"{sec_id}.wav"
        log(f"[{i+1}/{len(script['sections'])}] generating '{sec_id}'...")

        if args.skip_existing and wav_path.exists():
            log(f"  using existing: {wav_path}")
            data = wav_path.read_bytes()
        else:
            data = tts_fn(script, sec["text"])
            wav_path.write_bytes(data)
            log(f"  audio saved: {wav_path} ({len(data)} bytes)")

        sr, ch, _pcm = load_wav_bytes(data)
        duration_ms = len(_pcm) * 1000 // (sr * ch * 2)
        segments.append((sr, ch, _pcm))
        entry = {"id": sec_id, "text": sec["text"],
                 "duration_ms": duration_ms}
        # propagate the mapping fields used by the retime (action_ids, ...)
        for extra in ("action_ids", "action_id_prefixes"):
            if sec.get(extra):
                entry[extra] = sec[extra]
        sections_out.append(entry)
        log(f"  duration: {duration_ms} ms")

    narration = outdir / "narration.wav"
    concat_wavs(segments, pause_ms, narration)
    log(f"narration.wav: {narration} ({narration.stat().st_size} bytes)")

    # absolute timestamps of the sections in the concatenated file
    cursor = 0
    lead_in_ms = 300
    for s in sections_out:
        s["start_ms"] = cursor
        s["end_ms"] = cursor + s["duration_ms"]
        cursor = s["end_ms"] + pause_ms
    total_ms = cursor - pause_ms + 500  # tail

    sections = {
        "sections": sections_out,
        "total_ms": total_ms,
        "pause_between_sections_ms": pause_ms,
        "sample_rate": segments[0][0],
        "lead_in_ms": lead_in_ms,
        "tail_ms": 500,
        "tts_backend": backend,
    }
    (outdir / "sections.json").write_text(
        json.dumps(sections, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"sections.json: {outdir / 'sections.json'}")
    print(json.dumps(sections, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
