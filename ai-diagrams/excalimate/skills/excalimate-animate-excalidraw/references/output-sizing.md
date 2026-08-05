# Output size and input diagram dimensions

Reference for choosing the output, centering and evaluating the content (Step 4b and the sizing section of the skill).

## 1. How centering works

The camera frame is a **window in scene coordinates** (same units as the Excalidraw elements):

- `(x, y)` is the **CENTER** of the window, not a corner
- Size = `width` × 16:9 (e.g. 1920×1080 scene units for Full HD)
- At scale 1.0 the visible area is `[x ± width/2] × [y ± height/2]`; at export this window maps 1:1 to the output pixels
- **Centering = center the frame on the content centroid** (`((minX+maxX)/2, (minY+maxY)/2)` of the elements, excluding the oversized background). The content is never moved — the window aligns to it
- The empty margins around the content inside the window are covered by `__bg__` (which is why the background covers the WINDOW, not just the content)

## 2. Fill ratio

`fill = content_width / output_width` (at scale 1.0, full view). Examples with the Catppuccin diagram (~1300 wide):

| Output | Fill | Effect |
|---|---|---|
| 1920×1080 (Full HD) | ~68% | Content centered with empty margins; sections require zoom to fill the frame |
| 1280×720 (HD) | ~100% | Content fills the frame in full view; very little zoom needed |
| 3840×2160 (4K) | ~34% | Content looks small; deep zooms — only for 4K deliverables |

## 3. Output recommendations

| Output | When to use |
|---|---|
| **1920×1080 (default)** | Videos/presentations and the narrated pipeline (`excalimate-narrated-video`). Best quality/time/RAM trade-off |
| **1280×720** | Light presentations, fast exports, or content with fill ≥ 90% at Full HD (avoids upscaling tiny content) |
| **3840×2160** | Only if the final deliverable is 4K. ~4× the RAM and export time of Full HD; invisible gains on regular screens |

Rule: exporting larger than necessary wastes time and RAM; smaller forces upscaling in post. Align the output with the final use.

## 4. Optimal input sizes for Full HD

Count the **elements' bounding box** (the "canvas" of the .excalidraw file is not authoritative — only the element coordinates matter):

- **Optimal**: content ≈ **1600-1920 scene units** wide, aspect ≈ 16:9 → the full view fills the frame, minimal zoom on sections
- **Good**: 1280-1600 wide (fill 67-83%) → like the Catppuccin diagram; works well, sections need gentle zooms
- **Small** (< 1000): lots of empty background and deep zooms → prefer a 1280×720 output or widen the canvas
- **Larger than the output**: at scale 1.0 the full view crops content → larger output or a pan presentation

**Text**: at scale 1.0, `fontSize` in scene units ≈ output pixels (a 30px font in a Full HD window renders ~30px at full view). Small fonts (11-18px) become readable only when the camera zooms into sections — which is why content 1300-1600 wide with 12-30px fonts (like Catppuccin) is the sweet spot for Full HD.

## 5. Practical workflow

1. Compute the content bounding box from the file (Step 1 of the skill)
2. Compute `fill = content_width / output_width` for the candidate output
3. Choose the output: Full HD by default; smaller if fill ≈ 100%; larger only for 4K deliverables
4. Center the camera frame on the content centroid; size the background to the WINDOW (references/element-and-background.md)
