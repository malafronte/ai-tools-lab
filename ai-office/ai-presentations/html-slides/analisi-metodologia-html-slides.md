# Analisi: presentazioni HTML con `frontend-slides` e `design-system`

> Analisi della metodologia per creare slide HTML con due skill per agenti AI,
> basata sui repository e sulla trascrizione del video tutorial che li mostra
> in uso. La trascrizione (`transcript.en.vtt`, sottotitoli ASR) è stata
> scaricata con yt-dlp e analizzata insieme ai sorgenti dei due repo.

## Video di riferimento

| Campo | Valore |
|---|---|
| Titolo | Claude HTML Slides = The NEW Powerpoint Killer (Full Tutorial) |
| Canale | Jay E \| RoboNuggets |
| URL | https://youtu.be/t2ELuj2prA0 |
| Durata | 12:16 |
| Pubblicato | 2026-04-23 |
| Capitoli | Intro (0:00) · Level 1 (2:08) · Level 2 (5:11) · Level 3 (7:50) |

Il video è dell'autore di `robonuggets/design-system` e cita esplicitamente
`zarazhangrui/frontend-slides` come skill base ("Credit to zarazhang for the
base skill"). I tre livelli del tutorial corrispondono ai tre stadi di uso dei
repo descritti sotto.

---

## Repo 1: `zarazhangrui/frontend-slides`

Skill per agenti AI che crea **presentazioni HTML "zero-dipendenza"**: un
singolo file HTML con CSS/JS inline, nessun npm, nessun build tool, nessun
framework. Pacchettizzata come plugin Claude Code, ma il `SKILL.md` è leggibile
da qualsiasi agente con accesso a filesystem e shell (incluso OpenCode).

### Architettura: progressive disclosure

Il `SKILL.md` è una **mappa del workflow**: i file di supporto vengono caricati
solo quando servono, fase per fase. Questo è il pattern di design principale da
copiare quando si costruisce una skill.

| File | Ruolo | Quando si carica |
|---|---|---|
| `SKILL.md` | Workflow completo e regole | Sempre (invocazione) |
| `STYLE_PRESETS.md` | 12 preset visivi curati (colori, font, elementi) | Fase 2 (scelta stile) |
| `bold-template-pack/selection-index.json` | Indice compatto dei 34 bold template (metadati) | Fase 2 (scelta stile) |
| `bold-template-pack/templates/*/preview.md` | Card stile leggere per anteprime | Fase 2, dopo shortlist |
| `bold-template-pack/templates/*/design.md` | Sistema di design completo del template scelto | Fase 3, dopo la scelta |
| `viewport-base.css` | CSS obbligatorio dello stage fisso 16:9 | Fase 3 (generazione) |
| `html-template.md` | Struttura HTML e feature JS | Fase 3 (generazione) |
| `animation-patterns.md` | Riferimento animazioni CSS/JS | Fase 3 (generazione) |
| `scripts/extract-pptx.py` | Estrazione contenuti da PPT | Fase 4 (conversione) |
| `scripts/deploy.sh` | Deploy su Vercel | Fase 6 (condivisione) |
| `scripts/export-pdf.sh` | Export PDF via Playwright | Fase 6 (condivisione) |

### Workflow della skill (fasi)

1. **Phase 0 — Detect Mode**: presentazione nuova / conversione PPT / miglioramento di un deck esistente (con regole di modifica per non rompere lo stage).
2. **Phase 1 — Content Discovery**: chiede *tutte* le domande insieme (scopo, lunghezza, contenuto, densità). Valuta le immagini, se fornite, e co-progetta l'outline con l'utente.
3. **Phase 2 — Style Discovery** — il cuore "show, don't tell": genera **3 anteprime visive** (1 preset sicuro + almeno 1 bold template + 1 wildcard custom), le apre nel browser e fa scegliere l'utente visivamente, senza chiedere di articolare gusti a parole.
4. **Phase 3 — Generate**: legge `viewport-base.css` (da includere per intero), `html-template.md`, `animation-patterns.md`, e il `design.md` del solo template scelto. Output: un file HTML autosufficiente.
5. **Phase 4 — PPT Conversion**: `extract-pptx.py` (richiede `python-pptx`) → conferma contenuti → stile → generazione con testi, immagini, note relatore.
6. **Phase 5 — Delivery**: apre il file nel browser, spiega navigazione (frecce, Spazio, swipe), personalizzazione (`:root` CSS, `.reveal`), **editing inline nel browser** (tasto E, click sul testo, Ctrl+S).
7. **Phase 6 — Share**: deploy su Vercel (`deploy.sh`) e/o export PDF (`export-pdf.sh`).

### Regole non negoziabili

- **Fixed 16:9 stage**: ogni slide è disegnata su una canvas 1920×1080 scalata
  in modo uniforme al viewport. Niente breakpoint responsive per il contenuto
  delle slide; letterbox/pillarbox sui telefoni.
- **Visibilità slide** via `.active`/`.visible` con `visibility`/`opacity`/`pointer-events` (mai `display: none/block`, che viene sovrascritto dai layout interni).
- **Anti "AI slop"**: vietati font generici (Inter, Roboto, Arial), gradienti viola su bianco, layout prevedibili. Font da Fontshare o Google Fonts, mai system font.
- **Densità**: l'utente sceglie reading deck (alta densità) vs speaking deck (bassa densità, un'idea per slide).
- **Commenti nel codice**: sezioni `/* === NOME SEZIONE === */`, codice autoesplicativo.
- `prefers-reduced-motion`, niente negazione diretta di funzioni CSS (`calc(-1 * clamp(...))` invece di `-clamp(...)`).
- Le anteprime devono sembrare slide vere del deck (mai testo interno tipo "preview", "option A/B", nomi template).

