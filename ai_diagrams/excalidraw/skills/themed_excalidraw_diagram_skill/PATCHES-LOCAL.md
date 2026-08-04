# Local patches to the themed_excalidraw_diagram_skill

> **Last updated:** 2026-07-30
> **Upstream repo:** `coleam00/excalidraw-diagram-skill` @ commit `8646fcc` ("Better setup")
> **Why this file exists:** four skill files were modified locally to (A) make the PNG renderer work on Genna's Windows environment + network and (B) add multi-theme support with WCAG-verified contrast. These changes are **NOT** upstream and would be **lost on a `git pull`**. Keep this file handy to reapply them.
>
> The project documentation (what the skill does, how to use it, where diagrams are rendered) lives in the skill's `README.md`.

---

## Summary

Two groups of changes, on two separate dates:

- **Group A — Environment patches (2026-07-26):** the renderer loaded Excalidraw from `esm.sh` in headless Chromium and failed with a 404 on one dependency plus a too-short timeout. Fix: jsdelivr CDN + 120s timeout + logging.
- **Group B — Multi-theme + accessibility (2026-07-30):** added support for 4 themes (`light`, `dark`, `catppuccin-mocha`, `nord`) with WCAG-verified contrast, and fixed the renderer so it no longer forces a white background.

---

## Modified files (4)

| File | Group | Change |
|------|:------:|--------|
| `references/render_template.html` | A + B | A: CDN `esm.sh` → `cdn.jsdelivr.net/.../+esm`. B: removed `exportWithDarkMode=false` and the body `background:#ffffff` → now respects `viewBackgroundColor` |
| `references/render_excalidraw.py` | A | timeout 30s → 120s + console/pageerror listener |
| `references/color-palette.md` | B | rewritten: 4 selectable themes + Theme Resolution algorithm + universal evidence-panel border rule |
| `SKILL.md` | B | added "Theme" section (resolve theme before drawing) |

---

## Group A — Environment patches (2026-07-26)

### Patch A1 — `references/render_template.html` (CDN)

Replaces the Excalidraw module source (the `import` line).

**Before:**
```html
    import { exportToSvg } from "https://esm.sh/@excalidraw/excalidraw?bundle";
```

**After:**
```html
    import { exportToSvg } from "https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.18.1/+esm";
```

**Why:** esm.sh returned a 404 for `@braintree/sanitize-url@6.0.2/.../constants.mjs`, blocking the whole import. jsdelivr `+esm` serves a real bundle (~940 KB) with `exportToSvg` and resolves dependencies without 404s.

### Patch A2 — `references/render_excalidraw.py` (timeout + logging)

Raises the module-load timeout (30s → 120s) and captures the browser's console/pageerror messages.

**Before:**
```python
        # Load the template
        page.goto(template_url)

        # Wait for the ES module to load (imports from esm.sh)
        page.wait_for_function("window.__moduleReady === true", timeout=30000)
```

**After:**
```python
        # Capture browser console errors for diagnosis
        page.on("console", lambda msg: print(f"[browser {msg.type}]: {msg.text}", file=sys.stderr) if msg.type in ("error", "warning") else None)
        page.on("pageerror", lambda err: print(f"[pageerror]: {err}", file=sys.stderr))

        # Load the template
        page.goto(template_url)

        # Wait for the ES module to load (imports from esm.sh — slow first time, many submodules)
        page.wait_for_function("window.__moduleReady === true", timeout=120000)
```

---

## Group B — Multi-theme + accessibility (2026-07-30)

### Patch B1 — `references/render_template.html` (background no longer forced)

The renderer forced a white background in two places, making it impossible to visually validate diagrams with a dark theme.

**Before:**
```html
    body { background: #ffffff; overflow: hidden; }
```
```js
        // Force white background in appState
        appState.viewBackgroundColor = appState.viewBackgroundColor || "#ffffff";
        appState.exportWithDarkMode = false;
```

**After:**
```html
    body { overflow: hidden; }
```
```js
        // Respect the file's background color; fall back to white only when the
        // file does not specify one. Do NOT force exportWithDarkMode — leave it
        // undefined so Excalidraw honors whatever the file declares (dark themes
        // set viewBackgroundColor directly and rely on the dark color palette).
        appState.viewBackgroundColor = appState.viewBackgroundColor || "#ffffff";
```

