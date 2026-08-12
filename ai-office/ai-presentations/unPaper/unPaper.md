# unPaper

> HTML in. PowerPoint modificabile out. — Strumento per generare presentazioni 16:9 con l'AI e convertirle in `.pptx` completamente editabile, tutto in locale.

**Sito:** https://www.unpaper.ai · **Prodotto di:** reHeritage GmbH (Berlino) · **Formato open:** [spec.md](https://github.com/unpaper-ai/unpaper-html/blob/main/spec.md) (CC BY 4.0)

---

## Cos'è

unPaper trasforma l'AI che già possiedi in un *slide designer*: incolli un prompt (il cosiddetto prompt canonico) in qualsiasi chat AI (ChatGPT, Claude, Gemini, DeepSeek, Copilot, modelli locali) e questa ti restituisce **un unico file HTML autoportante** in 16:9 — il dialetto **"unPaper HTML"** — che unPaper converte, interamente nel browser, in **PowerPoint nativo**: caselle di testo, tabelle reali, forme spostabili e grafici i cui dati si aprono in Excel.

Punti chiave:

- **Nessuna AI dentro unPaper** — l'intelligenza la porta il tuo agente; unPaper è solo la cassetta degli attrezzi.
- **Niente upload** — la conversione avviene sul tuo computer; i documenti non lasciano mai la macchina.
- **Nessun account** — uso individuale gratuito, anche a lavoro; l'adozione organizzativa richiede una licenza annuale.
- **Formato aperto** — chiunque può scrivere o leggere unPaper HTML; il convertitore è un prodotto separato di reHeritage GmbH.

## Come funziona

1. **Prompt** → l'AI produce un deck come **un solo file HTML autoportante** (1280×720, niente risorse di rete, stile/CSS/SVG inline, note oratore per ogni slide).
2. **Conversione** → il file viene "abbassato" meccanicamente a oggetti PowerPoint nativi: il formato è scritto *su una spec*, quindi la conversione è prevedibile, non una congettura (contrario di ogni altro convertitore HTML→PPTX, che "interpreta" HTML arbitrario).
3. **Risultato** → `.pptx` pixel-fedele, con oggetti reali modificabili.

### Livelli di conformità (spec unPaper HTML)

| Livello | Garanzia |
| --- | --- |
| L0 | Produce sempre un file; l'editabilità varia |
| L1 | Dimensioni fisse, autoportante, si renderizza senza script → pixel-fedele |
| L2 | Elementi semantici → testo, liste, tabelle, forme native ed editabili |
| L3 | I visual portano i propri dati → dati di grafico editabili, deck rigenerabili |

### L'editability ladder

Ogni elemento atterra sul gradino più alto raggiungibile e degrada con grazia:

1. **Oggetto semantico nativo** — text box, tabella, grafico con dati editabili, forma con tema
2. **Forma nativa** — rettangolo, ellisse o freeform con fill e linea giusti
3. **Immagine vettoriale** — nitida a ogni scala; un clic per convertirla in forme
4. **Pixel sullo sfondo** — sempre corretta, fallback sicuro per l'esotico

## Capabilities (conversione)

| Elemento | Risultato in PowerPoint |
| --- | --- |
| Testo | Text box reali e riscrivibili; font, pesi, allineamenti e a-capo del browser preservati |
| Liste | Paragrafi con bullet nativi (Invio = nuovo bullet) |
| Tabelle | Tabelle PowerPoint native con merges (colspan/rowspan) ricostruite |
| Grafici | Grafici nativi con **foglio Excel reale** (Edit Data); bar, colonna, linea, area, pie, doughnut |
| Forme e vettori | Forme spostabili, gradienti, angoli arrotondati, ombre native; icone come freeform ricolorabili; le linee di diagrammi diventano **connettori reali** |
| Brand e tema | Palette scritta nel tema; font nel font scheme; sfondo bloccato sulla slide |
| Dettagli | Note oratore su ogni slide, link cliccabili, proprietà documento, geometria esatta 16:9 |

## Pattern library

