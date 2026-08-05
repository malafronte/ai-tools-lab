# Themed Excalidraw Diagram Skill — guide and package

This folder **is the skill** `themed_excalidraw_diagram_skill`: a variation of the **[excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill)** by `coleam00` with **multi-theme support** (4 WCAG-verified themes) and **environment patches** for the PNG renderer. Here you'll find usage docs, the full list of **changes** applied, and the package itself, ready to install. The author's video shows the original skill in action on YouTube: [Build BEAUTIFUL Diagrams with Claude Code (Full Workflow)](https://youtu.be/m3fqyXZ4k4I?si=Zolfd7GWC99yEnuj).

The diagrams the skill generates are `.excalidraw` files (standard JSON) that can be rendered and edited in **Obsidian** (Excalidraw plugin), **VS Code** (Excalidraw extension) or on the web app **excalidraw.com**.

---

## Table of contents

- [Themed Excalidraw Diagram Skill — guide and package](#themed-excalidraw-diagram-skill--guide-and-package)
  - [Table of contents](#table-of-contents)
  - [What this skill is](#what-this-skill-is)
  - [How to use](#how-to-use)
  - [Where to render the diagrams](#where-to-render-the-diagrams)
  - [Installation](#installation)
  - [Local changes applied](#local-changes-applied)
    - [A. Environment patches (2026-07-26) — pre-existing](#a-environment-patches-2026-07-26--pre-existing)
    - [B. Multi-theme + accessibility (2026-07-30)](#b-multi-theme--accessibility-2026-07-30)
    - [How to switch themes](#how-to-switch-themes)
  - [Themes and color palettes (detail)](#themes-and-color-palettes-detail)
    - [Overview](#overview)
    - [`light` theme (default — Tailwind)](#light-theme-default--tailwind)
    - [`dark` theme (Tailwind)](#dark-theme-tailwind)
    - [`catppuccin-mocha` theme](#catppuccin-mocha-theme)
    - [`nord` theme](#nord-theme)
  - [Structure of this folder](#structure-of-this-folder)

---

## What this skill is

The base is [coleam00/excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill) (≈4.3k★, upstream reference commit `8646fcc` "Better setup"), a **coding-agent skill** (Claude Code, OpenCode and any agent that reads `.claude/skills/` or equivalent) that generates Excalidraw diagrams from a natural-language description.

The distinctive point, stated by the author: diagrams must **argue visually**, not just display information. Every shape mirrors the concept it represents (fan-out for one-to-many, timeline for sequences, convergence for aggregation, etc.) instead of being a uniform grid of cards.

This variation (`themed_excalidraw_diagram_skill`) adds to the original:

- **4 selectable themes** with WCAG-verified contrast: `light` (default), `dark`, `catppuccin-mocha`, `nord` — resolved from a keyword in the prompt, an environment variable or a preference file (details: [How to switch themes](#how-to-switch-themes)).
- **Renderer patches** to make the PNG renderer work on Windows/specific networks and to respect the background color declared by the file (dark themes are no longer ruined during validation).
- **All changes documented** in `PATCHES-LOCAL.md`, because a `git pull` upstream would restore the files to their original state and everything would be lost.

Original features kept:

- **Evidence artifacts**: in technical diagrams, real code snippets and concrete JSON payloads are embedded.
- **Built-in visual validation**: a Playwright-based pipeline renders the diagram to PNG, lets the agent *see* its own output, and fixes layout issues (overlapping text, misaligned arrows, unbalanced spacing) in a loop before delivering.
- **Brand-customizable**: all colors live in a single file (`references/color-palette.md`).

---

## How to use

1. **Install** the skill into your agent's skills directory (`.claude/skills/themed_excalidraw_diagram_skill` for Claude Code / OpenCode).
2. **Set up the renderer** (one-time):
   ```bash
   cd .claude/skills/themed_excalidraw_diagram_skill/references
   uv sync
   uv run playwright install chromium
   ```
3. **Ask the coding agent** to create a diagram, in natural language:
   > *"Create an Excalidraw diagram showing how the AG-UI protocol streams events from an AI agent to a frontend UI"*

The skill handles everything else: mapping concepts to visual patterns, generating the Excalidraw JSON, rendering to PNG and the visual-validation loop. The result is a `.excalidraw` file (plus an optional PNG preview).

To customize colors, edit `references/color-palette.md`: a single file, everything else in the skill is universal design methodology.

---

## Where to render the diagrams

The `.excalidraw` file produced by the skill is standard JSON and therefore **portable**. It can be opened, viewed and edited in three environments:

| Environment | How | Notes |
|---|---|---|
| **Obsidian** | Community plugin **Excalidraw** (by Zsolt Viczián, repo `zsviczian/obsidian-excalidraw`) | `.excalidraw` files open natively in the vault, can be embedded in Markdown notes, and the plugin has a *«Match Excalidraw theme to Obsidian theme»* option that makes the background follow the vault theme. |
| **VS Code** | **Excalidraw** extension (search «Excalidraw» in the Marketplace) | Visual editor with built-in preview; handy for quick edits without leaving the editor. |
| **excalidraw.com** | Official web app at **excalidraw.com** | Import/load the `.excalidraw` file in the browser, edit with the full editor and re-export to PNG/SVG/PDF. No installation. |

> The skill's internal **visual-validation pipeline** (Playwright → PNG) is separate and only serves the agent to *self-correct* during generation; it is not the user's final view, which happens in one of the three environments above.

---

## Installation

The `themed_excalidraw_diagram_skill/` folder **is the package**: it contains the skill already modified and ready (SKILL.md with `name: themed_excalidraw_diagram_skill`, references, PATCHES-LOCAL.md).

**On Claude Code / OpenCode** (they read `.claude/skills/`):
```bash
# from the parent folder that contains themed_excalidraw_diagram_skill
cp -r themed_excalidraw_diagram_skill ~/.claude/skills/themed_excalidraw_diagram_skill
```

**PowerShell (Windows):**
```powershell
Copy-Item -Recurse "themed_excalidraw_diagram_skill" "$HOME\.claude\skills\themed_excalidraw_diagram_skill"
```

Then the renderer setup (one-time):
```bash
cd ~/.claude/skills/themed_excalidraw_diagram_skill/references
uv sync
uv run playwright install chromium
```

> OpenCode note: the skill is already shared via symlink `~/.config/opencode/skills/themed_excalidraw_diagram_skill` → `~/.claude/skills/themed_excalidraw_diagram_skill`, so a single installation covers both agents.

After installing, it is **essential to keep `PATCHES-LOCAL.md`**: a `git pull` upstream would restore the files to their original state, the renderer would stop working (timeout/404) and the themes would be lost. The file explains how to reapply everything.

---

## Local changes applied

The skill diverges from upstream in **two groups of changes**, documented in `PATCHES-LOCAL.md`. Summary:

### A. Environment patches (2026-07-26) — pre-existing

To make the PNG renderer work on a Windows environment + specific network:

| File | Change | Why |
|---|---|---|
| `references/render_template.html` | CDN `esm.sh` → `cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.18.1/+esm` | `esm.sh` returned a 404 on `@braintree/sanitize-url`, blocking the import; jsdelivr serves a real bundle without 404s |
| `references/render_excalidraw.py` | module-load timeout 30s → 120s + console/pageerror listener | loading the ~20 submodules exceeded 30s; errors were not visible |

### B. Multi-theme + accessibility (2026-07-30)

Added **theme** management (light/dark and beyond) with **WCAG-verified** contrast, and fixed the renderer so it no longer forces a white background.

| File | Change | Detail |
|---|---|---|
| `references/render_template.html` | Removed `appState.exportWithDarkMode = false` and the hardcoded `background:#ffffff` on the body | The renderer now **respects** the file's `appState.viewBackgroundColor` (white fallback only if absent). Before it always forced white → dark diagrams looked ruined during validation. |
| `references/color-palette.md` | Rewritten with **4 selectable themes** + resolution algorithm + universal evidence-border rule | Themes: `light` (default, behavior unchanged), `dark`, `catppuccin-mocha`, `nord`. Resolution: keyword in the request → `EXCALIDRAW_THEME` env var → file `~/.config/themed_excalidraw_diagram_skill/theme` → default `light`. |
| `SKILL.md` | Added **"Theme"** section | Instructs the agent to resolve the theme before drawing and to set `viewBackgroundColor`. |

**Accessibility verification (WCAG 2.1):** each palette was verified with a Python script computing the contrast ratio with the W3C formula. Result: **0 failures** across the 4 shipped themes (stroke ≥ 3:1, text ≥ 4.5:1). **Catppuccin Latte was excluded** because its aurora colors fail 7 times on Base `#eff1f5` without being altered. Specific fixes applied: universal evidence-panel border (in dark themes a bare fill is invisible against the canvas), light-theme subtitle/body moved from AA-large to full AA/AAA, Inactive colors handled via dashed strokeStyle.

### How to switch themes

- **In the prompt** (recommended, per-diagram): just say *"make me a catppuccin diagram"* / *"in nord theme"* / *"dark"*. The skill detects the keyword.
- **Per session**: `export EXCALIDRAW_THEME=nord` (Bash) · `$env:EXCALIDRAW_THEME = "nord"` (PowerShell).
- **Persistent**: first line of the file `~/.config/themed_excalidraw_diagram_skill/theme`.
- **Default**: `light` (behavior unchanged unless you ask otherwise).
- **Re-theme an existing diagram** without redrawing it: `uv run python references/retheme_excalidraw.py input.excalidraw --to nord` (see the *Re-theming an Existing Diagram* section in `SKILL.md`).
- **Use community libraries** (cloud/network/logos/math symbols): `uv run python references/library.py search "kubernetes"`, then `fetch` + `merge` (see the *Using External Libraries* section in `SKILL.md`).

---

## Themes and color palettes (detail)

The skill supports **four themes**, all verified for accessibility (WCAG 2.1 contrast ratio: stroke ≥ 3:1, text ≥ 4.5:1). The full palette of each is in `references/color-palette.md`; below is the detail.

### Overview

| Theme | Canvas | Palette origin | Feature | Minimum contrast |
|---|---|---|---|---|
| `light` | `#ffffff` | Tailwind CSS | light fills + dark strokes (default, unchanged) | stroke 4.83:1 · text 5.17:1 (AA) |
| `dark` | `#1e1e1e` | Tailwind CSS (400/500 variants) | transparent fills + vivid strokes | stroke 6.03:1 · text 6.50:1 (AA) |
| `catppuccin-mocha` | `#1e1e2e` | Catppuccin — Mocha flavor | soft dark, almost all AAA | stroke 4.44:1 · text 7.37:1 (AAA) |
| `nord` | `#2e3440` | Nord | cold blue/grey dark, natively dark | stroke 3.05:1 · text 9.25:1 (AAA) |

> **Catppuccin Latte excluded**: its aurora colors fail WCAG contrast 7 times on Base `#eff1f5` without being altered, so it is not offered. For the dark themes, same-named **Obsidian themes** (Catppuccin, Nord) exist as community CSS: installing them makes the diagrams blend visually with the app.

### `light` theme (default — Tailwind)

Canvas `#ffffff`. Dark stroke + light fill (rule: darker stroke + lighter fill).

| Semantic purpose | Fill | Stroke |
|---|---|---|
| Primary / Neutral | `#3b82f6` | `#1e3a5f` |
| Secondary | `#60a5fa` | `#1e3a5f` |
| Tertiary | `#93c5fd` | `#1e3a5f` |
| Start / Trigger | `#fed7aa` | `#c2410c` |
| End / Success | `#a7f3d0` | `#047857` |
| Warning / Reset | `#fee2e2` | `#dc2626` |
| Decision | `#fef3c7` | `#b45309` |
| AI / LLM | `#ddd6fe` | `#6d28d9` |
| Inactive / Disabled | `#dbeafe` | `#1e40af` (dashed) |
| Error | `#fecaca` | `#b91c1c` |

Text: Title `#1e40af` · Subtitle `#2563eb` · Body `#475569` · on dark fill `#ffffff`
Evidence: bg `#1e293b` · border `#1e293b` · text `#22c55e`

### `dark` theme (Tailwind)

Canvas `#1e1e1e`. **All fills are `transparent`** (clean look), vivid strokes, `strokeWidth: 2`.

| Semantic purpose | Stroke |
|---|---|
| Primary / Neutral | `#60a5fa` |
| Secondary | `#93c5fd` |
| Tertiary | `#bfdbfe` |
| Start / Trigger | `#fb923c` |
| End / Success | `#34d399` |
| Warning / Reset | `#f87171` |
| Decision | `#fbbf24` |
| AI / LLM | `#a78bfa` |
| Inactive / Disabled | `#94a3b8` (dashed) |
| Error | `#f87171` |

Text: Title `#ffffff` · Subtitle `#e2e8f0` · Body `#94a3b8`
Evidence: bg `#0f172a` · border `#64748b` · text `#4ade80`
*To highlight a shape: fill with a near-black tint of the stroke (e.g. Primary → fill `#1e3a5f`).*

### `catppuccin-mocha` theme

Canvas `#1e1e2e` (Base). Transparent fills, Catppuccin Mocha strokes.

| Semantic purpose | Stroke (Catppuccin name) |
|---|---|
| Primary / Neutral | `#89b4fa` (Blue) |
| Secondary | `#74c7ec` (Sapphire) |
| Tertiary | `#89dceb` (Sky) |
| Start / Trigger | `#fab387` (Peach) |
| End / Success | `#a6e3a1` (Green) |
| Warning / Reset | `#f38ba8` (Red) |
| Decision | `#f9e2af` (Yellow) |
| AI / LLM | `#cba6f7` (Mauve) |
| Inactive / Disabled | `#7f849c` (Overlay1, dashed) |
| Error | `#f38ba8` (Red) |

Text: Title `#cdd6f4` (Text) · Subtitle `#bac2de` (Subtext1) · Body `#a6adc8` (Subtext0)
Evidence: bg `#11111b` (Crust) · border `#9399b2` (Overlay2) · text `#a6e3a1` (Green)

### `nord` theme

Canvas `#2e3440` (Nord0). Transparent fills, Nord strokes.

| Semantic purpose | Stroke (Nord name) |
|---|---|
| Primary / Neutral | `#81a1c1` (Nord9) |
| Secondary | `#88c0d0` (Nord8) |
| Tertiary | `#8fbcbb` (Nord7) |
| Start / Trigger | `#d08770` (Nord12) |
| End / Success | `#a3be8c` (Nord14) |
| Warning / Reset | `#bf616a` (Nord11) |
| Decision | `#ebcb8b` (Nord13) |
| AI / LLM | `#b48ead` (Nord15) |
| Inactive / Disabled | `#81a1c1` (Nord9, dashed) |
| Error | `#bf616a` (Nord11) |

Text: Title `#eceff4` (Nord6) · Subtitle `#e5e9f0` (Nord5) · Body `#d8dee9` (Nord4)
Evidence: bg `#3b4252` (Nord1) · border `#81a1c1` (Nord9) · text `#a3be8c` (Nord14)
*Note: Warning/Error `#bf616a` is at the minimum limit (3.05:1) — it is Nord's official red.*

---

## Structure of this folder

```
ai-diagrams/
└── themed_excalidraw_diagram_skill/        # this folder IS the skill
    ├── SKILL.md                            # methodology + Theme section (modified)
    ├── README.md                           # this document
    ├── PATCHES-LOCAL.md                    # full list of all patches (environment + multi-theme)
    ├── .gitignore
    ├── references/
    │   ├── color-palette.md                # 4 WCAG-verified themes (rewritten)
    │   ├── element-templates.md            # element JSON templates (original)
    │   ├── json-schema.md                  # Excalidraw format reference (original)
    │   ├── render_excalidraw.py            # PNG renderer (timeout+logging, modified)
    │   ├── render_template.html            # browser template (CDN + background, modified)
    │   └── pyproject.toml                  # Python dependencies (playwright, original)
    └── test_diagrams/                      # test files for the 4 themes (.excalidraw + .png)
```

Not included (regenerated or not needed by the package): `.git/`, `.venv/`, `uv.lock`, `__pycache__/`.
