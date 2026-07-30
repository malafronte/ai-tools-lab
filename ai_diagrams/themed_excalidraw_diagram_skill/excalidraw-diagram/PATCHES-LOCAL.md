# Patch locali alla skill excalidraw-diagram

> **Ultimo aggiornamento:** 2026-07-30
> **Repo upstream:** `coleam00/excalidraw-diagram-skill` @ commit `8646fcc` ("Better setup")
> **Perché esiste questo file:** quattro file della skill sono stati modificati localmente per (A) far funzionare il renderer PNG sull'ambiente Windows + rete di Genna e (B) aggiungere il supporto multi‑tema con contrasti verificati WCAG. Queste modifiche **NON** sono upstream e verrebbero **perse con un `git pull`**. Tieni questo file a portata di mano per riapplicarle.
>
> La documentazione di progetto (cosa fa la skill, come si usa, dove si renderizzano i diagrammi) sta nel `README.md` della cartella genitore `themed_excalidraw_diagram_skill/`.

---

## Sintesi

Due gruppi di modifiche, in due date distinte:

- **Gruppo A — Patch ambientali (2026‑07‑26):** il renderer caricava Excalidraw da `esm.sh` in Chromium headless e falliva per 404 su una dipendenza + timeout troppo breve. Fix: CDN jsdelivr + timeout 120s + logging.
- **Gruppo B — Multi‑tema + accessibilità (2026‑07‑30):** aggiunto supporto a 4 temi (`light`, `dark`, `catppuccin-mocha`, `nord`) con contrasti verificati WCAG, e corretto il renderer perché non forzi più lo sfondo bianco.

---

## File modificati (4)

| File | Gruppo | Modifica |
|------|:------:|----------|
| `references/render_template.html` | A + B | A: CDN `esm.sh` → `cdn.jsdelivr.net/.../+esm`. B: rimosso `exportWithDarkMode=false` e `background:#ffffff` del body → ora rispetta `viewBackgroundColor` |
| `references/render_excalidraw.py` | A | timeout 30s → 120s + listener errori console/pageerror |
| `references/color-palette.md` | B | riscritto: 4 temi selezionabili + algoritmo Theme Resolution + regola universale del bordo evidence panel |
| `SKILL.md` | B | aggiunta sezione "Theme" (risoluzione tema prima di disegnare) |

---

## Gruppo A — Patch ambientali (2026‑07‑26)

### Patch A1 — `references/render_template.html` (CDN)

