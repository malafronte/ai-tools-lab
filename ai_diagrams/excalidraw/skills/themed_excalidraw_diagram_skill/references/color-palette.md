# Color Palette & Brand Style

**This is the single source of truth for all colors and brand-specific styles.** To customize diagrams for your own brand, edit this file — everything else in the skill is universal.

---

## Theme Resolution (decide which palette to use — read this first)

The skill supports **four themes**, all WCAG‑verified (strokes ≥ 3:1, text ≥ 4.5:1). Resolve the theme BEFORE picking any color, then read only the matching section below.

Available themes: **`light`** (default), **`dark`**, **`catppuccin-mocha`**, **`nord`**.

Resolve in this order (first match wins):

1. **Explicit keyword in the user's request** (highest priority). Scan the request:
   - `light` ← *"light"*, *"chiaro"*, *"chiara"*, *"giorno"*, *"tema chiaro"*, *"day"*
   - `dark` ← *"dark"*, *"scuro"*, *"scura"*, *"notte"*, *"dark mode"*, *"sfondo scuro"*, *"tema scuro"*, *"night"*, *"inverted"*
   - `catppuccin-mocha` ← *"catppuccin"*, *"catppuccino"*, *"mocha"*
   - `nord` ← *"nord"*
2. **Environment variable `EXCALIDRAW_THEME`** — one of `light` | `dark` | `catppuccin-mocha` | `nord`. Check with:
   - Bash: `echo "${EXCALIDRAW_THEME:-}"`
   - PowerShell: `echo $env:EXCALIDRAW_THEME`
3. **Persistent preference file** `~/.config/themed_excalidraw_diagram_skill/theme` — first line = one of the theme names above. Set once:
   - Bash: `mkdir -p ~/.config/themed_excalidraw_diagram_skill && echo catppuccin-mocha > ~/.config/themed_excalidraw_diagram_skill/theme`
   - PowerShell: `New-Item -ItemType Directory -Force "$HOME\.config\themed_excalidraw_diagram_skill" | Out-Null; Set-Content "$HOME\.config\themed_excalidraw_diagram_skill\theme" "catppuccin-mocha"`
4. **Default: `light`.**

After resolving, **state the theme in one line** (e.g. `Theme: catppuccin-mocha (from keyword)`), then use ONLY that theme's colors. Never mix themes in one diagram.

**When the theme is NOT `light`, you MUST set `appState.viewBackgroundColor` to that theme's Canvas color** — otherwise dark/colored elements render on a white background.

> Note: Catppuccin Latte was considered and rejected — its aurora colors fail WCAG on the Latte base without being altered, so it is not offered.

---

## Universal rule: Evidence panel border

Evidence artifacts (code snippets, data examples) are rectangles. **They ALWAYS carry a border stroke**, not just a fill. On dark themes the panel's fill is darker than the canvas and would be invisible without the border — the border is what defines the panel. Use each theme's `Evidence → border` color as the rectangle `strokeColor`, and `Evidence → bg` as `backgroundColor`. Code/JSON text sits on top using the theme's `Evidence → text` color.

---

## Theme: `light` (default — Tailwind)

### Canvas

| Property | Value |
|----------|-------|
| Canvas background | `#ffffff` |

### Shape Colors (Semantic)

| Semantic Purpose | Fill | Stroke |
|------------------|------|--------|
| Primary/Neutral | `#3b82f6` | `#1e3a5f` |
| Secondary | `#60a5fa` | `#1e3a5f` |
| Tertiary | `#93c5fd` | `#1e3a5f` |
| Start/Trigger | `#fed7aa` | `#c2410c` |
| End/Success | `#a7f3d0` | `#047857` |
| Warning/Reset | `#fee2e2` | `#dc2626` |
| Decision | `#fef3c7` | `#b45309` |
| AI/LLM | `#ddd6fe` | `#6d28d9` |
| Inactive/Disabled | `#dbeafe` | `#1e40af` (use dashed stroke) |
| Error | `#fecaca` | `#b91c1c` |

**Rule**: Always pair a darker stroke with a lighter fill for contrast.

### Text Colors (Hierarchy)

| Level | Color |
|-------|-------|
| Title | `#1e40af` |
| Subtitle | `#2563eb` |
| Body/Detail | `#475569` |
| Inside dark fills | `#ffffff` |

### Evidence

| Element | Value |
|---------|-------|
| Background | `#1e293b` |
| Border | `#1e293b` |
| Text (JSON/data) | `#22c55e` (code uses syntax colors) |

### Stroke & Line Colors

| Element | Color |
|---------|-------|
| Arrows | Source element's stroke color |
| Structural lines | `#1e3a5f` or `#64748b` |
| Marker dots (fill + stroke) | `#3b82f6` |

---

## Theme: `dark` (Tailwind)

### Canvas

| Property | Value |
|----------|-------|
| Canvas background | `#1e1e1e` |

### Shape Colors (Semantic)

| Semantic Purpose | Fill | Stroke |
|------------------|------|--------|
| Primary/Neutral | `transparent` | `#60a5fa` |
| Secondary | `transparent` | `#93c5fd` |
| Tertiary | `transparent` | `#bfdbfe` |
| Start/Trigger | `transparent` | `#fb923c` |
| End/Success | `transparent` | `#34d399` |
| Warning/Reset | `transparent` | `#f87171` |
| Decision | `transparent` | `#fbbf24` |
| AI/LLM | `transparent` | `#a78bfa` |
| Inactive/Disabled | `transparent` | `#94a3b8` (use dashed stroke) |
| Error | `transparent` | `#f87171` |

