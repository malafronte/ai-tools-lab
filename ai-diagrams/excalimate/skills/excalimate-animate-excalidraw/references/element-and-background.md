# Elements and background: stripping and sizing

Reference for preparing the Excalidraw elements and the background rectangle (Steps 2-3 of the skill).

## 1. Element stripping

Excalidraw elements have many properties. Reduce them to the minimal set Excalimate accepts:

```javascript
function stripElement(el) {
  const out = {
    id: el.id, type: el.type, x: el.x, y: el.y,
    width: el.width, height: el.height,
    strokeColor: el.strokeColor || '#1e1e1e',
    backgroundColor: el.backgroundColor || 'transparent',
    fillStyle: el.fillStyle || 'solid',
    strokeWidth: el.strokeWidth || 1,
    opacity: 100,  // MUST be 100, never change
    groupIds: el.groupIds || [],
    angle: el.angle || 0
  };
  if (el.type === 'text') {
    out.text = el.text; out.fontSize = el.fontSize || 16;
    out.fontFamily = el.fontFamily || 5;
    out.textAlign = el.textAlign || 'left';
    out.verticalAlign = el.verticalAlign || 'top';
  }
  if (el.type === 'arrow' || el.type === 'line') {
    out.points = el.points || [[0,0],[el.width, el.height]];
    if (el.type === 'arrow') out.endArrowhead = el.endArrowhead || null;
  }
  return out;
}
```

## 2. Background rectangle

Excalidraw's `appState.viewBackgroundColor` is **not rendered** by Excalimate. You need a background rectangle as the **first element** (lowest z-order):

```json
{
  "id": "__bg__",
  "type": "rectangle",
  "x": BG_X, "y": BG_Y, "width": BG_WIDTH, "height": BG_HEIGHT,
  "strokeColor": BG_COLOR, "backgroundColor": BG_COLOR,
  "fillStyle": "solid", "strokeWidth": 1, "opacity": 100,
  "groupIds": [], "angle": 0
}
```

### Sizing (W/H = output size, default 1920×1080)

- **Standard (static camera, scale 1.0)**: cover the camera frame's visible area. For a 16:9 frame of width W centered at (CX, CY): `x = CX - W/2`, `y = CY - (W×9/16)/2`, `width = W`, `height = W×9/16`. A background exactly as large as the visible area is sufficient.
- **Cinematic (camera pan/zoom)**: cover the **union of all visible areas** across ALL camera keyframe positions — the viewport moves beyond the static frame. Compute the extents:
  ```
  For each camera shot (translateX, translateY, scale):
    center_x = base_x + translateX
    center_y = base_y + translateY
    visible_width = base_width × scale      # base_width  = output width (default 1920)
    visible_height = base_height × scale    # base_height = output height (default 1080)
    bounds: left/right/top/bottom = center ± visible/2
  ```
  Take min left/top and max right/bottom over all shots, then add margin (100px+). Example with the Catppuccin diagram at 1920×1080 (base center 650,330): extents ≈ x[-720, 2020] y[-386, 1100] → background `x:-900, y:-600, width:3200, height:2000`. **Recompute for every project** — the numbers depend on the chosen scales and the content bounds.

- The background is **never animated** (no keyframes on it).

> **Critical rules**:
> - Element `opacity` must stay **100**: visibility is controlled only through animation keyframes (opacity property, values 0-1).
> - An undersized background produces **white borders** during pan/zoom; an oversized one is harmless but useless in the standard variant.
