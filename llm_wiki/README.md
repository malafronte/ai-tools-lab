# LLM Wiki

> Una knowledge base personale che si costruisce da sola. L'LLM legge i tuoi documenti, costruisce un wiki strutturato e lo mantiene aggiornato.
>
> Guida completa in italiano basata sul repository ufficiale <https://github.com/nashsu/llm_wiki>, sul pattern originale di Andrej Karpathy e sui documenti tecnici locali in `docs/`.

---

## Indice

1. [Cos'è LLM Wiki](#1-cosè-llm-wiki)
2. [Il modello originale di Karpathy](#2-il-modello-originale-di-karpathy)
3. [La versione potenziata del progetto](#3-la-versione-potenziata-del-progetto)
4. [Installazione](#4-installazione)
5. [Creazione di un nuovo progetto](#5-creazione-di-un-nuovo-progetto)
6. [Il problema dell'ingestion dei dati](#6-il-problema-dellingestion-dei-dati)
7. [Il sistema di ricerca](#7-il-sistema-di-ricerca)
8. [Gli embedding spiegati in modo accessibile](#8-gli-embedding-spiegati-in-modo-accessibile)
9. [Configurazione dell'embedding: Ollama locale o Google AI Studio](#9-configurazione-dellembedding-ollama-locale-o-google-ai-studio)
10. [Integrazione con Obsidian](#10-integrazione-con-obsidian)
11. [API locale, MCP e skill per agenti AI](#11-api-locale-mcp-e-skill-per-agenti-ai)
12. [Risorse e link utili](#12-risorse-e-link-utili)
13. [Licenza](#13-licenza)

---

## 1. Cos'è LLM Wiki

**LLM Wiki è un'applicazione desktop cross-platform che trasforma i tuoi documenti in una knowledge base organizzata e interconnessa — automaticamente.**

Invece del tradizionale RAG (retrieve-and-answer, dove ogni domanda riesegue la ricerca sui documenti grezzi da zero), LLM Wiki fa in modo che un LLM **costruisca e mantenga progressivamente un wiki persistente** a partire dalle tue fonti. La conoscenza viene **compilata una sola volta e tenuta aggiornata**, non ricalcolata a ogni domanda.

Il progetto è basato sul pattern [LLM Wiki di Andrej Karpathy](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) — una metodologia per costruire knowledge base personali con gli LLM — ed è sviluppato da [nash_su](https://x.com/nash_su), che ne ha realizzato le idee core come applicazione desktop completa, con numerosi miglioramenti.

### A chi è rivolto

Questo progetto è pensato per chi vuole un **second brain potente** — un archivio personale di conoscenza che si accumula e si collega da solo — **senza troppi problemi di configurazione manuale**:

- **Niente script da scrivere**: non serve conoscere Python, Node o shell; l'installazione è un doppio clic su un binario precompilato.
- **Niente conversioni manuali**: carichi i tuoi file nel formato che hai (PDF, Word, PowerPoint, Excel, EPUB, pagine web) e l'app li converte e li elabora da sola.
- **Niente struttura da progettare**: i template di progetto preconfigurano `purpose.md` e `schema.md`; l'LLM crea, collega e aggiorna le pagine wiki in autonomia.
- **L'unica vera configurazione** è il modello LLM (e, opzionalmente, l'embedding) — e anche qui le scelte consigliate sono poche e semplici.

Il ruolo dell'umano resta quello di **curatore**: scegliere le fonti, importare i documenti, fare domande e decidere sulle segnalazioni. Tutta la "manutenzione noiosa" — riassunti, cross-reference, aggiornamenti di pagine, log — la fa l'LLM.

---

## 2. Il modello originale di Karpathy

La fonte originale è il gist <https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f> — un **documento astratto, un "idea file"**: va copiato e incollato al proprio agente LLM (Codex, Claude Code, OpenCode, ecc.) per comunicargli il pattern ad alto livello, e l'agente costruisce i dettagli in collaborazione con l'utente.

### 2.1 La critica al RAG

L'esperienza più comune con LLM e documenti è il RAG: carichi una collezione di file, l'LLM recupera i chunk rilevanti *al momento della domanda* e genera una risposta. Funziona, ma l'LLM **riscopre la conoscenza da zero a ogni domanda**: non c'è accumulo. Se chiedi qualcosa di sottile che richiede di sintetizzare cinque documenti, l'LLM deve ritrovare e ricomporre i frammenti ogni volta. NotebookLM, i caricamenti file di ChatGPT e la maggior parte dei sistemi RAG funzionano così.

### 2.2 L'idea: un wiki persistente che si accumula

L'idea è diversa: invece di recuperare dai documenti grezzi a ogni query, l'LLM **costruisce e mantiene progressivamente un wiki persistente** — una collezione strutturata e interconnessa di file markdown che sta tra te e le fonti grezze. Quando aggiungi una nuova fonte, l'LLM non la indicizza soltanto per un recupero futuro: la **legge, estrae le informazioni chiave e la integra nel wiki esistente** — aggiorna le pagine delle entità, rivede i riassunti degli argomenti, annota dove i nuovi dati contraddicono le vecchie affermazioni, rafforza o mette in discussione la sintesi in evoluzione.

> **La differenza chiave: il wiki è un artefatto persistente e composto (compounding).** Le cross-reference ci sono già. Le contraddizioni sono già segnalate. La sintesi riflette già tutto ciò che hai letto. Il wiki diventa più ricco a ogni fonte aggiunta e a ogni domanda fatta.

Tu **non scrivi mai (o quasi) il wiki** — lo scrive e lo mantiene tutto l'LLM. Il tuo compito è la selezione delle fonti, l'esplorazione e le domande giuste; all'LLM restano il riassunto, il cross-referencing e la contabilità che rendono una knowledge base davvero utile nel tempo.

### 2.3 Le tre operazioni

| Operazione | Cosa fa | Esempio |
|---|---|---|
| **Ingest** | Aggiungi una nuova fonte alla collezione grezza e l'LLM la processa: legge la fonte, discute i punti chiave con te, scrive una pagina riassunto nel wiki, aggiorna l'`index.md`, aggiorna le pagine entità/concept rilevanti, aggiunge una voce al `log.md` | Una singola fonte può toccare **10-15 pagine** del wiki |
| **Query** | Fai domande contro il wiki: l'LLM cerca le pagine rilevanti, le legge e sintetizza una risposta con citazioni | La risposta può essere una pagina markdown, una tabella comparativa, una presentazione (Marp), un grafico |
| **Lint** | Periodicamente chiedi all'LLM un health-check del wiki: contraddizioni tra pagine, affermazioni obsolete, pagine orfane senza link in ingresso, concetti importanti senza pagina propria, cross-reference mancanti | L'LLM suggerisce anche nuove domande da investigare e nuove fonti da cercare |

Un'intuizione importante di Karpathy sulla Query: **le buone risposte possono essere archiviata nel wiki come nuove pagine**. Un confronto, un'analisi, una connessione scoperta non devono sparire nella cronologia della chat: vanno salvate, così le esplorazioni si compongono nella knowledge base come le fonti importate.

### 2.4 I tre strati dell'architettura

1. **Raw sources** — la tua collezione curata di documenti sorgente (articoli, paper, immagini, file dati). Sono **immutabili**: l'LLM li legge ma non li modifica mai. Sono la fonte di verità.
2. **Il wiki** — una directory di file markdown generati dall'LLM: riassunti, pagine entità, pagine concetto, confronti, una panoramica, sintesi. **L'LLM possiede interamente questo strato**: crea pagine, le aggiorna quando arrivano nuove fonti, mantiene le cross-reference e la coerenza. Tu lo leggi; l'LLM lo scrive.
3. **Lo schema** — un documento (es. `CLAUDE.md` o `AGENTS.md`) che dice all'LLM come è strutturato il wiki, quali sono le convenzioni e quali workflow seguire per ingest, query e manutenzione. È il file di configurazione chiave: è ciò che rende l'LLM un manutentore disciplinato del wiki e non un chatbot generico. Tu e l'LLM lo co-evolvete nel tempo.

### 2.5 Indexing e logging: `index.md` e `log.md`

Due file speciali aiutano l'LLM (e te) a navigare il wiki mentre cresce, con scopi diversi:

- **`index.md`** è orientato al **contenuto**: un catalogo di tutto il wiki — ogni pagina elencata con link, sommario di una riga e metadati (data, conteggio fonti). Organizzato per categoria (entità, concetti, fonti, ...). L'LLM lo aggiorna a ogni ingest. Quando risponde a una query, l'LLM legge prima l'indice per trovare le pagine rilevanti e poi vi scende dentro. Questo funziona sorprendentemente bene a scala media (~100 fonti, ~centinaia di pagine) ed evita la necessità di infrastruttura RAG basata su embedding.
- **`log.md`** è cronologico: una registrazione append-only di cosa è successo e quando — ingest, query, passate di lint. Se ogni voce inizia con un prefisso coerente (es. `## [2026-04-02] ingest | Titolo articolo`), il log diventa analizzabile con semplici tool unix (`grep "^## \[" log.md | tail -5`).

### 2.6 La divisione dei ruoli: "Obsidian è l'IDE"

Karpathy descrive così l'uso reale:

> *"In pratica tengo l'agente LLM aperto da un lato e Obsidian dall'altro. L'LLM fa modifiche in base alla nostra conversazione, e io sfoglio i risultati in tempo reale — seguendo i link, controllando la graph view, leggendo le pagine aggiornate. Obsidian è l'IDE; l'LLM è il programmatore; il wiki è il codebase."*

### 2.7 Perché funziona

La parte noiosa del mantenere una knowledge base non è leggere o pensare — è la **contabilità**: aggiornare le cross-reference, tenere aggiornati i riassunti, notare quando nuovi dati contraddicono vecchie affermazioni, mantenere la coerenza tra decine di pagine. Gli umani abbandonano i wiki perché il peso della manutenzione cresce più in fretta del valore. Gli LLM non si annoiano, non dimenticano di aggiornare una cross-reference e possono toccare 15 file in una passata: **il wiki resta mantenuto perché il costo della manutenzione è quasi zero**.

L'idea è affine allo spirito del **Memex** di Vannevar Bush (1945): un archivio personale e curato con tracce associative tra documenti — dove le connessioni tra documenti valgono quanto i documenti stessi.

> **Nota**: il documento di Karpathy è volutamente astratto: descrive l'idea, non un'implementazione specifica. Struttura delle directory, convenzioni dello schema, formati delle pagine, tooling — tutto dipende dal dominio, dalle preferenze e dall'LLM scelto.

---

## 3. La versione potenziata del progetto

Questo progetto (nashsu/llm_wiki) è un'**implementazione concreta** del pattern con sostanziali estensioni. Dal pattern originale mantiene fedelmente:

- L'**architettura a tre strati**: Raw Sources (immutabili) → Wiki (generato dall'LLM) → Schema (regole e config)
- Le **tre operazioni core**: Ingest, Query, Lint
- **`index.md`** come catalogo e punto di ingresso di navigazione per l'LLM
- **`log.md`** come registro cronologico delle operazioni con formato analizzabile
- La sintassi **`[[wikilink]]`** per le cross-reference
- Il **frontmatter YAML** su ogni pagina wiki
- La **compatibilità con Obsidian** — la directory `wiki/` funziona come vault Obsidian
- La divisione fondamentale dei ruoli: **l'umano cura, l'LLM mantiene**

### 3.1 Le principali aggiunte

| Aggiunta | Cosa fa |
|---|---|
| **Da CLI ad app desktop** | Layout a tre colonne (albero conoscenza / chat / anteprima), sidebar con icone (Wiki, Sources, Search, Graph, Lint, Review, Deep Research, Settings), pannelli ridimensionabili, stato persistente tra riavvii |
| **`purpose.md`** — "l'anima del wiki" | Il pattern originale ha lo Schema (come funziona il wiki) ma non un posto formale per il **perché** il wiki esiste. `purpose.md` definisce obiettivi, domande chiave, ambito di ricerca, tesi in evoluzione. L'LLM lo legge a ogni ingest e query |
| **Ingest a due passaggi (Chain-of-Thought)** | Invece del singolo passo "leggi e scrivi" del pattern originale, l'ingest è diviso in **due chiamate LLM sequenziali**: Step 1 Analisi (l'LLM capisce: entità, concetti, argomenti, connessioni con il wiki esistente, contraddizioni, raccomandazioni di struttura) → Step 2 Generazione (l'LLM scrive i file wiki concreti). La separazione migliora significativamente la qualità |
| **Cache incrementale SHA256** | Il contenuto del file sorgente viene hashato prima dell'ingest: i file invariati vengono saltati automaticamente, risparmiando token e tempo |
| **Coda di ingest persistente** | Elaborazione seriale (niente chiamate LLM concorrenti), la coda sopravvive al riavvio, retry automatico fino a 3 volte, pulsanti cancel/retry |
| **Grafo della conoscenza** | Visualizzazione completa + **modello di rilevanza a 4 segnali**: Direct link (×3.0), Source overlap (×4.0), Adamic-Adar (×1.5), Type affinity (×1.0) |
| **Louvain Community Detection** | Scoperta automatica dei cluster di conoscenza con punteggio di coesione |
| **Graph Insights** | Connessioni sorprendenti e lacune di conoscenza (pagine isolate, comunità sparse, nodi ponte) con pulsante Deep Research a un clic |
| **Ricerca semantica vettoriale** | Opzionale, via LanceDB, con qualsiasi endpoint compatibile OpenAI |
| **Chat Agent su backend Rust** | Runtime agent con tool (wiki/source/graph/web/AnyTXT search, lettura pagine, file, comandi shell con approvazione), streaming degli eventi, cancellazione |
| **Agent Skills** | Scansione e abilitazione di cartelle `SKILL.md` locali, selezione con `/skill` |
| **Sistema di Review asincrono** | Durante l'ingest l'LLM segnala elementi che richiedono giudizio umano (azioni predefinite: Create Page, Deep Research, Skip) — l'utente li gestisce quando vuole |
| **Deep Research** | Ricerca web (Tavily, SerpApi, SearXNG) con query generate dall'LLM, sintesi in pagina wiki e auto-ingest dei risultati |
| **Estensione Chrome (Web Clipper)** | Cattura di pagine web a un clic con Readability.js + Turndown.js → markdown pulito → auto-ingest |
| **Parsing multi-formato** | PDF, DOCX, PPTX, XLSX/XLS/ODS, EPUB/MOBI, Org mode, immagini, clip web (dettagli nella sezione 6) |
| **Multi-progetto e migrazione** | Export/import ZIP di archivi completi, rebuild deterministico di `index.md` |
| **API HTTP locale + MCP server + skill per agenti** | API a `127.0.0.1:19828`, server MCP integrato e skill pronta per Claude Code/Codex (dettagli nella sezione 11) |

### 3.2 Template di scenario

Il pattern originale ti lasciava *completamente* da solo su struttura e convenzioni. Qui invece alla creazione del progetto scegli un template che **preconfigura `purpose.md` e `schema.md`**:

**Research · Reading · Personal Growth · Business · General**

Ognuno porta con sé obiettivi, domande chiave e regole strutturali sensate per il dominio, così non devi progettare nulla da zero.

---

## 4. Installazione

### 4.1 Prerequisiti

- Per i **binari precompilati**: nessun prerequisito. Scarichi e installi.
- Per la **build da sorgente**: Node.js 20+ e Rust 1.70+.
- Per l'**embedding locale**: Ollama con un modello di embedding (vedi sezione 9).
- Per l'**LLM**: una chiave API (OpenAI, Anthropic, Google) oppure Ollama in locale (vedi sezione 5.2).

### 4.2 Binari precompilati (consigliato)

Scarica l'ultima release da <https://github.com/nashsu/llm_wiki/releases>:

| Piattaforma | Formato |
|---|---|
| macOS | `.dmg` (Apple Silicon + Intel) |
| Windows | `.msi` |
| Linux | `.deb` / `.AppImage` |

Il binario include tutto: backend Rust (Tauri v2) e frontend React. Dopo l'installazione l'app si avvia come qualsiasi programma desktop.

### 4.3 Build da sorgente

```bash
# Prerequisiti: Node.js 20+, Rust 1.70+
git clone https://github.com/nashsu/llm_wiki.git
cd llm_wiki
npm install
npm run tauri dev      # Sviluppo
npm run tauri build    # Build di produzione
```

### 4.4 Estensione Chrome (Web Clipper)

1. Apri `chrome://extensions`
2. Attiva la "Modalità sviluppatore"
3. Clicca "Carica estensione non pacchettizzata"
4. Seleziona la directory `extension/`
5. Cattura la pagina corrente con `Alt+Shift+L` (`Command+Shift+L` su macOS); puoi personalizzare la scorciatoia in `chrome://extensions/shortcuts`

L'estensione usa Readability.js per estrarre l'articolo (rimuove pubblicità e sidebar), converte in markdown con Turndown.js, ti fa scegliere il progetto di destinazione e avvia automaticamente la pipeline di ingest tramite l'API locale dell'app.

### 4.5 Primo avvio (Quick Start)

```
1. Avvia l'app → Crea un nuovo progetto (scegli un template)
2. Vai in Settings → Configura il provider LLM (API key + modello)
3. Opzionale: configura i provider di Web Search e l'auto-watch della cartella sources
4. Vai in Sources → Importa i documenti (PDF, DOCX, MD, ...)
5. Guarda l'Activity Panel — l'LLM costruisce le pagine wiki automaticamente
6. Usa la Chat per interrogare la tua knowledge base
7. Esplora il Knowledge Graph per vedere le connessioni
8. Controlla Review per gli elementi che richiedono la tua attenzione
9. Esegui Lint periodicamente per mantenere la salute del wiki
```

---

## 5. Creazione di un nuovo progetto

### 5.1 Il progetto su disco

Quando crei un progetto, LLM Wiki genera questa struttura (che segue fedelmente il pattern di Karpathy, con le aggiunte del progetto):

```
mio-wiki/
├── purpose.md                    # Obiettivi, domande chiave, ambito di ricerca (template)
├── schema.md                     # Regole strutturali, tipi di pagina, convenzioni (template)
├── raw/
│   ├── sources/                  # Documenti caricati (IMMUTABILI — mai modificati)
│   └── assets/                   # Immagini locali
├── wiki/
│   ├── index.md                  # Catalogo dei contenuti
│   ├── log.md                    # Cronologia operazioni
│   ├── overview.md               # Sommario globale (auto-aggiornato a ogni ingest)
│   ├── entities/                 # Persone, organizzazioni, prodotti, tecnologie
│   ├── concepts/                 # Teorie, metodi, tecniche
│   ├── sources/                  # Riassunti dei documenti sorgente
│   ├── queries/                  # Risposte chat salvate + ricerche (manuale)
│   ├── synthesis/                # Analisi cross-fonte (manuale/auto)
│   └── comparisons/              # Confronti side-by-side (manuale)
├── .obsidian/                    # Configurazione Obsidian (auto-generata!)
└── .llm-wiki/                    # Config app, cronologia chat, review items
    └── (LanceDB vector data)     # Embedding vettoriali
```

Punti chiave:

- **`raw/sources/` è immutabile**: i tuoi file originali non vengono mai toccati. È la fonte di verità.
- **`wiki/` è interamente di proprietà dell'LLM**: puoi leggerlo, sfogliarlo, navigarlo, ma non devi mantenerlo.
- **`wiki/` è compatibile con Obsidian**: puoi aprirlo come vault e usare graph view, backlinks e plugin (vedi sezione 10).

### 5.2 Configurare il modello LLM

In **Settings** configuri il provider LLM. Quelli supportati:

| Provider | Note |
|---|---|
| **OpenAI** | API key + modello (es. gpt-4o, gpt-4o-mini) |
| **Anthropic** | API key + modello (es. claude-sonnet) |
| **Google** | API key AI Studio + modello (es. gemini) |
| **Ollama** | Locale e gratuito: `http://127.0.0.1:11434/v1` — nessuna API key, nessun invio di dati a terzi |
| **Custom** | Qualsiasi endpoint compatibile OpenAI (LM Studio, OpenRouter, vLLM, ...) |

Importante: **Chat e Ingest usano modelli indipendenti e configurabili separatamente** — puoi usare un modello piccolo e veloce per la chat e uno più capace per l'ingest, oppure lo stesso per entrambi.

### 5.3 Configurazione raccomandata per iniziare

1. **Template**: parti da *Research* se stai accumulando conoscenza su argomenti; *General* per un uso misto.
2. **LLM**: se hai una GPU decente o vuoi zero costi, Ollama (`ollama pull qwen2.5` o simili). Altrimenti Google Gemini o OpenAI — in ogni caso il free tier di Google è generoso.
3. **Vector Search**: abilitala subito (Settings → Vector Search) — il salto di recall dal 58,2% al 71,4% è enorme e il costo è trascurabile (dettagli nelle sezioni 8 e 9).
4. **Finestra di contesto**: lasciala sul default finché il wiki non cresce.

---

## 6. Il problema dell'ingestion dei dati

### 6.1 Il divario: documenti grezzi vs markdown

Un LLM wiki, per come lo intende Karpathy, lavora su **documenti di testo o markdown**: è questo che l'LLM sa leggere e su cui sa costruire pagine. Ma l'utente normale **non ha i suoi contenuti in markdown**: ha PDF, Word, PowerPoint, Excel, ebook, pagine web — i cosiddetti **raw documents**, documenti nel loro formato originale.

Questo è il problema di ingestion più importante e meno visibile:

```
  Cosa ha l'utente:      Cosa serve all'LLM:
  ┌──────────────┐       ┌──────────────┐
  │ report.pdf   │       │ # Titolo     │
  │ paper.docx   │  ──▶  │ ## Sezione   │
  │ slide.pptx   │       │ testi, tabelle│
  │ foglio.xlsx  │       │ markdown     │
  │ libro.epub   │       └──────────────┘
  └──────────────┘
        ▲
        │  QUESTO È IL PROBLEMA:
        │  se la conversione è manuale,
        │  nessuno la fa → il wiki non nasce
```

Se la conversione fosse lasciata all'utente, quasi nessuno inizierebbe (o continuerebbe) a costruire la propria knowledge base: è lavoro manuale, noioso e ripetitivo. **LLM Wiki risolve esattamente questo**: converte automaticamente i documenti in markdown strutturato, e poi li elabora. L'utente trascina i file così come sono e non deve pensare a niente.

### 6.2 I formati supportati

| Formato | Metodo di estrazione |
|---|---|
| **PDF** | Parser built-in (`pdf-extract`, Rust) con caching su file; opzionalmente **MinerU Cloud / Local API / Local Pipeline** per layout complessi |
| **DOCX** | `docx-rs` → heading, grassetto/corsivo, liste, tabelle → markdown strutturato |
| **PPTX** | ZIP + XML → estrazione slide per slide con heading e liste |
| **XLSX / XLS / ODS** | `calamine` → tipi di cella corretti, multi-foglio, tabelle markdown |
| **EPUB / MOBI** | Metadati del libro, capitoli, corpo del testo |
| **Org mode** | Supporto nativo |
| **Immagini** | Anteprima nativa (png, jpg, gif, webp, svg) + **ingest multimodale**: le immagini estratte dai PDF ricevono didascalie fattuali da un vision LLM e diventano ricercabili |
| **Video / Audio** | Lettore integrato |
| **Web clip** | Readability.js + Turndown.js → markdown pulito (via estensione Chrome) |

### 6.3 I PDF: il caso difficile

I PDF sono il formato più comune e il più problematico: non hanno una struttura di testo nativa affidabile — possono avere layout a colonne, tabelle, formule, immagini. LLM Wiki offre quattro modalità:

| Modalità | Tecnologia | Quando usarla |
|---|---|---|
| **Built-in** (default) | `pdf-extract` (Rust), caching su file | PDF semplici: testo, paragrafi, struttura base |
| **MinerU Cloud** | API cloud di MinerU | PDF complessi: layout a colonne, tabelle, formule |
| **MinerU Local API** | Istanza MinerU locale | Come sopra, ma i dati restano sulla tua macchina |
| **MinerU Pipeline** | Pipeline locale completa | Massima qualità, tutto in locale |

> Se MinerU fallisce, LLM Wiki torna automaticamente al parser built-in.

### 6.4 Dopo la conversione: la pipeline a due passaggi

Una volta estratto il testo markdown, parte l'ingest vero e proprio — il cuore del pattern di Karpathy, potenziato con la **catena di pensiero in due passi**:

```
  ┌──────────┐    ┌─────────────┐    ┌──────────────┐    ┌───────────────┐    ┌──────────┐
  │  PDF     │───▶│  Parsing    │───▶│  Step 1      │───▶│  Step 2       │───▶│ Embedding│
  │ (upload) │    │  → testo    │    │  Analisi LLM │    │  Generazione  │    │ LanceDB  │
  └──────────┘    └─────────────┘    └──────────────┘    └───────────────┘    └──────────┘
                                        │                      │
                                   SHA256 cache           wiki pages +
                                   (skip se identico)     grafo collegamenti
```

**Step 1 — Analisi (Chain-of-Thought)**: l'LLM riceve il testo estratto e produce un'analisi strutturata, *non ancora* pagine wiki:

| Elemento | Descrizione | Esempio (paper Transformer) |
|---|---|---|
| **Entità chiave** | Persone, organizzazioni, prodotti, tecnologie | Google Brain, Vaswani, Transformer |
| **Concetti chiave** | Teorie, metodi, tecniche | Self-attention, Multi-head attention, Positional encoding |
| **Argomenti principali** | Tesi e dimostrazioni del documento | "L'attention da solo supera i risultati SOTA su traduzione" |
| **Connessioni con il wiki esistente** | Link a pagine già presenti | "Il concetto di attention è già discusso in `[[attention-mechanism]]`" |
| **Contraddizioni/tensioni** | Disaccordi con la conoscenza esistente | "Il paper claima superiorità sui LSTM, ma il wiki cita paper successivi..." |
| **Raccomandazioni di struttura** | Quali pagine creare o aggiornare | "Creare pagina concetto per self-attention; aggiornare `[[neural-networks]]`" |

**Step 2 — Generazione**: l'LLM prende l'analisi e scrive i file wiki concreti:

- **Source summary** — riassunto del documento con frontmatter → `wiki/sources/attention-is-all-you-need.md`
- **Entity pages** — `wiki/entities/transformer-architecture.md`
- **Concept pages** — `wiki/concepts/self-attention.md`, `wiki/concepts/positional-encoding.md`
- **Cross-reference** — `[[wikilink]]` tra pagine correlate
- **`index.md` aggiornato** — catalogo con le nuove pagine
- **`log.md` aggiornato** — voce cronologica dell'operazione
- **`overview.md` rigenerato** — sommario globale
- **Review items** — elementi flaggati per il giudizio umano
- **Search queries pre-generate** — per un eventuale Deep Research futuro

Perché due passaggi? Separare analisi e generazione **migliora significativamente la qualità** rispetto a un singolo prompt "leggi e scrivi": l'LLM prima *capisce* (Step 1), poi *scrive* (Step 2) con piena consapevolezza della struttura.

### 6.5 Tracciabilità della fonte

Ogni pagina generata include un frontmatter YAML che rintraccia la fonte originale:

```yaml
---
type: concept
title: Self-Attention Mechanism
sources:
  - attention-is-all-you-need.pdf    # ← file sorgente
related:
  - "[[multi-head-attention]]"
  - "[[transformer-architecture]]"
---
```

Il campo `sources: []` collega ogni pagina wiki al documento grezzo da cui deriva. Questo permette:

- La **cascade deletion intelligente**: se elimini il PDF, le pagine vengono rimosse o aggiornate (con conservazione delle pagine condivise da più fonti, che perdono solo la fonte eliminata dal frontmatter)
- Il calcolo del **source overlap** nel grafo delle relazioni (peso ×4.0)

### 6.6 Cosa succede con i documenti successivi

Quando carichi un secondo documento (es. `bert-pretraining.pdf`), l'LLM:

- Nota che **BERT è basato sui Transformer** (connessione con la conoscenza esistente)
- Crea `wiki/entities/bert.md`
- Aggiunge `[[transformer-architecture]]` come cross-reference
- Aggiorna `wiki/concepts/self-attention.md` per menzionare l'uso in BERT
- Il grafo delle relazioni si **arricchisce automaticamente**

> **Nota**: la conoscenza viene compilata una volta all'ingest e tenuta aggiornata — le domande successive leggono la versione compilata, non rielaborano i PDF da zero.

### 6.7 Dettagli tecnici completi

La descrizione completa del pipeline — incluso l'esempio pratico passo-passo con tre paper e l'analisi di cosa viene creato sul disco — è nel documento dedicato:

> **[→ docs/pipeline-ingest-e-ricerca.md](docs/pipeline-ingest-e-ricerca.md)**

Ecco il riassunto dei punti chiave trattati lì:

- **Fase 0**: upload e parsing — copia del file originale in `raw/sources/`, estrazione testo, hash SHA256 con skip della cache
- **Fasi 1-2**: analisi CoT e generazione delle pagine wiki (confronta sopra)
- **Fase 3**: embedding delle pagine generate (solo con Vector Search abilitata) — si veda la sezione 8
- **Sistema di ricerca in 5 modalità**: tokenizzata, semantica vettoriale, espansione grafo, Read Sources Only, Deep Research
- **Modello di rilevanza a 4 segnali**: source overlap ×4.0, direct link ×3.0, Adamic-Adar ×1.5, type affinity ×1.0
- **Il flusso completo della query**: Phase 1 (tokenized) → Phase 1.5 (vector, opzionale) → merge+boost → Phase 2 (graph expansion 2-hop) → Phase 3 (budget control, finestra 4K→1M token con allocazione 60% wiki / 20% chat / 5% index / 15% system) → Phase 4 (context assembly con pagine numerate e citazioni [1], [2], ...)

---

## 7. Il sistema di ricerca

LLM Wiki non ha una sola modalità di ricerca: ha una **pipeline a più fasi** che combina segnali diversi.

### 7.1 Le cinque modalità a colpo d'occhio

| Modalità | Attivazione | Quando usarla | Trova sinonimi? |
|---|---|---|---|
| **Tokenizzata** | Sempre attiva | Termini specifici che conosci | ❌ No |
| **Semantica vettoriale** | Settings → Vector Search | Domande in linguaggio naturale, concetti vaghi | ✅ Sì |
| **Espansione grafo** | Sempre attiva (dopo le fasi 1/1.5) | Trova automaticamente pagine collegate via wikilink | ✅ Indirettamente |
| **Read Sources Only** | Toggle in chat | Citazioni esatte, verifica, senza rielaborazione LLM | Dipende dalla tokenizzata |
| **Deep Research** | Manuale (Graph Insights o chat) | Lacune di conoscenza, argomenti non coperti | N/A (web) |

### 7.2 Il pipeline completo della query

```
                           ┌──────────────────────────────────┐
                           │         QUERY DELL'UTENTE         │
                           └──────────────┬───────────────────┘
                                          │
                     ┌────────────────────┼────────────────────┐
                     ▼                    ▼                    ▼
            ┌──────────────┐  ┌───────────────────┐  ┌──────────────────┐
            │ Phase 1:     │  │ Phase 1.5:        │  │ (Phase 2 avviene  │
            │ Tokenized    │  │ Vector Semantic   │  │  dopo il merge)   │
            │ Search       │  │ Search (optional) │  │                  │
            │              │  │                   │  │                  │
            │ parole chiave│  │ cosine similarity │  │                  │
            │ + titolo     │  │ su LanceDB        │  │                  │
            │ bonus +10    │  │                   │  │                  │
            └──────┬───────┘  └────────┬──────────┘  │                  │
                   │                   │             │                  │
                   └───────┬───────────┘             │                  │
                           ▼                         │                  │
                  ┌────────────────┐                 │                  │
                  │   MERGE +      │                 │                  │
                  │   BOOST        │                 │                  │
                  └───────┬────────┘                 │                  │
                          │                          │                  │
                          ▼                          ▼                  │
                 ┌────────────────────────────────────────┐             │
                 │  Phase 2: Graph Expansion               │             │
                 │  nodi seme → 2-hop traversal            │             │
                 │  con decadimento del punteggio          │             │
                 └──────────────────┬─────────────────────┘             │
                                    │                                    │
                                    ▼                                    │
                 ┌────────────────────────────────────────┐             │
                 │  Phase 3: Budget Control                │             │
                 │  finestra 4K → 1M token, allocazione    │             │
                 │  60% wiki / 20% chat / 5% index / 15%   │             │
                 │  system                                 │             │
                 └──────────────────┬─────────────────────┘             │
                                    ▼                                    │
                 ┌────────────────────────────────────────┐             │
                 │  Phase 4: Context Assembly               │             │
                 │  pagine numerate + purpose.md + index.md │             │
                 │  + system prompt → LLM cita: [1], [2], [3]│             │
                 └────────────────────────────────────────┘             │
```

### 7.3 La chat: retrieval e qualità

Quando scrivi una domanda nella chat, **non** viene fatto un semplice "cerca nel database e mostra i risultati": LLM Wiki usa un **Agent runtime scritto in Rust** che orchestra un ciclo di strumenti (tool loop). Il frontend espone **due selettori ortogonali**:

```
ChatAgentMode:        "fast" | "standard" | "deep"       → livello di qualità
ChatRetrievalMode:    "standard" | "smart" | "faithful"   → strategia di retrieval
```

| Selettore | Cosa controlla | Domanda a cui risponde |
|---|---|---|
| **Modalità di retrieval** | **Quali strumenti** l'agent può usare e **come** cerca | "Da dove attingo le informazioni?" |
| **Livello di qualità** | **Quante iterazioni** e **quanto contesto** raccogliere | "Quanto a fondo devo cercare?" |

**L'LLM viene sempre invocato** per generare la risposta finale — l'unica eccezione è se non hai configurato nessun LLM (modalità degradata con concatenazione grezza dei risultati).

### 7.4 Dettagli tecnici completi sulla chat

Il documento dedicato — con l'analisi del codice del backend Rust, le tabelle dei budget, le guardie di sicurezza e gli esempi pratici — è:

> **[→ docs/modalita-ricerca-chat.md](docs/modalita-ricerca-chat.md)**

Riassunto dei punti chiave:

- **Standard retrieval**: tutti gli strumenti disponibili, un singolo passaggio di deliberazione, comportamento conservativo e prevedibile
- **Smart retrieval**: ciclo iterativo di evidenza — l'LLM cerca, valuta cosa manca, cerca ancora, con due guardie: **no-progress guard** (2 ricerche consecutive senza nuova evidenza → risposta forzata) e **query dedup normalizzata** (le query simili non vengono rieseguite)
- **Raw sources only (Faithful)**: risponde esclusivamente dai documenti originali (`raw/sources/`), blocca `wiki.search`, `graph.search`, `web.search` e `anytxt.search`, rimuove `overview.md` e `schema.md` dal contesto — per citazioni esatte e verifica fattuale. **In questa modalità la ricerca semantica vettoriale non ha effetto** (l'unico strumento che usa gli embedding è bloccato)
- **Livelli di qualità**: Fast (4 iterazioni, salta il planner), Standard (8 iterazioni, default), Deep (12 iterazioni, pre-retrieval automatico su tutte le fonti)
- **Budget retrieval**: Standard 2/4/8, Smart 3/4/6, Faithful 2/3/5 (per Fast/Standard/Deep) — con skills attive, +4
- **Combinazioni consigliate**: domanda rapida → Standard+Fast; domanda concettuale → Standard/Smart+Standard; sintesi multi-fonte → Smart+Deep; citazione esatta → Raw sources

---

## 8. Gli embedding spiegati in modo accessibile

### 8.1 Cos'è un embedding

Un **embedding** è la traduzione di un testo in una **lista di numeri** (un *vettore*) che ne cattura il significato. Il modello di embedding — un modello di machine learning addestrato su miliardi di frasi — trasforma un testo in, per esempio, 768 numeri:

```
"il gatto dorme sul divano"  →  [0.12, -0.44, 0.87, -0.03, ..., 0.55]   (768 numeri)
```

**L'idea chiave**: il modello è addestrato perché testi con significato simile finiscano *vicini* in questo spazio numerico, e testi con significato diverso finiscano *lontani*. È come una mappa dei concetti:

```
        "re" ●───● "monarca"          ← vicini (stesso significato)
              ↖
                ● "sovrano"
                                  ● "mela"     ← lontano (altro significato)
```

- "gatto" e "micio" → punti vicini
- "attenzione" e "self-attention" → punti vicini
- "gatto" e "database" → punti lontanissimi

### 8.2 Cosa succede quando viene fatto l'embedding

In LLM Wiki gli embedding vengono fatti in **due momenti**:

**1. All'ingest (una volta per pagina)** — quando le pagine wiki sono state generate:

```
Pagine wiki generate (dall'LLM)
        │
        ▼
┌───────────────────────────┐
│  Embedding model          │
│  (es. embeddinggemma)     │
│                           │
│  testo della pagina       │
│  → vettore di 768 numeri  │
└──────────────┬────────────┘
               ▼
        ┌─────────────┐
        │  LanceDB    │  ← database vettoriale
        │  (locale,   │
        │  embedded   │
        │  in Rust)   │
        └─────────────┘
```

Ogni pagina diventa un vettore memorizzato in **LanceDB**, un database vettoriale embedded (niente server da installare). **Importante**: si embeddano le *pagine wiki generate dall'LLM* — non il PDF grezzo. L'LLM compila la conoscenza una volta; le ricerche successive leggono la versione compilata.

**2. A ogni domanda (una volta per query)** — quando fai una domanda in chat:

```
"come fa il modello a concentrarsi sulle parole importanti?"
        │
        ▼
┌───────────────────────────┐
│  Embedding model          │
│  (STESSO modello          │
│   dell'ingest!)           │
└──────────────┬────────────┘
               ▼
      vettore della query
               │
               ▼
┌──────────────────────────────────────────┐
│  LanceDB calcola la cosine similarity    │
│  tra il vettore della query e i vettori  │
│  di TUTTE le pagine                      │
│                                          │
│  similarità = quanto i due vettori sono  │
│  "paralleli" nella mappa dei concetti    │
└──────────────────┬───────────────────────┘
                   ▼
        pagine con punteggio più alto
        (anche senza parole in comune!)
```

La **cosine similarity** misura quanto due vettori puntano "nella stessa direzione" nello spazio semantico: un valore vicino a 1 = significato quasi identico, vicino a 0 = nessuna relazione. La ricerca su LanceDB è **ANN** (approssimata sui vicini più prossimi): trova le pagine più simili in **millisecondi**, anche con centinaia di migliaia di vettori.

### 8.3 Perché serve: il problema dei sinonimi

La ricerca per parole chiave (tokenizzata) fallisce quando la domanda non condivide **nessuna parola** con la pagina giusta:

```
Query: "come fa il modello a concentrarsi sulle parole importanti?"

  Ricerca tokenizzata: NESSUN risultato (nessuna parola combacia)

  Ricerca semantica:
  1. [wiki/concepts/self-attention.md]   ← semanticamente correlato (cosine sim: 0.89)
  2. [wiki/concepts/multi-head-attention.md] ← stesso argomento (cosine sim: 0.85)
```

Il benchmark riportato nel README ufficiale è netto: con la ricerca vettoriale abilitata, il **recall complessivo passa dal 58,2% al 71,4%**.

I risultati vettoriali vengono **fusi** con quelli tokenizzati: le pagine che appaiono in entrambe le liste ricevono un boost di punteggio, quelle trovate solo semanticamente si aggiungono come nuove scoperte.

### 8.4 Il costo: lo paghi all'ingest, non alle domande

Un timore comune è che la ricerca semantica renda l'app lenta. In realtà:

| Fase | Con vector search | Senza | Differenza |
|---|---|---|---|
| **Ingest / reindex** (N pagine da embeddare) | Lento: N chiamate API embedding in sequenza | Istantaneo | **Significativa** |
| **Query in chat** (1 embedding della query) | +100–300ms (Gemini cloud) o +1–2s (Ollama locale) + ricerca ANN in millisecondi | Istantaneo | **Marginale** |

Su una risposta LLM che impiega già 3-10 secondi, aggiungere 200ms per l'embedding della query è impercettibile. Il costo reale si paga **una sola volta** al reindex, non a ogni domanda.

### 8.5 La regola d'oro: coerenza del modello

**Quando cambi modello di embedding, devi reindicizzare tutti gli embedding esistenti.** I vettori di modelli diversi vivono in spazi matematici incompatibili, anche se hanno la stessa dimensione:

```
Ingest:   pagina wiki → embeddinggemma → vettore A [0.12, -0.44, ...]  ──┐
                                                                         ├── cosine sim = NONSENSE
Query:    "cos'è attention?" → gemini-embedding-001 → vettore B [0.91, 0.03, ...] ──┘
```

Lo stesso numero significa cose diverse per ciascun modello: mescolare i modelli produce punteggi casuali. LLM Wiki usa **una sola configurazione embedding** per tutto — l'indicizzazione delle pagine e l'embedding delle query in chat usano lo stesso endpoint.

La ricerca tokenizzata e il grafo continuerebbero comunque a funzionare (non dipendono dagli embedding), ma la componente semantica sarebbe inutile.

### 8.6 Modelli di embedding supportati

| Provider | Endpoint | Modello di esempio |
|---|---|---|
| **Ollama** (locale) | `http://127.0.0.1:11434/v1/embeddings` | `embeddinggemma`, `nomic-embed-text` |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `gemini-embedding-001` (3072 dim) |
| **OpenAI API** | `https://api.openai.com/v1/embeddings` | `text-embedding-3-small` (1536 dim) |
| **LM Studio** (locale) | `http://127.0.0.1:1234/v1/embeddings` | qualsiasi modello caricato |

Qualsiasi endpoint compatibile OpenAI funziona.

---

## 9. Configurazione dell'embedding: Ollama locale o Google AI Studio

### 9.1 Opzione A — Tutto in locale con Ollama + embeddinggemma (consigliata di default)

La configurazione più semplice, **gratuita e senza invio di dati a terzi**: usi Ollama, che già potresti avere per il modello LLM.

```bash
# 1. Installa Ollama da https://ollama.com (Windows, macOS, Linux)
# 2. Scarica il modello di embedding
ollama pull embeddinggemma

# (alternativa molto usata, sempre in locale)
ollama pull nomic-embed-text
```

Poi in **Settings → Vector Search**:

| Campo | Valore |
|---|---|
| Endpoint | `http://127.0.0.1:11434/v1/embeddings` |
| Modello | `embeddinggemma` |
| API key | (vuota — nessuna chiave necessaria) |

**Vantaggi**: zero costi, zero chiavi API, privacy totale (i testi non lasciano mai la tua macchina), nessun limite di richieste.
**Limiti**: la generazione degli embedding usa CPU/GPU locale (più lenta al reindex), e la qualità è inferiore ai modelli cloud più grandi.

### 9.2 Opzione B — Google AI Studio (free tier generoso)

Google AI Studio (<https://aistudio.google.com>) fornisce chiavi API per i modelli Gemini con un **tier free che include un elevato numero di richieste al giorno** — per i modelli di embedding si parla di **~1.500 richieste/giorno** (le quote esatte possono cambiare nel tempo; verificare su <https://ai.google.dev/gemini-api/docs/rate-limits>). Per un uso personale (decine di pagine al giorno) è più che sufficiente.

```text
1. Vai su https://aistudio.google.com/app/apikey → crea una API key
2. In Settings → Vector Search:
   - Endpoint: https://generativelanguage.googleapis.com/v1beta
   - Modello: gemini-embedding-001   (3072 dimensioni)
   - API key: <la tua chiave>
```

**Vantaggi**: embedding di alta qualità (3072 dimensioni), velocità cloud, niente carico sulla tua macchina, free tier ampio.
**Limiti**: serve una connessione a internet e i testi delle pagine vengono inviati a Google (accettabile per molti, da valutare per dati sensibili).

### 9.3 Confronto rapido

| Criterio | Ollama + embeddinggemma | Google AI Studio |
|---|---|---|
| Costo | Gratis | Gratis (free tier ~1.500 req/giorno) |
| Privacy | 100% locale | I testi vanno a Google |
| Qualità embedding | Buona (768 dim) | Alta (3072 dim) |
| Velocità | Dipende da CPU/GPU | Cloud, molto veloce |
| Limiti | Nessuno | Quota giornaliera |
| Configurazione | `ollama pull embeddinggemma` | Creare API key |

**Consiglio pratico**: parti da Ollama se vuoi il massimo della semplicità e privacy; passa ad AI Studio se vuoi la qualità migliore e la velocità cloud senza pagare. Ricorda la regola d'oro: **se cambi modello, reindicizza** (Settings → Vector Search → reindex).

---

## 10. Integrazione con Obsidian

### 10.1 Cos'è Obsidian

**Obsidian** è un'applicazione gratuita (per uso personale) di knowledge management basata su file markdown locali. Tutto ciò che crei sono file `.md` in una cartella chiamata **vault**; l'app aggiunge collegamenti tra file con la sintassi `[[wikilink]]`, e la sua caratteristica più celebre è la **graph view**: la visualizzazione di tutti i tuoi file e delle loro connessioni come un grafo navigabile. Offre anche backlinks, ricerca full-text, anteprima e migliaia di plugin della community (Dataview, Marp, template, ecc.).

### 10.2 Dove scaricarla

- **Sito ufficiale** (download per Windows, macOS, Linux, Android, iOS): <https://obsidian.md>
- **GitHub** (codice sorgente, issue, release): <https://github.com/obsidianmd/obsidian-releases>

### 10.3 Cosa c'entra con LLM Wiki

L'integrazione è **strutturale**: la directory `wiki/` di un progetto LLM Wiki è un vault Obsidian valido. LLM Wiki genera persino la cartella di configurazione **`.obsidian/`** con impostazioni consigliate, così puoi aprire il wiki direttamente come vault senza toccare nulla.

Questo non è un caso: è la visione originale di Karpathy, che lavora così:

> *"Obsidian è l'IDE; l'LLM è il programmatore; il wiki è il codebase."*

- **L'LLM (o LLM Wiki) scrive e mantiene le pagine** — markdown con wikilink e frontmatter YAML
- **Obsidian è la finestra sul risultato**: leggi le pagine aggiornate in tempo reale, segui i link, esplora la graph view, cerchi, annoti

### 10.4 Perché tenere il vault condiviso

In teoria LLM Wiki **potrebbe fare a meno di Obsidian** — e anzi la funzionalità è pensata per essere completa da sola: ha già il proprio preview markdown (con rendering KaTeX per le formule e Mermaid per i diagrammi), la propria graph view con colorazione per tipo/comunità, la propria ricerca ibrida e la chat con citazioni.

Ma nei casi d'uso reali è **comodo avere il vault condiviso tra le due app**:

| Vantaggio | Cosa ci guadagni |
|---|---|
| **Graph view nativa di Obsidian** | Un modo alternativo e immediato di vedere la forma del wiki: cosa è collegato a cosa, quali pagine sono hub, quali sono orfane |
| **Backlinks e navigazione** | Esplorazione rapida delle cross-reference direttamente in un editor testuale |
| **Annotazioni manuali** | Quando vuoi aggiungere a mano appunti, tag o pagine tue — Obsidian è un editor di testo eccellente |
| **Plugin della community** | **Dataview** genera tabelle dinamiche dalle query sul frontmatter YAML; **Marp** crea presentazioni dai contenuti wiki |
| **Download locale delle immagini** | Le immagini dei web clip scaricate in `raw/assets/` sono visibili e referenziabili |
| **Controllo e fiducia** | Tutto è file markdown in chiaro: apri, leggi, editi, fai backup o versioni git |

### 10.5 Workflow reale consigliato

```
1. Crea il progetto in LLM Wiki, importa i documenti, lascia lavorare la pipeline
2. Apri la cartella del progetto (o wiki/) in Obsidian come vault
3. Mentre l'LLM lavora, sfoglia in tempo reale: pagine nuove, link, grafo
4. Usa LLM Wiki per la chat (domande con citazioni) e la ricerca semantica
5. Usa Obsidian per lettura, esplorazione del grafo, annotazioni manuali, plugin
6. Periodicamente: Lint in LLM Wiki + aggiunte manuali in Obsidian
```

### 10.6 Nota di buon senso

Non serve un'unica app per fare tutto: **LLM Wiki per la parte intelligente** (ingest, ricerca semantica, chat agent, grafo con insights), **Obsidian per la parte umana** (lettura, navigazione, annotazione, plugin). Lo stesso identico insieme di file markdown serve a entrambe — nessuna sincronizzazione, nessuna conversione: è questo il punto di forza della condivisione del vault.

---

## 11. API locale, MCP e skill per agenti AI

LLM Wiki espone un'**API HTTP locale** su `http://127.0.0.1:19828` (protetta da token, solo localhost) così strumenti esterni — inclusi agenti AI come **Claude Code**, **Codex** o qualsiasi script — possono interrogare il wiki:

- `GET /api/v1/health` — stato del server
- `GET /api/v1/projects` — elenco progetti
- `GET /api/v1/projects/{id}/files` / `files/content` — lettura file e contenuti
- `POST /api/v1/projects/{id}/search` — **ricerca ibrida** (keyword + vettoriale) con `mode`, `tokenHits`, `vectorHits`, `vectorScore`
- `POST /api/v1/projects/{id}/chat` — endpoint chat dell'agent backend (con `mode: "deep"` per ampliare la raccolta di evidenza)
- `GET /api/v1/projects/{id}/graph` — grafo dei wikilink
- `POST /api/v1/projects/{id}/sources/rescan` — rescan delle fonti

C'è anche un **server MCP** integrato (`mcp-server/`, build con `npm run mcp:build`) e una **skill pronta** per agenti:

```bash
npx skills add https://github.com/nashsu/llm_wiki_skill.git --skill llm-wiki
```

Dopo l'installazione, un agente può rispondere a richieste come *"cosa dice il mio LLM Wiki su X"*, *"cerca nella mia knowledge base Y"* — in sola lettura, citando i percorsi delle pagine wiki per la verifica.

---

## 12. Risorse e link utili

| Risorsa | Link |
|---|---|
| Repository del progetto | <https://github.com/nashsu/llm_wiki> |
| Release / binari precompilati | <https://github.com/nashsu/llm_wiki/releases> |
| Il gist originale di Karpathy | <https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f> |
| Obsidian (download) | <https://obsidian.md> |
| Obsidian su GitHub | <https://github.com/obsidianmd/obsidian-releases> |
| Ollama | <https://ollama.com> |
| Google AI Studio | <https://aistudio.google.com> |
| Limiti del free tier Gemini | <https://ai.google.dev/gemini-api/docs/rate-limits> |
| Skill per agenti AI | <https://github.com/nashsu/llm_wiki_skill> |
| **Pipeline di ingest e ricerca** (documento tecnico locale) | [docs/pipeline-ingest-e-ricerca.md](docs/pipeline-ingest-e-ricerca.md) |
| **Modalità di ricerca nella chat** (documento tecnico locale) | [docs/modalita-ricerca-chat.md](docs/modalita-ricerca-chat.md) |

## 13. Licenza

Il progetto è distribuito sotto **GNU General Public License v3.0** — vedi [LICENSE](https://github.com/nashsu/llm_wiki/blob/main/LICENSE) nel repository ufficiale per i dettagli.
