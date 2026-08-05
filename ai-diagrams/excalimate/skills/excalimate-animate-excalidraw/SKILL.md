---
name: excalimate-animate-excalidraw
description: >
  Transform an existing static .excalidraw diagram into an animated Excalimate presentation
  with sequential reveal and optional cinematic camera pan/zoom. Use when the user asks to
  "animate", "add animation to", or "create a presentation from" an Excalidraw file, or when
  they want to turn a static diagram into a narrated/animated video. Covers element stripping,
  V2 project export, camera framing math, and the full create→animate→export workflow via
  the Excalimate MCP server.
---

# Animate Excalidraw → Excalimate

## Overview

This skill converts a **static `.excalidraw` file** into an **animated Excalimate project** (`.excalimate.json` V2) with progressive element reveals and optional cinematic camera movements. The output is importable in [app.excalimate.com](https://app.excalimate.com) for playback and video export.

## Prerequisites

- The **Excalimate MCP server** must be connected (`@excalimate/mcp-server` in `opencode.json` with `type: "local"`, `command: ["npx", "-y", "@excalimate/mcp-server", "--stdio"]`)
- The MCP tools (`excalimate_*`) must be available in the current session (requires OpenCode restart after config change)

## References

Detailed technical content lives in `references/` (consult it when you need the reference material):

| Document | Content | When to consult |
|---|---|---|
| [`references/element-and-background.md`](references/element-and-background.md) | stripping function, minimal element format, background calculation (standard and cinematic) | Steps 2-3 |
| [`references/camera-framing.md`](references/camera-framing.md) | scale direction, shot plan, framing math, timing, hold keyframes | Step 9 and the cinematic variant |
| [`references/output-sizing.md`](references/output-sizing.md) | centering, fill ratio, output choice, optimal input sizes | Step 4b, output choice |
| [`references/v2-project-format.md`](references/v2-project-format.md) | V2 structure, critical rules, checkpoint extraction, validation | Step 7, export |
| [`tools/`](tools/) | `reindex_project.mjs` (riallinea gli `index`), `validate_project.mjs` (codec ufficiale) | Step 7b, export |

## Workflow

### Step 1 — Read and analyze the source file

Read the `.excalidraw` file. Identify:
- The **logical structure**: sections, groups, title, subtitles
- The **element IDs** (use existing IDs from the file — they're already meaningful)
- The **bounding boxes** of each logical group (min/max x/y)
- The **background color** (from `appState.viewBackgroundColor` — this will NOT render in Excalimate and must be handled separately)
- Element **types**: text, rectangle, ellipse, arrow, line

### Step 2 — Strip elements to Excalimate format

Strip each element to the minimal set Excalimate accepts (`id`, `type`, `x`, `y`, `width`, `height`, `strokeColor`, `backgroundColor`, `fillStyle`, `strokeWidth`, `opacity: 100`, `groupIds`, `angle` + fields for text/arrow/line). Function and details: [`references/element-and-background.md`](references/element-and-background.md) §1.

### Step 3 — Add background rectangle

`appState.viewBackgroundColor` from Excalidraw is NOT rendered by Excalimate. Create a background rectangle as the **first element** (lowest z-order), sized to the camera window:
- **Standard** (static camera): cover exactly the visible area (`x = CX - W/2`, `y = CY - H/2`, `w = W`, `h = H`)
- **Cinematic**: cover the **union of all visible areas** across every camera keyframe position + margin (formula: [`references/element-and-background.md`](references/element-and-background.md) §2)

The background is **never animated**.

### Step 4 — Create scene and add elements

```
clear_scene
create_scene      → background + title (2-3 elements)
add_elements ×N   → remaining elements in logical groups (one call per section)
```

### Step 4b — Set the camera frame (BOTH variants)

The **output resolution follows the camera frame** (width × 16:9 height). Always call `set_camera_frame` with the configured output size — even for the standard variant, otherwise the server default (1280×720) applies:

```
set_camera_frame { x: CONTENT_CENTER_X, y: CONTENT_CENTER_Y, width: OUTPUT_WIDTH, aspectRatio: "16:9" }
```

- `OUTPUT_WIDTH` = configured output width (default **1920** for Full HD 1080p; height = width × 9/16 = 1080)
- Center on the diagram content centroid (NOT on the output center)
- Centering, fill ratio and output choice: [`references/output-sizing.md`](references/output-sizing.md)

### Step 5 — Define the reveal animation

Use `upsert_action_sequence` with **`fade` actions chained via `afterPrevious`**. This is the recommended V2 approach — one tool call, no manual keyframe math.

Define one action per logical reveal group:
```json
{
  "sequence": {
    "actions": [
      {
        "id": "reveal-title",
        "type": "fade",
        "targetIds": ["title1", "title2"],
        "timing": {
          "startMs": 200,
          "durationMs": 500,
          "staggerMs": 150,
          "startMode": "absolute"
        },
        "easing": "easeOut"
      },
      {
        "id": "section1-header",
        "type": "fade",
        "targetIds": ["h_filos"],
        "timing": {
          "startMs": 0,
          "durationMs": 400,
          "staggerMs": 0,
          "startMode": "afterPrevious"
        },
        "easing": "easeOut"
      }
      // ... more actions, all "afterPrevious"
    ]
  }
}
```

**Timing guidelines**:
- First action: `startMode: "absolute"`, `startMs: 200` (small initial delay)
- All subsequent actions: `startMode: "afterPrevious"` (auto-chains)
- Duration: 300-500ms per group (400 is a good default)
- Stagger within group: 70-120ms between elements
- Larger groups (5+ elements): stagger 70-80ms
- Smaller groups (2-3 elements): stagger 100-150ms

### Step 6 — Set clip range

Add 2-3 seconds at the end for reading time:
```
set_clip_range { start: 0, end: last_action_end_ms + 3000 }
```

### Step 7 — Validate and export

```
validate_project       → must return "valid V2"
save_checkpoint        → persist state
get_scene              → extract elements array
get_timeline           → extract timeline + authoring + playback
```

Then compose the V2 project document (structure, critical rules and checkpoint extraction: [`references/v2-project-format.md`](references/v2-project-format.md)).

### Step 7b — Re-align element order keys (`index`) BEFORE saving

The MCP server assigns sequential Excalidraw `index` values (`a0`, `a1`, … `aN`) to the scene elements. Excalidraw's order-key format (`fractional-indexing`) **rejects keys whose fractional part ends with `0`**: with more than ~62 elements the sequential keys reach 3+ characters and become invalid (`a90`, `a100`, `a110`, …). The app then fails to hydrate the scene (`invalid order key`) and shows an **infinite spinner** on import. Projects under ~62 elements never reach the 3-character keys, which hides the problem.

Always run the re-index tool on the composed file (idempotent — reports `changed 0` if already valid):

```
cd tools && npm install          # one-time (installs @excalimate/project-schema + fractional-indexing)
node tools\reindex_project.mjs <project>.excalimate.json     # fix + validate, refuses to save invalid
node tools\validate_project.mjs <project>.excalimate.json    # must print VALID
```

The tool regenerates every element's `index` with the canonical `generateNKeysBetween(null, null, n)` sequence (array order = z-order) using the same technique the app uses, then validates the result with the official codec.

---

## Cinematic variant (camera pan + zoom)

When the user requests a cinematic version, add camera keyframes that follow the reveal sequence. Framing math, shot plan and timing rules: [`references/camera-framing.md`](references/camera-framing.md).

### Step 8 — Set camera frame

```
set_camera_frame { x: CONTENT_CENTER_X, y: CONTENT_CENTER_Y, width: OUTPUT_WIDTH, aspectRatio: "16:9" }
```

Center on the diagram content centroid. `OUTPUT_WIDTH` is the configured output size (default **1920** = Full HD 1080p). The export resolution follows this frame.

### Step 9 — Add camera keyframes

Use `add_camera_keyframes_batch` with **scale < 1.0 for zoom IN** (see CRITICAL RULES below).

**Camera shot plan**: one arrival per section + hold keyframes for long sections.

**CRITICAL — the opening hold**: the t=0 keyframes do NOT keep the camera still. If the next keyframe has different values, the camera eases toward it for the WHOLE opening (continuous slow drift). You MUST add an explicit HOLD keyframe with the same full-view values (translate 0,0 / scale 1) at ~2400ms, THEN start the first camera move. Same principle for every section held >1500ms (hold keyframe: same position, later time).

**Pacing checklist (from practice)**:
1. Full view with title readable: 2+ seconds at start
2. Every camera shot arrives BEFORE its section's content starts
3. Every section held long enough to read its text (2s minimum)
4. After the final text: ~1s hold + ~2s slow zoom-out — never end abruptly
5. Total clip = last_content_end + ~3000ms

---

## Output size & input diagram dimensions (rendering guide)

Operational summary; details and formulas: [`references/output-sizing.md`](references/output-sizing.md).

- **Centering** = camera frame center on the content centroid (`((minX+maxX)/2, (minY+maxY)/2)`, excluding the oversized background). The content is never moved — the window aligns to it.
- **Fill ratio**: `fill = content_width / output_width`. Catppuccin (~1300 wide): ~68% at Full HD, ~100% at 1280×720, ~34% at 4K.
- **Output choice**: Full HD default (best balance, narrated pipeline); 1280×720 for light/fast or fill ≥90%; 4K only for 4K deliverables (~4× RAM/time).
- **Optimal input** for Full HD: content bbox ≈ **1600-1920 scene units** wide, aspect ≈ 16:9. Good: 1280-1600. Small (<1000): prefer 1280×720. Larger than output: crops at scale 1.0.
- **Text sizing**: at scale 1.0, `fontSize` ≈ output pixels (30px font ≈ 30px tall at full view). Small fonts (11-18px) become readable only when the camera zooms.

---

## V2 project file format

The exported `.excalimate.json` must match `@excalimate/project-schema` exactly (full structure, critical rules and examples: [`references/v2-project-format.md`](references/v2-project-format.md)).

**Critical rules (summary)**:
- `version` must be the STRING `"2.0.0"` (not number 2)
- `scene` is an OBJECT `{elements, appState, files}`, NOT a flat array
- `playback` uses `clipStart`/`clipEnd`, NOT `clipRange`
- `metadata` requires `id`, `name`, `createdAt`, `updatedAt` — all mandatory, ISO 8601 datetimes
- `scene.elements` items use `.passthrough()` (extra Excalidraw properties OK)
- `scene.elements[].index` must be a **valid Excalidraw order key** (fractional-indexing, no trailing `0` in the fractional part) — run `tools/reindex_project.mjs` to fix (Step 7b)
- All other schema sections use `.strict()` (no extra properties)

---

## CRITICAL RULES (learned from practice)

### 1. Camera scale direction

`scale < 1.0` = **zoom IN** (viewport shrinks, content appears larger)
`scale > 1.0` = **zoom OUT** (viewport grows, content appears smaller)

**Never use scale > 1.0 except for the initial/final full overview (scale = 1.0).**

### 2. Element opacity

**Never set `opacity` on elements** — it must remain `100`. Control visibility exclusively through animation keyframes (opacity property, values 0-1).

### 3. Background rectangle

Always add a background rectangle as the first element. Excalidraw's `appState.viewBackgroundColor` is not rendered by Excalimate. Sizing depends on the variant (W/H = configured output size, default 1920×1080):
- **Standard**: cover the camera frame visible area at scale 1.0 (`x = CX - W/2`, `y = CY - H/2`, `width = W`, `height = H`)
- **Cinematic**: cover the **union of all visible areas** across every camera keyframe position, plus margin — otherwise white borders appear during pan/zoom (formula: [`references/element-and-background.md`](references/element-and-background.md) §2)

### 4. Hold keyframes for long sections (and for the opening)

Without explicit hold keyframes, easeInOut interpolation causes slow camera drift between distant keyframes. Add hold keyframes when a section spans >1500ms between camera moves. **Also add an explicit hold at ~2400ms with full-view values before the first camera move** — the t=0 keyframes alone do NOT keep the camera still (details: [`references/camera-framing.md`](references/camera-framing.md) §5).

### 5. Export is browser-only

The MCP server cannot export video/GIF — rendering uses WebCodecs (browser API). The only CLI output is the V2 project JSON. For video: import in app.excalimate.com → Export (the `excalimate-narrated-video` skill automates the export).

### 6. Checkpoint extraction

`save_checkpoint` stores state in server memory only. To export the project:
1. Call `get_scene` → extract elements array
2. Call `get_timeline` → extract timeline, playback, authoring
3. Compose V2 project document with a script (Node.js or manual) — [references/v2-project-format.md](references/v2-project-format.md) §3

### 7. Element `index` (order key) validity

With more than ~62 elements the MCP server's sequential `a0`…`aN` indices reach 3+ characters and some become **invalid Excalidraw order keys** (fractional part ending with `0`, e.g. `a90`, `a100`, `a110`). The app fails to hydrate the scene (`invalid order key`) and shows an infinite spinner on import. Always run `tools/reindex_project.mjs` on the composed file (Step 7b) before handing it to the user.

---

## Parameters

When the user invokes this skill, determine:

| Parameter | Options | Default |
|-----------|---------|---------|
| **output_size** | `1920×1080` (Full HD) / `1280×720` (HD) / `3840×2160` (4K) / custom | **`1920×1080` (Full HD)** — sets the camera frame width (16:9); the export resolution follows it |
| **cinematic** | `true` / `false` | `false` (basic reveal only) |
| **zoom_level** | `gentle` (comfort factor 1.3×, less zoom) / `moderate` (1.05×, tight) | `gentle` |
| **reading_time** | ms at end for reading | 3000 |
| **stagger** | ms between elements in a group | 80 |
| **transition_speed** | ms per section transition | 600 |

---

## Speech sync mode (advanced)

For syncing the animation to narration audio, use the **`excalimate-narrated-video`** skill directly (script → TTS → retime → export → mux, with automatic retiming of actions and camera). For the full pipeline documentation (concepts, proposal, guide), see [`ai-diagrams/excalimate/README.md`](../../ai-diagrams/excalimate/README.md) (sections 6-7).

Key difference: switch from `afterPrevious` chaining to `startMode: "absolute"` with explicit `startMs` values matching speech timestamps.
