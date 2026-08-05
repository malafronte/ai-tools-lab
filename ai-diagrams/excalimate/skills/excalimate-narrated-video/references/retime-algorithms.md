# Retime algorithms (`retime_project.py`)

Phase 3 reference: how action and camera timings are recomputed against the speech timestamps. Consult when diagnosing wrong timing or modifying the constants.

## 1. Timing constants

| Constant | Value | Meaning |
|---|---|---|
| `CAMERA_LEAD_MS` | 250 | the camera arrives on the shot 250 ms **before** the section's speech starts |
| `CAMERA_TAIL_MS` | 300 | the shot hold ends 300 ms **before** the speech ends |
| `FINAL_HOLD_MS` | 1000 | hold on the last section's view 1 s after the last word |
| `CLIP_TAIL_MS` | 3000 | `clipEnd = total_ms + 3000` (1 s hold + ~2 s pullback) |
| `DEFAULT_LEAD_IN_MS` | 300 | read from `sections.json` (`lead_in_ms`), used for the first reveal |
| `OPENING_TRANSITION_MS` | 400 | the opening hold ends this much **before** the first shot's arrival — prevents two keyframes sharing the same time (a same-time pair of different values makes the renderer interpolate the whole intro toward the first shot: drift + white borders) |
| `timeline.duration` | — | `clipEnd + 1000` |

## 2. Actions algorithm (fade)

For each section `S` with timestamps `[S.start_ms, S.end_ms]` and its actions `A₁…Aₙ` (grouped via `action_ids`):

1. **Original span**: `span_start = min(startMs)`, `span_end = max(startMs + durationMs + staggerMs × (n_targets − 1))` — includes the stagger tail.
2. **Scale factor**: `k = (S.end_ms − S.start_ms) / (span_end − span_start)`.
3. **New start of each action**: `new_start = base + (old_start − span_start) × k`, where `base = S.start_ms` (for the **first** section: `S.start_ms + lead_in + 100`, because the speech starts after the lead-in).
4. **Opacity keyframes regenerated** for each target: `(new_start + i × stagger, 0)` → `(new_start + i × stagger + duration, 1)`, easing `easeOut`; `startMode` forced to `absolute`.
5. **Action metadata rebuilt** for the V2 schema: `parameters: {}`, `ownership` (trackId, keyframeIds, startMs/endMs), `generatedHash` (md5 of the timing, 8 chars), `status: "managed"`.

## 3. Camera algorithm

### 3.1 Segmentation (`camera_segments`)

From the 4 `__camera_frame__` tracks (translateX, translateY, scaleX, scaleY), extract the unique sorted times; a new **segment** starts when **any** property changes value. Each segment = one shot: `{start, end, values, kfs}` where `end` is the time of the shot's **last keyframe** (not the next boundary — this keeps holds intact).

### 3.2 Assignment to sections (`middle[j] → sections[j]`, in order)

- `segs[0]` = **opening** (full view): window `[0, opening_end − OPENING_TRANSITION_MS]`, where `opening_end = start_ms(first section with a held shot) − 250`. Covers the intro narration. The 400 ms gap leaves the first shot's arrival keyframe (at `opening_end`) at a different time than the opening's last hold keyframe, so the renderer holds the full view during the whole intro instead of drifting toward the first shot.
- `segs[1…−2]` = intermediate shots, in order → section `j`. Discard rules (**absorbed** by the opening/previous section):
  - `A < 0` (arrival before the video start);
  - `A < prev_end` (overlap with the previous window — e.g. the title zoom, which falls inside the full view).
- `segs[−1]` = **closing** (final full view): window `[last_end + 1000, clip_end]`; before the pullback an **extended hold** is added at the last section's position (1 s after the last word) → the return to the full view is slow and cinematic.
- **Extension**: if between two held shots there are sections without a dedicated shot (same framing), the first shot's window extends to cover them (`B = max(B, end_ms(last uncovered) − 300)`).

### 3.3 Time interpolation

For each keyframe: `t_new = A + (t_old − a) × (B − A) / (b − a)` (linear within the window `[a,b] → [A,B]`). Position values (translate/scale) and easing are **unchanged** — the original project's framing is preserved, only the timings change.

## 4. Retime output

| V2 document section | Modified? | Detail |
|---|---|---|
| `version` | no | stays `"2.0.0"` |
| `metadata` | partial | `updatedAt` updated; `name` gets the `(speech-sync)` suffix |
| `scene` | **no** | elements, appState, files unchanged |
| `timeline.tracks` | yes | `opacity` tracks rewritten (new times + new keyframe ids, same track ids); `__camera_frame__` tracks rewritten (new times, same values/easing); other tracks intact |
| `timeline.duration` | yes | `clipEnd + 1000` |
| `playback` | yes | `clipStart = 0`, `clipEnd = total_ms + 3000`, `cameraFrame` unchanged |
| `authoring.actions` | yes | `absolute` times, `parameters`, `ownership`, `generatedHash`, `status: managed` regenerated |
| `authoring.documentRevision/timelineRevision` | yes | +1 |
| `preferredWorkspace` | no | unchanged |

## 5. Constraints and warnings

- **Order**: the order of the sections in `sections.json` must match the order of the camera shots (the camera follows the reveals). Violations → defined but potentially undesired behavior: verify by ear after the mux.
- `WARNING: N camera shots beyond the sections, absorbed` — extra shots discarded (ok if they are niches like the title zoom; otherwise review the structure).
- `WARNING: section 'X' without actions` — section with no mapped actions (narrated text but no dedicated reveal: may be intentional).
- `WARNING: action 'X' declared but not present in the project` — typo in `action_ids`.

## 6. Retime troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| `actions not assigned to any section: ...` | missing/incomplete `action_ids` | add every action id to a section of `script.json` |
| `action 'X' assigned to more than one section` | same id in two sections | remove the duplicate |
| `INVALID: ... time: Number must be >= 0` | camera keyframe with a negative time | reduce `CAMERA_LEAD_MS` or restructure the sections (the first section must not have dedicated shots) |
| reveal late relative to the voice | section with lots of text and few actions: the internal span expands | shorten the text or add reveals within the section |
| camera moving during the intro | no opening shot in the original project | check that the project has camera keyframes (the retime uses existing shots) |