**108 pattern** · 5 famiglie (standard, consulting, design, editorial, …) · 88 con slide di esempio live. Ogni pattern mostra una slide reale, dice onestamente come converte in PowerPoint e fornisce il frammento di prompt da usare.

- Catalogo web: https://www.unpaper.ai/patterns
- JSON machine-readable: https://www.unpaper.ai/patterns.json
- Grammatica dei layout: https://www.unpaper.ai/layouts
- Galleria deck completi: https://www.unpaper.ai/gallery

## Endpoint machine (per agenti)

Un GET ciascuno — nessuna AI, nessun account:

| Endpoint | Contenuto |
| --- | --- |
| https://www.unpaper.ai/llms.txt | Breve descrizione per agenti |
| https://www.unpaper.ai/llms-full.txt | Contratto di authoring completo (fonte di verità delle regole) |
| https://www.unpaper.ai/prompt | Il prompt canonico |
| https://www.unpaper.ai/patterns.json | Il catalogo dei pattern in JSON |
| https://www.unpaper.ai/spec | La specifica del formato |

Kit pronti: **Claude skill** (`agents/claude-skill`), **Custom GPT** ("unPaper Deck Writer", `agents/gpt`) e **Gemini Gem** (`agents/gemini-gem`), mantenuti in [unpaper-ai/unpaper-html/agents](https://github.com/unpaper-ai/unpaper-html/tree/main/agents).

## La CLI: `@unpaper/cli`

> unPaper sul tuo computer: converti deck HTML autoportanti in PowerPoint vero, valida la conformità, ottieni template e pattern. Locale, offline, senza AI dentro.

**Versione verificata:** `0.3.0` (ultima, pubblicata il 2026-08-06) · **bin:** `unpaper` · **Node:** ≥ 18 (verificato in locale: v24.16.0 ✓)

### Installazione globale: possibile? Sì

```powershell
npm install -g @unpaper/cli
```

Il pacchetto espone un binario (`unpaper`) e non è legato ad alcun progetto, quindi l'installazione globale è legittima. In alternativa resta sempre valido l'uso senza installazione via `npx @unpaper/cli …`.

**Requisiti:**

- Node ≥ 18
- Un **Chrome/Chromium/Edge locale** (solo per `convert` — il deck viene misurato in un browser reale). Ordine di scoperta: `--browser` → `UNPAPER_BROWSER` / `CHROME_PATH` → posizioni standard di installazione. `check`, `starter` e `patterns` non richiedono browser.
- Opzionale: **LibreOffice** abilita `import` per `.ppt`/`.pps`/`.odp` legacy.

Nessuna chiamata di rete, nessuna telemetria, nessun upload.

### Comandi

| Comando | Funzione |
| --- | --- |
| `starter --family standard\|consulting\|design\|editorial -o f.html` | Stampa un template pronto da riempire |
| `check [--json]` | Livello di conformità L0–L3 + problemi + richiesta di fix pronta; exit `0` = ≥ L1 senza errori, `1` altrimenti (usabile in CI) |
| `check --template` | Valida un **template aziendale** contro la byte-law, rilock meccanico dello script di sizing |
| `convert [-o out.pptx] [--selector .slide] [--no-shapes] [--json]` | HTML → `.pptx` con oggetti nativi; accetta anche deck non-unPaper a dimensioni fisse |
| `patterns [family\|ID]` | La pattern library dalla CLI |
| `import [--emit-verbatim] [--emit-brand-kit]` | Recupera un deck esistente in unPaper HTML leggibile dall'AI |
| `rehydrate -o final.html` | Re-inserisce le immagini reali nel redesign dell'AI, per id |
| `templatize [-o payload.txt]` | Il payload del template aziendale per la *tua* AI |
| `mcp` | Avvia il server MCP stdio (sotto) |

### Licenza (v0.3.0)

**Gratuita per uso individuale**, anche per lavoro per un datore o cliente, e per la valutazione organizzativa di 5 persone/60 giorni. **Licenza commerciale annuale** per adozione organizzativa centrale, CI condivisa o automazione di agenti, o distribuzione gestita per più di 5 utenti autorizzati. Nessun metering di utenti/documenti/prompt/conversioni e nessun controllo di licenza "phone-home". La spec del formato resta open (CC BY 4.0).

## Il server MCP: necessario? No, ma consigliato

**Conclusione della verifica:** il server MCP **non è strettamente necessario** — è la CLI a fare tutto il lavoro, e un agente può eseguire gli stessi comandi via terminale (`npx @unpaper/cli …`). Il server MCP è però la via comoda: espone i comandi come **7 strumenti MCP** che l'agente chiama direttamente, senza copia-incolla e senza shell:

```
starter → check → convert   (il percorso felice: brief → deck → validato → .pptx)
patterns · import/rehydrate · templatize
```

### Configurazione per Claude Code (`.mcp.json` in ~/.claude o nel progetto)

```jsonc
{
  "mcpServers": {
    "unpaper": {
      "command": "npx",
      "args": ["-y", "@unpaper/cli", "mcp"]
    }
  }
}
```

### Configurazione per opencode (`opencode.json`)

Stessa coppia command/args, nel blocco `mcp`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "unpaper": {
      "type": "local",
      "command": ["npx", "-y", "@unpaper/cli", "mcp"],
      "enabled": true
    }
  }
}
```

(Anche Cursor usa la stessa coppia in `~/.cursor/mcp.json`; vale per qualsiasi client stdio.)

**Attenzione:** impostare un **timeout client ≥ 120 s** — i deck grandi richiedono tempo per essere misurati e costruiti. Tutto il logging del server va su stderr. La scoperta del browser rispetta `UNPAPER_BROWSER`.

### Alternativa senza MCP

Senza MCP basta la CLI via terminale: `npx @unpaper/cli starter …`, `check`, `convert`. Oppure il flusso puramente web: prompt → HTML → incolla su https://www.unpaper.ai (render/conversione nel browser), come fatto finora.

## La skill `unpaper-deck` (authoring, non conversione)

**Nome skill: `unpaper-deck`** · invocabile con `/unpaper-deck …` (es. `/unpaper-deck make me a 10-slide deck about …`) e si attiva da sola su richieste generiche di slide/deck/presentazioni.

La skill è basata sul kit ufficiale `agents/claude-skill` (prompt v3, agosto 2026) con le personalizzazioni di questo laboratorio. È il lato **authoring**: insegna all'agente a scrivere unPaper HTML nativamente; la CLI/MCP sono il lato conversione/validazione.

**Workflow (`SKILL.md`):**

1. Scegliere il template da `templates/` in base al contenuto, mai per mood
2. Leggere `rules.md` — il contratto di formato, load-bearing per la conversione
3. Scrivere il deck **editando la template**: `<style>`, `@page` e `<script>` byte-identici, solo il contenuto delle slide cambia; note oratore su ogni slide
4. Salvare come `<argomento-kebab-case>.html`
5. Self-check: file completo fino a `</html>`, zero risorse di rete, note ovunque, tabelle/grafici nativi
5b. **Verifica locale**: `unpaper check deck.html` + `unpaper convert deck.html -o deck.pptx` (se la CLI è installata); con i tool in `tools/`: `measure-overflow.py` (overflow a script spenti, la condizione del convertitore) e `pptx-image-size.ps1` (dimensioni immagini nel pptx)
6. Consegna: riepilogo breve (PDF dal browser, conversione, validazione)

**Modalità guidata (personalizzazione 12-08-2026):** quando l'utente chiede slide, un deck o una presentazione senza brief completo, la skill fa le domande del wizard di unpaper.ai/create — origine, kit, goal, uso, profondità, contenuto, tema e pattern — prima di scrivere. Dettagli in [Flusso guidato](#flusso-guidato-come-sul-sito).

**Differenze rispetto all'upstream:**

- **Modalità guidata completa** in `SKILL.md`: origine (nuovo template / replica di .pptx o .html / riuso di un template unPaper), kit (5 famiglie), goal, uso, profondità (Floor/Standard/Full), contenuto, tema — chiesto **solo** per un nuovo template (con replica/riuso il look viene dal file, salvo override) — e pattern opzionali dalla library
- **Verifica locale** allo step 5b (CLI + tool di verifica) quando disponibili
- **`templates/slides-brand.html`**: template aziendale "Slides template" validato (vedi sotto)
- **`tools/`**: `measure-overflow.py` e `pptx-image-size.ps1`, inclusi nel pacchetto installabile

**Contenuto della cartella della skill:**

- `SKILL.md` — istruzioni scritte a mano (workflow, modalità guidata, verifica locale; la parte da riapplicare dopo un aggiornamento dell'upstream)
- `rules.md` — contratto di formato, **generato** dall'upstream (non modificare)
- `templates/` — **5 starter template**: `slides.html` (Standard "Soft Cards", default), `slides-consulting.html` (business denso), `slides-design.html` (near-black keynote), `slides-editorial.html` (stile rivista), `slides-status.html` (status review) + **`slides-brand.html`** (template aziendale "Slides template", validato il 12-08-2026 con `unpaper check --template` su base standard: bianco, testo nero, accent `#058DC7`, testo secondario verde `#158158`, logo sul cover, 8 slide demo)
- `tools/` — `measure-overflow.py` e `pptx-image-size.ps1` (verifica del risultato)

