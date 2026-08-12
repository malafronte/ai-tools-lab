
# Guida a Marp — dalle slide in Markdown a HTML, PDF e PowerPoint puliti

> Guida operativa basata sull'esperienza reale in questo laboratorio (Windows 11,
> Node 24.16, npm 11.13, `@marp-team/marp-cli` v4.5.0). La cartella contiene:
> [`examples/`](examples/) — i deck generati (`come-leggono-i-documenti` tema
> scuro e `come-leggono-i-documenti-chiaro` tema chiaro, in `.md`/`.html`/`.pdf`/`.pptx`);
> [`theme-previews/`](theme-previews/) — il deck completo renderizzato con tutti
> i 9 temi, navigabile da [`anteprime-temi.html`](theme-previews/anteprime-temi.html);
> [`skills/`](skills/) — la **skill modificata** pronta per l'installazione su
> un altro sistema.

## Indice

- [Guida a Marp — dalle slide in Markdown a HTML, PDF e PowerPoint puliti](#guida-a-marp--dalle-slide-in-markdown-a-html-pdf-e-powerpoint-puliti)
  - [Indice](#indice)
  - [Cos'è Marp](#cosè-marp)
    - [Cosa lo rende utile per un agente AI](#cosa-lo-rende-utile-per-un-agente-ai)
  - [Installare la CLI di Marp](#installare-la-cli-di-marp)
  - [L'estensione Marp per VS Code](#lestensione-marp-per-vs-code) (con [bug noti](#bug-noto-della-v360-verificato-su-questo-setup-agosto-2026))
  - [La skill `marp-slides` (robonuggets)](#la-skill-marp-slides-robonuggets)
    - [Installazione (limitata a questo repo)](#installazione-limitata-a-questo-repo)
    - [Installazione da `skills/` (skill modificata)](#installazione-da-skills-skill-modificata)
    - [Uso](#uso)
    - [Lezioni apprese dall'uso reale (importanti per l'agente)](#lezioni-apprese-dalluso-reale-importanti-per-lagente)
    - [Template aggiuntivi installati nella skill](#template-aggiuntivi-installati-nella-skill)
  - [Confronto dei temi con `theme-previews/`](#confronto-dei-temi-con-theme-previews)
  - [Struttura minima di un documento Marp](#struttura-minima-di-un-documento-marp)
  - [Uso da command line — e le regole d'oro](#uso-da-command-line--e-le-regole-doro)
    - [Comandi puliti (regole d'oro)](#comandi-puliti-regole-doro)
    - [Riepilogo flag essenziali](#riepilogo-flag-essenziali)
    - [Verifica rapida che l'output sia pulito](#verifica-rapida-che-loutput-sia-pulito)
  - [Limitazioni dell'export PowerPoint](#limitazioni-dellexport-powerpoint)
  - [Opzioni aggiuntive non testate](#opzioni-aggiuntive-non-testate)
  - [Riferimenti](#riferimenti)

---

## Cos'è Marp

**Marp** (acronimo di *Markdown Presentation Ecosystem*) è un ecosistema open
source (MIT) per creare **presentazioni a partire da Markdown**: si scrive il
contenuto in un semplice file `.md`, si separano le slide con `---` e si
ottengono deck in HTML, PDF o PowerPoint.

L'ecosistema è composto da tre pezzi:

| Pacchetto | Ruolo | Note |
|---|---|---|
| **Marpit** (`@marp-team/marpit`) | Framework di conversione Markdown → slide | È la base tecnica; non è un tool autonomo |
| **Marp Core** (`@marp-team/marp-core`) | Engine preconfigurato (tema, stili, sintassi estesa) | Include Marpit come dipendenza |
| **Marp CLI** (`@marp-team/marp-cli`) | Interfaccia da terminale per convertire i file | È ciò che si installa per l'uso da CLI |

> **Nota**: installando la CLI, **Marpit e Marp Core vengono già installati
> automaticamente come dipendenze** (verificato con `npm ls -g`: `marpit@3.2.2`
> presente sotto `marp-cli@4.5.0`). Non serve installare `@marp-team/marpit`
> separatamente, a meno che non si voglia sviluppare un engine Marpit-based
> personalizzato, e in quel caso va dichiarato come dipendenza del proprio
> progetto, non globalmente.

### Cosa lo rende utile per un agente AI

- **Il sorgente è Markdown**: un LLM lo scrive in modo naturale e deterministico, senza generare file binari direttamente.
- **Versionabile**: le slide sono testo puro, si diffano e si revisionano come codice.
- **Stile dichiarativo**: temi e stile via frontmatter YAML + CSS; SVG e HTML in linea (con `html: true`) permettono grafici, card, dashboard e componenti interattivi.

---

## Installare la CLI di Marp

La CLI è un tool Node.js e si installa con npm. Su questo setup (Windows) è stata
installata **globalmente**, perché è un CLI cross-progetto:

```powershell
npm install -g @marp-team/marp-cli
```

Verifica:

```powershell
marp --version
# @marp-team/marp-cli v4.5.0 (w/ @marp-team/marp-core v4.4.0)
```

Alternative:

| Scenario | Comando |
|---|---|
| Uso una tantum senza installare nulla | `npx @marp-team/marp-cli slides.md --pdf` |
| CLI installata globalmente (consigliato) | `marp slides.md --pdf` |
| Documentazione di tutte le opzioni | `marp --help` |

> **Requisiti per PDF/PPTX/immagini**: la conversione verso questi formati usa un
> **browser headless** (Chrome o Edge). La CLI li cerca automaticamente
> (`--browser auto`); su Windows con Edge presente non serve configurare nulla.
> L'export HTML, invece, non richiede alcun browser.

---

## L'estensione Marp per VS Code

L'estensione ufficiale **Marp for VS Code** aggiunge l'anteprima live delle slide
direttamente nell'editor:

1. In VS Code aprire il pannello *Extensions* (Ctrl+Shift+X).
2. Cercare **Marp for VS Code** (editore: marp-team) e installarla.
3. Abilitare le due impostazioni essenziali per l'uso con HTML/SVG e immagini locali
   (`settings.json` del workspace o utente):

```json
{
  "markdown.marp.enableHtml": true,
  "markdown.marp.allowLocalFiles": true
}
```

| Impostazione | Effetto |
|---|---|
| `markdown.marp.enableHtml` | Renderizza i tag HTML/SVG presenti nel Markdown (senza, i tag restano testo) |
| `markdown.marp.allowLocalFiles` | Permette di includere immagini locali relative (`./img.png`) |

Per aprire l'anteprima: con un file `.md` aperto, usare *Marp: Preview* dalla
palette comandi (Ctrl+Shift+P) oppure il pulsante di preview Markdown classico
con l'estensione attiva. L'anteprima è **live** (si aggiorna al salvataggio).

### ⚠️ Bug noto della v3.6.0 (verificato su questo setup, agosto 2026)

L'estensione Marp per VS Code **v3.6.0** presenta due comportamenti anomali
sui file Markdown normali (senza `marp: true`):

1. **Inietta un frontmatter `marp: false` anche su un Markdown standard.**
   Usando il comando *Toggle Marp feature for current Markdown* (dall'icona
   Marp nella barra del titolo dell'editor) su un file che **non** è un deck
   Marp, l'estensione aggiunge comunque un frontmatter `marp: false` all'inizio
   del file, modificandolo senza che l'utente lo abbia richiesto esplicitamente.
   L'iniezione avviene a prescindere dal contenuto del documento.

2. **Sostituisce lo switch di anteprima nativo di VS Code.** I pulsanti
   nativi di VS Code per alternare la renderizzazione del Markdown
   (*Open Preview* con lente + pagina, che mostra il sorgente a sinistra e la
   preview a destra) vengono nascosti/sostituiti dall'icona Marp nella barra
   del titolo dell'editor. Resta solo l'icona Marp, rendendo più difficile
   tornare alla preview Markdown standard.

**Soluzione temporanea consigliata:** usare la combinazione di tasti
**`Ctrl+K V`** (apri preview a fianco) che **funziona sempre**,
indipendentemente dall'icona mostrata — oppure `Ctrl+Shift+V` per la preview
a tutto schermo. In alternativa, il toggle del frontmatter si può gestire a
mano nel file, senza passare dall'icona dell'estensione.

> Aggiornamento al bug 1: sul codice sorgente della v3.6.0 il comando
> `toggleMarpFeature` è progettato per inserire `marp: true` quando il
> frontmatter non esiste e per invertire un valore esistente (true ↔ false).
> Il comportamento osservato (`marp: false` iniettato su file standard) è
> quindi da considerare **non conforme alla logica attesa** ed è stato
> documentato come bug in attesa di verifica sulle versioni successive.

---

## La skill `marp-slides` (robonuggets)

La skill usata per generare i deck di questo laboratorio è
[`robonuggets/marp-slides`](https://github.com/robonuggets/marp-slides)
(MIT): insegna a un agente AI come comporre slide Marp con **SVG charts,
dashboard components, temi scuri/chiari** e 22 deck di esempio come standard
di qualità.

### Installazione (limitata a questo repo)

1. Clonare la repo in una cartella temporanea:

```powershell
git clone --depth 1 https://github.com/robonuggets/marp-slides
```

2. Copiare la skill nelle due posizioni di progetto (Claude Code e OpenCode):

```powershell
Copy-Item -Recurse .\marp-slides .claude\skills\marp-slides
Copy-Item -Recurse .\marp-slides .opencode\skills\marp-slides
Remove-Item -Recurse .claude\skills\marp-slides\.git, .opencode\skills\marp-slides\.git
```

La struttura copiata è:

```text
marp-slides/
├── SKILL.md       # Regole, componenti, design system
└── examples/      # 22 deck di riferimento (facebook-ads, coffee, fitness, …)
```

3. **Riavviare** Claude Code / OpenCode: le skill vengono caricate all'avvio.

### Installazione da `skills/` (skill modificata)

Questa cartella contiene anche la **skill modificata** in
[`skills/marp-slides/`](skills/marp-slides/): è la versione rielaborata in
questo laboratorio (con le regole d'oro dell'export, i 7 template softaworks
e le regole di leggibilità dei temi scuri), pronta per essere installata su
un altro sistema senza clonare la repo originale.

```powershell
# Claude Code
Copy-Item -Recurse .\skills\marp-slides .claude\skills\marp-slides

# OpenCode
Copy-Item -Recurse .\skills\marp-slides .opencode\skills\marp-slides
```

Le modifiche rispetto all'originale sono documentate in
[`skills/marp-slides/README.md`](skills/marp-slides/README.md):
`--html` nel prerequisito di export, sezione "Extra Templates", regole di
leggibilità per i temi scuri, template e riferimenti softaworks.

### Uso

- La skill si attiva sui trigger `marp`, `slides`, `presentation`, `deck`.
- Prima di generare, l'agente legge 2–3 esempi dello stile richiesto dalla
  cartella `examples/` (categorie: data/dashboard, lifestyle/editorial,
  guide/how-to, travel, showcase, fun).
- Temi inclusi: **dark starter** (Outfit + Raleway, accent `#ff6b1a`) e
  **light theme** (swap variabili, Space Grotesk + Plus Jakarta Sans o simili).

### Lezioni apprese dall'uso reale (importanti per l'agente)

1. **`html: true` nel frontmatter non basta alla CLI**: per l'export serve il flag `--html` (vedi regole d'oro). Per l'anteprima VS Code serve `markdown.marp.enableHtml: true`.
2. **Colori hardcoded**: gli SVG e i tag in linea spesso usano colori fissi (`#ff6b1a` ecc.). Quando si passa dal tema scuro al chiaro vanno **sostituiti anche nel corpo del documento**, non solo nelle variabili CSS.
3. **Componenti "scuri"**: il terminal mockup ha colori propri che sul tema chiaro vanno corretti (es. testo `#fff` fisso, non `var(--light)`, che nel tema chiaro diventerebbe quasi nero su sfondo scuro).
4. **Leggibilità nei temi scuri**: i font molto sottili (Raleway 100–200, come nel dark starter della skill) su sfondo nero si leggono male. Usare `font-weight: 400` (o superiore) per `section` e `h2`, e colori corpo chiari (`#bbb` o più chiari, mai `#999` o più scuri).

### Template aggiuntivi installati nella skill

Oltre ai 2 temi della skill (`marp-slides`), nella cartella
`templates/` della skill (in `.opencode/skills/marp-slides/` e
`.claude/skills/marp-slides/`) sono stati aggiunti:

- **7 template completi** da `softaworks/agent-toolkit` (MIT): basic, minimal,
  colorful, dark, gradient, tech, business — CSS embedded, pronti all'uso.
  Attenzione: contenuti placeholder in giapponese e font JP-oriented, da
  adattare all'italiano.
- **7 riferimenti didattici**: sintassi Marp, pattern immagini, guida temi CSS,
  best practices, selezione tema, funzionalità avanzate, temi ufficiali.
- Altre raccolte di temi community segnalate nel `templates/README.md`:
  [MARP Template Library](https://yoanbernabeu.github.io/MARP-Template-Library/),
  [marp-community-themes](https://rnd195.github.io/marp-community-themes/).

---

## Confronto dei temi con `theme-previews/`

Per vedere come **lo stesso deck completo** viene renderizzato da ogni tema,
la cartella [`theme-previews/`](theme-previews/) contiene:

- [`anteprime-temi.html`](theme-previews/anteprime-temi.html) — pagina con
  schede (tab) per i 9 temi; cliccare su un'anteprima e navigare le 14 slide
  con le frecce per confrontare sezioni, tabelle, card e albero di decisione;
- `preview-<Tema>.md` + `preview-<Tema>.html` — il deck completo esportato
  per ciascun tema (Dark starter, Light, Basic, Minimal, Colorful, Dark,
  Gradient, Tech, Business).

Per i 7 temi softaworks il file `.md` combina il CSS del template con il CSS
dei componenti della skill (card, pill, terminal, flowchart) mappato sulla
palette del tema. Per rigenerare tutte le anteprime:

```powershell
Get-ChildItem theme-previews -Filter "*.md" | ForEach-Object {
  marp $_.FullName --html --allow-local-files --output ($_.FullName -replace '\.md$', '.html')
}
```

---

## Struttura minima di un documento Marp

```markdown
---
marp: true
theme: default
paginate: true
html: true
style: |
  @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800&family=Raleway:wght@100;200;300;400;500;600&display=swap');
  :root {
    --accent: #ff6b1a; --dark: #000; --card: #0a0a0a;
    --border: #1a1a1a; --body: #999; --label: #666; --muted: #555; --light: #fff;
  }
  section { background: var(--dark); color: var(--light); font-family: 'Raleway', sans-serif; padding: 50px 70px; }
  h1 { font-family: 'Outfit', sans-serif; font-weight: 800; color: var(--light); }
  h3 { font-family: 'Outfit', sans-serif; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.2em; }
  strong { color: var(--accent); }
footer: ''
---

<!-- _class: lead -->

# Titolo della presentazione

Sottotitolo

---

### Etichetta di sezione

## Titolo slide

Contenuto della slide.
```

| Campo frontmatter | Significato |
|---|---|
| `marp: true` | Abilita il rendering Marp |
| `theme: default` | Tema base (in alternativa: `bare`, `bespoke`, o un file CSS) |
| `paginate: true` | Mostra il numero di pagina |
| `html: true` | Abilita i tag HTML/SVG nel documento (per l'anteprima VS Code) |
| `style: \|` | Blocco CSS inline applicato a tutto il deck |
| `footer: ''` | Footer (vuoto per disabilitarlo) |

Regole di composizione: una slide = idea; `---` separa le slide; heading
`###` = etichetta sezione, `##` = titolo slide, `#` = titolo di presentazione
(slide lead). Immagini solo con **percorsi relativi** (`./img.png`), mai
assoluti.

---

## Uso da command line — e le regole d'oro

> ⚠️ **La regola d'oro**: la CLI Marp **ignora `html: true` del frontmatter**
> quando converte. Senza il flag `--html` i tag HTML/SVG vengono restituiti
> come **testo letterale** (si vedono `<div>`, `<svg>`… dentro le slide).
> Per ottenere deck puliti (HTML, PDF **e** PPTX) il flag `--html` è
> **obbligatorio**.

### Comandi puliti (regole d'oro)

```powershell
# HTML — presentazione navigabile (mantiene animazioni e <details>)
marp slides.md --html --output slides.html

# PDF — sempre con --html e --allow-local-files se ci sono immagini locali
marp slides.md --html --pdf --allow-local-files

# PowerPoint
marp slides.md --html --pptx --allow-local-files

# Anteprima live nel browser (utile durante la scrittura)
marp slides.md --preview

# Watch mode: rigenera al salvataggio
marp slides.md --html --pdf --watch
```

### Riepilogo flag essenziali

| Flag | Effetto | Obbligatorio? |
|---|---|---|
| `--html` | Abilita i tag HTML/SVG anche nell'export | **SÌ** — senza, i tag restano come testo |
| `--allow-local-files` | Permette l'accesso a file locali (immagini) | Sì, se il deck usa immagini locali (non è sicuro su contenuti non fidati) |
| `--output <path>` / `-o` | Percorso del file di output (senza, la CLI usa il nome del sorgente) | No |
| `--pdf` / `--pptx` / `--html` (come formato) | Sceglie il formato di conversione | Sì, almeno uno |
| `--images png` / `--images jpeg` | Converte ogni slide in un'immagine (prima slide con `--image`) | No |
| `--image-scale` | Scala delle immagini esportate (default 1; 2 per PPTX) | No |
| `--watch` / `-w` | Ricompila automaticamente al salvataggio | No |
| `--preview` / `-p` | Apre un'anteprima nel browser | No |
| `--server` / `-s` | Serve la presentazione su un server locale | No |
| `--theme <nome o file.css>` | Sostituisce il tema | No |
| `--title`, `--author`, `--description` | Metadati del documento | No |

### Verifica rapida che l'output sia pulito

Un modo rapido per controllare che un PDF non contenga tag escapati:

```powershell
markitdown slides.pdf -o out.md
# poi cercare '<div', '<svg', '&lt;' nel testo estratto: devono essere assenti
```

---

## Limitazioni dell'export PowerPoint

Verificato su questo setup (marp-cli 4.5.0):

- **Il PPTX è uno snapshot**: ogni slide viene esportata come **un'unica
  immagine** (PNG). Dentro il file `.pptx` **non ci sono campi di testo o forme
  modificabili** (verificato: 14 slide = 14 PNG, zero `<a:t>` nei file XML delle
  slide). Di conseguenza in PowerPoint **non si può modificare quasi nulla**:
  niente testo, niente shape, niente riscrittura dei contenuti.
- **Il flusso corretto è "modifica il `.md` → rigenera"**: il sorgente Markdown
  resta l'unica fonte di verità. Ogni modifica al contenuto si applica al file
  `.md` e si riesporta con `marp slides.md --html --pptx --allow-local-files`.
- Le **animazioni e gli elementi interattivi** (`<details>`, slider, checkbox,
  animazioni CSS) **non sono esportati in PPTX**: sopravvivono solo nell'HTML.
- La scala delle immagini nel PPTX è 2× per default (`--image-scale`), quindi i
  file PPTX risultano più pesanti dei PDF corrispondenti.

---

## Opzioni aggiuntive non testate

Queste opzioni esistono nella CLI v4.5.0 ma **non sono state testate in questo
laboratorio** (elenco da `marp --help`, da verificare prima di affidarcisi):

| Opzione | Descrizione | Perché non testata |
|---|---|---|
| `--pptx-editable` | Genera un PPTX **modificabile** (testo/shape reali) | Richiede **LibreOffice** installato; non presente su questo setup. Se attivata, le slide restano comunque "piatte" rispetto all'HTML e la resa può variare |
| `--pdf-notes` | Aggiunge le note del relatore come annotazioni PDF | Non verificata la resa |
| `--pdf-outlines` / `--pdf-outlines.pages` / `--pdf-outlines.headings` | Aggiunge segnalibri/outline al PDF | Non verificata la resa |
| `--template bespoke` / `--bespoke.*` | Template con controller on-screen, progress bar, transizioni (solo browser) | Non verificata |
| `--engine <modulo>` | Engine Marpit-based personalizzato | Richiede codice proprio |
| `--theme-set <file.css>` | Tema extra aggiuntivo | Non verificata |
| `--browser <chrome\|edge\|firefox>` / `--browser-path` | Forza un browser specifico per la conversione | Usato il default `auto` (Edge) |
| `--browser-protocol cdp \| webdriver-bidi` | Protocollo di comunicazione col browser | Default `cdp` |
| `--browser-timeout` | Timeout delle operazioni browser (default 30 s) | Non verificata |
| `--parallel <n>` / `--no-parallel` | Conversioni multiple in parallelo (default 5) | Non verificata |
| `--config-file <path>` | File di configurazione (`.marprc` / JSON) | Non verificata |
| `--input-dir <dir>` | Cartella base per markdown e temi | Non verificata |
| `--notes` | Estrae le note del relatore in un file di testo | Non verificata |
| `--metadata` | Definisce metadati avanzati | Non verificata |

> ⚠️ **`--pptx-editable`**: è l'opzione che risolverebbe la limitazione di
> modifica di PowerPoint, ma richiede LibreOffice (e a livello sperimentale).
> Al momento la scelta consapevole in questo laboratorio è **non installare
> LibreOffice** e mantenere il flusso "`.md` come fonte di verità + rigenera".

---

## Riferimenti

- [Marp — sito ufficiale](https://marp.app/) · [Marpit — documentazione](https://marpit.marp.app/)
- [marp-cli — repository GitHub](https://github.com/marp-team/marp-cli)
- [Marp for VS Code — estensione](https://marketplace.visualstudio.com/items?itemName=marp-team.marp-vscode)
- [robonuggets/marp-slides — skill usata](https://github.com/robonuggets/marp-slides)
- [softaworks/agent-toolkit — skill marp-slide (7 temi e riferimenti)](https://github.com/softaworks/agent-toolkit/tree/main/skills/marp-slide)
- [Guida alla conversione documenti per agenti AI (contesto di questo deck)](../../ai-io/come-leggono-i-documenti-gli-agenti.md)
