---
name: unpaper-deck
description: >
  Create a print-ready slide deck as ONE self-contained unPaper HTML file
  (16:9, 1280×720 per slide) that opens in any browser, prints to a
  pixel-perfect PDF, and converts to fully editable PowerPoint at unpaper.ai.
  Use when the user asks for slides, a deck, or a presentation. Invoke with
  `/unpaper-deck`.
user_invocable: true
---

# /unpaper-deck — write an unPaper HTML slide deck

Produce ONE complete, self-contained `.html` file. No PowerPoint libraries,
no headless browsers, no network fetches — this is a writing task. unPaper
(the website) does the HTML→PowerPoint conversion; you write the source.

## Guided mode (like unpaper.ai/create) — activation

When the user asks for slides, a deck or a presentation without a complete
brief, BEFORE writing ask the same questions as the site's wizard, in order
and with all the platform options:

0. **Origin** — where do we start from?
   - New template (platform starter, default)
   - Replicate an existing template (.pptx or .html): ask for the file; for
     a `.pptx` convert it to unPaper HTML first with `unpaper import
     file.pptx` (or unpaper.ai/import), for a non-unPaper `.html` use the
     re-skin (`unpaper templatize`, attaching the file)
   - Reuse an already available unPaper template (same style for many
     decks): ask for the file and use it as the base instead of the starter
     (recommended: `unpaper check <file> --template` before use). This
     skill ships `templates/slides-brand.html` (company template "Slides
     template", validated): use it when the user wants the company look

1. **Presentation type (kit)** — all 5 families:
   - standard — "Soft Cards": warm and light, rounded cards; the default
   - consulting — light, dense, evidence-led: action titles, tables, patterns C01-C37
   - design — near-black keynote, one idea per slide, large type
   - editorial — print-journal language: masthead, serif, folio
   - status — steering update: summary, RAG board, milestone, risk, ask

2. **Goal (outcome)** — explain (teach) · persuade · inform/update · propose/decide · document

3. **Usage** — live presentation (less text per slide, one idea per slide) · standalone reading (more text per slide is fine)

4. **Depth** — as on the site: Floor (any model: content in the base layouts) · Standard (the right element for every idea) · Full (treat the template as a design language: compositions beyond the catalogue, at least one signature slide)

5. **Content** — topic, audience, number of slides, language (default: the user's own; ask if unknown)

6. **Theme (look)** — ask ONLY if the origin in step 0 is "New template".
   When replicating or reusing an existing template, the look is already in
   the file (palette, font, logo, background): DO NOT ask about the theme,
   apply the reference's own look (data-theme / data-bg / data-accent /
   data-canvas / --custom-* / data-font / logo as in the file) and ask for
   an override only if the user explicitly requests one. Full site options
   (for a new template):
   - base: paper (default) · midnight · slate · white
   - background: plain (default) · grid · dots · gradient
   - accent: default (default) · gold · teal · blue · coral · violet
   - font: default (default) · modern · classic · technical · humanist
   - optional: logo on/off · header/footer/page numbers on/off
   Map onto data-theme / data-bg / data-accent / data-font / data-logo /
   data-header / data-footer / data-page-numbers on the `<html>` tag (never
   own CSS).

7. **Patterns** — ask whether to draw from the pattern library
   (https://www.unpaper.ai/patterns: 108 patterns in 5 families;
   machine-readable catalogue: https://www.unpaper.ai/patterns.json). If
   yes: by family or by ID (e.g. C05 action-title evidence, C10 KPI stat
   row). With the CLI installed, list the catalogue with `unpaper patterns
   [family|ID]`. The chosen slides follow those patterns as layout
   references.

Map the answers:

- origin → starting template (family starter, imported file, or reused unPaper template)
- kit → file in `templates/` (standard → `slides.html`, consulting → `slides-consulting.html`, etc.)
- goal + usage + depth → structure, density and polish level of the deck
- theme → `data-*` attributes on `<html>` (only when origin is a new template; with replicate/reuse the look comes from the reference file)
- patterns → slide layouts inspired by the library
- language → `lang` on `<html>` plus consistent `data-eyebrow` / `data-foot` / `data-ref`

If the user already answered some questions in their message, ask only for the missing ones.

## Workflow

1. **Pick a template** from `templates/` in this skill's directory, by the
   content's job — never by mood:
   - `slides.html` — Standard "Soft Cards": the default for anything general.
   - `slides-consulting.html` — dense, evidence-led business decks: analyses,
     recommendations, status reviews, anything with tables and charts.
   - `slides-design.html` — near-black keynote, ONE idea per slide: vision,
     launch, manifesto.
   - `slides-editorial.html` — print-journal style: research readouts,
     essays, long-form reports.
   - `slides-brand.html` — company template "Slides template": white,
     black text, blue accent #058DC7, green secondary text #158158, logo on
     the cover. Validated with `unpaper check --template` (standard base).
     Prefer it when the user wants the company look or a deck "like the
     others" (replicate). For generic requests without references, use
     `slides.html`.

2. **Read `rules.md`** in this skill's directory — completely, before
   writing. It is the contract; every rule is load-bearing for the
   PowerPoint conversion.

3. **Write the deck by EDITING the template.** Keep its `<style>` block,
   `@page` rule and `<script>` character-for-character. Keep the `<html>`
   data-attributes as they are. Change only the slide content: add, remove,
   reorder and rewrite `<section class="slide">` blocks following the
   template's own idioms. Give every slide speaker notes
   (`<aside class="notes">`). Settle the content first (topic, audience,
   storyline of action titles), then build the slides.

4. **Save** as `<kebab-case-topic>.html` in the working directory (or where
   the user asks).

5. **Self-check before finishing:** the file is complete from
   `<!doctype html>` through `</html>`; zero external URLs (no fonts, CSS,
   JS or images from the network); the template's style/@page/script are
   untouched; every slide has notes; charts carry `data-unpaper-chart` JSON;
   tables are real `<table>` elements; titles are full-sentence claims.

5b. **Local verification (if available):** with the CLI run `unpaper check
   deck.html` and `unpaper convert deck.html -o deck.pptx`. With the tools
   in `tools/` of this skill (they require a venv with playwright and a
   local browser): `tools/measure-overflow.py deck.html` measures the
   overflow of every slide with scripts off (the converter's condition:
   autofit does not apply), and after conversion
   `tools/pptx-image-size.ps1 -Pptx deck.pptx -Slide 1` verifies that
   images are the intended size (1 px = 9525 EMU). Fix any positive
   overflow or unexpected size before delivering.

6. **Tell the user** in one short block: open the file in a browser to
   review; Cmd/Ctrl+P prints a pixel-perfect 16:9 PDF; convert it to fully
   editable PowerPoint at unpaper.ai/html-to-pptx (client-side, nothing
   uploads); validate it anytime at unpaper.ai/check. If the `unpaper` CLI
   is installed, validate and convert locally instead: `unpaper check
   deck.html` then `unpaper convert deck.html -o deck.pptx`.

## Never

- Never fetch anything from the network or add external assets to the deck.
- Never use pptxgenjs or any slide/export tooling — the HTML file IS the
  deliverable.
- Never emit a fragment or truncate; if content overflows, make fewer,
  tighter slides.
- Never restyle the template's look attributes to your own taste.
