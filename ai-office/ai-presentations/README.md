# Presentazioni AI — Panoramica degli strumenti analizzati

> Guida generale del laboratorio dedicato alla **generazione di presentazioni (slide) con l'AI**.
> Descrive gli strumenti valutati, i flussi di lavoro verificati e le raccomandazioni emerse
> dagli esperimenti condotti in questo repository. Per ogni strumento rimanda alla
> documentazione dettagliata contenuta nella rispettiva cartella.

---

## Indice

- [Presentazioni AI — Panoramica degli strumenti analizzati](#presentazioni-ai--panoramica-degli-strumenti-analizzati)
  - [Indice](#indice)
  - [Cosa contiene questa cartella](#cosa-contiene-questa-cartella)
  - [Raccomandazioni in sintesi](#raccomandazioni-in-sintesi)
  - [Tabella comparativa](#tabella-comparativa)
  - [1. unPaper + skill `unpaper-deck` (strumento raccomandato)](#1-unpaper--skill-unpaper-deck-strumento-raccomandato)
    - [Il sito e il formato unPaper HTML](#il-sito-e-il-formato-unpaper-html)
    - [La skill `unpaper-deck` (authoring)](#la-skill-unpaper-deck-authoring)
    - [La CLI e il server MCP (conversione e validazione)](#la-cli-e-il-server-mcp-conversione-e-validazione)
    - [Estrazione di layout/template da un deck esistente](#estrazione-di-layouttemplate-da-un-deck-esistente)
    - [Verifica della qualità del risultato](#verifica-della-qualità-del-risultato)
    - [Riferimenti](#riferimenti)
  - [2. `frontend-slides` / `html-slides` (molto valida)](#2-frontend-slides--html-slides-molto-valida)
    - [Come funziona la skill](#come-funziona-la-skill)
    - [Le variazioni introdotte in questo repo](#le-variazioni-introdotte-in-questo-repo)
    - [Sinergia con `unpaper-deck`](#sinergia-con-unpaper-deck)
    - [Riferimenti](#riferimenti-1)
  - [3. ChatGPT (gpt-work) e Codex (`chatgpt-work/`, `codex-slides/`)](#3-chatgpt-gpt-work-e-codex-chatgptwork-codexslides)
    - [Uno stesso strumento, due varianti](#uno-stesso-strumento-due-varianti)
    - [Punti di forza](#punti-di-forza)
    - [Limiti emersi dagli esperimenti](#limiti-emersi-dagli-esperimenti)
    - [Riferimenti](#riferimenti-2)
  - [4. OfficeCLI (`officecli-slides/`)](#4-officecli-officecli-slides)
    - [Cosa fa](#cosa-fa)
    - [Esiti e valutazione](#esiti-e-valutazione)
    - [Riferimenti](#riferimenti-3)
  - [5. `dom-to-pptx` / `html-to-pptx` (convertitore generico HTML→PPTX)](#5-dom-to-pptx--html-to-pptx-convertitore-generico-htmlpptx)
    - [Cosa fa](#cosa-fa-1)
    - [Costo e limiti rispetto a unPaper](#costo-e-limiti-rispetto-a-unpaper)
    - [Riferimenti](#riferimenti-4)
  - [6. Marp (`marp-slides/`) — valutazione](#6-marp-marp-slides--valutazione)
  - [7. Flussi di lavoro consigliati](#7-flussi-di-lavoro-consigliati)
    - [Flusso A — Presentazione nuova, partenza rapida (consigliato)](#flusso-a--presentazione-nuova-partenza-rapida-consigliato)
    - [Flusso B — Presentazione con brand/template aziendale](#flusso-b--presentazione-con-brandtemplate-aziendale)
    - [Flusso C — Presentazione in HTML puro (web-first)](#flusso-c--presentazione-in-html-puro-web-first)
    - [Flusso D — Ritocchi, arricchimento e riuso di PPTX esistenti](#flusso-d--ritocchi-arricchimento-e-riuso-di-pptx-esistenti)
    - [Flusso E — Conversione generica HTML→PPTX](#flusso-e--conversione-generica-htmlpptx)

---

## Cosa contiene questa cartella

| Cartella | Strumento | Documentazione |
|---|---|---|
| [`unPaper/`](unPaper/) | unPaper + skill `unpaper-deck` + CLI/MCP | [`unPaper.md`](unPaper/unPaper.md) |
| [`html-slides/`](html-slides/) | Skill `frontend-slides` (e `design-system`) | [`analisi-metodologia-html-slides.md`](html-slides/analisi-metodologia-html-slides.md) |
| [`chatgpt-work/`](chatgpt-work/) | ChatGPT in modalità "gpt-work" (agente con strumenti) | [`README.md`](chatgpt-work/README.md) |
| [`codex-slides/`](codex-slides/) | Codex (variante Codex dell'agente OpenAI) | [`README.md`](codex-slides/README.md) |
| [`officecli-slides/`](officecli-slides/) | OfficeCLI (creazione/lettura/modifica di PPTX) | [`guida-officecli-slides.md`](officecli-slides/guida-officecli-slides.md) |
| [`html-to-pptx/`](html-to-pptx/) | Skill `dom-to-pptx` (conversione generica HTML→PPTX) | [`GUIDA_SKILL_DOM_TO_PPTX.md`](html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md) |
| [`marp-slides/`](marp-slides/) | Marp (Markdown → HTML/PDF/PPTX) | [`guida-marp.md`](marp-slides/guida-marp.md) |

---

## Raccomandazioni in sintesi

Sulla base degli esperimenti condotti in questo repository, la valutazione complessiva è la
seguente:

1. **unPaper (sito + skill `unpaper-deck`)** — **strumento migliore**. Qualità dei risultati
   molto alta e possibilità di ottenere conversioni in `.pptx` nativo (modificabile) in modo
   molto veloce e diretto: il deck viene scritto in un formato HTML a spec (unPaper HTML) e la
   conversione in PowerPoint è meccanica e deterministica, non una congettura.
2. **Skill `frontend-slides` (cartella `html-slides`)** — **molto valida** per presentazioni
   HTML: permette di creare deck a partire da un vasto insieme di template (12 preset + 34 bold
   template) e di crearne di nuovi a partire da un brand o da un sito web (in sinergia con la
   skill `design-system`). Ottima estetica, editing nel browser, deploy condivisibile.
3. **ChatGPT (gpt-work) e Codex** — di fatto **lo stesso strumento** (chatGPT nella variante
   "gpt-work" oppure nella variante Codex). Presentazioni buone, sistema tutto compreso, capace
   di iniettare immagini reali e di modificare ogni singolo dettaglio delle slide. Limiti:
   tempi di produzione spesso lunghi e fedeltà al template PPTX di riferimento non sempre al
   100%.
4. **OfficeCLI** — ottimo per **generare, leggere e modificare** presentazioni `.pptx` in modo
   programmatico (forme, tabelle, grafici, temi, note, validazione). Risultati validi ma a
   livello estetico inferiori a quelli di unPaper e `frontend-slides`.
5. **`dom-to-pptx` (skill modificata)** — converte una presentazione HTML generica in PPTX
   editabile, ma il risultato richiede tempo e token AI (il convertitore "interpreta" l'HTML
   arbitrario). UnPaper, grazie al formato a spec, fa la stessa cosa in modo molto più veloce e
   prevedibile.
6. **Marp** — valutazione **meno favorevole**: dagli esperimenti non ha convinto pienamente e
   non è chiaro il vantaggio di passare da un Markdown modificato quando si può chiedere
   direttamente all'agente di scrivere una presentazione in HTML (che offre gli stessi risultati
   con un controllo maggiore).

---

## Tabella comparativa

| Criterio | unPaper | frontend-slides | ChatGPT/Codex | OfficeCLI | dom-to-pptx | Marp |
|---|---|---|---|---|---|---|
| Output principale | HTML → **PPTX nativo** | HTML (PDF snapshot) | PPTX nativo | PPTX nativo | HTML → PPTX nativo | HTML/PDF/PPTX (snapshot) |
| Qualità estetica | ★★★★★ | ★★★★★ | ★★★★ | ★★★ | (dipende dall'HTML) | ★★★ |
| Velocità di conversione | **Molto alta** (meccanica) | N/D (HTML) | Variabile, spesso lenta | Alta (deterministica) | Media (tempo + token AI) | Alta |
| Fedeltà a template PPTX | Alta (import/templatize) | N/D | **Non sempre al 100%** | Alta (copia file) | N/D | Bassa (Markdown) |
| Iniezione di immagini | Sì (data URI) | Sì (`<img>`) | **Sì (generazione + iniezione)** | Sì (`picture`) | Sì | Sì (percorsi locali) |
| Modifica di dettagli | Media (sul sorgente HTML) | Alta (editing nel browser) | **Alta (ogni dettaglio)** | Alta (comandi `set`) | Media (sul sorgente HTML) | Media (sul `.md`) |
| Template dal brand | Sì (replica/riuso) | Sì (design-system) | Sì (riferimento) | Parziale (merge/round-trip) | No | Sì (CSS) |
| Dipendenze | Node + Chrome (locale) | Nessuna | Nessuna (cloud) | Nessuna (binario unico) | Node + Chrome | Node + browser |
| Conoscenza necessaria | Skill/CLI | Skill | Prompt | Comandi/script | Skill + wrapper | Markdown + flag CLI |

---

## 1. unPaper + skill `unpaper-deck` (strumento raccomandato)

> **Verdetto: strumento migliore del laboratorio.** Massima qualità dei risultati e conversione
> in `.pptx` nativo molto veloce e diretta. Documentazione completa: [`unPaper/unPaper.md`](unPaper/unPaper.md).

### Il sito e il formato unPaper HTML

**unPaper** ([https://www.unpaper.ai](https://www.unpaper.ai), prodotto di reHeritage GmbH) è un
sistema che trasforma l'AI già posseduta in un *slide designer*: si incolla un prompt (il
cosiddetto prompt canonico) in qualsiasi chat AI e questa restituisce **un unico file HTML
autoportante 16:9** (1280×720, CSS/SVG inline, nessuna risorsa di rete, note oratore per slide)
nel dialetto **unPaper HTML**, documentato da una specifica aperta (CC BY 4.0).

La conversione HTML → PowerPoint avviene **interamente nel browser/locale**: caselle di testo,
tabelle reali, forme spostabili e grafici i cui dati si aprono in Excel. Nessuna AI dentro
unPaper (l'intelligenza la porta l'agente), nessun upload e nessun account per l'uso individuale.

La conformità al formato è valutabile su quattro livelli (L0–L3): un deck **L2+** garantisce
elementi semantici (testo, liste, tabelle, forme) nativi ed editabili; un deck **L3** porta i
dati dei grafici e può essere rigenerato. La conversione segue la spec, quindi è **prevedibile**,
a differenza di ogni altro convertitore HTML→PPTX che "interpreta" HTML arbitrario.

### La skill `unpaper-deck` (authoring)

La skill **`unpaper-deck`** (invocabile con `/unpaper-deck …`, installata a livello utente in
`~/.claude/skills/` e `~/.config/opencode/skills/`, con pacchetto installabile in
[`unPaper/skill/`](unPaper/skill/README.md)) è il lato **authoring**: insegna all'agente a
scrivere unPaper HTML nativamente, partendo da uno dei **5 starter template** (standard,
consulting, design, editorial, status) o dal **template aziendale validato** `slides-brand.html`,
rispettando `rules.md` (il contratto di formato, load-bearing per la conversione). In questo
repository la skill è stata modificata aggiungendo:

- la **modalità guidata completa** (come il wizard di unpaper.ai/create): origine, kit, goal,
  uso, profondità, contenuto e tema vengono chiesti solo quando serve;
- la **verifica locale** con la CLI (`unpaper check` / `unpaper convert`) e i tool in `tools/`;
- il **template aziendale** `slides-brand.html` (palette e logo, validato con
  `unpaper check --template`);
- gli strumenti di verifica `measure-overflow.py` e `pptx-image-size.ps1`.

### La CLI e il server MCP (conversione e validazione)

La CLI `@unpaper/cli` (Node ≥ 18, un Chrome/Chromium/Edge locale per `convert`) consente il
flusso completamente locale, senza web e senza MCP:

```powershell
unpaper starter --family standard -o deck.html   # template di partenza
unpaper check deck.html                          # validazione conformità L0–L3 (exit 0/1)
unpaper convert deck.html -o deck.pptx           # PowerPoint editabile (oggetti nativi)
```

Comandi aggiuntivi: `patterns` (catalogo), `import` (recupero di un deck esistente in unPaper
HTML leggibile dall'AI), `rehydrate` (re-inserimento di immagini reali), `templatize` (payload
per il template aziendale) e `mcp` (server MCP stdio con 7 strumenti, per chi preferisce non
usare la shell). La licenza è gratuita per l'uso individuale.

### Estrazione di layout/template da un deck esistente

Una funzione importante, documentata nel repo, consente di **estrarre il layout/template da un
deck di slide PPTX o HTML** e di usarlo nella creazione di una nuova presentazione. Due strade
verificate:

1. **Replica di un template esistente** — `unpaper import "template.pptx" --emit-brand-kit`
   produce unPaper HTML + brand kit (palette JSON, registro immagini, brief di redesign);
   la palette si applica alla "machinery" standard via variabili `--custom-*` e il logo come
   data URI. È il flusso che ha generato il template aziendale `slides-brand.html`, validato e
   installato nelle skill.
2. **`unpaper templatize`** — stampa il payload per l'AI per re-skinare la template di
   riferimento con i propri materiali (`.pptx`, PDF, screenshot), oppure genera da zero un
   template nuovo da un brief (`--name`, `--does`, `--personality`, `--colors`, `--logo` …).
   La validazione contro la "byte-law" avviene con `unpaper check --template` (usabile in CI).

### Verifica della qualità del risultato

- `tools/measure-overflow.py` — misura l'overflow di ogni slide a script disabilitati (la
  condizione del convertitore);
- `tools/pptx-image-size.ps1` — verifica la dimensione delle immagini nel `.pptx` convertito
  (1 px = 9525 EMU);
- note pratiche emerse: larghezza immagini mappata 1:1, gestione dell'overflow nei listati
  numerati, regole del tema con origine "replica/riuso".

Nel laboratorio sono stati prodotti con skill + CLI tre deck di 15 slide, tutti L2 con 0 issues
e nessun overflow (`come-scrivono-i-documenti-gli-agenti-ai`, `come-recuperano-informazioni-web-gli-agenti-ai`,
`come-generano-immagini-e-video-gli-agenti-ai`).

### Riferimenti

- Documentazione completa: [`unPaper/unPaper.md`](unPaper/unPaper.md) (sito, formato, capability,
  pattern library, CLI/MCP, skill, flusso guidato, template aziendale, setup replicabile).
- Pacchetto skill installabile: [`unPaper/skill/`](unPaper/skill/README.md).

---

## 2. `frontend-slides` / `html-slides` (molto valida)

> **Verdetto: molto valida per presentazioni HTML.** Creazione di deck da un vasto insieme di
> template e creazione di template nuovi da un brand o da un sito web. Documentazione completa:
> [`html-slides/analisi-metodologia-html-slides.md`](html-slides/analisi-metodologia-html-slides.md).

### Come funziona la skill

La skill **`frontend-slides`** (chiamata anche **frontend-presentation**; di zarazhangrui,
installata in `.opencode/skills/` e `.claude/skills/`; in questo repo è analizzata e documentata
nella cartella `html-slides/`) crea **presentazioni HTML "zero-dipendenza"**: un singolo file
HTML con CSS/JS inline, nessun npm, nessun build tool. Il workflow è organizzato per fasi:

1. **Detect mode** — presentazione nuova / conversione PPT / miglioramento di un deck esistente;
2. **Content discovery** — tutte le domande insieme (scopo, lunghezza, densità reading/speaking);
3. **Style discovery visivo** — genera **3 anteprime reali** (1 preset sicuro + almeno 1 dei 34
   bold template + 1 wildcard custom) e fa scegliere l'utente **vedendo**, non descrivendo;
4. **Generate** — un solo file HTML autosufficiente su stage fisso 1920×1080, con animazioni,
   commenti per sezione e `prefers-reduced-motion`;
5. **PPT conversion** — `extract-pptx.py` per convertire un PPTX esistente in HTML;
6. **Delivery/Share** — apertura nel browser, editing inline (tasto E), deploy Vercel, export PDF.

### Le variazioni introdotte in questo repo

- Analisi completa della metodologia (dal video tutorial dell'autore e dai sorgenti dei due
  repo `frontend-slides` e `design-system`) in
  [`analisi-metodologia-html-slides.md`](html-slides/analisi-metodologia-html-slides.md);
- **`beautiful-html-templates/`** clonato in locale (34 template completi + screenshot +
  `index.json`) per la consultazione offline;
- **skill `design-system`** installata: da un riferimento brand (URL, screenshot, descrizione)
  produce `design-system.html` + `brand-book-a4.pdf` (1 pagina A4 print-ready) — è il ponte per
  creare template nuovi a partire dal brand o dal sito web;
- ambiente Python locale (`.venv` con `python-pptx`) per lo script di estrazione contenuti;
- **export PDF** con animazioni: lezione appresa — con deck animati serve esportare una copia
  statica del deck (animazioni disabilitate), altrimenti le slide escono vuote;
- **export PPTX** non previsto dalla skill: implementato lato laboratorio con screenshot Edge
  headless per slide + `python-pptx` (`scripts/build-pptx.py`) → PPTX 16:9 con un'immagine
  full-bleed per slide (snapshot statico, non editabile).

### Sinergia con `unpaper-deck`

**`frontend-slides` e `unpaper-deck` possono essere usate in sinergia**: `frontend-slides` è la
strada migliore per creare presentazioni in HTML "vive" (animazioni, editing inline, deploy);
`unpaper-deck` è la strada migliore per gestire presentazioni in PPTX (conversione nativa,
template aziendale, estrazione di layout). In pratica: si progetta e si itera in HTML con
`frontend-slides`, e quando serve un `.pptx` editabile si passa a unPaper (scrivendo il deck in
unPaper HTML o convertendo il template aziendale).

### Riferimenti

- Analisi e metodologia: [`html-slides/analisi-metodologia-html-slides.md`](html-slides/analisi-metodologia-html-slides.md)
- Template locali: `html-slides/beautiful-html-templates/` (clone locale **non
  versionato**, rigenerabile con `git clone` dal repo upstream)
- Esempi prodotti: [`html-slides/examples/`](html-slides/examples/) (deck "Come leggono i
  documenti gli agenti AI" in 3 stili: The Bridge, Cobalt Grid, Swiss Modern, con HTML/PDF/PPTX)

---

## 3. ChatGPT (gpt-work) e Codex (`chatgpt-work/`, `codex-slides/`)

> **Verdetto: presentazioni buone e sistema tutto compreso, ma tempi lunghi e fedeltà al
> template non sempre al 100%.** Documentazione degli esperimenti: [`chatgpt-work/README.md`](chatgpt-work/README.md)
> e [`codex-slides/README.md`](codex-slides/README.md).

### Uno stesso strumento, due varianti

ChatGPT e Codex possono essere raggruppati: **di fatto sono lo stesso strumento** — l'agente
OpenAI (GPT-5) in due varianti di esecuzione: la variante **gpt-work** (chatGPT con gli
strumenti di esecuzione, usata nella cartella `chatgpt-work/`) e la variante **Codex**
(esecuzione a riga di comando, usata nella cartella `codex-slides/`). In entrambe l'agente
progetta il deck, scrive script (Node.js/`pptxgenjs`) per costruire il `.pptx`, esegue controlli
di fedeltà (piano di costruzione, audit del template, contact sheet, render delle slide) e itera
fino al risultato finale.

In questo repo sono state condotte due famiglie di esperimenti:

- **Replica di un deck esistente** (dal deck unPaper "Come leggono i documenti gli agenti AI",
  17 slide) in un deck di 15 slide con lo stesso template: duplicazione delle slide sorgente,
  riscrittura del testo in place, palette/font/griglia ereditati, verifica di fedeltà al
  template (fidelity check) e QA finale con render di ogni slide.
- **Deck da zero per il MOOC** ("Come generano immagini e video gli agenti") con **immagine
  hero generata dall'AI** (generazione di immagini di OpenAI, `hero-diffusion.png`) e rebrand
  completo del layout (i colori del brand sono semantici: blu = rappresentazione visiva,
  verde = modello/runtime, arancio = decisione/attenzione).

### Punti di forza

- **Sistema tutto compreso**: progettazione, scrittura del codice, esecuzione, QA e correzioni
  avvengono in un unico ambiente, senza tool esterni;
- **iniezione di immagini reali** nelle slide (generate dall'AI stessa o fornite dall'utente);
- **modifica di ogni singolo dettaglio** delle slide: testo, colori, layout, note relatore
  sono sotto il controllo diretto dell'agente;
- il risultato è un `.pptx` nativo pienamente editabile in PowerPoint.

### Limiti emersi dagli esperimenti

- **Tempi**: il modello impiega spesso diverso tempo per produrre le slide (progettazione,
  generazione dello script, esecuzione, QA, iterazioni);
- **fedeltà al template**: anche quando si fornisce un template PPTX di riferimento, il
  risultato non è sempre fedele al 100% al template fornito (il piano di costruzione prevede
  deviazioni strutturali/narrative documentate nei `deviation-log.txt`, e i controlli di
  fedeltà sono eseguiti ma il modello decide autonomamente dove discostarsi).

### Riferimenti

- Esperimenti ChatGPT (gpt-work): [`chatgpt-work/README.md`](chatgpt-work/README.md)
- Esperimenti Codex: [`codex-slides/README.md`](codex-slides/README.md)

---

## 4. OfficeCLI (`officecli-slides/`)

> **Verdetto: ottimo per generazione, lettura e modifica programmatica di PPTX; estetica
> inferiore a unPaper/frontend-slides.** Documentazione completa:
> [`officecli-slides/guida-officecli-slides.md`](officecli-slides/guida-officecli-slides.md).

### Cosa fa

**OfficeCLI** è una CLI open source (Apache 2.0, binario unico, zero dipendenze, senza Office
installato) che dà a un agente AI (o a un umano) il controllo completo su Word, Excel e
PowerPoint in una sola riga di comando:

- **Lettura**: `view` (text, annotated, outline, stats, issues, html, svg, screenshot), `watch`;
- **Modifica**: `get`/`query`/`set`/`add`/`remove`/`move`/`swap` su slide, forme (70+ geometrie),
  tabelle, grafici (25+ tipi, con dati), immagini, diagrammi mermaid, temi e palette, note
  relatore, metadati, transizioni e animazioni;
- **Creazione**: deck da zero (`create` + `add`), merge di template con placeholder `{{key}}`,
  dump→batch (round-trip), partenza da un file esistente, clonazione di slide;
- **Qualità**: `validate` (OpenXML), `view issues` (struttura/formato/accessibilità), `query`;
- **Rendering integrato**: `view html/svg/screenshot/pdf` chiude il ciclo *render → guarda →
  correggi* senza dover aprire PowerPoint; `watch` serve un'anteprima live con selezione delle
  forme dal browser.

### Esiti e valutazione

Gli esperimenti in `officecli-slides/examples/` (script `genera-deck-officecli.ps1`) hanno
prodotto **6 deck di 15 slide** sullo stesso contenuto in tre stili (The Bridge, Cobalt Grid,
Swiss Modern) con due approcci:

- **A — da riferimento HTML**: l'agente legge palette/font del design e costruisce il deck da
  zero con forme e testo nativi (massima flessibilità, ma il layout va "tradotto" in comandi);
- **B — da template PPTX**: si parte dal `.pptx` esistente e lo si arricchisce in modo nativo
  (metadati, slide extra, note) senza toccare la grafica (più economico e meno iterativo).

**Valutazione**: i risultati sono **buoni e pienamente validi** (validazione passata, apertura
reale in PowerPoint verificata), ma a **livello estetico non raggiungono** quelli ottenuti con
unPaper e/o `frontend-slides`: il design va costruito a mano elemento per elemento e le stime
manuali di layout sono la causa principale delle iterazioni. OfficeCLI eccelle come **strumento
di modifica/arricchimento** di deck già esistenti, meno come generatore estetico.

### Riferimenti

- Guida completa: [`officecli-slides/guida-officecli-slides.md`](officecli-slides/guida-officecli-slides.md)
- Esempi e script riproducibile: [`officecli-slides/examples/`](officecli-slides/examples/)
- Repository: <https://github.com/iOfficeAI/OfficeCLI> · Wiki: <https://github.com/iOfficeAI/OfficeCLI/wiki/Home>

---

## 5. `dom-to-pptx` / `html-to-pptx` (convertitore generico HTML→PPTX)

> **Verdetto: funziona, ma richiede tempo e token AI; unPaper fa la stessa cosa in modo molto
> più veloce e deterministico.** Documentazione completa:
> [`html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md`](html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md).

### Cosa fa

La cartella `html-to-pptx/` contiene la **skill `dom-to-pptx` modificata** in questo repo: un
convertitore (wrapper `export.mjs` sopra il pacchetto npm `dom-to-pptx`) che trasforma una
**presentazione HTML generica** in un PowerPoint editabile, con un flusso riproducibile:

1. si prepara l'HTML (canvas 1920×1080, un `.slide` per slide);
2. si esporta con `node export.mjs <file>.html` (un deck, più deck o un'intera directory);
3. il wrapper rende visibili tutte le slide, appiattisce le tabelle, rimuove font embedded e
   normalizza il pacchetto OOXML (per evitare le riparazioni di PowerPoint);
4. checklist di consegna: `officecli validate`, conteggio slide, apertura reale in PowerPoint
   (COM) senza dialoghi di riparazione, confronto visivo slide per slide.

### Costo e limiti rispetto a unPaper

- il convertitore **"interpreta" HTML arbitrario**: la conversione non è guidata da una spec,
  quindi richiede iterazioni (correzioni al wrapper, riesportazione, nuovi test di apertura);
- **impiega un certo tempo e token AI** per ottenere un risultato di qualità accettabile;
- **unPaper invece crea un HTML con tag propri** (un formato a spec) che permette una
  conversione in PPTX **veloce e deterministica**, senza iterazioni.

Per questo `dom-to-pptx` resta utile come *fallback* per HTML generico già esistente (es. deck
creati con `frontend-slides`), mentre la strada consigliata per i nuovi deck resta unPaper.

### Riferimenti

- Guida della skill: [`html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md`](html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md)
- Convertitore: [`html-to-pptx/export.mjs`](html-to-pptx/export.mjs) · skill portabile:
  [`html-to-pptx/skills/dom-to-pptx/SKILL.md`](html-to-pptx/skills/dom-to-pptx/SKILL.md)

---

## 6. Marp (`marp-slides/`) — valutazione

> **Verdetto: meno utile.** Dagli esperimenti condotti non ha convinto pienamente. Documentazione:
> [`marp-slides/guida-marp.md`](marp-slides/guida-marp.md).

Marp è un ecosistema open source che crea presentazioni da **Markdown** (slide separate da
`---`, frontmatter YAML, temi CSS, HTML/SVG in linea) con export in HTML, PDF e PPTX. La cartella
contiene una guida verificata (marp-cli 4.5.0), gli esempi prodotti, il confronto di 9 temi
(`theme-previews/`) e la skill modificata con 7 template aggiuntivi.

Motivi della valutazione meno favorevole:

- **l'export PPTX è uno snapshot**: ogni slide diventa un'unica immagine PNG — nessun campo di
  testo o forma modificabile in PowerPoint (verificato: zero `<a:t>` nei file XML); le
  animazioni e gli elementi interattivi sopravvivono solo nell'HTML;
- il **Markdown modificato** (frontmatter, blocco CSS, `html: true`) è un livello intermedio
  non necessario: quando si può chiedere all'agente di scrivere **direttamente una presentazione
  in HTML** (come fanno `frontend-slides` o unPaper), il risultato è superiore e si evita il
  passaggio attraverso una sintassi proprietaria;
- i risultati estetici e l'editabilità sono inferiori rispetto alle alternative già valutate.

---

## 7. Flussi di lavoro consigliati

### Flusso A — Presentazione nuova, partenza rapida (consigliato)

1. Chiedere il deck all'agente con la skill **`unpaper-deck`** (modalità guidata: origine,
   kit, goal, uso, profondità, contenuto, tema);
2. la skill scrive `deck.html` in unPaper HTML a partire dallo starter template scelto;
3. `unpaper check deck.html` (validazione L0–L3) e `unpaper convert deck.html -o deck.pptx`
   (PowerPoint editabile);
4. verifica con i tool locali (`measure-overflow.py`, `pptx-image-size.ps1`) e consegna.

### Flusso B — Presentazione con brand/template aziendale

1. Se il template aziendale esiste già (`slides-brand.html`): riuso diretto (passo 0 →
   "riusare un template unPaper");
2. altrimenti: `unpaper import template.pptx --emit-brand-kit` (o `unpaper templatize`) per
   estrarre layout, palette e logo, validare con `unpaper check --template` e installare il
   template nelle skill;
3. generare il deck con la look aziendale (con origine "replica/riuso" il look viene dal file);
4. in alternativa, per un brand da un sito web: skill **`design-system`** → brand book A4 →
   template/riscrittura della skill `frontend-slides`.

### Flusso C — Presentazione in HTML puro (web-first)

1. Skill **`frontend-slides`**: discovery contenuti → 3 anteprime stile → generazione
   single-file HTML;
2. iterazione nel browser (editing inline, tasto E);
3. condivisione: deploy Vercel e/o export PDF (con copia statica se il deck è animato);
4. se serve anche il `.pptx` editabile, passare a unPaper (Flusso A/B) o, come fallback,
   convertire l'HTML generico con `dom-to-pptx` (Flusso E).

### Flusso D — Ritocchi, arricchimento e riuso di PPTX esistenti

1. **OfficeCLI**: `officecli view <deck>.pptx outline` per capire la struttura;
2. copiare il file e arricchirlo in modo nativo (`set` metadati, `add` slide/note/grafici,
   `merge` con placeholder, `batch`);
3. loop *render → guarda → correggi* (`view html`/`watch`), `validate` + `view issues`,
   verifica finale con PowerPoint (COM).

### Flusso E — Conversione generica HTML→PPTX

1. HTML generico già esistente (es. deck `frontend-slides`);
2. `node ai-office/ai-presentations/html-to-pptx/export.mjs <deck>.html`;
3. checklist di consegna (`officecli validate`, conteggio slide, apertura in PowerPoint,
   confronto visivo). Usare questo flusso solo come fallback: per i deck nuovi conviene
   scrivere direttamente in unPaper HTML (Flusso A).