**Why:** with dark themes the file's `viewBackgroundColor` is dark; forcing `exportWithDarkMode=false` and a white body made the PNG preview show light elements on a white background (invisible), and the agent "fixed" the diagram by ruining it. Now the renderer respects the declared color (white fallback only when absent).

### Patch B2 — `references/color-palette.md` (4 themes + resolution)

Not a linear patch but a **rewrite** of the file. The original palette (single, light-only) was replaced by a selectable-theme structure. Summary of the new content:

- **"Theme Resolution" section**: resolution algorithm (keyword in the request → `EXCALIDRAW_THEME` env var → file `~/.config/themed_excalidraw_diagram_skill/theme` → default `light`).
- **`light` theme** (default, Tailwind): behavior unchanged; subtitle bumped to `#2563eb` and body to `#475569` to reach AA/AAA (previously AA-large).
- **`dark` theme** (Tailwind): canvas `#1e1e1e`, transparent fills + vivid strokes, light text.
- **`catppuccin-mocha` theme**: canvas `#1e1e2e`, official Catppuccin Mocha palette.
- **`nord` theme**: canvas `#2e3440`, official Nord palette.
- **Universal rule**: evidence panels (code snippets) **always have a border** — in dark themes a bare fill is invisible against the canvas.

**Catppuccin Latte excluded**: its aurora colors fail WCAG contrast 7 times on the Base `#eff1f5` without being altered; it is not offered.

**Accessibility verification:** every palette was checked with a Python script (W3C contrast-ratio formula). Result: **0 failures** across the 4 themes (stroke ≥ 3:1, text ≥ 4.5:1). The verification script is available in the original session; the numeric values are reported in the project `README.md`.

> For color details, refer to the file itself: it is the single source of truth.

### Patch B3 — `SKILL.md` (Theme section)

Added a **"Theme (Light default; Dark / Catppuccin Mocha / Nord on demand)"** section right after "Customization", instructing the agent to resolve the theme before drawing and to set `appState.viewBackgroundColor` when the theme is not `light`.

---

## How to reapply after a `git pull`

A `git pull` upstream will restore the 4 files to their original state: the renderer will stop working (timeout / 404) **and** the themes will be lost. To restore everything:

**Option A — you kept a backup (recommended, 1 command):**
```bash
cd ~/.claude/skills/themed_excalidraw_diagram_skill
git stash        # before pulling: set local changes aside
git pull
git stash pop    # after pulling: reapply the changes (if no conflict)
```
If upstream touched the same lines, `stash pop` reports the conflict and you resolve it by hand using the **Before/After** blocks above.

**Option B — reinstall from the ready-made package:**
If you have the skill folder `themed_excalidraw_diagram_skill/` (see README), just copy it over the installation:
```bash
cp -rf themed_excalidraw_diagram_skill/* ~/.claude/skills/themed_excalidraw_diagram_skill/
```

**Option C — manual restore:** open the 4 files and reapply Patches A1, A2, B1 using the **Before/After** blocks; for B2 and B3 (rewrites) restore the files from the package.

**Verify it works again:**
```bash
cd ~/.claude/skills/themed_excalidraw_diagram_skill/references
uv run python render_excalidraw.py "<path-to-a-file>.excalidraw"
# should produce a .png without errors (a warning "Failed to use workers for subsetting" is OK)
```

---

## Notes

- **Non-blocking warning:** every render shows
  `[browser error]: Failed to use workers for subsetting, falling back to the main thread...`
  This is a cross-origin fallback of the font-subsetting Worker — it does **not** block the render, the image comes out correct. It can be ignored.
- **Render time:** the first render after switching CDN is slow (~30-60s, module loading); subsequent ones are faster once Chromium caches the modules.
- **Unchanged prerequisites:** `uv sync` + `uv run playwright install chromium` in the `references/` folder remain valid.
- **Agent compatibility:** the changes are agent-neutral — they apply to Claude Code, OpenCode and any host that reads the skill. The installation is shared via symlink `~/.config/opencode/skills/themed_excalidraw_diagram_skill` → `~/.claude/skills/themed_excalidraw_diagram_skill`.
- If jsdelivr ever changes its API or the `0.18.1` version is removed, a tested alternative is pinning a different version: `https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@<ver>/+esm`.