Sostituisce la fonte del modulo Excalidraw (riga dell'`import`).

**Prima:**
```html
    import { exportToSvg } from "https://esm.sh/@excalidraw/excalidraw?bundle";
```

**Dopo:**
```html
    import { exportToSvg } from "https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.18.1/+esm";
```

**Perché:** esm.sh restituiva 404 per `@braintree/sanitize-url@6.0.2/.../constants.mjs`, bloccando l'intero import. jsdelivr `+esm` serve un bundle reale (~940 KB) con `exportToSvg` e risolve le dipendenze senza 404.

### Patch A2 — `references/render_excalidraw.py` (timeout + logging)

Alza il timeout di caricamento del modulo (30s → 120s) e aggiunge il capture degli errori console/pageerror del browser.

**Prima:**
```python
        # Load the template
        page.goto(template_url)

        # Wait for the ES module to load (imports from esm.sh)
        page.wait_for_function("window.__moduleReady === true", timeout=30000)
```

**Dopo:**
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

## Gruppo B — Multi‑tema + accessibilità (2026‑07‑30)

### Patch B1 — `references/render_template.html` (background non più forzato)

Il renderer forzava lo sfondo bianco in due punti, impedendo di validare visivamente diagrammi con tema scuro.

**Prima:**
```html
    body { background: #ffffff; overflow: hidden; }
```
```js
        // Force white background in appState
        appState.viewBackgroundColor = appState.viewBackgroundColor || "#ffffff";
        appState.exportWithDarkMode = false;
```

**Dopo:**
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

**Perché:** con i temi dark, il `viewBackgroundColor` del file è scuro; forzando `exportWithDarkMode=false` e il body bianco, l'anteprima PNG mostrava elementi chiari su sfondo bianco (invisibili) e l'agente "correggeva" rovinando il file. Ora il renderer rispetta il colore dichiarato (fallback bianco solo se assente).

### Patch B2 — `references/color-palette.md` (4 temi + risoluzione)

Non è una patch lineare ma una **riscrittura** del file. La palette originale (single, light‑only) è stata sostituita da una struttura a temi selezionabili. Sintesi del nuovo contenuto:

- **Sezione "Theme Resolution"**: algoritmo di risoluzione (keyword nella richiesta → `EXCALIDRAW_THEME` env var → file `~/.config/excalidraw-diagram/theme` → default `light`).
- **Tema `light`** (default, Tailwind): invariato nel comportamento; subtitle portato a `#2563eb` e body a `#475569` per raggiungere AA/AAA (prima erano AA‑large).
- **Tema `dark`** (Tailwind): canvas `#1e1e1e`, fill trasparenti + stroke vivaci, testi chiari.
- **Tema `catppuccin-mocha`**: canvas `#1e1e2e`, palette Catppuccin Mocha ufficiale.
- **Tema `nord`**: canvas `#2e3440`, palette Nord ufficiale.
- **Regola universale**: i pannelli evidence (code snippet) hanno **sempre un bordo** — nei temi dark il solo fill è invisibile contro il canvas.

**Catppuccin Latte escluso**: i suoi colori aurora falliscono 7 volte il contrasto WCAG sul Base `#eff1f5` senza snaturarli; non è offerto.

**Verifica accessibilità:** ogni palette è stata verificata con uno script Python (formula contrast ratio del W3C). Risultato: **0 fallimenti** sui 4 temi (stroke ≥ 3:1, testo ≥ 4.5:1). Lo script di verifica è disponibile nella sessione originale; i valori numerici sono riportati nel `README.md` del progetto `themed_excalidraw_diagram_skill/`.

> Per i dettagli dei colori, fare riferimento al file stesso: è la singola fonte di verità.

### Patch B3 — `SKILL.md` (sezione Theme)

Aggiunta di una sezione **"Theme (Light default; Dark / Catppuccin Mocha / Nord on demand)"** subito dopo "Customization", che istruisce l'agente a risolvere il tema prima di disegnare e a impostare `appState.viewBackgroundColor` quando il tema non è `light`.

---

## Come riapplicare dopo un `git pull`

Un `git pull` upstream ripristinerà i 4 file allo stato originale: il renderer smetterà di funzionare (timeout / 404) **e** i temi verranno persi. Per ripristinare tutto:

**Opzione A — conservi un backup (consigliata, 1 comando):**
```bash
cd ~/.claude/skills/excalidraw-diagram
git stash        # prima del pull: mette da parte le modifiche locali
git pull
git stash pop    # dopo il pull: riapplica le modifiche (se nessun conflitto)
```
Se upstream avesse toccato le stesse righe, `stash pop` segnala il conflitto e si risolve a mano con i blocchi **Prima/Dopo** qui sopra.

**Opzione B — reinstalla dal pacchetto già pronto:**
Se disponi della cartella `themed_excalidraw_diagram_skill/excalidraw-diagram/` (vedi README genitore), basta ricopiarla sopra l'installazione:
```bash
cp -rf themed_excalidraw_diagram_skill/excalidraw-diagram/* ~/.claude/skills/excalidraw-diagram/
```

**Opzione C — ripristino manuale:** apri i 4 file e riapplica le Patch A1, A2, B1 usando i blocchi **Prima/Dopo**; per B2 e B3 (riscritture) ripristina i file dal pacchetto.

**Verifica che funzioni di nuovo:**
```bash
cd ~/.claude/skills/excalidraw-diagram/references
uv run python render_excalidraw.py "<path-a-un-file>.excalidraw"
# deve produrre un .png senza errori (un warning "Failed to use workers for subsetting" è OK)
```

---

## Note

- **Warning non bloccante:** a ogni render compare
  `[browser error]: Failed to use workers for subsetting, falling back to the main thread...`
  È un fallback cross-origin del Worker di subset dei font — **non blocca** il render, l'immagine esce corretta. Si può ignorare.
- **Tempo di render:** il primo render dopo aver cambiato CDN è lento (~30-60s, caricamento moduli); i successivi sono più veloci se Chromium cachca i moduli.
- **Prerequisiti invariati:** restano validi `uv sync` + `uv run playwright install chromium` nella cartella `references/`.
- **Compatibilità agenti:** le modifiche sono neutre rispetto all'agente — valgono per Claude Code, OpenCode e qualunque host che legga la skill. L'installazione è condivisa via link simbolico `~/.config/opencode/skills/excalidraw-diagram` → `~/.claude/skills/excalidraw-diagram`.
- Se in futuro jsdelivr cambiasse API o la versione `0.18.1` venisse rimossa, un'alternativa testata è pinnare una versione diversa: `https://cdn.jsdelivr.net/npm/@excalidraw/excalidraw@<ver>/+esm`.
