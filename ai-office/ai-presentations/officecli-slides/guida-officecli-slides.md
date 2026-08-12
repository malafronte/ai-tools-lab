# Guida a OfficeCLI — deck di slide da terminale (e per agenti AI)

> Guida operativa su come creare presentazioni `.pptx` con OfficeCLI, basata sulla
> skill `officecli` e sulla documentazione ufficiale: README del repository
> [iOfficeAI/OfficeCLI](https://github.com/iOfficeAI/OfficeCLI), la
> [wiki GitHub](https://github.com/iOfficeAI/OfficeCLI/wiki/Home) e l'help in linea
> (verificata con OfficeCLI **v1.0.143** su Windows/PowerShell 7). La cartella
> contiene [`examples/`](examples/) — lo script riproducibile
> `genera-deck-officecli.ps1`, il deck `risultati-q4-2025.pptx` della sezione
> [Esempio end-to-end](#esempio-end-to-end-verificato) e i **6 deck di confronto**
> della sezione [Creare slide da un riferimento HTML o da un template PPTX](#creare-slide-da-un-riferimento-html-o-da-un-template-pptx).

## Indice

- [Guida a OfficeCLI — deck di slide da terminale (e per agenti AI)](#guida-a-officecli--deck-di-slide-da-terminale-e-per-agenti-ai)
  - [Indice](#indice)
  - [Cos'è OfficeCLI](#cosè-officecli)
  - [Installazione e verifica](#installazione-e-verifica)
  - [Concetti fondamentali](#concetti-fondamentali)
    - [Architettura a tre livelli](#architettura-a-tre-livelli)
    - [Il sistema di path](#il-sistema-di-path)
    - [Unità, colori e valori](#unità-colori-e-valori)
    - [L'help in linea (regola d'oro per gli agenti)](#lhelp-in-linea-regola-doro-per-gli-agenti)
  - [Flusso di lavoro minimo](#flusso-di-lavoro-minimo)
  - [Vedere il risultato: il loop render → guarda → correggi](#vedere-il-risultato-il-loop-render--guarda--correggi)
  - [Le slide](#le-slide)
  - [Le forme (shape)](#le-forme-shape)
  - [Tabelle](#tabelle)
  - [Grafici](#grafici)
  - [Immagini](#immagini)
  - [Diagrammi mermaid](#diagrammi-mermaid)
  - [Palette colori e tema](#palette-colori-e-tema)
  - [Template e riuso](#template-e-riuso)
    - [Merge con placeholder `{{key}}`](#merge-con-placeholder-key)
    - [Dump → batch (round-trip)](#dump--batch-round-trip)
    - [Partire da un file esistente](#partire-da-un-file-esistente)
    - [Clonare slide](#clonare-slide)
  - [File HTML di riferimento: cosa si può e cosa no](#file-html-di-riferimento-cosa-si-può-e-cosa-no)
  - [Creare slide da un riferimento HTML o da un template PPTX](#creare-slide-da-un-riferimento-html-o-da-un-template-pptx)
    - [Il contesto: perché questo confronto](#il-contesto-perché-questo-confronto)
    - [Fonte dei riferimenti: due cartelle, due nature diverse](#fonte-dei-riferimenti-due-cartelle-due-nature-diverse)
    - [Workflow A — da riferimento HTML (costruzione nativa)](#workflow-a--da-riferimento-html-costruzione-nativa)
    - [Workflow B — da template PPTX (copia + arricchimento)](#workflow-b--da-template-pptx-copia--arricchimento)
    - [I 6 deck prodotti e la verifica con PowerPoint](#i-6-deck-prodotti-e-la-verifica-con-powerpoint)
    - [Lezioni apprese dall'esecuzione reale](#lezioni-apprese-dallesecuzione-reale)
    - [Quale approccio scegliere](#quale-approccio-scegliere)
    - [Tempi osservati: generazione iniziale vs modifiche a posteriori](#tempi-osservati-generazione-iniziale-vs-modifiche-a-posteriori)
    - [Riusabilità dello script `genera-deck-officecli.ps1`](#riusabilità-dello-script-genera-deck-officeclips1)
  - [Note relatore, metadati e impostazioni](#note-relatore-metadati-e-impostazioni)
  - [Batch, resident mode e output JSON](#batch-resident-mode-e-output-json)
  - [Controllo qualità](#controllo-qualità)
  - [Pitfall comuni](#pitfall-comuni)
  - [Skill specializzate e MCP](#skill-specializzate-e-mcp)
  - [Esempio end-to-end verificato](#esempio-end-to-end-verificato)
  - [Riferimenti](#riferimenti)

---

## Cos'è OfficeCLI

**OfficeCLI** è una CLI open source (Apache 2.0) progettata per dare a un agente AI
(ma anche a un umano) il controllo completo su Word, Excel e PowerPoint in **una
sola riga di comando**:

- **Singolo binario, zero dipendenze**: il runtime .NET è incluso; non serve
  Microsoft Office installato.
- **Formati**: legge, modifica e crea `.docx`, `.xlsx`, `.pptx` (OpenXML).
- **Motore di rendering integrato**: trasforma i documenti in HTML/PNG/SVG,
  chiudendo il ciclo *render → guarda → correggi* per chi genera slide senza
  poterle "vedere" in PowerPoint.
- **Output deterministici**: ogni comando supporta `--json`, pensato per
  l'automazione.
- **Help schema-driven**: proprietà, alias ed esempi sono interrogabili da riga
  di comando (`officecli help …`), senza indovinare.

> **Nota sulle versioni**: la wiki ufficiale è aggiornata per v1.0.64–v1.0.139;
> questa guida è stata verificata con v1.0.143. Quando serve certezza sui nomi
> delle proprietà, l'help in linea della propria installazione è la fonte più
> affidabile.

---

## Installazione e verifica

Su Windows (PowerShell):

```powershell
irm https://d.officecli.ai/install.ps1 | iex
```

Alternative: `scoop install officecli` oppure, su qualsiasi piattaforma,
`npm install -g @officecli/officecli`. Poi verificare:

```powershell
officecli --version
```

Se il comando non viene trovato dopo l'installazione, riaprire il terminale.
OfficeCLI controlla gli aggiornamenti in background (disattivabili con
`officecli config autoUpdate false`).

---

## Concetti fondamentali

### Architettura a tre livelli

| Livello | Scopo | Comandi |
|---|---|---|
| **L1: Lettura** | Viste semantiche del documento | `view` (text, annotated, outline, stats, issues, html, svg, screenshot), `watch` |
| **L2: DOM** | Operazioni sugli elementi | `get`, `query`, `set`, `add`, `remove`, `move`, `swap` |
| **L3: XML grezzo** | Fallback universale via XPath | `raw`, `raw-set`, `add-part`, `validate` |

Regola d'oro: **partire sempre dal livello più alto** e scendere solo quando
serve. `add`/`set` con `--prop chiave=valore` coprono praticamente tutto ciò che
serve per un deck.

### Il sistema di path

I path sono gerarchici e **1-based** (convenzione XPath):

| Path | Cosa individua |
|---|---|
| `/` | La presentazione (livello documento) |
| `/slide[N]` | La slide N |
| `/slide[N]/shape[M]` | La forma M sulla slide N |
| `/slide[N]/table[M]/tr[R]/tc[C]` | Cella di tabella (riga R, colonna C) |
| `/slide[N]/chart[M]` | Grafico |
| `/slide[N]/picture[M]` | Immagine |
| `/theme` | Tema (colori e font) |
| `/slide[N]/notes` | Note relatore |

I comandi di scrittura (`add`, `set`, `remove`) restituiscono path con **ID
stabili** (`/slide[1]/shape[@id=100000]`): preferirli nei flussi multi-comando,
perché gli indici posizionali si spostano con le inserzioni, gli ID no. PowerPoint
accetta anche `shape[@name=NomeForma]`.

### Unità, colori e valori

**Dimensioni** — senza suffisso i valori sono in EMU; i suffissi più comuni:

| Unità | Suffisso | Equivalente EMU |
|---|---|---|
| Centimetri | `cm` | 360.000 |
| Pollici | `in` | 914.400 |
| Punti | `pt` | 12.700 |
| Pixel | `px` | 9.525 |

Esempio: `--prop width=2.54cm` ≡ `--prop width=914400`.

**Colori** — accettati in più formati:

- Esadecimale: `FF0000`, `#FF0000`, `F00`
- Nome: `red`, `blue`, `white`, `orange`, `gold`, `navy`, … (lista ampia)
- Funzione RGB: `rgb(255,0,0)`
- Colori di tema (scheme): `accent1`…`accent6`, `dk1`, `dk2`, `lt1`, `lt2`,
  `hlink`, `folhlink` — usabili ovunque (fill, color, background)

**Spaziature**: `12pt`, `0.5cm`, `1.5x`, `150%`.

**Booleani**: vero = `true`/`1`/`yes`; falso = `false`/`0`/`no`.

**Convenzioni di indice**: i path sono 1-based (`/slide[3]` = terza slide);
`--index` è 0-based (array).

### L'help in linea (regola d'oro per gli agenti)

Quando non si è sicuri di una proprietà, di un alias o di un formato valore,
**si interroga l'help invece di indovinare** — un solo comando batte il
ciclo indovina-verifica-riprova:

```bash
officecli help                                  # Tutti i comandi
officecli help pptx                             # Tutti gli elementi pptx
officecli help pptx set                         # Elementi settabili
officecli help pptx set shape                   # Proprietà di una forma (schema completo)
officecli help pptx add chart                   # Proprietà di add del grafico
officecli help pptx theme                       # Tema: colori e font
officecli help pptx set shape --json            # Versione machine-readable
```

---

## Flusso di lavoro minimo

```powershell
officecli create deck.pptx                              # 1. file vuoto
officecli set deck.pptx / --prop slideSize=16:9         # 2. formato widescreen
officecli add deck.pptx / --type slide --prop layout=title --prop title="Q4 Report"
officecli add deck.pptx '/slide[1]' --type shape --prop text="Revenue grew 25%" --prop x=2cm --prop y=5cm --prop font=Arial --prop size=24 --prop color=FFFFFF
officecli view deck.pptx outline                        # 3. struttura in testo
officecli view deck.pptx html --browser                 # 4. anteprima renderizzata
officecli validate deck.pptx                            # 5. validazione OpenXML
officecli close deck.pptx                               # 6. flush su disco
```

Nota: ogni comando avvia automaticamente un processo *resident* che tiene il
file in memoria (timeout 60 s). Con `open`/`close` la sessione è esplicita e il
timeout sale a 12 minuti. Le letture di officecli vedono sempre le ultime
modifiche; il flush su disco avviene con `save`/`close` o automaticamente a
riposo. **Prima che un programma esterno (Word, PowerPoint, un renderer, il
PDF export) legga il file, eseguire `save` o `close`.**

---

## Vedere il risultato: il loop render → guarda → correggi

Generare slide senza vederle è "volare alla cieca": senza visualizzazione un
agente non capisce se il titolo sfora, se due forme si sovrappongono o se una
palette stona. OfficeCLI risolve con il rendering integrato (nessun Office
richiesto):

| Comando | Cosa produce |
|---|---|
| `view deck.pptx html` | HTML standalone su stdout (asset inline); `> file.html` per salvarlo |
| `view deck.pptx html --browser` | Apre l'HTML nel browser di default |
| `view deck.pptx html --start 1 --end 3` | Solo le slide 1–3 |
| `view deck.pptx svg` | SVG vettoriale per slide (1920×1080, self-contained) |
| `view deck.pptx screenshot -o slide.png` | PNG per slide (per agenti multimodali) |
| `watch deck.pptx` | Server locale `http://localhost:26315` con auto-refresh ad ogni comando |
| `view deck.pptx pdf` | PDF (tramite plugin `exporter`, se installato) |

**`watch` + selezione dal browser**: nel preview live si possono cliccare le
forme (click, shift-click, selezione a box); `officecli get deck.pptx selected
--json` restituisce i path di ciò che l'utente ha selezionato, così l'agente può
operare esattamente su quegli elementi (es. "rendi queste rosse").

Viste testuali utili in ogni fase:

```powershell
officecli view deck.pptx outline       # sintesi: titolo per slide, conteggi
officecli view deck.pptx text          # testo puro, slide per slide
officecli view deck.pptx annotated     # tipi di forma, font, dimensioni, alt-text
officecli view deck.pptx stats         # conteggi e uso font
officecli view deck.pptx issues        # problemi di struttura/formato/accessibilità
```

---

## Le slide

**Aggiungere slide** (`add … / --type slide`):

```powershell
officecli add deck.pptx / --type slide --prop title="Introduzione"     # con titolo
officecli add deck.pptx / --type slide --prop layout=blank             # layout
officecli add deck.pptx / --type slide --prop layout=blank --prop background=1A1A2E
officecli add deck.pptx / --type slide --prop layout=blank --prop transition=morph
officecli add deck.pptx / --type slide --prop layout=blank --prop transition=fade --prop advanceTime=3000 --prop advanceClick=false
```

- **`layout`** (title, blank, twoContent, titleOnly, titleContent, section,
  comparison o nome del layout nel master) è **solo metadati**: i placeholder
  del layout **non vengono materializzati automaticamente**. Per popolare gli
  slot si passa `--prop title=…` (crea una forma titolo con `phType=title`) e/o
  `--prop text=…` (crea una forma corpo con `phType=body`), oppure si
  aggiungono placeholder espliciti: `add deck.pptx '/slide[1]' --type
  placeholder --prop phType=title`.
- **`background`** accetta: hex (anche con alpha `#RRGGBBAA`), scheme color,
  `transparent`/`none`, gradienti (`C1-C2[-C3][-angle]`, `radial:C1-C2[-focus]`,
  `path:C1-C2[-focus]`) e image fill (`image:/percorso/file.png`).

**Modificare una slide** (`set … /slide[N]`): `background`, `transition`,
`advanceTime`, `advanceClick`, `notes`.

**Riordinare, copiare, eliminare**:

```powershell
officecli move deck.pptx '/slide[3]' --index 0        # sposta in testa (index 0-based)
officecli add deck.pptx / --from '/slide[1]'          # clona la slide 1 in coda
officecli remove deck.pptx '/slide[3]'                # elimina
```

---

## Le forme (shape)

Le forme sono il mattone fondamentale della slide: text box, rettangoli,
frecce, simboli di flowchart, callout — oltre 70 geometrie preimpostate.

**Aggiungere** (parent `/slide[N]`):

```powershell
officecli add deck.pptx '/slide[1]' --type shape --prop text="Hello World" --prop x=2cm --prop y=3cm --prop width=10cm --prop height=5cm
officecli add deck.pptx '/slide[1]' --type shape --prop preset=decision --prop text="Approvato?" --prop fill=FFC000 --prop x=8cm --prop y=6cm --prop width=6cm --prop height=4cm
officecli add deck.pptx '/slide[1]' --type shape --prop preset=star5 --prop fill=FFD700 --prop "geometry=M 50,0 L 100,100 L 0,100 Z"
```

**Proprietà principali** (una selezione; l'elenco completo è in
`officecli help pptx set shape`):

| Area | Proprietà |
|---|---|
| Posizione e dimensione | `x`, `y` (alias `left`/`top`), `width`/`w`, `height`/`h`, `rotation`, `flipH`, `flipV`, `zorder` |
| Riempimento | `fill` (hex/scheme/`none`), `gradient` (`"C1-C2-angle"`), `image`, `opacity` |
| Contorno | `line`, `lineWidth`, `lineDash`, `lineOpacity` |
| Testo | `text` (`\n` = a capo), `font`, `size`, `bold`, `italic`, `color`, `underline`, `spacing`, `baseline` |
| Layout testo | `align`, `valign`, `margin`, `indent`, `lineSpacing`, `spaceBefore`/`spaceAfter`, `autoFit`, `list` (bullet/dash/arrow/check/star/numbered/…) |
| Effetti | `shadow` (`"COLOR-BLUR-ANGLE-DIST-OPACITY"`), `glow` (`"COLOR-RADIUS-OPACITY"`), `reflection`, `softEdge` |
| 3D | `rot3d` (`"rotX,rotY,rotZ"`), `bevel`, `depth`, `material`, `lighting` |
| Metadati | `name`, `alt`, `link` |

> Nota: `shape[1]` di una slide creata con `--type slide` è tipicamente il
> titolo; le forme di contenuto partono da `shape[2]+`.

**Animare una forma** (proprietà `animation`, formato
`EFFETTO[-direzione][-durata][-trigger][-delay=N][-easein=N][-easeout=N]`):

```powershell
officecli set deck.pptx '/slide[1]/shape[1]' --prop animation=flyIn-left-300-after-delay=200-easein=50
officecli set deck.pptx '/slide[1]/shape[2]' --prop animation=fade-entrance-800
```

Effetti disponibili: appear, fade, fly, zoom, wipe, bounce, float, split, wheel,
spin, grow, swivel, checkerboard, blinds, bars, box, circle, diamond, dissolve,
flash, plus, random, strips, wedge, bold, wave, crawl, swipe. Classi:
`entrance` (default), `exit`, `emphasis`.

---

## Tabelle

```powershell
officecli add deck.pptx '/slide[3]' --type table --prop rows=4 --prop cols=4 --prop x=2cm --prop y=3cm --prop width=20cm --prop height=8cm
officecli set deck.pptx '/slide[3]/table[1]/tr[1]/tc[1]' --prop text="Regione" --prop bold=true --prop fill=4472C4 --prop color=FFFFFF --prop align=center
officecli set deck.pptx '/slide[3]/table[1]' --prop style=medium2      # stile catalogo PowerPoint
officecli remove deck.pptx '/slide[3]/table[1]/tr[3]'                  # elimina una riga
```

- Path delle celle: `/slide[N]/table[M]/tr[R]/tc[C]`, con scorciatoia
  `cell[R,C]`; riferimenti stabili `table[@id=N]`.
- Stili da catalogo PowerPoint via `style` (es. `medium2`); `fill`/`background`
  per celle, `align` per il contenuto.
- Colonne virtuali: `get`/`swap`/`copyFrom` su `/slide[N]/table[M]/col[C]`.

---

## Grafici

```powershell
officecli add deck.pptx '/slide[2]' --type chart --prop chartType=bar --prop title="Fatturato ($M)" --prop "categories=Q1,Q2,Q3,Q4" --prop "series1=2025:2.1,2.8,3.2,4.5" --prop "series2=2024:1.8,2.3,2.7,3.6" --prop x=2cm --prop y=3cm --prop width=20cm --prop height=13cm --prop legend=bottom --prop "colors=4472C4,ED7D31"
```

- **Tipi** (`chartType`): bar, column, line, pie, doughnut, area, scatter,
  bubble, radar, stock, combo, waterfall, funnel, treemap, sunburst,
  boxWhisker, histogram, pareto + varianti stacked/percentStacked/3d
  (es. `columnStacked`, `bar3d`) e `pieOfPie`/`barOfPie`.
- **Dati**: `categories` (etichette separate da virgola), `series1`,
  `series2`, … (formato `Nome:val1,val2,…`) oppure `data="Serie:1,2,3;Serie2:4,5,6"`.
- **Posizione**: `x`/`y`/`width`/`height` o scorciatoia `anchor=x,y,w,h`
  (es. `anchor=2cm,4cm,20cm,12cm`).
- **Stile**: `colors`, `legend` (top/bottom/left/right/none), `dataLabels`,
  `axisTitle`, `catTitle`, `axisMin`/`axisMax`, `gridlines`, `title.font`/
  `title.size`/`title.color`, `labelFont` (`"size:color:bold"`), `style` (1–48).
- **Serie**: aggiunta/rimozione a posteriori su `/slide[N]/chart[M]/series[K]`.
- **Animazioni**: `add … /slide[N]/chart[M]/animation --type animation --prop
  effect=fade --prop chartBuild=byCategory` (o bySeries, asOneObject, …).

---

## Immagini

```powershell
officecli add deck.pptx '/slide[4]' --type picture --prop src=foto-team.jpg --prop x=4cm --prop y=3.5cm --prop width=16cm --prop height=10cm --prop alt="Foto del team"
```

- Formati: PNG/JPG/GIF/SVG; `src` è il percorso del file.
- Fill modes (`stretch`/`contain`/`cover`/`tile`), `brightness`/`contrast`,
  `rotation`, `link` + `tooltip`.
- Query utili: `query deck.pptx "picture"` e `query deck.pptx
  "picture:no-alt"` (accessibilità).
- `view annotated` segnala le immagini senza alt text con un ⚠ — lo stesso
  controllo che fa `view issues`.

---

## Diagrammi mermaid

```powershell
officecli add deck.pptx '/slide[4]' --type diagram --prop "mermaid=flowchart LR; A[Ideazione] --> B{Approvato?}; B -->|sì| C[Produzione]" --prop x=1cm --prop y=4cm --prop width=22cm --prop height=10cm
```

- Alias: `--type diagram` ≡ `--type flowchart`; sorgente inline (`mermaid=`,
  alias `text`/`dsl`) o da file (`src`/`path` per `.mmd`).
- **`render`**: `auto` (default), `native` (flowchart e sequenceDiagram in forme
  native modificabili, zero dipendenze) o `image` (tutti i tipi mermaid —
  gantt, pie, class, ER, … — come PNG; il sorgente viaggia nell'alt text per
  restare rigenerabile).
- Dopo l'add il diagramma vive come **gruppo di forme** (native) o **immagine**:
  non esiste un nodo `diagram` persistente; per riposizionarlo/ridimensionarlo
  si agisce sul gruppo (`get /slide[N]/group[M]`, `set … --prop x=…`).
- Nota: per i tipi non coperti dal rendering nativo (gantt, ecc.) usare
  `--prop render=image`.

---

## Palette colori e tema

**Tema della presentazione** (`/theme`): si impostano i colori dello schema e i
font di titolo/corpo, e i colori di tema diventano richiamabili ovunque per
nome (`accent1`, `dk1`, `lt1`, …):

```powershell
officecli set deck.pptx /theme --prop dk1=1A1A2E --prop accent1=4472C4 --prop accent2=ED7D31
officecli set deck.pptx /theme --prop headingFont="Segoe UI" --prop bodyFont="Segoe UI"
officecli set deck.pptx /theme --prop hyperlink=0563C1
```

Voci dello schema colori: `dk1`, `lt1`, `dk2`, `lt2`, `accent1`…`accent6`,
`hyperlink` (alias `hlink`), `followedhyperlink` (alias `folhlink`). Font:
`headingFont` (alias `major`), `bodyFont` (alias `minor`), con varianti
`.ea`/`.cs` per CJK e script complessi.

**In alternativa, a livello di presentazione** (stesse voci, sintassi
`theme.*`): `--prop theme.color.accent1=…`, `theme.font.major.latin=…`,
`theme.font.minor.latin=…`.

> **Limite noto** (dall'help in linea): il tema supporta la modifica delle voci
> dello schema colori e dei font; la **sostituzione completa del tema non è
> supportata**. Per un tema grafico completo conviene partire da un `.pptx` già
> stilizzato (vedi Template e riuso).

---

## Template e riuso

Ci sono quattro strade complementari.

### Merge con placeholder `{{key}}`

Il modo più economico per generare N deck da un layout unico: si progetta il
template una volta e lo si riempie deterministicamente, senza rigenerare da
zero (e senza token LLM per ogni variante):

```powershell
officecli merge q4-template.pptx q4-acme.pptx --data '{"client":"Acme","total":"$5.200"}'
officecli merge q4-template.pptx q4-acme.pptx --data dati.json
```

I placeholder `{{key}}` vengono sostituiti in paragrafi, celle di tabella,
forme, intestazioni/piè di pagina e titoli di grafico.

### Dump → batch (round-trip)

`dump` serializza un documento (o un sottoalbero) in JSON batch replayabile;
`batch` lo riapplica. È il ponte tra "ho un template esistente" e "generami
variazioni":

```powershell
officecli dump template.pptx -o blueprint.json        # intero documento
officecli dump template.pptx '/slide[1]' -o s1.json   # una singola slide
officecli batch nuovo.pptx --input blueprint.json     # replay
```

Per `.pptx` la copertura del dump riguarda testo, tabelle, immagini, grafici,
note e tema; OLE, 3D, video/audio, SmartArt e morph passano via raw-set.

### Partire da un file esistente

Il modo più semplice per usare un template grafico completo (tema, master,
layout, font): **copiare il file e modificarlo**.

```powershell
Copy-Item template-deck.pptx mio-deck.pptx
officecli open mio-deck.pptx
officecli set mio-deck.pptx / --prop find="NOME_CLIENTE" --prop replace="Acme"
officecli add mio-deck.pptx / --type slide --prop layout=blank ...
officecli close mio-deck.pptx
```

Il find/replace globale (`set <file> / --prop find=… --prop replace=…`) è
utilissimo per riempire un template: sostituisce su tutto il documento, anche
attraverso i confini dei run, con supporto regex (`--prop regex=true`) e
case-insensitive (`--prop 'find=(?i)pattern' --prop regex=true`).

### Clonare slide

```powershell
officecli add mio-deck.pptx / --from '/slide[2]'    # duplica la slide 2 in coda
```

---

## File HTML di riferimento: cosa si può e cosa no

**OfficeCLI non importa HTML**: non esiste un comando "HTML → PPTX". L'HTML
compare solo in **uscita** (il renderer integrato), quindi un file `.html` di
riferimento non può essere passato a officecli come layout. Due usi realistici:

1. **Spec visiva per l'agente**: il file HTML (o la sua descrizione) viene
   letto da chi genera i comandi, che ricrea layout e palette in `--prop`
   espliciti. Si può perfino convertirlo in spec con gli strumenti di scraping.
2. **Confronto post-generazione**: si genera il deck, si esporta la resa con
   `view deck.pptx html > deck.html` e si confronta con il riferimento.

Se l'obiettivo è partire proprio da un HTML, il laboratorio offre una strada
dedicata: la skill `dom-to-pptx` (cartella `ai-office/ai-presentations/html-to-pptx/`),
che converte slide HTML in PPTX modificabili — OfficeCLI e quella pipeline sono
complementari, non intercambiabili.

---

## Creare slide da un riferimento HTML o da un template PPTX

Questa sezione documenta l'esperimento di confronto realizzato in questo
laboratorio: **sei deck** (15 slide ciascuna) sullo stesso contenuto
(`ai-io/come-leggono-i-documenti-gli-agenti.md`), in **tre stili** diversi
(The Bridge, Cobalt Grid, Swiss Modern) e con **due approcci** di generazione:

| Approccio | Idea | File prodotti |
|---|---|---|
| **A — da riferimento HTML** | L'agente legge il CSS/HTML del design (palette, font, layout) e costruisce il deck **da zero con forme e testo nativi** via `add`/`set` | `examples/come-leggono-i-documenti-{stile}-da-html.pptx` |
| **B — da template PPTX** | Si parte dal `.pptx` già esistente (prodotto dal convertitore `html-to-pptx`) e lo si **arricchisce in modo nativo** con officecli (metadati, slide aggiuntive, note, validazione) | `examples/come-leggono-i-documenti-{stile}-da-template.pptx` |

Tutto il codice è riproducibile con `examples/genera-deck-officecli.ps1`.

### Il contesto: perché questo confronto

Il punto di partenza è un'osservazione pratica: **gli agenti AI producono
presentazioni bellissime in HTML** (layout CSS, font, palette curate), ma il
prodotto finale richiesto dai clienti è quasi sempre `.pptx`. Due strade
possibili:

1. **Convertire l'HTML in PPTX** con una pipeline dedicata (`html-to-pptx` /
   `dom-to-pptx` in questo repo): ottima fedeltà, ma ogni modifica al contenuto
   richiede di rigenerare il deck dal convertitore.
2. **Generare il PPTX direttamente con OfficeCLI**: il design va "tradotto"
   dall'agente in forme e testo nativi (nessuna resa automatica), ma il risultato
   è un file con testo realmente modificabile in PowerPoint, più leggero e
   governabile da script.

L'esperimento misura cosa significa percorrere la seconda strada nei due casi:
con un **riferimento di stile HTML** (palette/font da ricopiare) e con un
**riferimento di template PPTX** (un file esistente da cui partire).

### Fonte dei riferimenti: due cartelle, due nature diverse

Nel laboratorio esistono **due coppie di file PPTX con lo stesso nome**, ed è
importante non confonderle:

| Cartella | Contenuto | Natura |
|---|---|---|
| `html-slides/examples/*.pptx` | Ogni slide è **una sola immagine PNG a schermo intero** (render dell'HTML) | Raster: il design NON è editabile come forme |
| `html-to-pptx/output/*.pptx` | Ogni slide ha **forme e testo nativi** (font, colori, textbox, tabelle reali) | Nativo: il design è editabile |

L'ispezione con officecli lo mostra immediatamente: per i file raster,
`get /slide[1] --depth 2` restituisce una sola `picture` a tutto schermo;
per quelli nativi, decine di `shape` con `font=Fraunces`, `color=#EDE4D6`, ecc.
**Per il workflow B (da template) usare sempre i file in `html-to-pptx/output/`**:
partire da un raster significherebbe sovrapporre testo a un'immagine senza
poter modificare il design.

### Workflow A — da riferimento HTML (costruzione nativa)

1. **Leggere il riferimento** (CSS del design): estrarre palette e font.
   Esempio, dai tre temi usati:

   | Tema | Sfondo / carta | Inchiostro | Accento | Display | Body | Mono |
   |---|---|---|---|---|---|---|
   | The Bridge | `#16110B` / `#1D1710` | `#EDE4D6` | `#E8A33D` | Fraunces | Work Sans | Space Mono |
   | Cobalt Grid | `#F0EBDE` / `#E6E0CE` | `#1F2BE0` | `#1F2BE0` | Newsreader | Hanken Grotesk | DM Mono |
   | Swiss Modern | `#FFFFFF` | `#000000` | `#FF3300` | Archivo | Nunito | Archivo |

2. **Costruire un piccolo design system in script**: funzioni che emettono
   kicker, titoli, card, callout, tabelle e "pipe" con i colori/font del tema
   (vedi le funzioni `T-*` nello script). Lo stesso contenuto delle 15 slide
   viene riusato per tutti e tre gli stili: cambiano solo palette e font.

3. **Slide per slide**: `add --type slide --prop layout=blank` + `set
   background` + forme (`add --type shape`) + tabelle native (`add --type
   table`) + run per le enfasi nel testo (vedi sotto).

4. **Chiusura del loop**: `validate` + `view issues` + controllo visivo con
   `view html` o `watch`.

Dettagli pratici emersi dall'esecuzione reale:

- **Le dimensioni senza suffisso sono EMU**: `--prop x=1.7` fallisce; serve
  sempre `--prop x=1.7cm`. In PowerShell conviene un helper `Cm()` che
  normalizza i valori.
- **Enfasi nel titolo (italic/colore)**: non servono più textbox affiancate.
  Si aggiunge una shape con il testo principale e poi un **run**:
  `officecli add deck.pptx '/slide[N]/shape[@id=…]' --type run --prop
  text="…" --prop color=… --prop italic=true`. Il run si concatena al testo
  della shape senza problemi di larghezza (il parser `add` risponde con il
  path `@id=` della nuova shape, da usare subito dopo).
- **Tabelle**: `--prop style=none` per controllare manualmente colori e font
  di header e righe; le celle si scrivono con
  `set …/table[N]/tr[R]/tc[C] --prop text=… --prop font=… --prop color=…`.
- **I path posizionali contano**: dopo la prima tabella di una slide, la
  seconda va indirizzata come `table[2]` (non `table[1]`). Tenere un contatore
  per slide.
- **`view issues` come metro**: al termine, i deck nativi mostravano solo
  qualche warning di overflow testuale (testo più lungo dell'altezza della
  shape) e zero problemi di struttura; `validate` passa senza errori.

### Workflow B — da template PPTX (copia + arricchimento)

1. **Copiare il template** (`html-to-pptx/output/…pptx`) nel file di
   destinazione: il design nativo (font, colori, layout) arriva gratis.
2. **Arricchire con officecli**, senza toccare le forme esistenti:
   - metadati: `set <file> / --prop title=… --prop author=…`;
   - slide aggiuntiva nativa: `add <file> / --type slide` (attenzione: i
     template `PptxGenJS` non espongono il layout `blank`, quindi **senza**
     `--prop layout`);
   - note relatore: `add <file> '/slide[1]' --type notes --prop text=…`;
   - validazione: `validate` + `view issues`.
3. **Verifica finale** in PowerPoint (vedi sotto).

Questo workflow mostra la forza del "parti da un file esistente" tipico di
officecli: il design già pronto viene lasciato intatto, mentre metadati, note,
slide e controlli sono aggiunti in modo programmatico e deterministico.

### I 6 deck prodotti e la verifica con PowerPoint

Tutti i file sono in `examples/` e sono stati generati e verificati così:

```powershell
# validazione strutturale (officecli)
officecli validate <deck>.pptx
officecli view <deck>.pptx issues
# verifica con PowerPoint reale (apertura COM)
$pp = New-Object -ComObject PowerPoint.Application
$pres = $pp.Presentations.Open("<deck>.pptx", $true, $false, $false)  # readonly, no window
$pres.Slides.Count
$pres.Close(); $pp.Quit()
```

| Deck | Slide | validate | issues | PowerPoint |
|---|---|---|---|---|
| bridge-da-html | 15 | ✅ | 0 | ✅ apre |
| bridge-da-template | 15 | ✅ | 0 mie + 14 ereditate dal template (contrasto) | ✅ apre |
| cobalt-grid-da-html | 15 | ✅ | 0 | ✅ apre |
| cobalt-grid-da-template | 15 | ✅ | 0 | ✅ apre |
| swiss-modern-da-html | 15 | ✅ | 0 | ✅ apre |
| swiss-modern-da-template | 15 | ✅ | 0 | ✅ apre |

> Nota: le 14 issue di `bridge-da-template` (testo ambra su fondo scuro a basso
> contrasto) sono **ereditate dal template originale** prodotto dal convertitore
> `html-to-pptx`, non introdotte da officecli — le slide aggiunte in modo nativo
> sono pulite.

Risultato del confronto: **officecli crea deck PPTX nativi pienamente validi**
in entrambi gli approcci. Con il riferimento HTML il risultato è
completamente modificabile (testo, forme, tabelle native) ma richiede la
traduzione manuale del design in comandi; con il template PPTX il design
arriva già pronto e officecli aggiunge gli strati operativi (metadati, note,
slide extra) senza toccare la grafica.

### Lezioni apprese dall'esecuzione reale

1. **Il riferimento conta**: i PPTX in `html-slides/examples/` sono raster
   (una picture per slide), quelli in `html-to-pptx/output/` sono nativi.
   Prima di "usare un template", ispezionarlo con `get /slide[1] --depth 2`.
2. **I layout del template non sono garantiti**: `--prop layout=blank` può
   fallire su template generati da altre librerie (PptxGenJS espone solo
   `DEFAULT`). In caso di errore, aggiungere la slide senza `layout`.
3. **Le unità sono obbligatorie**: valori di lunghezza senza suffisso sono
   EMU e i decimali vengono rifiutati; `x=1.7cm` sì, `x=1.7` no.
4. **I font vanno calibrati sulla slide, non sul documento**: su un deck 16:9
   (33,9 × 19 cm) un body a 9–10 pt è illeggibile e riempie solo un angolo
   della slide. La scala corretta misurata in laboratorio: body ≥ 12 pt,
   kicker/tag ≥ 10,5–11,5 pt, tabelle 11–11,5 pt, titoli 26–30 pt display.
   `view issues` segnala anche le shape che sforano il bordo destro e quelle
   che traboccano in basso (es. l'ultima card di una colonna oltre i 19,05 cm
   di altezza della slide).
5. **L'enfasi nei titoli si fa con i run**, non con textbox affiancate: il
   calcolo manuale della larghezza è fragile e produce overflow oltre il
   bordo destro (lo segnala `view issues`).
6. **Il batch di shape su scala (90 slide) richiede uno script**: le funzioni
   `T-*` con un hashtable per tema rendono il tutto riproducibile e
   riutilizzabile per nuovi contenuti.
7. **`view issues` è un buon canarino**: dopo ogni iterazione segnala
   overflow e larghezze fuori bordo prima che il file venga consegnato.
8. **La verifica finale va fatta con PowerPoint stesso** (o LibreOffice):
   `validate` controlla lo schema OpenXML, ma solo l'apertura reale conferma
   che il file è utilizzabile dall'applicazione finale.

### Quale approccio scegliere

| Criterio | A — da riferimento HTML | B — da template PPTX |
|---|---|---|
| Design curato da zero | Richiede traduzione manuale del CSS in comandi | Arriva dal file esistente |
| Testo modificabile | ✅ nativo | ✅ nativo (se il template è nativo) |
| Costo di generazione | Alto (molti `add`) | Basso (copia + pochi `add`) |
| Flessibilità del design | Massima (qualsiasi palette/font) | Limitata a ciò che c'è nel template |
| Output più leggero | Sì (solo forme native) | Dipende dal template |
| Caso d'uso tipico | Nuovo deck da un mood/design esistente | Aggiornare/popolare un deck già approvato |

Regola pratica: se esiste già un PPTX approvato con il design giusto,
**partire da quello (B)**; se si parte da un'idea o da un design HTML, **A**
dà il controllo totale — pagando il prezzo della traduzione in comandi.
In entrambi i casi il risultato è un `.pptx` nativo, valido e verificabile.

### Tempi osservati: generazione iniziale vs modifiche a posteriori

I tempi misurati in laboratorio meritano una riflessione esplicita, perché
ridimensionano alcune aspettative sull'approccio A.

**Generazione iniziale — accettabile.** I tre deck "da HTML" (15 slide
ciascuno, ~1.200 comandi `add`/`set` complessivi) sono stati prodotti in **un
singolo run dello script, dell'ordine di pochi minuti**: officecli in resident
mode esegue ogni mutazione in decine di millisecondi, quindi il collo di
bottiglia non è mai il CLI. Anche la prima versione, con i difetti (font
troppo piccoli, overflow), è arrivata in tempi contenuti.

**Modifiche a posteriori — molto più costose.** Correggere i difetti emersi
dopo la prima generazione (font sotto-scalati, card oltre il bordo inferiore
della slide 14, tag di card su 2-3 righe, callout che traboccano) ha richiesto
**un numero elevato di iterazioni e tempi complessivi di molto superiori** a
quelli della generazione iniziale (decine di minuti contro minuti). Il motivo
non è la lentezza di officecli, ma la natura del ciclo di lavoro:

| Fase di un'iterazione | Costo | Note |
|---|---|---|
| Diagnosi | Alto | `view issues` è testuale: dice *dove* c'è un overflow, ma non *come appare*; per capire serve il rendering (`view html`/`watch` o l'apertura in PowerPoint) |
| Correzione | Medio | Ogni fix va fatto **nel codice dello script** (single source of truth), non sul file |
| Rigenerazione | Medio | Ogni iterazione riesegue lo script completo sui 3 temi (~qualche minuto) |
| Verifica | Alto | `view issues` + apertura PowerPoint COM su 3 file, più il controllo visivo umano |

A questo si aggiunge che i difetti più frequenti nascono da **stime manuali**
(larghezza di un testo, altezza di una box) che solo il rendering reale
smentisce: senza un feedback visivo immediato ogni errore costa un'intera
iterazione.

**Considerazioni generali emerse dalla sessione:**

1. **Il design system va deciso prima di scrivere la prima slide**: scala
   font (body ≥ 12 pt su 16:9), griglia verticale, altezze delle card. In
   questa sessione la scala font era stata impostata in modo sbagliato
   (dimensioni da documento, non da slide) ed è stata la fonte del maggior
   numero di iterazioni.
2. **Lo script è la single source of truth**: le modifiche si fanno nel
   codice e si rigenera; modificare il `.pptx` direttamente con `set` è
   sensato solo per ritocchi puntuali (una shape, un testo), non per cambi
   sistematici (palette, font, layout di tutte le slide).
3. **Il gate finale è obbligatorio e va automatizzato**: `validate` +
   `view issues` + apertura con PowerPoint (COM o manuale). Nessuna di queste
   da sola basta: lo schema può essere valido e la slide illeggibile (font
   minuscoli) o il file aprirsi e il testo traboccare.
4. **Più il processo è iterativo, più conviene il workflow B**: se il design
   esiste già (template nativo), le modifiche a posteriori si riducono a
   pochi `add`/`set` e il rischio di regressioni di layout è minimo. È il
   motivo per cui, a parità di contenuto, "da template" ha richiesto una
   frazione del tempo di "da HTML".
5. **Le stime manuali di layout sono la causa principale dei refusi**:
   larghezze di testo stimate "a occhio", altezze di box sottostimate,
   coordinate che escono dal bordo. Chi vuole ridurre le iterazioni deve
   usare fin da subito componenti collaudati (le funzioni `T-*`) e controlli
   automatici (issues) invece di fidarsi del calcolo mentale.

### Riusabilità dello script `genera-deck-officecli.ps1`

**Sì, è riusabile — con una distinzione netta tra pattern e contenuto.**

**Riusabile così com'è (il pattern):**

- Le **funzioni helper** (`O`, `Cm`, `Sh`, `Set-Run`, `NumPagina`,
  `PipeFileToken`) sono generiche: servono per qualsiasi deck costruito con
  officecli da PowerShell.
- Il **design system `T-*`** (`T-Kicker`, `T-Title`, `T-Card`, `T-Callout`,
  `T-Table`, `T-Steps`, `T-Flow`) è interamente parametrizzato dall'hashtable
  del tema: per un **nuovo riferimento HTML** basta aggiungere un nuovo tema
  (bg, carta, accento, font display/body/mono, margine) e le stesse funzioni
  producono il nuovo stile. È esattamente come sono nati Cobalt Grid e Swiss
  Modern dal tema Bridge.
- Il **workflow B (da template)** è già generico: prende qualsiasi template
  nativo in input, lo copia, aggiunge metadati, una slide extra e note,
  valida. Basta cambiare i path in `$pairs`.

**Da riscrivere per altri contenuti (il contenuto):**

- `Build-Deck` contiene le **15 slide e i loro testi/coordinate**: è lì che
  vive il contenuto del documento sorgente. Per un altro documento si
  riscrive questa funzione riusando i componenti `T-*`.
- Le **coordinate in cm** e le altezze delle box sono calibrate sulla slide
  16:9 (33,87 × 19,05 cm): se si cambia formato slide, vanno ricalibrate.
- I testi sono in italiano e riferiti al documento `come-leggono-...md`.

**Come adattarlo a un nuovo riferimento (ricetta):**

1. Copiare lo script e aggiungere/sostituire gli hashtable dei temi con la
   palette e i font del nuovo design (letti dal CSS del riferimento).
2. Riscrivere `Build-Deck` con il proprio contenuto, riusando le `T-*`;
   per componenti nuovi (es. un grafico, un'immagine, un diagramma mermaid)
   aggiungere funzioni analoghe.
3. Mantenere la scala font collaudata (body ≥ 12 pt, kicker ≥ 11 pt,
   tabelle ≥ 11 pt) e la chiusura `validate` + `view issues` + PowerPoint.
4. Usare `$pairs` per l'approccio B con i propri template nativi.

**Limite onesto**: lo script elimina la ripetizione dei comandi officecli e
fornisce componenti riusabili, ma **non automatizza il layout**: decidere dove
mettere ogni elemento e quanto deve essere alto resta un lavoro manuale
(ed è la parte che, come visto sopra, genera le iterazioni). Per questo,
quando il design esiste già, il workflow B resta la strada più economica.

---

## Note relatore, metadati e impostazioni

**Note relatore**:

```powershell
officecli add deck.pptx '/slide[1]' --type notes --prop text="Benvenuti. Oggi presentiamo i risultati del quarto trimestre."
officecli set deck.pptx '/slide[1]' --prop notes="Testo aggiornato"
officecli get deck.pptx '/slide[1]/notes'
```

**Metadati e impostazioni di presentazione** (`set … /`):

```powershell
officecli set deck.pptx / --prop title="Risultati Q4" --prop author="Team Strategia" --prop subject="Review trimestrale" --prop keywords="Q4, fatturato"
officecli set deck.pptx / --prop slideSize=16:9            # 16:9, 4:3, 16:10, a4, a3, letter, banner, …
officecli set deck.pptx / --prop slideWidth=24cm --prop slideHeight=13.5cm
officecli set deck.pptx / --prop show.loop=true --prop show.useTimings=true
officecli set deck.pptx / --prop print.what=handouts --prop print.colorMode=grayscale
officecli set deck.pptx / --prop defaultFont="Segoe UI"    # font di default globale
```

**Transizioni tra slide** (su `/slide[N]`): `fade`, `push`, `wipe`, `split`,
`reveal`, `morph`, `random`, `none` e preset P15; `morph…` attiva il
prefissaggio automatico dei nomi delle forme (`!!`).

---

## Batch, resident mode e output JSON

**Resident mode**: `open` tiene il documento in memoria; `close` salva e
rilascia; `save` salva senza rilasciare. `OFFICECLI_RESIDENT_FLUSH=each` forza
il flush su disco a ogni mutazione (utile quando un altro programma legge il
file dopo ogni comando).

**Batch**: più operazioni in un solo passaggio, con `--json`:

```powershell
officecli batch deck.pptx --commands '[{"op":"add","parent":"/","type":"slide","props":{"title":"Fine"}},{"op":"set","path":"/slide[1]","props":{"background":"1A1A2E"}}]'
officecli batch deck.pptx --input comandi.json --best-effort   # applica ciò che riesce
```

Dal v1.0.137 il batch è **atomico di default**: se un elemento fallisce, l'intero
batch viene annullato (il file resta identico); `--best-effort` ripristina il
vecchio comportamento "applica ciò che riesce".

**JSON**: `--json` su quasi tutti i comandi. Le mutazioni rispondono con
`{"success": true, "path": …}`; gli errori con codice strutturato
(`not_found`, `invalid_value`, `unsupported_property`, …) e suggerimento.

---

## Controllo qualità

```powershell
officecli validate deck.pptx                 # validazione OpenXML
officecli view deck.pptx issues              # problemi struttura/formato/accessibilità
officecli view deck.pptx issues --type format
officecli view deck.pptx stats
officecli query deck.pptx "shape:contains("Revenue")"     # forme per contenuto
officecli query deck.pptx "picture:no-alt"                # immagini senza alt text
```

`view issues` segnala, tra l'altro, slide senza titolo e immagini prive di alt
text: per evitare il warning "slide senza titolo" basta creare le slide con
`--prop title=…` o aggiungere un placeholder titolo (`--type placeholder
--prop phType=title`), anche se il titolo visivo è una forma di design.

---

## Pitfall comuni

| Trappola | Correzione |
|---|---|
| `--name "foo"` | Tutti gli attributi passano da `--prop name="foo"` |
| Path `[N]` non quotati | Sempre tra virgolette: `'/slide[1]'` (il glob espande le parentesi) |
| `shape[1]` usato per il contenuto | `shape[1]` è tipicamente il titolo; il contenuto parte da `shape[2]+` |
| Indovinare i nomi delle proprietà | `officecli help pptx set shape` prima di scrivere |
| File aperto in PowerPoint/WPS | Chiuderlo prima di modificare |
| `\n` nei testi shell | Usare `\\n` o virgolette con escape |
| `$15M` nei testi PowerShell/`sh` | Il `$` è interpretato dalla shell: apici singoli (`'$15M'`) o batch JSON |
| Modifiche non visibili a programmi esterni | `save`/`close` prima che altri strumenti leggano il file |
| `layout=title` senza contenuto | `layout` è solo metadati: passare `title=`/`text=` o aggiungere placeholder |

---

## Skill specializzate e MCP

OfficeCLI installa/espone skill specifiche per tipologia di deck:

```powershell
officecli load_skill pptx        # deck generici (board review, sales, all-hands, lancio prodotto)
officecli load_skill pitch-deck  # solo fundraising (seed/Series A-C/SAFE)
officecli load_skill morph-ppt   # presentazioni animate Morph
officecli load_skill morph-ppt-3d
```

Regola: una skill per artefatto; per un deck si carica `pptx` (o la più
specifica), non la si somma ad altre. Per gli agenti che parlano con OfficeCLI
via JSON-RPC esiste anche un server MCP integrato: `officecli mcp claude`
(oppure `cursor`, `vscode`, `lmstudio`) — espone tutte le operazioni come tool.

---

## Esempio end-to-end verificato

Il file `examples/risultati-q4-2025.pptx` (in questa cartella) è stato generato
con i comandi seguenti, eseguiti e validati (v1.0.143, PowerShell 7): 4 slide —
titolo scuro, grafico a barre, tabella, diagramma mermaid.

```powershell
$deck = "examples/risultati-q4-2025.pptx"
officecli create $deck
officecli set $deck / --prop slideSize=16:9 --prop title="Risultati Q4 2025" --prop author="Team Strategia"

# Palette (tema): scuro + due accenti
officecli set $deck /theme --prop dk1=1A1A2E --prop accent1=4472C4 --prop accent2=ED7D31

# Slide 1 — titolo su fondo scuro (forme manuali per il controllo completo)
officecli add $deck / --type slide
officecli set $deck '/slide[1]' --prop background=1A1A2E
officecli add $deck '/slide[1]' --type shape --prop 'text=Risultati Q4 2025' --prop x=3cm --prop y=5cm --prop width=20cm --prop height=3cm --prop 'font=Segoe UI' --prop size=40 --prop bold=true --prop color=FFFFFF --prop fill=none
officecli add $deck '/slide[1]' --type shape --prop 'text=Presentato dal Team Strategia' --prop x=3cm --prop y=9cm --prop width=20cm --prop height=2cm --prop 'font=Segoe UI' --prop size=18 --prop color=CCCCCC --prop fill=none

# Slide 2 — grafico a barre
officecli add $deck / --type slide --prop 'layout=blank'
officecli set $deck '/slide[2]' --prop background=FFFFFF
officecli add $deck '/slide[2]' --type shape --prop 'text=Fatturato per trimestre' --prop x=1cm --prop y=0.5cm --prop width=22cm --prop height=2cm --prop 'font=Segoe UI' --prop size=28 --prop bold=true --prop color=1A1A2E --prop fill=none
officecli add $deck '/slide[2]' --type chart --prop chartType=bar --prop title='Fatturato ($M)' --prop 'categories=Q1,Q2,Q3,Q4' --prop 'series1=2025:2.1,2.8,3.2,4.5' --prop 'series2=2024:1.8,2.3,2.7,3.6' --prop x=2cm --prop y=3cm --prop width=20cm --prop height=13cm --prop legend=bottom --prop 'colors=4472C4,ED7D31'

# Slide 3 — tabella con intestazione colorata
officecli add $deck / --type slide --prop 'layout=blank'
officecli set $deck '/slide[3]' --prop background=F5F5F5
officecli add $deck '/slide[3]' --type shape --prop 'text=Performance regionale' --prop x=1cm --prop y=0.5cm --prop width=22cm --prop height=2cm --prop 'font=Segoe UI' --prop size=28 --prop bold=true --prop color=1A1A2E --prop fill=none
officecli add $deck '/slide[3]' --type table --prop rows=4 --prop cols=4 --prop x=2cm --prop y=3cm --prop width=20cm --prop height=8cm
officecli set $deck '/slide[3]/table[1]/tr[1]/tc[1]' --prop text=Regione --prop bold=true --prop fill=4472C4 --prop color=FFFFFF --prop align=center
officecli set $deck '/slide[3]/table[1]/tr[1]/tc[2]' --prop text=Fatturato --prop bold=true --prop fill=4472C4 --prop color=FFFFFF --prop align=center
officecli set $deck '/slide[3]/table[1]/tr[1]/tc[3]' --prop text=Obiettivo --prop bold=true --prop fill=4472C4 --prop color=FFFFFF --prop align=center
officecli set $deck '/slide[3]/table[1]/tr[1]/tc[4]' --prop text=Scostamento --prop bold=true --prop fill=4472C4 --prop color=FFFFFF --prop align=center
officecli set $deck '/slide[3]/table[1]/tr[2]/tc[1]' --prop text='Nord America'
officecli set $deck '/slide[3]/table[1]/tr[2]/tc[2]' --prop text='$4.2M'
officecli set $deck '/slide[3]/table[1]/tr[2]/tc[3]' --prop text='$3.8M'
officecli set $deck '/slide[3]/table[1]/tr[2]/tc[4]' --prop text='+10.5%' --prop color=00AA00
officecli set $deck '/slide[3]/table[1]/tr[3]/tc[1]' --prop text=EMEA
officecli set $deck '/slide[3]/table[1]/tr[3]/tc[2]' --prop text='$2.8M'
officecli set $deck '/slide[3]/table[1]/tr[3]/tc[3]' --prop text='$3.0M'
officecli set $deck '/slide[3]/table[1]/tr[3]/tc[4]' --prop text='-6.7%' --prop color=FF0000
officecli set $deck '/slide[3]/table[1]/tr[4]/tc[1]' --prop text='Asia Pacifico'
officecli set $deck '/slide[3]/table[1]/tr[4]/tc[2]' --prop text='$1.5M'
officecli set $deck '/slide[3]/table[1]/tr[4]/tc[3]' --prop text='$1.2M'
officecli set $deck '/slide[3]/table[1]/tr[4]/tc[4]' --prop text='+25.0%' --prop color=00AA00
officecli set $deck '/slide[3]/table[1]' --prop style=medium2

# Slide 4 — diagramma mermaid (render auto: PNG se c'è un backend, altrimenti forme native)
officecli add $deck / --type slide --prop 'layout=blank'
officecli set $deck '/slide[4]' --prop background=FFFFFF
officecli add $deck '/slide[4]' --type shape --prop 'text=Flusso di produzione' --prop x=1cm --prop y=0.5cm --prop width=22cm --prop height=2cm --prop 'font=Segoe UI' --prop size=28 --prop bold=true --prop color=1A1A2E --prop fill=none
officecli add $deck '/slide[4]' --type diagram --prop 'mermaid=flowchart LR; A[Ideazione] --> B{Approvato?}; B -->|sì| C[Produzione]; B -->|no| D[Revisione]; D --> B' --prop x=1cm --prop y=4cm --prop width=22cm --prop height=10cm

# Note relatore, transizioni, validazione finale
officecli add $deck '/slide[1]' --type notes --prop 'text=Benvenuti. Oggi presentiamo i risultati del quarto trimestre 2025.'
officecli add $deck '/slide[2]' --type notes --prop 'text=Evidenziare la crescita del 25% anno su anno nel quarto trimestre.'
officecli set $deck '/slide[1]' --prop transition=fade
officecli set $deck '/slide[2]' --prop transition=wipe-left
officecli set $deck '/slide[3]' --prop transition=push-left
officecli set $deck '/slide[4]' --prop transition=dissolve
officecli validate $deck
officecli view $deck outline
officecli close $deck
```

**Lezioni dall'esecuzione reale**:

- Il diagramma mermaid con `render=auto` è stato sintetizzato come **immagine**
  (`/slide[4]/picture[@id=…]`): su questo sistema c'era un backend browser
  disponibile. Senza backend, il fallback è `native` (forme modificabili).
- Nell'outline le slide appaiono "(untitled)" perché i titoli sono forme di
  design senza `phType=title`: per l'accessibilità (e per `view issues`) si
  può aggiungere un placeholder titolo nascosto (`--type placeholder --prop
  phType=title`).
- `validate` è passato senza errori e le transizioni/note sono state applicate
  senza problemi.

---

## Riferimenti

- Repository: <https://github.com/iOfficeAI/OfficeCLI>
- Wiki ufficiale (home): <https://github.com/iOfficeAI/OfficeCLI/wiki/Home>
  — pagine chiave per PowerPoint: [powerpoint-reference](https://github.com/iOfficeAI/OfficeCLI/wiki/powerpoint-reference),
  [ppt-slide](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-slide),
  [ppt-shape](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-shape),
  [ppt-chart](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-chart),
  [ppt-table](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-table),
  [ppt-picture](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-picture),
  [ppt-theme](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-theme),
  [ppt-notes](https://github.com/iOfficeAI/OfficeCLI/wiki/ppt-notes),
  [diagram](https://github.com/iOfficeAI/OfficeCLI/wiki/diagram),
  [command-view](https://github.com/iOfficeAI/OfficeCLI/wiki/command-view-ppt),
  [command-merge](https://github.com/iOfficeAI/OfficeCLI/wiki/command-merge),
  [command-reference](https://github.com/iOfficeAI/OfficeCLI/wiki/command-reference),
  [workflows](https://github.com/iOfficeAI/OfficeCLI/wiki/workflows)
- Skill ufficiale per agenti: <https://officecli.ai/SKILL.md>
- Sito: <https://officecli.ai>
- Skill locale usata da questo laboratorio: `C:\Users\genna\.agents\skills\officecli\SKILL.md`
- Strumenti complementari nel laboratorio per partire da HTML:
  `ai-office/ai-presentations/html-to-pptx/` (skill `dom-to-pptx`)