La fonte di verità delle regole è https://www.unpaper.ai/llms-full.txt. Il pacchetto installabile per chi visita il repo è in [`skill/`](skill/README.md): README, `install.ps1`/`install.sh` e la cartella `unpaper-deck/` completa con tutti i file qui sopra.

### Installazione manuale

Dal pacchetto di questo repo (`skill/unpaper-deck/` — la versione modificata):

```bash
cp -R skill/unpaper-deck ~/.claude/skills/unpaper-deck      # Claude Code (utente)
cp -R skill/unpaper-deck ~/.config/opencode/skills/unpaper-deck   # opencode (utente)
```

Oppure gli script `skill/install.ps1` (Windows) e `skill/install.sh` (macOS/Linux).

In opencode le skill vivono in `.opencode/skills/` (progetto) o `~/.config/opencode/skills/` (utente) e si attivano allo stesso modo di Claude Code (frontmatter `name`/`description` compatibile con entrambi). Dopo l'installazione riavviare gli agenti.

## Setup replicabile (passi completi, da zero)

**Stato attuale di questa macchina** (installato e verificato il 2026-08-12):

- CLI: `@unpaper/cli` **0.3.0** installata globalmente (bin `unpaper` in PATH, verificato con `unpaper --version`)
- Skill `unpaper-deck` a livello utente, in **entrambe** le posizioni: `~/.claude/skills/unpaper-deck` (Claude Code) e `~/.config/opencode/skills/unpaper-deck` (opencode)

