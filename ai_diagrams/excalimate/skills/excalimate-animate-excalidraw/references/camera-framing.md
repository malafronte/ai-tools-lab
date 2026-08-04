# Camera: framing, timing and hold keyframes

Reference for the cinematic variant (Steps 8-9 of the skill) and for the camera timing rules.

## 1. Scale direction

`scale < 1.0` = **zoom IN** (viewport shrinks, content appears larger)
`scale > 1.0` = **zoom OUT** (viewport grows, content appears smaller)

**Never use scale > 1.0 except for the initial/final full overview (scale = 1.0).**

## 2. Camera shot plan

One `add_camera_keyframes_batch` call with **scale < 1.0 for zoom in**. One arrival shot per section + holds for long sections:

```json
[
  // OPENING — WARNING: the keyframes at t=0 do NOT keep the full view still!
  // If the next keyframe has different values, the camera eases toward it for
  // the WHOLE opening. You need an explicit HOLD at ~2400ms with the same
  // full-view values (translate 0,0 / scale 1), BEFORE the first move:
  {"property": "translateX", "time": 2400, "value": 0, "easing": "easeInOut"},
  {"property": "translateY", "time": 2400, "value": 0, "easing": "easeInOut"},
  {"property": "scaleX", "time": 2400, "value": 1, "easing": "easeInOut"},
  {"property": "scaleY", "time": 2400, "value": 1, "easing": "easeInOut"},
  // Short zoom on the title (optional: arrival ~3000, hold ~3600):
  {"property": "translateX", "time": 3000, "value": TX, "easing": "easeInOut"},
  {"property": "translateY", "time": 3000, "value": TY, "easing": "easeInOut"},
  {"property": "scaleX", "time": 3000, "value": SCALE, "easing": "easeInOut"},
  {"property": "scaleY", "time": 3000, "value": SCALE, "easing": "easeInOut"},
  // ... repeat for every section
]
```

## 3. Framing math

For each section:

1. **Bounding box**: min/max x/y of all the elements in the section.
2. **Center**: `center_x = (min_x + max_x) / 2`, `center_y = (min_y + max_y) / 2`.
3. **Translate**: `translateX = center_x - camera_base_x`, `translateY = center_y - camera_base_y` (relative to the content centroid — independent of the output).
4. **Scale**: the bounding box must fit with ~20% margin:
   - `scale_x = bounding_width / (base_width × 0.8)`
   - `scale_y = bounding_height / (base_height × 0.8)`
   - `scale = max(scale_x, scale_y)` — the most restrictive (the largest)
   - then the zoom comfort factor: `gentle` = scale × 1.3 (less zoom, more margin), `moderate` = scale × 1.05 (tight). `base_width`/`base_height` = output size (default 1920×1080): with Full HD, section zooms typically land in **0.25-0.55** (NOT 0.55-0.78, which applied to the old 1340×754 frame).
5. **Check**: visible area = `base_width × scale` × `base_height × scale`; make sure the bounding box fits inside the area centered at `(base_x + translateX, base_y + translateY)`.

## 4. Camera timing

| Transition | Duration | Notes |
|---|---|---|
| Opening: full view | 2000-2700ms | Hold the full view (scale 1.0) while the title fades in — the viewer must read the title in context BEFORE any movement. Do not zoom onto the title immediately |
| Title zoom (optional) | 500-600ms | Only after the opening hold; brief close-up, then a 500-600ms hold |
| Section→section pan | 500-700ms | Smooth, easeInOut |
| Camera arrival vs content | -200-300ms | The camera must ARRIVE before the content starts fading in (arrival = content start - 200/300ms) |
| Hold (section viewing) | 2000-4600ms | Longer for rich sections; a HOLD keyframe is required if the gap > 1500ms |
| Closing | 3000ms total | After the LAST content: ~1000-1100ms hold + 1500-2000ms slow pullback. Without it, the video ends abruptly |

**Pacing checklist (from practice)**:
1. Full view with a readable title: 2+ seconds at the start
2. Every shot arrives BEFORE its section's content
3. Every section held long enough to read the text (2s minimum)
4. After the last text: ~1s hold + ~2s slow zoom-out — never end abruptly
5. Total clip = end of last content + ~3000ms

## 5. Hold keyframes

When a section stays visible > 1500ms before the next camera move, add a **hold keyframe** (same position, later time) to avoid drift:

```json
// Arrival at the section
{"property": "translateX", "time": 4100, "value": -410, "easing": "easeInOut"},
// HOLD (same values, different time)
{"property": "translateX", "time": 7300, "value": -410, "easing": "easeInOut"},
// Departure for the next section
{"property": "translateX", "time": 7900, "value": -380, "easing": "easeInOut"}
```

Without a hold, the easeInOut interpolation moves the camera slowly and continuously between distant keyframes.

**CRITICAL — the opening hold**: the same applies to the first move. The keyframes at t=0 (full view) do NOT keep the camera still: if the next keyframe has different values, the camera eases toward it for the whole opening. Always add an explicit hold at ~2400ms with the same values (translate 0,0 / scale 1) BEFORE the first move, so the title is readable in a truly static full view for 2+ seconds.