**Rules**: Default to transparent fills + bright strokes, `strokeWidth: 2`. To emphasize, use a near‑black tint of the stroke as fill (e.g. Primary → fill `#1e3a5f`). Never reuse a light‑theme light fill.

### Text Colors (Hierarchy)

| Level | Color |
|-------|-------|
| Title | `#ffffff` |
| Subtitle | `#e2e8f0` |
| Body/Detail | `#94a3b8` |
| Inside any non‑transparent fill | `#ffffff` |

### Evidence

| Element | Value |
|---------|-------|
| Background | `#0f172a` |
| Border | `#64748b` |
| Text (JSON/data) | `#4ade80` (code uses bright syntax colors) |

### Stroke & Line Colors

| Element | Color |
|---------|-------|
| Arrows | Source element's stroke color |
| Structural lines | `#94a3b8` or `#60a5fa` |
| Marker dots (fill + stroke) | `#60a5fa` |

---

## Theme: `catppuccin-mocha`

Catppuccin Mocha — soft dark theme, mostly AAA contrast. Pairs naturally with the Catppuccin Obsidian theme.

### Canvas

| Property | Value |
|----------|-------|
| Canvas background | `#1e1e2e` (Base) |

### Shape Colors (Semantic)

| Semantic Purpose | Fill | Stroke |
|------------------|------|--------|
| Primary/Neutral | `transparent` | `#89b4fa` (Blue) |
| Secondary | `transparent` | `#74c7ec` (Sapphire) |
| Tertiary | `transparent` | `#89dceb` (Sky) |
| Start/Trigger | `transparent` | `#fab387` (Peach) |
| End/Success | `transparent` | `#a6e3a1` (Green) |
| Warning/Reset | `transparent` | `#f38ba8` (Red) |
| Decision | `transparent` | `#f9e2af` (Yellow) |
| AI/LLM | `transparent` | `#cba6f7` (Mauve) |
| Inactive/Disabled | `transparent` | `#7f849c` (Overlay1, dashed) |
| Error | `transparent` | `#f38ba8` (Red) |

**Rules**: Transparent fills + bright strokes, `strokeWidth: 2`. To emphasize, use a dark surface tint as fill (e.g. Primary → fill `#313244` Surface0).

### Text Colors (Hierarchy)

| Level | Color |
|-------|-------|
| Title | `#cdd6f4` (Text) |
| Subtitle | `#bac2de` (Subtext1) |
| Body/Detail | `#a6adc8` (Subtext0) |
| Inside any non‑transparent fill | `#cdd6f4` |

### Evidence

| Element | Value |
|---------|-------|
| Background | `#11111b` (Crust) |
| Border | `#9399b2` (Overlay2) |
| Text (JSON/data) | `#a6e3a1` (Green) |

### Stroke & Line Colors

| Element | Color |
|---------|-------|
| Arrows | Source element's stroke color |
| Structural lines | `#a6adc8` or `#89b4fa` |
| Marker dots (fill + stroke) | `#89b4fa` |

---

## Theme: `nord`

Nord — cold blue/grey dark theme, native dark. Pairs naturally with the Nord Obsidian theme.

### Canvas

| Property | Value |
|----------|-------|
| Canvas background | `#2e3440` (Nord0) |

### Shape Colors (Semantic)

| Semantic Purpose | Fill | Stroke |
|------------------|------|--------|
| Primary/Neutral | `transparent` | `#81a1c1` (Nord9) |
| Secondary | `transparent` | `#88c0d0` (Nord8) |
| Tertiary | `transparent` | `#8fbcbb` (Nord7) |
| Start/Trigger | `transparent` | `#d08770` (Nord12) |
| End/Success | `transparent` | `#a3be8c` (Nord14) |
| Warning/Reset | `transparent` | `#bf616a` (Nord11) |
| Decision | `transparent` | `#ebcb8b` (Nord13) |
| AI/LLM | `transparent` | `#b48ead` (Nord15) |
| Inactive/Disabled | `transparent` | `#81a1c1` (Nord9, dashed) |
| Error | `transparent` | `#bf616a` (Nord11) |

**Rules**: Transparent fills + bright strokes, `strokeWidth: 2`. To emphasize, use a surface tint as fill (e.g. Primary → fill `#3b4252` Nord1).

### Text Colors (Hierarchy)

| Level | Color |
|-------|-------|
| Title | `#eceff4` (Nord6) |
| Subtitle | `#e5e9f0` (Nord5) |
| Body/Detail | `#d8dee9` (Nord4) |
| Inside any non‑transparent fill | `#eceff4` |

### Evidence

| Element | Value |
|---------|-------|
| Background | `#3b4252` (Nord1) |
| Border | `#81a1c1` (Nord9) |
| Text (JSON/data) | `#a3be8c` (Nord14) |

### Stroke & Line Colors

| Element | Color |
|---------|-------|
| Arrows | Source element's stroke color |
| Structural lines | `#d8dee9` or `#81a1c1` |
| Marker dots (fill + stroke) | `#81a1c1` |