Per replicarlo su un'altra macchina (PowerShell):

```powershell
# 1. Requisiti: Node >= 18 (verificato: v24.16.0) e un Chrome/Chromium/Edge locale (solo per convert)

# 2. CLI globale
npm install -g @unpaper/cli
unpaper --version        # atteso: "@unpaper/cli 0.3.0 — unPaper on your machine…"

# 3. Skill: clone shallow del repo e copia del kit
git clone --depth 1 https://github.com/unpaper-ai/unpaper-html.git "$env:TEMP\unpaper-html"
Copy-Item -Recurse -Force "$env:TEMP\unpaper-html\agents\claude-skill" "$env:USERPROFILE\.claude\skills\unpaper-deck"
Copy-Item -Recurse -Force "$env:TEMP\unpaper-html\agents\claude-skill" "$env:USERPROFILE\.config\opencode\skills\unpaper-deck"
Remove-Item -Recurse -Force "$env:TEMP\unpaper-html"

# 4. Verifica
Get-Command unpaper                        # percorso del binario
Get-ChildItem -Recurse -File "$env:USERPROFILE\.claude\skills\unpaper-deck",
    "$env:USERPROFILE\.config\opencode\skills\unpaper-deck"   # 5 templates + SKILL.md + rules.md + README
```

Poi **riavviare** opencode e Claude Code per caricare la skill (il frontmatter `name: unpaper-deck` la fa riconoscere da entrambi).

### Flusso completo in locale (senza web, senza MCP)

