# MP4 export and final mux

Reference for Phases 5-6: how `animation.mp4` is obtained (automatic or manual) and how `final.mp4` is produced with the synchronized audio.

## 1. Why the export goes through the browser

MP4/WebM export uses the **WebCodecs API**, which only exists inside a browser: neither the Python scripts nor the MCP server can render video. Rendering happens 100% on the client machine; Cloudflare (app.excalimate.com) only serves static assets.

## 2. Configuration matrix

| Playwright venv | Local build | Network | Export mode |
|---|---|---|---|
| ✅ | ✅ | — | **local automatic** (pinned, offline) — recommended |
| ✅ | ❌ | ✅ | **online automatic** (`--base-url https://app.excalimate.com`) |
| ❌ | — | — | **manual** in the browser |

## 3. Prerequisites for the automatic export

```powershell
# skill venv with Playwright + Chromium (one-time)
cd .claude\skills\excalimate-narrated-video
uv venv .venv
uv pip install --python .venv playwright
.\.venv\Scripts\python.exe -m playwright install chromium

# local app build (optional, for local mode)
git clone https://github.com/excalimate/excalimate.git   # e.g. C:\Users\genna\source\repos\excalimate
cd excalimate && npm install                             # ~1-2 GB
npm run dev                                              # → http://localhost:5173
```

The dev server points at the workspace sources (`vite.config.ts` aliases them), so there is no need to compile the packages.

## 4. Automatic export — `scripts/export_video.py`

```powershell
# local mode (the script runs npm run dev if --repo is passed and the server is not responding)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --repo C:\Users\genna\source\repos\excalimate

# online mode (no local build; requires network)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --base-url https://app.excalimate.com
```

| Flag | Default | Notes |
|---|---|---|
| `--project` | — | retimed `.excalimate.json` V2 project |
| `--out` | — | destination MP4 file |
| `--base-url` | `http://localhost:5173` | local app or `https://app.excalimate.com` |
| `--repo` | — | excalimate repo folder: runs `npm run dev` if the server is not running |
| `--headless` | off | experimental: in headless the H.264 WebCodecs encode can crash |
| `--timeout-ms` | 900000 | download timeout (long export) |

**Behavior**:
1. readiness check of the base URL (browser User-Agent: Cloudflare blocks non-browser UAs with 403); starts the dev server if needed;
2. Chromium **headed** (headless can crash during the encode; a desktop session is required);
3. closes the privacy consent banner ("Use required only");
4. File → Open → project loading (waits for the "Animation loaded" notification);
5. Export → Video tab → wait for the preflight (button enabled) → **Export MP4** (quality `high`; 1920×1080 resolution for 16:9 projects — `EXPORT_WIDTHS` of the app);
6. captures the download (`<project name>.mp4`) → saves it to `--out`.

The downloaded file is **silent** (video only). A Full HD export of ~60 s typically takes 2-5 minutes (software encoder).

**Online mode** — caveats: requires network; the online version can change and break the selectors (the local build is pinned). Import/export stay client-side: the project content never leaves the machine, analytics is declined by consent. Output verified byte-identical to the local build.

## 5. Manual export (without the Playwright venv)

1. Local app (if installed, `http://localhost:5173`) or [app.excalimate.com](https://app.excalimate.com);
2. File → Import → retimed project → Play → Export → MP4 1920×1080;
3. save as `animation.mp4` in the `output_dir`.

## 6. Audio+video mux (Phase 6)

```powershell
# WITHOUT -shortest: the video (clipEnd) is longer than the audio (total_ms+tail)
# and must continue silent with the final pullback.
ffmpeg -y -i animation.mp4 -i narration.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart final.mp4
```

**Why no `-shortest`**: it would truncate the output to the shortest stream's duration (the audio, ~60 s), cutting the video's final pullback (~63 s). The audio already has a 500 ms tail and ends naturally.

**Verification**:

```powershell
ffprobe -v error -show_entries format=duration -show_entries stream=codec_type,codec_name final.mp4
```

| Check | Expected |
|---|---|
| video duration | `≥` audio duration (if shorter: extend the clip range and re-export) |
| streams | 2: video (h264) + audio (aac) |
| audio present from second 0 | spot check: `ffmpeg -i final.mp4 -t 2 -map 0:a:0 -af volumedetect -f null -` |

Voice/animation sync verification happens **only after the mux** (the export is silent): open `final.mp4` and check that reveals and camera match the narration. If the pacing is wrong, iterate from Phase 1 (text) or Phase 3 (pauses) without regenerating the audio (`--skip-existing`).

## 7. Export and mux troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| `Page crashed` during `export_video.py` | H.264 WebCodecs encode unstable in headless | use headed mode (default); `--headless` is experimental |
| `Export MP4 not enabled (preflight)` | WebCodecs/resources unavailable or failed estimate | the script saves `<out>.debug.png`; check the preflight messages in the UI |
| `local app unreachable` | dev server off or `npm install` missing in the repo | pass `--repo` for automatic startup; run `npm install` in the repo |
| no audio in `animation.mp4` | it's the Excalimate export: **always silent** | the mux (Phase 6) produces `final.mp4` with the audio |
| `final.mp4` without voice | opened the wrong file, or player that cannot decode AAC | check the streams with `ffprobe`; try another player |
| voice out of sync with reveals | retime timing not updated (same video) | re-run retime + re-export; the audio does not need regeneration |
| video shorter than audio | `clipEnd < total_ms + tail` | regenerate `sections.json` and re-retime; the export follows the clipEnd |
| white border on the sides during pan/zoom | background (`__bg__`) does not cover the union of visible areas | fix the background in the project (rule of `excalimate-animate-excalidraw`) — the retime does not touch elements |
| `Cannot find package '@excalimate/project-schema'` | `npm install` not run in `tools/` | `cd tools && npm install` |
| `Unsupported project version "missing"` | `version` is not the string `"2.0.0"` | fix the input project |