### Stili inclusi

- **12 preset** in `STYLE_PRESETS.md`: 4 dark (Bold Signal, Electric Studio, Creative Voltage, Dark Botanical), 4 light (Notebook Tabs, Pastel Geometry, Split Pastel, Vintage Editorial), 4 specialty (Neon Cyber, Terminal Green, Swiss Modern, Paper & Ink).
- **34 bold template** in `bold-template-pack/` (da `beautiful-html-templates`): Neo-Grid Bold, Editorial Tri-Tone, Broadside, Signal, Vellum, Retro Windows, Studio, ecc. Ogni template ha `preview.md` (card stile) + `design.md` (ricetta di design completa).

---

## Repo 2: `robonuggets/design-system`

Skill che, da un **riferimento brand** (URL, screenshot, descrizione), produce
un sistema di design completo:

1. `design-system.html` — pagina di riferimento scrollabile: colori (gerarchia + palette estesa), tipografia, principi, componenti, icone, wordmark/lockup.
2. `brand-book-a4.html` → `brand-book-a4.pdf` — **una sola pagina A4 portrait** (210×297mm) con la sintesi del brand, print-ready via browser headless.

Struttura: `.claude/skills/design-system/` con `SKILL.md` + `examples/template.html` (skeleton con token `{{PRIMARY}}`, `{{DISPLAY_FONT}}`, `{{LOGO_SVG}}`, ecc. da sostituire).

### Workflow

1. Riferimento (URL → WebFetch; screenshot → lettura visiva; descrizione).
2. Estrazione: hex colori, font (da `<link>`, CSS), tagline, principi, logo SVG, direzione tema.
3. Conferma dell'estrazione; chiede solo le lacune.
4. Genera i due file in `design/`.
5. Render del PDF con Edge/Chrome headless (`--headless --disable-gpu --no-pdf-header-footer --print-to-pdf`).
6. Mostra e itera.

### Regole

- **Mai inventare dettagli brand** (colori, font, tagline, principi): se una sezione non ha materiale sorgente, si omette.
- **Mai ridisegnare i logo**: usare l'SVG esatto del riferimento.
- **Il template si piega al brand** (superfici, raggio, bordi, gerarchia tipografica dal riferimento, non imposti).
- **Completare il lavoro**: consegnare il PDF renderizzato, non solo l'HTML.