1. Chiedi il deck all'agente → la skill `unpaper-deck` scrive `deck.html` (unPaper HTML, autoportante)
2. `unpaper check deck.html` → validazione conformità L0–L3, exit 0/1
3. `unpaper convert deck.html -o deck.pptx` → PowerPoint editabile (scopre Edge/Chrome automaticamente; override con `--browser` o `UNPAPER_BROWSER`)

## Flusso guidato (come sul sito)

unpaper.ai/create/content è un wizard ("brief, look, depth, goal") replicato dalla skill nella sezione **modalità guidata**: l'agente fa le domande nell'ordine del sito, con tutte le opzioni della piattaforma. In sintesi:

0. **Origine** — da cosa si parte: nuovo template (starter) · replicare un template esistente (.pptx → `unpaper import`, .html → re-skin con `unpaper templatize`) · riusare un template unPaper già disponibile (stesso stile per più deck, validato con `unpaper check --template`)
1. **Kit** — tutte e 5 le famiglie: standard → `slides.html` · consulting → `slides-consulting.html` · design → `slides-design.html` · editorial → `slides-editorial.html` · status → `slides-status.html`
2. **Goal** (outcome): spiegare (teach) · persuadere · informare/aggiornare · proporre/decidere · documentare
3. **Uso**: presentazione dal vivo (meno testo per slide) · lettura autonoma (più testo ok)
4. **Profondità (depth)**: Floor (layout di base, qualsiasi modello) · Standard (elemento giusto per ogni idea) · Full (design language, slide firmata)
5. **Contenuto**: argomento, pubblico, numero di slide, lingua
6. **Tema (look)** — chiesto **solo** con origine "nuovo template": base (paper/midnight/slate/white) · sfondo (plain/grid/dots/gradient) · accento (default/gold/teal/blue/coral/violet) · font (default/modern/classic/technical/humanist) · opzionali (logo, header, footer, numeri pagina on/off) → `data-theme` / `data-bg` / `data-accent` / `data-font` / `data-logo` / `data-header` / `data-footer` / `data-page-numbers` sul tag `<html>`. Con replica/riuso di un template esistente il look è già nel file (palette, font, logo): non viene chiesto e viene applicato così com'è, salvo override esplicito
7. **Pattern** — opzionale: attingere alla pattern library (https://www.unpaper.ai/patterns, 108 pattern in 5 famiglie; JSON: https://www.unpaper.ai/patterns.json; catalogo via CLI: `unpaper patterns [family|ID]`), per famiglia o per ID (es. C05 action-title evidence, C10 KPI stat row)

Il tema si applica **solo** cambiando gli attributi `data-*` del `<html>` (mai CSS propri o template diversi): è il vincolo di conversione.

Testato il 12-08-2026: deck di 15 slide generato con questo flusso (standard · teach · presentazione · paper/default) da `ai-io/come-recuperano-informazioni-web-gli-agenti.md`, validato L2 con 0 issues e convertito in `.pptx` con la CLI locale. Stesso giorno, secondo test con origine "replica template" (`Slides template.pptx`, teach · presentazione · depth Full) da `ai-io/come-generano-immagini-e-video-gli-agenti.md`: look del template applicato via `--custom-*` (accent `#058DC7`, muted `#158158`, canvas bianco), logo data URI sul cover, slide firmata (striscia di denoising), L2 con 0 issues.

## Verifica del risultato (strumenti in `tools/`)

Il convertitore legge l'HTML con gli script disabilitati: l'autofit non vale, quindi il contenuto deve stare nel canvas a dimensione piena. Due strumenti locali:

```powershell
# 1. Misura l'overflow di ogni slide (condizione di conversione: script spenti)
& "…\excalimate-narrated-video\.venv\Scripts\python.exe" tools\measure-overflow.py deck.html

# 2. Verifica la dimensione delle immagini nel .pptx convertito (1 px = 9525 EMU)
.\tools\pptx-image-size.ps1 -Pptx deck.pptx -Slide 1
```

Note pratiche emerse (12-08-2026):

- **Larghezza immagine**: il convertitore mappa 1:1 la larghezza CSS dell'`<img>` (max-width) nell'ext del `<p:pic>` del pptx; verificare sempre con `pptx-image-size.ps1` dopo la conversione.
- **Overflow**: nei listati numerati (`.rows`) è il numero `.rn` a 52px a guidare l'altezza delle righe; per 5 righe usare `font-size:40px` sul `.rn` e padding 10-14px. Una cover con autore/brand in basso va compattata (titolo ~74px, margini ridotti) per restare sotto il footer.
- **Tema**: con origine replica/riuso il look viene dal file (palette custom via `--custom-*`), non dalle risposte del wizard; con "nuovo template" si applicano `data-theme`/`data-bg`/`data-accent`/`data-font`.

## Template aziendale (dalla tua grafica)

Hai un tema o un template tuo? unPaper lo trasforma in un **template riusabile** in due modalità, entrambe via CLI locale:

1. **Re-skin da materiale esistente** — `unpaper templatize` (nessun flag) stampa il payload per la tua AI: le alleghi i tuoi file reali (.pptx, PDF, screenshot), lei studia colori, font, layout e logo e ri-skinna la template di riferimento. Machinery protetta: `<script>`, `@page`, toolbar e `data-*` restano byte-identici; logo come SVG inline (mai URL esterni); 6-10 slide demo nel tuo stile.
2. **Da-scratch da un brief** — `unpaper templatize --name "…" --does "…" --personality modern|classic|technical|warm|bold --colors "#a,#b" --logo file.svg --foot "…" --present … --notes` genera il brief per progettare un template nuovo; con `--founded start.html` scrive anche la base pre-fondata, già valida.

Poi si valida contro la byte-law (per-rule, con rilock meccanico dello script di sizing e fix request in caso di fallimento):

```powershell
unpaper check mio-template.html --template   # exit 0/1, usabile in CI
```

Il template validato si usa in due modi: copiato in `~/.config/opencode/skills/unpaper-deck/templates/` (e in `~/.claude/skills/unpaper-deck/templates/`) viene proposto dalla skill insieme agli starter; lato web lo stesso flusso è unpaper.ai/brand ("Company format", salvato solo nel browser).

### Replica di un template esistente (passo 0 del wizard)

Quando l'origine scelta è "replicare un template esistente", il flusso pratico verificato il 12-08-2026 (`Slides template.pptx` → deck):

```powershell
# 1. Import del .pptx in unPaper HTML leggibile + brand kit
unpaper import "Slides template.pptx" --emit-brand-kit
#   produce: .unpaper.html (contenuto) · .ai.html (copia compatta) · .images.json (registro immagini)
#            .ai.rebuild-prompt.txt (brief di redesign) · .unpaper-brand.json (palette)

# 2. Leggere la palette dal brand kit e applicarla alla machinery Standard
#    (campo JSON → variabile --custom-* sul <html> con data-canvas="custom"):
#    canvasColor → --custom-bg/--custom-panel · textColor → --custom-ink
#    mutedTextColor → --custom-ink-soft · lineColor → --custom-line
#    accentColor → --custom-accent · accentTextColor → --custom-accent-ink
#    data-theme/data-bg/data-accent/data-font restano quelli dichiarati dal kit

# 3. Logo: estrarre il base64 da .images.json (o dal .unpaper.html) e usarlo
#    come data URI (es. banner sul cover); mai URL esterni
```

Regole di replica: il look del file vince sempre (nel wizard il tema NON viene chiesto con origine replica/riuso, salvo override esplicito); la machinery (script, @page, toolbar) resta byte-identica; font e palette custom si applicano solo via `--custom-*`, mai CSS propri.

Il risultato di questo flusso è `templates/slides-brand.html`, validato con `unpaper check --template` (11 check ok, exit 0) e installato nelle skill (`~/.config/opencode/skills/unpaper-deck/templates/` e `~/.claude/skills/unpaper-deck/templates/`): nelle richieste successive la look aziendale è già disponibile senza re-import (passo 0 → "riusare un template unPaper", file `slides-brand.html`; la skill lo propone anche come default quando l'utente chiede la look aziendale).

**Cover del template**: generica per scelta confermata il 12-08-2026 — logo, titolo e sottotitolo, ma **senza** blocco autore/corso in basso ("Prof. Gennaro Malafronte" / "Didattica STEAM con Agentic AI"): quel blocco è un'aggiunta per-deck, da richiedere nel brief quando si genera una presentazione dal template.

## Uso concreto in questa cartella

Struttura e materiale già prodotto (uso manuale via web):

```
unPaper/
├── unPaper.md                    ← questo documento
├── prompts/
│   └── prof-gennaro-malafronte-prompt.txt   ← prompt canonico + template "Soft Cards" (unpaper-prompt@3)
├── templates/
│   ├── prof-gennaro-malafronte.html         ← template/trama di partenza
│   ├── slides-brand.html                    ← template aziendale validato (palette + logo, 8 demo slide)
│   ├── Slides template.pptx                ← template PowerPoint originale (replicato)
│   └── Slides template.unpaper.html / .ai.html / .images.json / .unpaper-brand.json / .ai.rebuild-prompt.txt
│                                           ← output di `unpaper import` (replica template)
├── mid-output/
│   └── deck-ripasso-lettura-documenti.html  ← deck intermedio in unPaper HTML
├── output/
│   ├── come-leggono-i-documenti-gli-agenti-ai-ripasso.html / .pdf / .pptx   ← web app
│   ├── come-leggono-i-documenti-gli-agenti-ai-ripasso-con-immagine.html / .pdf / .pptx
│   ├── come-scrivono-i-documenti-gli-agenti-ai.html / .pptx                 ← skill + CLI (12-08-2026)
│   ├── come-recuperano-informazioni-web-gli-agenti-ai.html / .pptx          ← skill + CLI, flusso guidato
│   └── come-generano-immagini-e-video-gli-agenti-ai.html / .pptx            ← skill + CLI, flusso guidato con replica template
├── tools/
│   ├── measure-overflow.py       ← misura l'overflow delle slide (senza script, come il convertitore)
│   └── pptx-image-size.ps1       ← verifica la dimensione delle immagini nel .pptx convertito
│                                 (copia inclusa anche in skill/unpaper-deck/tools/)
├── skill/
│   ├── README.md                 ← istruzioni di installazione del pacchetto skill
│   ├── install.ps1 / install.sh  ← script di installazione (Windows / Unix)
│   └── unpaper-deck/             ← pacchetto skill completo (SKILL.md modificato + rules.md + 6 template
│                                   con slides-brand.html + tools/ di verifica): per chi visita il repo
└── assets/
    └── images/
        ├── gemini-ponte-file-tokens.png     ← immagine reale re-inserita (variante "con immagine")
        └── resized1280/
            └── gemini-ponte-file-tokens.png ← versione ridimensionata per la slide
```

Il deck prodotto: **"Come leggono i documenti gli agenti AI"** — analisi dei meccanismi con cui un agente AI legge formati diversi dal puro testo. Il prompt di partenza (`prof-gennaro-malafronte-prompt.txt`) è il prompt canonico (`unpaper-prompt@3`, contratto 2) con la template "Soft Cards" da 21 layout di esempio; la conversione è avvenuta sulla web app (output HTML/PDF/PPTX, con e senza immagine).

Dal 12-08-2026 il flusso è **skill + CLI locale** (authoring con la skill, poi `unpaper check` e `unpaper convert`): tre deck di 15 slide prodotti così, tutti L2 con 0 issues e nessun overflow (misurato senza script con `tools/measure-overflow.py`). Note pratiche su overflow, immagini e tema: sezione [Verifica del risultato](#verifica-del-risultato-strumenti-in-tools).

## Riferimenti

- Capabilities: https://www.unpaper.ai/capabilities
- Agent/CLI/MCP: https://www.unpaper.ai/agents
- Pattern library: https://www.unpaper.ai/patterns · JSON: https://www.unpaper.ai/patterns.json
- Repo formato: https://github.com/unpaper-ai/unpaper-html · Agent kit: https://github.com/unpaper-ai/unpaper-html/tree/main/agents
- Pacchetto CLI: https://www.npmjs.com/package/@unpaper/cli (registry: `registry.npmjs.org/@unpaper/cli`)
