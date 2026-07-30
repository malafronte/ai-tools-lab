# Pipeline di ingest e sistema di ricerca in LLM Wiki

> Documentazione basata sul README ufficiale: <https://github.com/nashsu/llm_wiki>

---

## Indice

1. [Cosa succede quando carichi un PDF](#1-cosa-succede-quando-carichi-un-pdf)
2. [Fase 0 — Upload e parsing del documento](#2-fase-0--upload-e-parsing-del-documento)
3. [Fase 1 — Step 1: Analisi (Chain-of-Thought)](#3-fase-1--step-1-analisi-chain-of-thought)
4. [Fase 2 — Step 2: Generazione delle pagine wiki](#4-fase-2--step-2-generazione-delle-pagine-wiki)
5. [Fase 3 — Embedding per la ricerca semantica](#5-fase-3--embedding-per-la-ricerca-semantica)
6. [Cosa viene creato sul disco](#6-cosa-viene-creato-sul-disco)
7. [Sistema di ricerca: le 5 modalità](#7-sistema-di-ricerca-le-5-modalità)
8. [Modello di rilevanza a 4 segnali](#8-modello-di-rilevanza-a-4-segnali)
9. [Esempio pratico completo](#9-esempio-pratico-completo)
10. [Riepilogo: quale ricerca usare e quando](#10-riepilogo-quale-ricerca-usare-e-quando)

---

## 1. Cosa succede quando carichi un PDF

Il processo **non** è un singolo passaggio "PDF → embedding". È una **catena a più fasi** in cui l'LLM legge, analizza, genera pagine strutturate, le collega in un grafo, e solo **alla fine** genera gli embedding vettoriali per la ricerca semantica.

```
  ┌──────────┐     ┌─────────────┐     ┌──────────────┐     ┌───────────────┐     ┌──────────┐
  │  PDF     │────▶│  Parsing    │────▶│  Step 1      │────▶│  Step 2       │────▶│ Embedding│
  │ (upload) │     │  → testo    │     │  Analisi LLM │     │  Generazione  │     │ LanceDB  │
  └──────────┘     └─────────────┘     └──────────────┘     └───────────────┘     └──────────┘
                                          │                      │
                                     SHA256 cache           wiki pages +
                                     (skip se identico)     grafo collegamenti
```

**Punto chiave**: l'embedding viene fatto sulle **pagine wiki generate dall'LLM**, non sul documento grezzo. L'LLM compila la conoscenza una volta; le ricerche successive leggono la versione compilata, non rielaborano il PDF da zero.

---

## 2. Fase 0 — Upload e parsing del documento

### Cosa fa l'app

Quando trascini un PDF (o DOCX, PPTX, EPUB, ecc.) in **Sources**, l'app:

1. **Copia il file originale** in `raw/sources/` (directory immutabile — il file non viene mai modificato)
2. **Estrae il testo** usando il parser integrato
3. **Calcola l'hash SHA256** del contenuto estratto — se il file è già stato processato in passato e il contenuto non è cambiato, l'intero ingest viene **saltato** (risparmio di token e tempo)

### Parser disponibili per i PDF

| Modalità | Tecnologia | Quando usarla |
|---|---|---|
| **Built-in** (default) | `pdf-extract` (Rust), con caching su file | PDF semplici: testo, paragrafi, struttura base |
| **MinerU Cloud** | API cloud di MinerU | PDF complessi: layout a colonne, tabelle, formule |
| **MinerU Local API** | Istanza MinerU locale | Stesso di sopra, ma i dati restano sulla tua macchina |
| **MinerU Pipeline** | Pipeline locale completa | Massima qualità, tutto in locale |

> Se MinerU fallisce, LLM Wiki torna automaticamente al parser built-in.

### Altri formati supportati

| Formato | Metodo di estrazione |
|---|---|
| DOCX | `docx-rs` → heading, grassetto/corsivo, liste, tabelle → Markdown strutturato |
| PPTX | ZIP + XML → estrazione slide per slide con heading e liste |
| XLSX/XLS/ODS | `calamine` → tipi di cellola corretti, multi-foglio, tabelle Markdown |
| EPUB/MOBI | Metadati libro, capitoli, corpo del testo → contenuto pronto per ingest |
| Immagini | Anteprima nativa (png, jpg, gif, webp, svg) |
| Video/Audio | Lettore integrato |
| Web clip | `Readability.js` + `Turndown.js` → Markdown pulito (via estensione Chrome) |

### Esempio concreto

Carichi un paper accademico: `attention-is-all-you-need.pdf` (il paper originale sui Transformer).

Il parser built-in estrae:
- Titolo, autori, abstract
- Sezioni di testo (Introduction, Model Architecture, Results…)
- Riferimenti bibliografici

Il risultato è un blocco di **testo strutturato in Markdown** che viene passato alla Fase 1.

---

## 3. Fase 1 — Step 1: Analisi (Chain-of-Thought)

### Cosa fa l'LLM

Il testo estratto viene inviato all'LLM (quello configurato per l'**ingest** — può essere diverso dal modello di chat) con un prompt che chiede di produrre un'**analisi strutturata**, non ancora pagine wiki.

L'LLM identifica:

| Elemento | Descrizione | Esempio (paper Transformer) |
|---|---|---|
| **Entità chiave** | Persone, organizzazioni, prodotti, tecnologie | Google Brain, Vaswani, Transformer, BERT (come riferimento) |
| **Concetti chiave** | Teorie, metodi, tecniche | Self-attention, Multi-head attention, Positional encoding, Encoder-decoder |
| **Argomenti principali** | Tesi e dimostrazioni del documento | "L'attention da solo, senza ricorrenza o convoluzioni, supera i risultati SOTA su traduzione" |
| **Connessioni con wiki esistente** | Link a pagine già presenti nella wiki | "Il concetto di attention è già discusso nella pagina [[attention-mechanism]] del wiki" |
| **Contraddizioni/tensioni** | Disaccordi con conoscenza esistente | "Il paper claima superiorità sui LSTM, ma il wiki cita paper successivi che mostrano vantaggi degli LSTM in compiti a lungo range" |
| **Raccomandazioni struttura** | Quali pagine creare o aggiornare | "Creare pagina concetto per self-attention; aggiornare pagina esistente [[neural-networks]]" |

### Perché due passaggi separati?

Il README spiega che separare analisi e generazione migliora **significativamente la qualità** rispetto a un singolo prompt "leggi e scrivi". L'LLM prima **capisce** (Step 1), poi **scrive** (Step 2) con piena consapevolezza della struttura.

---

## 4. Fase 2 — Step 2: Generazione delle pagine wiki

### Cosa fa l'LLM

L'LLM prende l'analisi dello Step 1 e **genera i file wiki** concreti:

| File generato | Contenuto | Esempio |
|---|---|---|
| **Source summary** | Riassunto del documento sorgente con frontmatter | `wiki/sources/attention-is-all-you-need.md` |
| **Entity pages** | Pagine per ogni entità rilevante | `wiki/entities/google-brain.md`, `wiki/entities/transformer-architecture.md` |
| **Concept pages** | Pagine per ogni concetto chiave | `wiki/concepts/self-attention.md`, `wiki/concepts/positional-encoding.md` |
| **Cross-references** | Link `[[wikilink]]` tra pagine correlate | `[[self-attention]]` dentro `[[multi-head-attention]]` |
| **index.md** | Catalogo dei contenuti aggiornato | Lista di tutte le pagine con tipo e link |
| **log.md** | Registro cronologico dell'operazione | "2024-01-15: Ingested attention-is-all-you-need.pdf → 5 pages created" |
| **overview.md** | Sommario globale rigenerato | Panoramica dell'intera conoscenza nel wiki |
| **Review items** | Elementi flaggati per giudizio umano | "Creare pagina per BERT? (Consigliato: Deep Research prima)" |
| **Search queries** | Query di ricerca web pre-generate | Per eventuale Deep Research futuro |

### Frontmatter YAML (tracciabilità della fonte)

Ogni pagina generata include un frontmatter che **rintraccia la fonte originale**:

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

Il campo `sources: []` è fondamentale: collega ogni pagina wiki al documento grezzo da cui deriva. Questo permette:
- La cascade deletion intelligente (se elimini il PDF, le pagine vengono rimosse o aggiornate)
- Il calcolo del punteggio "source overlap" nel grafo delle relazioni

### Esempio: pagine create dal paper Transformer

```
wiki/
├── sources/
│   └── attention-is-all-you-need.md      ← riassunto del paper
├── concepts/
│   ├── self-attention.md                 ← come funziona Q·K^T·V
│   ├── multi-head-attention.md           ← attention parallelo su più teste
│   ├── positional-encoding.md            ← sinusoidal encoding
│   └── scaled-dot-product-attention.md   ← formula con scaling 1/√d_k
├── entities/
│   └── transformer-architecture.md       ← l'architettura encoder-decoder
├── index.md                              ← aggiornato con le nuove pagine
├── log.md                                ← registrata l'operazione
└── overview.md                           ← rigenerato con nuovo sommario
```

### Cosa succede con documenti successivi

Se poi carichi un secondo paper, ad esempio `bert-pretraining.pdf`:

- L'LLM nota che **BERT è basato sui Transformer** (connessione con conoscenza esistente)
- Crea `wiki/entities/bert.md`
- Aggiunge `[[transformer-architecture]]` come cross-reference
- Aggiorna `wiki/concepts/self-attention.md` per menzionare l'uso in BERT
- Il grafo delle relazioni si **arricchisce** automaticamente

---

## 5. Fase 3 — Embedding per la ricerca semantica

### Quando avviene

L'embedding è l'**ultima fase**, dopo che le pagine wiki sono state generate. Avviene solo se la **Vector Search è abilitata** nelle impostazioni.

```
Pagine wiki generate ──▶ Embedding model ──▶ LanceDB (database vettoriale)
                           │
                     per ogni pagina:
                     testo → vettore di N dimensioni
```

### Cosa viene embeddato

Non il PDF originale, ma **ogni pagina wiki generata dall'LLM** (source summaries, entity pages, concept pages). Ogni pagina diventa un vettore memorizzato in **LanceDB** (database vettoriale embedded in Rust).

### Modelli supportati

| Provider | Endpoint | Modello di esempio |
|---|---|---|
| **Ollama** (locale) | `http://127.0.0.1:11434/v1/embeddings` | `embeddinggemma`, `nomic-embed-text` |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `gemini-embedding-001` (3072 dim) |
| **OpenAI API** | `https://api.openai.com/v1/embeddings` | `text-embedding-3-small` (1536 dim) |
| **LM Studio** (locale) | `http://127.0.0.1:1234/v1/embeddings` | qualsiasi modello caricato |

### Punto importante: coerenza del modello

Quando cambi modello di embedding (es. da Ollama a Gemini), **devi reindicizzare** tutti gli embedding esistenti. I vettori di modelli diversi vivono in spazi matematici incompatibili, anche se hanno la stessa dimensione.

LLM Wiki usa **una sola configurazione embedding** per tutto — l'indicizzazione delle pagine e l'embedding delle query in chat usano lo stesso endpoint. Non è possibile configurare modelli diversi per le due fasi.

#### Cosa succede se si mescolano modelli diversi

Se le pagine wiki sono state embeddate con `embeddinggemma` (Ollama) ma le query in chat vengono embeddate con `gemini-embedding-001` (Google), la **ricerca semantica restituisce risultati privi di significato**:

```
Ingest:   pagina wiki → embeddinggemma → vettore A [0.12, -0.44, ...]  ──┐
                                                                         ├── cosine sim = NONSENSE
Query:    "cos'è attention?" → gemini-embedding-001 → vettore B [0.91, 0.03, ...] ──┘
```

I vettori dei due modelli vivono in spazi matematici completamente diversi: lo stesso numero significa cose diverse per ciascun modello. La cosine similarity tra vettori di modelli diversi produce punteggi casuali.

La ricerca **tokenizzata e il grafo funzionerebbero comunque** (non dipendono dagli embedding), ma la componente semantica sarebbe inutile.

#### Prestazioni: l'embedding rallenta l'ingest, non le query

Un timore comune è che la ricerca semantica renda le query più lente. In realtà:

| Fase | Con vector search | Senza | Differenza |
|---|---|---|---|
| **Ingest / reindex** (tutte le pagine embeddate) | Lento (N chiamate API embedding in sequenza) | Istantaneo | **Significativa** |
| **Query in chat** (1 embedding della query) | +100–300ms (Gemini cloud) o +1–2s (Ollama locale) | Istantaneo | **Marginale** |

A query time, l'overhead è **una sola chiamata embedding** per embeddare il testo della domanda, più la ricerca ANN in LanceDB (millisecondi — LanceDB è embedded in Rust). Su una risposta LLM che impiega già 3–10 secondi, aggiungere 200ms è trascurabile.

Il costo lo si paga **una volta** al reindex, non ad ogni domanda.

---

## 6. Cosa viene creato sul disco

Dopo l'ingest completo di un documento, la struttura del progetto è:

```
mio-wiki/
├── purpose.md                    # Obiettivi e scope del wiki (scritto da te)
├── schema.md                     # Regole strutturali (tipi di pagina, formato)
├── raw/
│   └── sources/
│       └── attention-is-all-you-need.pdf   # ← Il file originale (IMMUTABILE)
├── wiki/
│   ├── index.md                  # Catalogo dei contenuti
│   ├── log.md                    # Cronologia operazioni
│   ├── overview.md               # Sommario globale (auto-aggiornato)
│   ├── sources/
│   │   └── attention-is-all-you-need.md    # ← Riassunto del paper
│   ├── entities/
│   │   └── transformer-architecture.md     # ← Pagine entità
│   ├── concepts/
│   │   ├── self-attention.md               # ← Pagine concetti
│   │   ├── multi-head-attention.md
│   │   └── positional-encoding.md
│   ├── queries/                  # Risposte chat salvate (manuale)
│   ├── synthesis/                # Analisi cross-fonte (manuale/auto)
│   └── comparisons/              # Confronti side-by-side (manuale)
├── .obsidian/                    # Configurazione Obsidian (auto-generata)
└── .llm-wiki/                    # Config app, cronologia chat, review items
    └── (LanceDB vector data)     # ← Embedding vettoriali
```

> La directory `wiki/` è **compatibile con Obsidian**: puoi aprirla come vault e usare tutte le funzionalità di Obsidian (graph view, backlinks, ecc.).

---

## 7. Sistema di ricerca: le 5 modalità

LLM Wiki non ha una sola modalità di ricerca. Ha un **pipeline a più fasi** che combina segnali diversi. Ecco tutte le modalità attivabili:

### 7.1 — Ricerca tokenizzata (sempre attiva)

**Cos'è**: ricerca per parole chiave classica. Il testo viene tokenizzato (splitting delle parole, rimozione delle stop words) e indicizzato.

**Come funziona**:
- Cerca corrispondenze esatte di parole o frasi
- Bonus +10 al punteggio se la parola appare nel **titolo** della pagina
- Cerca **sia** nelle pagine wiki generate **sia** nei documenti grezzi in `raw/sources/`

**Quando basta**: quando cerchi un termine specifico che sai essere presente (es. "positional encoding").

**Esempio**:
```
Query: "multi-head attention"

Risultati:
1. [wiki/concepts/multi-head-attention.md]     ← titolo match (+10 bonus)
2. [wiki/concepts/self-attention.md]            ← contiene la parola "multi-head"
3. [raw/sources/attention-is-all-you-need.pdf]  ← la parola è nel documento originale
```

**Limitazione**: non trova risultati se usi **sinonimi** o **parole diverse**. "Mecanismo di attenzione" non matcherebbe "attention mechanism".

---

### 7.2 — Ricerca semantica vettoriale (opzionale, raccomandata)

**Cos'è**: ricerca basata sul **significato**, non sulle parole esatte. Usa gli embedding vettoriali memorizzati in LanceDB per trovare pagine semanticamente simili alla query, anche se non condividono nessuna parola.

**Come si attiva**: Settings → Vector Search → Enable → configura endpoint + modello + API key.

**Come funziona**:
1. La query viene embeddata con lo stesso modello usato per le pagine wiki
2. LanceDB calcola la **cosine similarity** tra il vettore della query e tutti i vettori delle pagine
3. Le pagine più simili semanticamente vengono restituite, anche senza sovrapposizione di parole

**Vantaggio**: risolve il problema dei sinonimi e della formulazione diversa.

**Esempio**:
```
Query: "come fa il modello a concentrarsi sulle parole importanti?"

  Ricerca tokenizzata: NESSUN risultato (nessuna parola combacia)

  Ricerca semantica:
  1. [wiki/concepts/self-attention.md]     ← semanticamente correlato (cosine sim: 0.89)
  2. [wiki/concepts/multi-head-attention.md] ← stesso argomento (cosine sim: 0.85)
```

> **Benchmark dal README**: con la ricerca vettoriale abilitata, il recall complessivo è passato dal 58,2% al 71,4%.

**Come si integra con la ricerca tokenizzata**: i risultati vettoriali vengono **fusi** (merged) con quelli tokenizzati — le pagine che appaiono in entrambe le liste ricevono un boost, mentre le pagine trovate solo semanticamente vengono aggiunte come nuove scoperte.

---

### 7.3 — Espansione tramite grafo delle relazioni (sempre attiva)

**Cos'è**: dopo aver trovato le pagine iniziali (tokenizzate e/o vettoriali), il sistema **espande** la ricerca usando il **grafo delle relazioni** tra pagine wiki.

**Come funziona**:
1. I risultati migliori della ricerca tokenizzata + vettoriale diventano **nodi seme**
2. Il sistema attraversa il grafo (2-hop traversal con decadimento) seguendo i `[[wikilink]]` e le relazioni `sources[]`
3. Le pagine collegate ai nodi seme vengono aggiunte ai risultati con un punteggio degradato

**Esempio**:
```
Query: "self-attention"

Risultati iniziali (tokenizzati + vettoriali):
  [self-attention.md]  ← nodo seme

Espansione grafo (2-hop):
  1-hop: [multi-head-attention.md]  ← linkata da self-attention (score ×0.7)
         [scaled-dot-product-attention.md]  ← linkata da self-attention (score ×0.7)
  2-hop: [positional-encoding.md]   ← linkata da multi-head-attention (score ×0.5)
         [transformer-architecture.md] ← linkata da scaled-dot-product (score ×0.5)
```

L'espansione tramite grafo trova **pagine che non contengono la parola cercata** ma sono concettualmente collegate attraverso la rete di wikilink.

---

### 7.4 — Modalità "Read Sources Only" (fonti originali)

**Cos'è**: una modalità che **ignora le pagine wiki generate dall'LLM** e risponde **esclusivamente** dal materiale sorgente originale (i file in `raw/sources/`).

**Quando usarla**: quando vuoi una risposta basata **solo** sul testo originale del documento, senza l'interpretazione/rielaborazione dell'LLM. Utile per verifica o citazioni dirette.

**Esempio**:
```
Query: "qual è la formula esatta del positional encoding?"

  Modalità normale (wiki):
  → Legge wiki/concepts/positional-encoding.md (riassunto LLM)
  → Risposta: "Il positional encoding usa funzioni sinusoidali..."

  Modalità Read Sources Only:
  → Legge direttamente attention-is-all-you-need.pdf
  → Risposta: "PE(pos,2i) = sin(pos/10000^(2i/dmodel))..." (dalla sezione 3.5 del paper)
```

---

### 7.5 — Deep Research (ricerca web)

**Cos'è**: quando la conoscenza nel wiki non basta, l'LLM può cercare sul **web** per colmare le lacune, usando provider di ricerca (Tavily, SerpApi, o SearXNG).

**Come funziona**:
1. L'LLM identifica un argomento che richiede ricerca esterna
2. Genera **query di ricerca ottimizzate** per motori di ricerca
3. Esegue la ricerca web con estrazione completa del contenuto (senza troncamento)
4. Sintetizza i risultati in una **pagina di ricerca** nel wiki con cross-reference
5. I risultati vengono **auto-ingestiti** per estrarre entità e concetti

**Quando usarla**: quando il wiki ha lacune di conoscenza (rilevate dai Graph Insights) o quando vuoi approfondire un argomento non coperto dai documenti importati.

**Esempio**:
```
Graph Insights rileva: "La pagina [[transformer-architecture]] è un nodo ponte
tra 3 cluster ma manca informazione su applicazioni moderne"

L'utente clicca "Deep Research":
  → L'LLM genera query: "transformer applications 2024 vision language models"
  → Tavily trova 5 articoli pertinenti
  → L'LLM sintetizza: wiki/queries/transformer-applications-research.md
  → Auto-ingest crea nuove pagine: wiki/entities/vision-transformer.md, wiki/concepts/vit.md
```

---

## 8. Modello di rilevanza a 4 segnali

Il grafo delle relazioni calcola quanto due pagine sono correlate usando **quattro segnali ponderati**:

| Segnale | Peso | Cosa misura | Esempio |
|---|---|---|---|
| **Source overlap** | ×4.0 | Pagine che derivano dallo stesso documento sorgente (campo `sources[]` nel frontmatter) | `self-attention.md` e `multi-head-attention.md` entrambi derivano da `attention-is-all-you-need.pdf` |
| **Direct link** | ×3.0 | Pagine collegate direttamente da `[[wikilink]]` | `self-attention.md` contiene `[[scaled-dot-product-attention]]` |
| **Adamic-Adar** | ×1.5 | Pagine che condividono vicini comuni (più rari sono i vicini condivisi, più forte è il segnale) | `bert.md` e `gpt.md` sono entrambe linkate da `transformer-architecture.md` |
| **Type affinity** | ×1.0 | Bonus per pagine dello stesso tipo (entità↔entità, concetto↔concetto) | Due pagine `type: concept` ricevono un piccolo bonus |

### Come si combina tutto

Quando fai una query in chat, il pipeline completo è:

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
                 │                │                 │                  │
                 │ pagine in entrambe│                │                  │
                 │ le liste = boost│                 │                  │
                 └───────┬────────┘                 │                  │
                         │                          │                  │
                         ▼                          ▼                  │
                ┌────────────────────────────────────────┐             │
                │  Phase 2: Graph Expansion               │             │
                │                                         │             │
                │  nodi seme → 2-hop traversal            │             │
                │  usando 4-signal relevance model        │             │
                │  con decadimento del punteggio          │             │
                └──────────────────┬─────────────────────┘             │
                                   │                                    │
                                   ▼                                    │
                ┌────────────────────────────────────────┐             │
                │  Phase 3: Budget Control               │             │
                │                                         │             │
                │  Finestra di contesto configurabile     │             │
                │  (4K → 1M token)                        │             │
                │  Allocazione: 60% wiki / 20% chat /     │             │
                │  5% index / 15% system                  │             │
                └──────────────────┬─────────────────────┘             │
                                   │                                    │
                                   ▼                                    │
                ┌────────────────────────────────────────┐             │
                │  Phase 4: Context Assembly              │             │
                │                                         │             │
                │  Pagine numerate con contenuto completo │             │
                │  + purpose.md + index.md + system prompt│             │
                │  → inviate all'LLM                      │             │
                │  → LLM cita le fonti: [1], [2], [3]     │             │
                └────────────────────────────────────────┘             │
```

---

## 9. Esempio pratico completo

### Scenario

Hai un wiki di ricerca sull'intelligenza artificiale. Hai già importato:
1. `attention-is-all-you-need.pdf` (paper sui Transformer)
2. `bert-pretraining.pdf` (paper su BERT)
3. `gpt-3-paper.pdf` (paper su GPT-3)

### Stato del wiki dopo gli ingest

```
wiki/
├── concepts/
│   ├── self-attention.md           ← derivato da paper #1
│   ├── multi-head-attention.md     ← derivato da paper #1
│   ├── positional-encoding.md      ← derivato da paper #1
│   ├── masked-language-modeling.md ← derivato da paper #2
│   ├── autoregressive-generation.md← derivato da paper #3
│   ├── few-shot-learning.md        ← derivato da paper #3
│   └── transfer-learning.md        ← derivato da paper #2 e #3 (source overlap!)
├── entities/
│   ├── transformer-architecture.md ← derivato da paper #1, linkato da #2 e #3
│   ├── bert.md                     ← derivato da paper #2
│   ├── gpt-3.md                    ← derivato da paper #3
│   ├── google-brain.md             ← derivato da paper #1
│   └── openai.md                   ← derivato da paper #3
└── sources/
    ├── attention-is-all-you-need.md
    ├── bert-pretraining.md
    └── gpt-3-paper.md
```

### Esempio 1 — Ricerca tokenizzata

```
Chat: "Parlami del masked language modeling"

Phase 1 (tokenizzata):
  ✅ wiki/concepts/masked-language-modeling.md  → match esatto, +10 titolo
  ✅ wiki/sources/bert-pretraining.md            → contiene la frase

Phase 1.5 (vettoriale):
  ✅ wiki/concepts/transfer-learning.md          → semanticamente correlato

Phase 2 (grafo):
  → da masked-language-modeling.md (1-hop):
     wiki/entities/bert.md                       → linkato
  → da bert.md (2-hop):
     wiki/entities/transformer-architecture.md   → linkato
     wiki/concepts/self-attention.md             → linkato

Risposta LLM:
  "Il masked language modeling [1] è una tecnica di pre-training
   introdotta in BERT [2], che si basa sull'architettura Transformer [3]..."
  
  Fonti citate:
  [1] wiki/concepts/masked-language-modeling.md
  [2] wiki/entities/bert.md
  [3] wiki/entities/transformer-architecture.md
```

### Esempio 2 — Ricerca semantica (dove la tokenizzata fallisce)

```
Chat: "Come fanno questi modelli a generare testo senza averlo mai visto?"

Phase 1 (tokenizzata):
  ❌ NESSUN risultato diretto — nessuna pagina contiene
     "generare testo senza averlo mai visto"

Phase 1.5 (vettoriale):
  ✅ wiki/concepts/few-shot-learning.md      → cosine sim: 0.91
     (il concetto è "imparare da pochi esempi senza fine-tuning")
  ✅ wiki/concepts/autoregressive-generation.md → cosine sim: 0.87
     (generazione token per token)
  ✅ wiki/entities/gpt-3.md                   → cosine sim: 0.84

Phase 2 (grafo):
  → da few-shot-learning.md: wiki/entities/gpt-3.md, wiki/concepts/transfer-learning.md

Risposta LLM:
  "I modelli come GPT-3 [1] usano il few-shot learning [2]: vengono
   forniti pochi esempi nel prompt, e il modello genera testo nuovo
   tramite generazione autoregressiva [3] senza fine-tuning..."
```

### Esempio 3 — Read Sources Only

```
Chat (modalità Read Sources Only): "Qual è l'esatto numero di parametri di GPT-3?"

  → Ignora wiki/entities/gpt-3.md (riassunto LLM)
  → Cerca direttamente in raw/sources/gpt-3-paper.pdf
  → Estrae il dato dal testo originale: "175 billion parameters"

  Risposta: "GPT-3 ha 175 miliardi di parametri [gpt-3-paper.pdf, sezione 2]"
```

### Esempio 4 — Deep Research

```
Graph Insights rileva: "wiki/entities/gpt-3.md è un nodo isolato
(degree ≤ 1) — mancano informazioni su applicazioni e impatto"

Utente clicca "Deep Research":
  L'LLM legge overview.md + purpose.md e genera:
    Topic: "Impatto e applicazioni di GPT-3 oltre il paper originale"
    Query: ["GPT-3 applications real world", "GPT-3 limitations critique"]

  Tavily trova 6 articoli → LLM sintetizza:
    wiki/queries/gpt3-impact-research.md

  Auto-ingest crea:
    wiki/concepts/in-context-learning.md
    wiki/concepts/prompt-engineering.md
    wiki/entities/chatgpt.md
```

---

## 10. Riepilogo: quale ricerca usare e quando

| Modalità | Attivazione | Quando usarla | Trova sinonimi? | Cerca nelle fonti originali? |
|---|---|---|---|---|
| **Tokenizzata** | Sempre attiva | Termini specifici che conosci | ❌ No | ✅ Sì (raw/sources/) |
| **Semantica vettoriale** | Settings → Vector Search | Domande in linguaggio naturale, concetti vaghi | ✅ Sì | ✅ Sì |
| **Espansione grafo** | Sempre attiva (dopo Phase 1/1.5) | Trova automaticamente pagine collegate | ✅ Indirettamente | ✅ Sì |
| **Read Sources Only** | Toggle in chat | Citazioni esatte, verifica, senza rielaborazione LLM | Dipende dalla tokenizzata | ✅ Solo fonti originali |
| **Deep Research** | Manuale (Graph Insights o chat) | Lacune di conoscenza, argomenti non coperti | N/A (web) | N/A (web) |

### Configurazione consigliata

1. **Tokenizzata** + **Espansione grafo**: sempre attive (lo sono di default)
2. **Vector Search**: **abilita sempre** — il salto di recall dal 58% al 71% è enorme, e il costo è trascurabile (gratis con Gemini free tier, o frazioni di centesimo con OpenAI)
3. **Read Sources Only**: usa quando serve precisione letterale dal documento originale
4. **Deep Research**: usa occasionalmente per espandere il wiki su argomenti scoperti

### Flusso tipico

```
Domanda in chat
    │
    ├──Termini specifici?──▶ Ricerca tokenizzata basta
    │
    ├──Domanda concettuale?──▶ Ricerca tokenizzata + vettoriale + grafo
    │                            (tutto automatico, in pipeline)
    │
    ├──Serve il testo esatto del documento?──▶ Read Sources Only
    │
    └──Il wiki non copre l'argomento?──▶ Deep Research
```