---

## Repo 3: `zarazhangrui/beautiful-html-templates` (integrato nel laboratorio)

Repo sorgente dei **34 bold template** che `frontend-slides` usa come libreria
esterna (il `bold-template-pack/` della skill ne è un derivato: `preview.md` +
`design.md` per ciascun template). Nel laboratorio è stato **clonato in locale**
in `beautiful-html-templates/` (34,4 MB, di cui 32,5 MB di screenshot) per
avere la libreria completa offline. **Non è versionato nel repo** (si rigenera
con `git clone https://github.com/zarazhangrui/beautiful-html-templates`).

### Struttura

| Elemento | Contenuto |
|---|---|
| `templates/<slug>/` | 34 template: `design.md` (ricetta di design), `template.html` (implementazione completa), `template.json` (metadati) |
| `index.json` | Indice centrale con metadati di selezione (mood, tone, occasion, formality, density, scheme, best_for, avoid_for) — è la fonte di `selection-index.json` della skill |
| `screenshots/` | 3 screenshot per template (slide 1/4+/8+) per confronto visivo rapido |
| `runtime/` + `scripts/` | Supporto di rendering/deploy dei template sorgente |
| `AGENTS.md` | Linee guida per agenti che lavorano sul repo |

### Come si relaziona a `frontend-slides`

- `frontend-slides/bold-template-pack/selection-index.json` ≈ subset di
  `index.json` (stessi campi di selezione).
- Le card `preview.md` della skill sono ricavate dai template; il `design.md`
  della skill e quello del repo sono la stessa "ricetta".
