# `unpaper-deck` skill — customized version

Installable package of the unpaper-deck skill, based on the official
[`agents/claude-skill`](https://github.com/unpaper-ai/unpaper-html/tree/main/agents)
kit from the `unpaper-ai/unpaper-html` repository (prompt v3, August 2026),
with this lab's customizations. The skill teaches the agent to **write**
decks in unPaper HTML (the authoring side); conversion and validation are
done with the `@unpaper/cli` CLI (see below).

## What it contains

```
skill/
├── README.md            ← this file
├── install.ps1          ← Windows installer (PowerShell)
├── install.sh           ← macOS/Linux installer (bash)
└── unpaper-deck/        ← the actual skill package
    ├── SKILL.md         ← instructions (MODIFIED: guided mode + local verification)
    ├── rules.md         ← format contract (generated upstream, do not edit)
    ├── README.md        ← upstream readme
    ├── templates/       ← 6 templates
    │   ├── slides.html                Standard "Soft Cards"
    │   ├── slides-consulting.html     Consulting / strategy
    │   ├── slides-design.html         Design (keynote)
    │   ├── slides-editorial.html      Editorial
    │   ├── slides-status.html         Status / steering
    │   └── slides-brand.html          COMPANY template "Slides template" (ADDED)
    └── tools/           ← verification tools (ADDED)
        ├── measure-overflow.py        measures slide overflow (scripts off, like the converter)
        └── pptx-image-size.ps1        checks image sizes in the converted .pptx
```

## Differences from upstream

1. **Guided mode in `SKILL.md`**: when the user asks for slides without a
   complete brief, the agent asks the unpaper.ai/create wizard questions —
   origin (new / replicate / reuse), kit (5 families), goal, usage, depth
   (Floor/Standard/Full), content, theme (conditional: asked ONLY for a new
   template; with replicate/reuse the look comes from the file) and
   patterns (optional, from the pattern library).
2. **Local validation and conversion**: the final step of the skill uses
   the `unpaper check` / `unpaper convert` CLI when installed, instead of
   sending the user back to the website.
3. **`templates/slides-brand.html`**: company template "Slides template"
   (white, black text, accent `#058DC7`, green secondary text `#158158`,
   logo on the cover), validated with `unpaper check --template` (11 checks
   OK). The cover is generic (logo, title, subtitle): author and course are
   added per deck on request.
4. **`tools/`**: overflow measurement (`measure-overflow.py`, requires a
   venv with playwright plus a local browser; it runs the page with scripts
   off, the converter's condition) and pptx image-size check
   (`pptx-image-size.ps1`, 1 px = 9525 EMU). Referenced from step 5b of
   `SKILL.md`.

## Requirements

- **Node ≥ 18** (for the CLI; the skill itself requires nothing).
- **`@unpaper/cli`** (recommended, for local validation and conversion):
  `npm install -g @unpaper/cli` (free for individual use).
- A local **Chrome/Chromium/Edge** (only for `convert`; discovery is
  automatic, override with `--browser` or `UNPAPER_BROWSER`).
- Without the CLI, use the web flow: the skill produces the HTML, which you
  paste at https://www.unpaper.ai (in-browser conversion, nothing is
  uploaded).

## Installation

### Windows (PowerShell)

```powershell
.\install.ps1
```

### macOS / Linux (bash)

```bash
chmod +x install.sh
./install.sh
```

### Manual

```bash
cp -R unpaper-deck ~/.claude/skills/unpaper-deck                  # Claude Code
cp -R unpaper-deck ~/.config/opencode/skills/unpaper-deck         # opencode
```

Then **restart** opencode and Claude Code (skills are read at startup).

## Usage

- `/unpaper-deck …` or any request for "slides", "deck",
  "presentation": the skill activates on its own and, without a brief,
  starts in guided mode.
- For the company look: step 0 → "reuse an unPaper template" →
  `slides-brand.html` (or simply "with the company look").

## Verification

```powershell
# 1. The package's company template is valid
unpaper check unpaper-deck\templates\slides-brand.html --template --family standard   # exit 0

# 2. Verification tools (require a venv with playwright)
& "…\python.exe" unpaper-deck\tools\measure-overflow.py deck.html
.\unpaper-deck\tools\pptx-image-size.ps1 -Pptx deck.pptx -Slide 1
```

## Updating from upstream

`rules.md` and the 5 starter templates are generated upstream
(`npm run agents:build` in the product); the source of truth is
https://www.unpaper.ai/llms-full.txt. `SKILL.md` is hand-written: the
"Guided mode" section is a local customization and must be re-applied after
any upstream update (as well as `slides-brand.html`).