- Il `template.html` del repo è il riferimento *last-resort* della skill
  ("do not read `template.html` unless the selected final `design.md` is
  missing a critical implementation detail").
- In questo laboratorio il clone locale permette di: sfogliare gli screenshot
  prima della scelta, e consultare `template.html` completo per i template
  selezionati senza dipendere dalla rete.

### Workflow di scelta nella skill (come da SKILL.md)

1. Leggere l'indice compatto (`selection-index.json`) e shortlistare 1–2 candidati per mood/tone/formality/density/scheme.
2. Leggere solo le `preview.md` dei candidati per le anteprime titolo (3 anteprime: 1 preset sicuro + ≥1 bold template + 1 wildcard).
3. Dopo la scelta dell'utente, leggere il `design.md` del solo template vincente e generare il deck in stage fisso 1920×1080, traducendo i valori viewport-fluid in coordinate di stage.

---

## Come vengono usati insieme — dal video (i 3 livelli)

### Livello 1 — Installazione e primo deck (frontend-slides da solo)

1. Claude Code desktop (claude.ai/downloads) oppure estensione in un IDE (nel video: Antigravity), oppure terminale.
2. Installazione della skill: si dà il link GitHub della repo a Claude Code e si dice "install this skill for you".
3. Test di verifica: prompt "create a tree slider sample slide from this skill so we can inspect what it creates". Risultato: deck funzionante, navigabile con le frecce, F11 per fullscreen.
4. È un template "vanilla" di proposito: il passo successivo è la brandizzazione.

### Livello 2 — Brandizzare la skill (design-system → frontend-slides)

1. Si genera il **brand book** della propria azienda con `design-system` (dallo screenshot del proprio sito o da un URL).
2. Si dà a Claude Code il **path del PDF** del brand book (o lo screenshot del sito ispiratore, es. apple.com).
3. Prompt: "take a look at this brand book design system and can you please update that skill we just installed so that it follows the principles behind this brand book, please?".
4. Claude Code pone **domande chiarificatrici** (buona pratica: allineare l'intenzione prima di procedere) e riscrive la skill con la palette, la tipografia e il logo del brand.
5. Prompt: "update the previous slides you made with this new skill" → le slide vengono rigenerate con il nuovo sistema di design (logo Robo Labs, colori, font). Prima/dopo: stesso contenuto, resa completamente diversa.

### Livello 3 — Componenti custom animati

1. Prompt: "I need animated HTML components that we can include in this skill. Can you create six of them for me, put them in a Bento site, and open it for me in a new HTML page in my local host... Feel free to suggest different animations based on our setup".
2. Esempi generati per RoboNuggets: token stream, context window jar, heatmap, spectrum (step di processo), animazione dell'agentic loop.
3. Iterazione mirata: "these are great, but I actually want components for data charts as well — three more: line charts, bar charts, and a pie chart, animated" → weekly trend line, donut chart, bar chart. I componenti sono HTML puro, quindi **collegabili a un dataset reale**.
4. Integrazione: "rework the slides you were building to include components from the library you just built" → il deck finale incorpora iconografie SVG, componenti e particelle orbitanti.

### Estensione: foto

- Le foto sono semplici `<img>`: link locali o online. Nel video: "add slide four and slide five, get them from Unsplash" (Claude naviga il web e le recupera), oppure immagini proprie fornite all'agente.

---

## Metodologia sintetica (flusso da replicare)

1. **Fondazione**: skill `frontend-slides` installata (trigger: crea presentazione / converti PPT / migliora deck).
2. **Discovery contenuti**: domande raggruppate (scopo, lunghezza, densità, contenuti, immagini) → outline co-progettato.
3. **Style discovery visivo**: 3 anteprime reali (preset sicuro + bold template + wildcard custom) → l'utente sceglie vedendo, non descrivendo.
4. **Generazione**: un solo file HTML autosufficiente, stage fisso 1920×1080, `viewport-base.css` integrale, commenti per sezione, animazioni e `prefers-reduced-motion`.
5. **Brandizzazione (se serve)**: `design-system` estrae il brand dal riferimento → brand book A4 PDF → la skill viene riscritta per seguirlo → le slide rigenerate.
6. **Componenti (se servono)**: componenti animati custom generati su richiesta (Bento page di ispezione), iterabili e integrabili nel deck.
7. **Revisione nel browser**: editing inline (tasto E), iterazione diretta sul testo.
8. **Condivisione**: deploy Vercel (URL live) e/o export PDF (Playwright, snapshot statico).

---

## Confronto: HTML slides vs Marp (laboratorio marp-slides)

| Aspetto | Marp (marp-slides) | HTML slides (frontend-slides) |
|---|---|---|
| Sorgente | Markdown + frontmatter YAML | Un file HTML (CSS/JS inline) |
| Dipendenze | CLI Node `@marp-team/marp-cli` + browser headless per PDF/PPTX | Zero: si apre nel browser; Playwright solo per export PDF |
| Animazioni | Solo nell'HTML; perse in PDF/PPTX | Native nel file HTML; il PDF è uno snapshot |
| Export PPTX | Sì (snapshot a immagini) | Non previsto |
| Stile | Frontmatter + blocco CSS (temi scuri/chiari, template) | 12 preset + 34 bold template + discovery visivo |
| Personalizzazione brand | Variabili CSS a mano | `design-system` → brand book → skill riscritta |
| Interattività | `<details>`, slider, checkbox (HTML) | Editing inline nel browser, swipe, animazioni orchestrate |
| Densità | Scelta libera | Modalità esplicite reading vs speaking |
| Deploy | File da condividere | Script Vercel one-command |

I due approcci sono complementari: **Marp** dà un flusso sorgente-versionabile con
export multi-formato (PDF/PPTX) senza browser; **HTML slides** dà presentazioni
"vive" (animazioni, editing inline, deploy URL) a costo zero dipendenze, ma con
PDF come snapshot e nessun PPTX.

---

## Stato del laboratorio e dipendenze

### Installato (fatto)

- **Skill `frontend-slides`** installata in `.opencode/skills/frontend-slides/`
  (questo agente) e `.claude/skills/frontend-slides/` (Claude Code): `SKILL.md`,
  `STYLE_PRESETS.md`, `viewport-base.css`, `html-template.md`,
  `animation-patterns.md`, `bold-template-pack/` (34 template),
  `scripts/` (extract-pptx.py, export-pdf.sh, deploy.sh), README e licenza.
  Trigger: `presentation`, `slides`, `deck`, `pitch`, conversione PPT.
- **Skill `design-system`** installata in `.opencode/skills/design-system/` e
  `.claude/skills/design-system/`: `SKILL.md` + `examples/template.html`.
  Trigger: `design system`, `brand book`, `extract design`.
- **`beautiful-html-templates`** clonato in
  `ai-office/ai-presentations/html-slides/beautiful-html-templates/`
  (34 template completi + 34×3 screenshot + `index.json`).
  Nota: il clone è **locale e non versionato** nel repo (34 MB di
  screenshot): si rigenera con `git clone` dal repo upstream.
- **Ambiente Python** in `ai-office/ai-presentations/html-slides/.venv`
  (CPython 3.12, creato con `uv venv`) con la sola **`python-pptx` 1.0.2**
  (dichiarato in `requirements.txt`): setup minimale come previsto dalla skill.
  Uso per la conversione PPT:

  ```powershell
  # dalla cartella html-slides
  .\.venv\Scripts\python.exe ..\..\..\.opencode\skills\frontend-slides\scripts\extract-pptx.py <input.pptx> <output_dir>
  ```

  Verificato: lo script importa `pptx` e stampa l'usage correttamente.

### Da confermare prima di installare (non fatto)

- **Export PDF** (`scripts/export-pdf.sh`): flusso predefinito della skill —
  Node.js + `npm install playwright` in una cartella temporanea (~18 MB,
  mai globale) al primo uso; il browser Chromium v1234 (151.0.7922.34) è già
  presente nella cache condivisa `%LOCALAPPDATA%\ms-playwright`, quindi non
  viene riscaricato.
- **Deploy Vercel** (`scripts/deploy.sh`): solo per creare un link di
  condivisione online; richiede account Vercel gratuito + CLI (via npx).

### Esito del test reale (agosto 2026)

- **Generazione deck**: ok — workflow completo (domande → 3 anteprime stile →
  generazione single-file). Deck "Come leggono i documenti gli agenti AI"
  (`examples/come-leggono-i-documenti.html`, 14 slide, stile custom "The Bridge").
- **Export PDF — lezione appresa**: con un deck custom dotato di animazioni
  `.reveal` con stagger delays (fino a 0,58 s), lo script di export della
  skill produce **slide vuote**: attiva le slide con la classe `.active`
  (non `.visible`) e "forza" i reveal dopo ~500 ms, ma i delay+transizioni
  non sono ancora completati al momento dello screenshot (solo la prima slide,
  che attende 1,5 s al load, esce corretta). **Soluzione**: esportare una
  **copia statica del deck** (animazioni disabilitate via CSS `!important`,
  UI fissa nascosta) con lo stesso `export-pdf.sh` — PDF corretto con 14
  pagine/14 immagini. Il deck supporta anche `?export=1` per nascondere
  contatore e pulsante edit negli screenshot.
- **Export PPTX — non previsto dalla skill**: implementato lato laboratorio
  con lo stesso approccio di Marp: screenshot Edge headless per slide
  (1920×1080, `?export=1`) + `python-pptx` → PPTX 16:9 con un'immagine
  full-bleed per slide (snapshot statico). Script riutilizzabile:
  `scripts/build-pptx.py`.
- I repo sorgente restano clonati in `%TEMP%\opencode\html-slides-analysis\`
  (analisi e trascrizione: `video/transcript.en.vtt` + `transcript.txt`).

---

## Riferimenti

- [zarazhangrui/frontend-slides](https://github.com/zarazhangrui/frontend-slides) (MIT)
- [zarazhangrui/beautiful-html-templates](https://github.com/zarazhangrui/beautiful-html-templates) (34 bold template; clone locale in `beautiful-html-templates/`)
- [robonuggets/design-system](https://github.com/robonuggets/design-system) (MIT)
- [Video tutorial — Claude HTML Slides](https://youtu.be/t2ELuj2prA0) (Jay E | RoboNuggets)
- [Guida Marp del laboratorio](../marp-slides/guida-marp.md)
