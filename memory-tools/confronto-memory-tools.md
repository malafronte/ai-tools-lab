# Confronto memory/knowledge tool per agenti AI (11 tool)

Analisi per uso duplice: (1) knowledge base didattica (insegnamento di
informatica alle superiori) e (2) memoria smart per agenti AI nello
sviluppo di progetti complessi con molte iterazioni e sessioni diverse.

Tutti gli 11 tool sono analizzati **allo stesso livello di dettaglio**.

Tool analizzati: **mem0**, **Graphiti**, **supermemory**, **Cognee**,
**gbrain**, **Letta** (MemGPT), **hindsight**, **llm_wiki**,
**claude-obsidian**, **TencentDB Agent Memory**, **OB1**.

> **Avvertenza metodologica.** I benchmark citati provengono da fonti
> eterogenee (self-reported, indipendenti, proprietarie) e **non sono
> direttamente confrontabili** tra loro. Ogni sezione indica esplicitamente
> la fonte e il tipo di validazione. Leggere la sezione 10 prima di
> interpretare le tabelle.

---

## 1. Tabella sintetica

Ordinati per numero di star.

| Tool | Stars | Licenza | Opencode Go | Zai | 100% locale | Tipo |
|---|---|---|---|---|---|---|
| **mem0** | **60.2k** | Apache 2.0 | Sì (DeepSeek nativo) | Sì (custom) | Sì (library/server) | Memory layer |
| **Graphiti** | 28.4k | Apache 2.0 | Sì (OpenAI-compat) | Sì (OpenAI-compat) | Sì (con Neo4j) | Temporal knowledge graph |
| **supermemory** | 28.2k | MIT | Sì (self-host) | Sì (self-host) | Sì (local binary) | Memory + profiles |
| **Cognee** | 27.2k | Apache 2.0 | Sì (custom) | Sì (custom) | Sì (Postgres/SQLite) | Knowledge graph memory |
| **gbrain** | 25.2k | MIT | Sì (config) | Non doc. | Sì (PGLite) | Brain + synthesis |
| **Letta** (MemGPT) | 23.7k | Apache 2.0 | Sì (model-agnostic) | **Sì raccomandato** | Sì (local app) | Stateful agents |
| **hindsight** | 18k | MIT | **Sì nativo** | **Sì nativo** | Sì (Docker/pg0) | Biomimetic memory |
| **llm_wiki** | 13.8k | GPL v3 | Sì (Custom) | Sì (Custom) | Sì (desktop) | Desktop wiki builder |
| **claude-obsidian** | 8.9k | MIT | Indiretto | Indiretto | Sì (markdown) | Obsidian + skills |
| **TencentDB Agent Memory** | 7.46k | MIT | ❌ (OpenClaw/Hermes)² | ❌ (OpenClaw/Hermes)² | Parziale³ | Layered + symbolic memory |
| **OB1** | 4.1k | FSL-1.1¹ | Indiretto | Indiretto | No (Supabase) | Infrastructure layer |

¹ FSL-1.1-MIT: source-available, non OSI-approved. Diventa MIT 2 anni dopo il rilascio.

² **Nessun plugin/MCP per OpenCode o Claude Code**: il tool gira nativamente
solo dentro **OpenClaw** (plugin) o **Hermes** (Gateway). L'LLM di estrazione è
OpenAI-compat (`llm.*`), quindi Opencode Go/Zai sarebbero *configurabili* come
LLM — ma non c'è modo di usarli come host agente. Vedi sez. 3.10 e
`guida-integrazione-memory-tools.md` sez. 6.

³ Storage locale (SQLite + sqlite-vec, zero-config), ma embedding **remoto** di
default (API OpenAI-compat). Puntabile su Ollama locale per il 100% locale.

---

## 2. Compatibilità con i tuoi modelli

### La tua situazione

| Sottoscrizione | Modello | Endpoint |
|---|---|---|
| Opencode Go ($5/mese) | deepseek-v4-flash | `https://opencode.ai/zen/go/v1` |
| Zai (GLM) | glm-5.2, glm-4.5-flash | `https://z.ai` |

### Classifica compatibilità

| Tool | Opencode Go | Zai | Note |
|---|---|---|---|
| **hindsight** | **Nativo** | **Nativo** | Provider di prima classe, zero config |
| **Letta** | Model-agnostic | **Raccomandato** | zAI esplicitamente raccomandato nel README |
| **mem0** | **DeepSeek nativo** | Via custom | DeepSeek è provider esplicito |
| **Graphiti** | Sì (OpenAI-compat) | Sì (OpenAI-compat) | OpenAIGenericClient documentato |
| **Cognee** | Sì (custom) | Sì (custom) | `LLM_PROVIDER="custom"` + endpoint |
| **gbrain** | Configurato | Non doc. | Già installato con DeepSeek via Opencode Go |
| **supermemory** | Sì (self-host) | Sì (self-host) | `OPENAI_BASE_URL` in self-hosted |
| **llm_wiki** | Sì (Custom) | Sì (Custom) | Provider Custom nelle settings |
| **TencentDB Agent Memory** | ❌ (host OpenClaw/Hermes) | ❌ (host OpenClaw/Hermes) | LLM OpenAI-compat via `llm.*`; niente plugin CC/OpenCode; embedding remoto default |
| **OB1** | Indiretto | Indiretto | Via AI Gateway (OpenRouter) |
| **claude-obsidian** | Indiretto | Indiretto | Usa l'LLM del client host |

---

## 3. Analisi dettagliata per tool

### 3.1 mem0 (mem0ai/mem0) — 60.2k ⭐, Apache 2.0

**Il progetto con più stars in assoluto nel settore memory.** Y Combinator
S24. Leader del mercato per popolarità e, da aprile 2026, anche per benchmark.

**Nuovo algoritmo (aprile 2026) — benchmark riproducibili:**

| Benchmark | mem0 (nuovo) | Precedente | Token | Latenza p50 |
|---|---|---|---|---|
| **LongMemEval** | **94.8** | 67.8 | 6.8K | 1.09s |
| **LoCoMo** | **91.6** | 71.4 | 7.0K | 0.88s |
| BEAM (1M) | **64.1** | — | 6.7K | 1.00s |
| BEAM (10M) | **48.6** | — | 6.9K | 1.05s |

> **Confronto chiave:** mem0 LongMemEval **94.8** batte hindsight (94.6%
> su LongMemEval**S**, variante diversa) e supermemory (81.6%,
> self-reported). Il framework `memory-benchmarks` è open-source e
> riproducibile.

**Feature distintive:**
- **Single-pass ADD-only extraction**: una sola chiamata LLM, nessun
  UPDATE/DELETE. Le memorie accumulano, niente sovrascritture
- **Agent-generated facts first-class**: quando un agente conferma
  un'azione, l'informazione viene memorizzata con peso uguale
- **Entity linking**: entità estratte, embeddate, collegate tra memorie
  per retrieval boosting
- **Multi-signal retrieval**: semantic + BM25 keyword + entity matching
  in parallelo, fuse
- **Temporal Reasoning**: retrieval time-aware che classifica l'istanza
  datata giusta per query su stato corrente, eventi passati, piani futuri
- **3 modalità deploy**: library (`pip install mem0ai`), self-hosted
  server (REST API, `docker compose up`), cloud platform
- **MCP server cloud** (`mcp.mem0.ai/mcp`): l'unico MCP ufficiale, per
  integrazione diretta con Claude Code/OpenCode (richiede API key cloud)
- **Agent signup**: gli agenti AI si creano la loro API key in 5 secondi
  senza email/dashboard (`mem0 init --agent`)
- **Skill per Claude Code, Codex, Cursor, Windsurf, OpenCode, OpenClaw**
  (prompt pack SKILL.md, non MCP)
- **CLI dedicata**: `mem0 add`, `mem0 search`, `mem0 init`
- **LLM providers**: OpenAI, Ollama, Anthropic, Together, Groq, LiteLLM,
  Mistral, Google AI, AWS Bedrock, **DeepSeek (nativo)**, MiniMax, xAI,
  Sarvam, LM Studio, Langchain

**Pregi:**
- Benchmark più alti del settore su LongMemEval (94.8) e LoCoMo (91.6),
  con framework open-source per riprodurli
- **DeepSeek è provider nativo** — perfetto per la sottoscrizione
  Opencode Go
- Skill OpenCode dedicata — integrazione diretta con il workflow
- 3 modalità deploy: dalla library Python al cloud, passando per
  self-hosted con dashboard e auth
- Single-pass extraction = latenza bassa (p50 ~1s) e costo token
  contenuto (~7K per LoCoMo)

**Limiti:**
- Nessun knowledge graph strutturale: è un motore di memoria
  (fatti + preferenze + temporal), non un grafo navigabile
- **MCP solo cloud**: il vecchio repo MCP self-hosted è stato
  archiviato a marzo 2026. L'MCP ufficiale (`mcp.mem0.ai/mcp`)
  richiede API key della piattaforma cloud. Lo self-hosted espone
  **solo REST API, niente MCP**
- Self-hosted server richiede Docker + Postgres/Qdrant: non embedded
  come PGLite di gbrain o pg0 di hindsight
- Library mode richiede un **embedder separato** (default OpenAI
  `text-embedding-3-small`); l'endpoint Opencode Go probabilmente
  non serve `/v1/embeddings` → serve Ollama locale o chiave OpenAI
- Memory extraction usa l'LLM che configuri: qualità dipende dal
  modello (DeepSeek V4 Flash dovrebbe essere sufficiente)

---

### 3.2 Graphiti (getzep/graphiti) — 28.4k ⭐, Apache 2.0

**Il framework open-source dietro Zep.** Grafi di contesto
**temporali bi-temporali**: ogni fatto ha una validity window (quando
è diventato vero, quando è stato superato). Paper su arxiv
(arxiv.org/abs/2501.13956).

**Feature distintive:**
- **Context graph temporale**: Entities (nodi con summary che evolve),
  Facts (archi con validity window bi-temporale), Episodes (provenance
  — raw data da cui deriva ogni fatto), Custom Types (ontology via
  Pydantic)
- **Bi-temporal tracking**: quando un fatto è diventato vero E quando
  è stato registrato nel grafo (due dimensioni temporali)
- **Automatic fact invalidation**: quando le info cambiano, i fatti
  vecchi vengono invalidati non cancellati. Puoi interrogare cosa era
  vero in un momento qualsiasi
- **Hybrid retrieval**: semantic + BM25 + graph traversal, latenza
  tipicamente sub-secondo
- **Incremental graph construction**: nuovi dati integrati senza
  ricalcolo batch
- **MCP server** incluso
- **Backends**: Neo4j, FalkorDB, Amazon Neptune, Kuzu (deprecato)
- **LLM**: OpenAI (default), Anthropic, Gemini, Groq, qualsiasi
  OpenAI-compatible (DeepSeek, Together, OpenRouter, Ollama, vLLM,
  llama.cpp, LM Studio) via `OpenAIGenericClient`
- **Zep vs Graphiti**: Zep = managed (cloud), Graphiti = OSS engine
  (self-hosted)

**Pregi:**
- **Bi-temporal è unico**: nessun altro tool ha tracking temporale così
  sofisticato. Per dati che cambiano nel tempo (es. stato progetto,
  preferenze utente, decisioni di design) è il migliore
- Provenance completa: ogni fatto traccia fino all'episodio raw
  che lo ha prodotto
- MCP server incluso
- OpenAI-compatible ben documentato per Opencode Go/Zai
- Graph + semantic + keyword in un solo retrieval

**Limiti:**
- Richiede graph database: Neo4j o FalkorDB o Neptune. Non embedded.
  Setup più complesso di Cognee (che gira su Postgres solo)
- Structured output obbligatorio: funziona meglio con OpenAI,
  Anthropic, Gemini. Modelli piccoli/locali possono dare JSON malformato
- Concorrenza limitata di default (SEMAPHORE_LIMIT=10) per evitare
  rate limit 429
- Telemetry opt-out (anonima, disabilitabile)
- Focus su graph temporale: per memoria semplice è overkill

---

### 3.3 supermemory (supermemoryai/supermemory) — 28.2k ⭐, MIT

**Il più popolare del settore per distacco (dopo mem0).** Memory e
context engine che può funzionare come brain personale/aziendale.
Dichiara #1 su LongMemEval (81.6%), LoCoMo e ConvoMem (self-reported).

**Feature distintive:**
- **Memory engine proprietario**: fact extraction, temporal tracking,
  contradiction resolution, auto-forgetting
- **User Profiles (~50ms)**: profili utente auto-mantenuti con fatti
  statici e contesto dinamico
- **Hybrid Search**: RAG + Memory in una singola query
- **Connectors**: Google Drive, Gmail, Notion, OneDrive, GitHub —
  sync automatico con webhook in tempo reale
- **Multi-modal Extractors**: PDF, immagini (OCR), video
  (trascrizione), codice (AST-aware chunking)
- **Plugin per Claude Code, OpenCode, OpenClaw, Hermes** — open source
- **MCP server**: installabile con un comando (`npx -y install-mcp`)
- **Self-hosted binary**: `curl -fsSL https://supermemory.ai/install | bash`
- **MemoryBench**: framework open-source per confrontare provider
  di memoria
- **Integrazioni framework**: Vercel AI SDK, LangChain, LangGraph,
  OpenAI Agents SDK, Mastra, Agno, n8n

**Pregi:**
- Dichiara #1 su 3 benchmark (LongMemEval 81.6%, LoCoMo, ConvoMem) —
  misurato e riproducibile, ma **self-reported** (vedi sezione 10)
- Self-hosted mode genuinamente semplice: un binary, zero config,
  funziona offline con Ollama
- Ecosistema ampio: MCP, plugins, SDK (JS/Python), framework
  integrations
- User Profiles sono un differenziatore: l'agente sa chi sei senza
  dover cercare
- Auto-forgetting: le informazioni temporanee scadono, le
  contraddizioni si risolvono, il rumore non diventa memoria permanente

**Limiti:**
- **MCP solo su cloud**: il self-hosted NON include l'MCP server
  (differenza importante — vedi tabella nelle loro docs)
- **Connectors solo su cloud**: Google Drive, Notion, Gmail richiedono
  la piattaforma hosted
- Memory extraction proprietaria: i modelli migliori sono solo
  sulla piattaforma hosted. Self-hosted usa i tuoi modelli (qualità
  potenzialmente inferiore)
- Self-hosted vs Hosted gap: la tabella nelle loro docs è onesta —
  self-hosted = API base + search + file ingestion; hosted = connettori,
  MCP, modelli proprietari migliori
- Nessun knowledge graph strutturale: è più un motore di memoria
  (fatti + preferenze) che un grafo di conoscenza navigabile

---

### 3.4 Cognee (topoteretes/cognee) — 27.2k ⭐, Apache 2.0

**AI memory platform con knowledge graph self-hosted.** 8.429 commit,
121 release (v1.2.2). Paper su arxiv (arxiv.org/abs/2505.24478).
Combina vector embedding + graph reasoning + ontology generata da
cognitive science.

**Feature distintive:**
- **4 operazioni**: `remember`, `recall`, `forget`, `improve`
- **Tutto su singolo Postgres**: graph + vector (pgvector) + session
  cache + metadata in un unico database. Niente Neo4j + Redis + vector
  DB separati
- **BEAM benchmark**: 0.79 a 100K token (batte SOTA precedente 0.735),
  0.67 a 10M token (uguaglia SOTA)
- **MCP server** incluso
- **Plugin Claude Code** (marketplace ufficiale)
- **Plugin OpenClaw**
- **Client Rust** (cognee-rs) e **TypeScript** (@cognee/cognee-ts)
- **CLI** (`cognee-cli remember/recall/forget`) con UI locale
- **Backends multiple**: Postgres+pgvector (default), Neo4j, Neptune,
  SQLite+LanceDB+Kuzu (embedded, dev locale)
- **LLM providers**: OpenAI, Azure, Gemini, Anthropic, Bedrock, Groq,
  Ollama, LM Studio, HuggingFace, llama.cpp, **Custom (OpenAI-compat)**
- **LLM Instructor Modes**: `json_schema_mode`, `json_mode`,
  `anthropic_tools`, `mistral_tools`, `tool_call`, `md_json` —
  selezionabili per adattarsi a qualsiasi modello
- **Fallback provider**: retry automatico su secondary provider solo
  per content policy violations del primary
- **Deploy**: Cognee Cloud, Modal, Railway, Fly.io, Render, Daytona
- **Session memory**: cache veloce che sincronizza al graph in
  background

**Pregi:**
- Architettura elegante: tutto su Postgres, zero servizi separati
  da gestire
- Knowledge graph + vector in uno: retrieval semantico + grafo
  di relazioni senza cambiare servizio
- Paper accademico + benchmark BEAM pubblicati
- CLI + UI locale per uso immediato senza scrivere codice
- Custom provider ben documentato per endpoint OpenAI-compatible
  (Opencode Go funziona)

**Limiti:**
- Complesso da configurare: molte variabili d'ambiente, provider
  LLM + embedding da configurare insieme
- Structured output required: l'estrazione del graph richiede
  modelli che supportano JSON schema affidabile. Modelli piccoli/locali
  possono fallire (mitigato dagli Instructor Modes)
- Rate limiting disabilitato di default: da abilitare manualmente
- Focus su knowledge graph: per memoria conversazionale pura è
  overkill

---

### 3.5 gbrain (garrytan/gbrain) — 25.2k ⭐, MIT

**Creato da Garry Tan (CEO di Y Combinator)** per gestire i suoi
agenti AI. In produzione con 146.646 pagine, 24.585 persone, 5.339
aziende, 66 cron job autonomi.

**Feature distintive:**
- **Synthesis layer** (`gbrain think`): non restituisce una lista di
  pagine, ma una risposta sintetizzata con citazioni e gap analysis
- **Knowledge graph auto-wiring**: estrae entità e crea archi tipati
  (`works_at`, `invested_in`, `founded`, `attended`) senza chiamate LLM
- **Dream cycle**: cron job notturni che arricchiscono, consolidano,
  riparano citazioni, rilevano contraddizioni
- **Schema packs**: 15 tipi DRY/MECE, auto-detect della struttura,
  evolvibili dall'agente stesso
- **43 skills, 30+ MCP tools, eval framework**
- **PGLite embedded**: zero server, zero Docker, 2 secondi per creare un
  brain. Single-writer (un solo `gbrain serve` alla volta)

**Pregi:**
- Synthesis + gap analysis è un differenziatore reale, unico nel panorama
- Maturità di produzione estrema (usato dal CEO di YC in persona)
- Ecosistema completo: ingest → enrichment → query → aggiornamento
- 100% locale con PGLite, zero dipendenze esterne

**Limiti:**
- PGLite single-writer (un solo client MCP alla volta; serve HTTP server
  per multi-client)
- Curva di apprendimento ripida (43 skill, molti comandi)
- Documentazione immensa ma dispersa
- Nessuna UI grafica dedicata (solo CLI/MCP; graph viz solo via Obsidian export)

**Esperienza personale (l'unico tool testato direttamente):** installato
e funzionante con embeddinggemma (locale Ollama) e DeepSeek V4 Flash
(via Opencode Go). `gbrain think` end-to-end verificato. PGLite lock
blocca l'uso simultaneo da più client (opencode + Claude Code insieme).

---

### 3.6 Letta (letta-ai/letta, ex MemGPT) — 23.7k ⭐, Apache 2.0

**Il lavoro accademico pionieristico sulla memoria per LLM.** MemGPT
ha coniato il concetto di memory management per LLM ispirato alla
gerarchia di memoria dei sistemi operativi (main context = RAM,
external context = disk, self-managed paging). 7.467 commit, 177
release, maturity altissima (v0.16.8).

**Feature distintive:**
- **Self-improving agents**: agenti che imparano e migliorano nel
  tempo, non solo ricordano
- **Letta Agent**: agenti locali in CLI, desktop app, o via Slack
- **Letta Agent SDK** (TypeScript): costruisci agenti stateful nelle
  tue app
- **Constellation**: cloud per agenti (oppure locale, oppure self-hosted
  App Server)
- **Model-agnostic**: raccomanda Anthropic, OpenAI, **zAI** esplicitamente
- **Memory hierarchy**: main context + external context con paging
  automatico gestito dall'agente stesso
- **Leaderboard** pubblica dei modelli (leaderboard.letta.com)

**Pregi:**
- Fondazione accademica: MemGPT è il paper di riferimento per la
  memoria LLM (centinaia di citazioni)
- **zAI raccomandato esplicitamente** — la sottoscrizione Zai è
  first-class
- Self-improvement è un differenziatore unico: l'agente impara
  dai feedback e migliora le performance
- Maturità estrema: 7.467 commit, 177 release, sviluppo attivo

**Limiti:**
- Active development moved to letta-code: questo repo è il legacy
  V1 server. Per nuove feature serve letta-code
- Complesso: è una piattaforma agent completa, non solo memory
  layer. Curva di apprendimento ripida
- Cloud-first mindset: Constellation è il path raccomandato;
  self-hosted è possibile ma meno documentato
- Focus su agenti stateful, non knowledge base: per KB didattica
  è overkill

---

### 3.7 hindsight (vectorize-io/hindsight) — 18k ⭐, MIT

**Creato da Vectorize.io.** Sistema di memoria biomimetico per agenti AI.
Paper su arxiv (arxiv.org/abs/2512.12818). LongMemEvalS 94.6% validato
indipendentemente (Virginia Tech).

**Feature distintive:**
- **Memoria biomimetica**: 3 tipi di memoria — Fatti del mondo,
  Esperienze dell'agente, Modelli mentali (riflessione su raw memories)
- **3 operazioni semplici**: `retain` (ricorda), `recall` (recupera),
  `reflect` (rifletti e genera insight)
- **Retrieval a 4 strategie parallele**: semantic vector, keyword BM25,
  graph (entity/temporal/causal links), temporal (time range)
- **LLM Wrapper** (Python SDK): classe che wrappa il tuo client
  `openai.OpenAI` nel codice Python che scrivi tu — 2 righe, ma **non
  è un proxy HTTP**: non puoi puntarci il `base_url` di Claude
  Code/OpenCode. Per quegli agenti la memoria trasparente si ottiene
  con i **plugin ufficiali** (hook su CC, eventi su OpenCode)
- **Provider nativi**: opencode-go, zai, deepseek, openai, anthropic,
  gemini, groq, ollama, lmstudio, minumax e altri 10+
- **Embedding**: 11 provider inclusi local (SentenceTransformers) e ONNX
- **Reranker**: 13 provider inclusi local, flashrank, zeroentropy
- **MCP server locale** (`localhost:8888/mcp`): 29 tool (retain,
  recall, reflect + modelli mentali, direttive, banche)
- **Plugin ufficiali** per memoria trasparente: Claude Code (hook
  UserPromptSubmit→recall, Stop→retain) e OpenCode (auto-retain su
  session.idle, auto-recall a inizio sessione, preserva ricordi in
  compaction) — zero modifiche al codice agente
- **Integrazioni**: 50+ (Claude Code, Codex, Cursor, OpenClaw, Hermes,
  OpenCode, Obsidian, ChatGPT, Perplexity, n8n...)

**Pregi:**
- **Supporto nativo per opencode-go e zai** — nessuna configurazione
- Architettura biomimetica validata accademicamente (LongMemEvalS SOTA,
  riprodotta indipendentemente da Virginia Tech)
- LLM Wrapper è "drop-in" per il codice Python che scrivi tu; per
  Claude Code/OpenCode la memoria trasparente arriva dai plugin
  ufficiali (zero modifiche al codice agente)
- Deploy versatile: Docker, Kubernetes, bare metal, embedded Python,
  embedded Node.js, pg0 embedded database

**Limiti:**
- Focalizzato su memoria agente, non su knowledge base didattica
  strutturata (non ha folder, wiki, learning path)
- Richiede LLM con almeno 65k output token per retain (DeepSeek lo
  supporta, GLM da verificare)
- Embedded database (pg0) non supportato su Intel Mac; su Windows/Linux
  funziona

---

### 3.8 llm_wiki (nashsu/llm_wiki) — 13.8k ⭐, GPL v3

**Basato sul pattern LLM Wiki di Andrej Karpathy.** Desktop app
cross-platform (Tauri v2) che trasforma documenti in una wiki
interconnessa. Ultima release v0.4.23 (giugno 2026).

**Feature distintive:**
- **Two-step chain-of-thought ingest**: analisi strutturata →
  generazione wiki pages (qualità superiore al single-step)
- **Knowledge graph con 4 segnali di rilevanza**: direct links (×3.0),
  source overlap (×4.0), Adamic-Adar (×1.5), type affinity (×1.0)
- **Louvain community detection**: scoperta automatica di cluster di
  conoscenza con cohesion scoring
- **Graph Insights**: connessioni sorprendenti e gap di conoscenza
- **Deep Research**: ricerca web multi-query con Tavily/SerpApi/SearXNG
- **18 feature oltre il pattern originale**: desktop app, purpose.md,
  two-step ingest, knowledge graph, community detection, vector search,
  Chrome web clipper, KaTeX math, multi-conversation, review system, ecc.
- **Vector search opzionale via LanceDB**: recall migliorata da 58.2%
  a 71.4%
- **MCP server + HTTP API**: integrazione con Claude Code/Codex
- **Tech stack moderno**: Tauri v2, React 19, TypeScript, Tailwind v4,
  shadcn/ui, sigma.js

**Pregi:**
- **Migliore interfaccia utente**: app desktop con layout a 3 colonne,
  graph visualization interattiva, chat multi-conversazione
- **Ideale per knowledge base didattica**: folder import, struttura
  wiki, graph che mostra connessioni tra argomenti
- Chain-of-thought ingest produce pagine di qualità superiore
- 100% offline per i contenuti: la wiki sta sul tuo disco. Gli
  embedding (LanceDB, opt-in) richiedono però un endpoint
  `/v1/embeddings` OpenAI-compatible separato — niente embedder
  locale di default
- Obsidian-compatible: la directory wiki si apre come vault Obsidian

**Limiti:**
- **GPL v3**: licenza copyleft forte — se modifichi il codice, devi
  rilasciarlo sotto GPL. Ok per uso personale, problematico per
  integrazione in prodotti
- Non pensato per memoria di coding agent: il MCP server c'è ma è
  secondario; non ha un vero "memory layer" per agenti
- Desktop-only: non c'è un server headless per deployment remoto
- Richiede GPU/CPU locale per ingest (le chiamate LLM vanno al
  provider configurato, ma l'app stessa è un desktop runtime)

---

### 3.9 claude-obsidian (AgriciDaniel/claude-obsidian) — 8.9k ⭐, MIT

**Basato sul pattern LLM Wiki di Karpathy.** 15 skill per Claude Code
che costruiscono e mantengono una wiki Obsidian auto-organizzante.
v1.9.2, 212 commit.

**Feature distintive:**
- **15 skill Claude Code**: wiki, wiki-ingest, wiki-query, wiki-lint,
  wiki-retrieve, wiki-mode, autoresearch, canvas, think, save, ecc.
- **Methodology modes (v1.8+)**: LYT, PARA, Zettelkasten, Generic —
  first-class support
- **Hybrid retrieval (v1.7+)**: contextual prefix + BM25 + cosine
  rerank, basato su ricerca Anthropic (settembre 2024)
- **+32 punti percentuali top-1 accuracy, +41% riduzione errori**
  con hybrid retrieval
- **Hot cache**: contesto recente persiste tra sessioni, nessun recap
- **Auto-organizzazione**: Claude estrae entità, concetti, crea
  cross-reference, aggiorna index e log
- **Multi-writer safe (v1.7+)**: lock per-file per ingestion parallela
- **Canvas layer**: immagini, PDF, note su Obsidian canvas
- **10-principle thinking framework**: framework di ragionamento
  strutturato
- **Companion claude-canvas**: 12 template, 6 layout algorithm, AI
  image generation

**Pregi:**
- Approccio "vault" puro: tutto è markdown, zero database, zero lock-in
- Methodology modes: puoi scegliere il sistema organizzativo che
  preferisci (PARA per progetti, Zettelkasten per idee atomiche, etc.)
- Ecosistema maturo: 15 skill, 12 script helper, 9 test suite
  (~1240 assertion), CI/CD
- Hot cache è un'idea brillante: il contesto caldo evita di
  ri-leggere tutto a ogni sessione
- Licenza MIT: massima libertà

**Limiti:**
- Dipende da Claude Code: funziona anche con Codex, Cursor, Gemini,
  Windsurf ma il focus primario è Claude Code
- Nessun LLM proprio: il modello è quello del client (es. Claude).
  Con Opencode Go/Zai usi il modello che hai configurato nel client
- Non è un memory layer per coding agent: è più un knowledge base
  system che una memoria persistente per agenti di sviluppo
- Richiede Obsidian per la visualizzazione (l'app stessa non ha
  una sua UI oltre Claude Code)
- Nessuna synthesis/gap analysis come gbrain o hindsight

---

### 3.10 TencentDB Agent Memory (TencentCloud/TencentDB-Agent-Memory) — 7.46k ⭐, MIT

**Progetto ufficiale Tencent** (org `TencentCloud`), nato aprile 2026, **v1.0.0**
(giugno 2026), npm `@tencentdb-agent-memory/memory-tencentdb`. TypeScript (ESM,
Node ≥ 22.16). Architettura **a due pilastri**: *memoria simbolica* a breve
termine (compressione del contesto via canvas Mermaid) + *memoria a strati* a
lungo termine (piramide L0→L1→L2→L3). Pubblicizzato come "memoria lunga 100%
locale, zero dipendenze da API esterne".

**Architettura — la vera novità del panorama:**

- **Memoria simbolica a breve termine (Symbolic Memory / Context Offload).**
  Nei task lunghi il consumatore di token n.1 sono i log verbosi dei tool
  (risultati di search, codice, stacktrace). TencentDB fa *context offloading*:
  scarica i log completi su file (`refs/*.md`) e lascia in contesto solo una
  **canvas Mermaid** ad alta densità (lo stato del task come grafo di simboli).
  L'agente ragiona sul grafo; per un dettaglio recupera il testo raw via
  `node_id`. → taglio token fino al −61% (vedi benchmark). **Nessun altro tool
  della lista fa offload-to-Mermaid del contesto corrente.**

- **Memoria a strati a lungo termine (piramide semantica L0→L3).**
  - **L0 Conversation** — dialogo raw
  - **L1 Atom** — fatti atomici estratti (con dedup vettoriale + conflict
    detection)
  - **L2 Scenario** — blocchi di scena aggregati (Markdown)
  - **L3 Persona** — profilo utente (preferenze, voce, obiettivi), rigenerato
    ogni N memorie (default 50)
  Gli strati alti portano *struttura/giudizio*, quelli bassi *evidenza/precisione*.
  **Recupero lossless**: percorso deterministico Persona → Scenario → Atom →
  Conversation, niente compressione irreversibile.

- **Storage eterogeneo + white-box.** Strati bassi (fatti/log) su database
  (**SQLite + `sqlite-vec`** di default, zero-config; **TCVDB** = Tencent Cloud
  Vector DB come backend cloud opzionale, con script di migrazione). Strati alti
  (persona, scene, canvas) come **file Markdown ispezionabili**. Tutto sotto
  `~/.openclaw/memory-tdai/`. → il debug è una passeggiata su file leggibili, non
  un "probe di un DB opaco".

- **Recall ibrido**: BM25 (jieba per cinese / tokenizer `en`) + vettoriale +
  fusione **RRF**. Strategia `keyword` / `embedding` / `hybrid`.

- **Pipeline automatica**: cattura conversazione, estrazione L1 ogni N turni
  (default 5), warm-up che raddoppia (1→2→4), persona ogni N memorie (default
  50), idle-timeout e intervalli minimi configurabili.

**Benchmark (self-reported, misurati con OpenClaw come host — NON recall-accuracy):**

| Benchmark | OpenClaw baseline | Con plugin | Δ relativo pass-rate | Token |
|---|---|---|---|---|
| WideSearch | 33% | 50% | **+51.52%** | **−61.38%** |
| SWE-bench | 58.4% | 64.2% | +9.93% | −33.09% |
| AA-LCR | 44.0% | 47.5% | +7.95% | −30.98% |
| PersonaMem (lungo termine) | 48% | **76%** | +59% | — |

> ⚠️ **NON confrontabili** con i LongMemEval/LoCoMo/BEAM degli altri tool. Qui si
> misura *successo del task dell'agente + riduzione token su sessioni
> long-horizon* (SWE-bench = 50 task consecutivi per simulare l'accumulo di
> contesto reale), non accuratezza di recall su QA. Ed è tutto misurato **con
> OpenClaw come host** (il plugin migliora la baseline di OpenClaw). Vedi sez. 9.

**Pregi:**
- **Symbolic memory / Mermaid offload è un differenziatore reale e unico.**
  Nessun tool concorrente comprime il contesto *corrente* del task in un grafo
  di simboli — gli altri (mem0, hindsight, gbrain) estraggono memoria lunga ma
  non riducono i token del task in corso. Per task lunghi/SWE-bench è la storia
  più forte del lotto (−33% token su SWE-bench, −61% su WideSearch).
- **Piramide L0→L3 con drill-down lossless** elegante: persona/scene come
  Markdown bianco, evidenza preservata. Il "white-box debuggability" è un
  vantaggio concreto vs i vector-store black-box di mem0/hindsight.
- **100% locale sullo storage** (SQLite + sqlite-vec, zero-config); backend cloud
  (TCVDB) opzionale per scala.
- **Backing Tencent**: longevità e risorse aziendali dietro il progetto; crescita
  0→7.46k ⭐ in 3 mesi.

**Limiti (critici per il tuo profilo):**
- **🔒 Host lock-in — il dealbreaker.** Funziona nativamente solo dentro
  **OpenClaw** (plugin, ≥ 2026.3.13) o **Hermes** (Gateway NousResearch).
  **Nessun plugin, nessun MCP, nessun hook per OpenCode o Claude Code.** Lo
  `SKILL.md` in repo è uno skill *in contesto OpenClaw* (cinese,
  `openclaw-memory-tencentdb-setup`), non uno skill Claude Code. L'unica via per
  usarlo da CC/OpenCode è chiamare a mano gli endpoint HTTP del **Hermes
  Gateway** (:8420, `/capture` `/search` `/recall`) — niente auto-capture, devi
  costruirti i ganci tu. È un'integrazione *non supportata*. hindsight, al
  confronto, ha plugin ufficiali CC/OpenCode con hook automatici.
- **Embedding remoto di default** (API OpenAI-compat) — stesso problema di
  mem0/llm_wiki, e a differenza di hindsight (BGE locale) e gbrain (embeddinggemma
  locale). Raggiungibile 100% locale solo puntando `embedding.baseUrl` su Ollama
  locale.
- **Tokenizer BM25 default `zh` (jieba).** Per contenuto italiano (i tuoi
  appunti) passa a `en` o affida il recall all'embedding/hybrid.
- **Progetto giovane** (3 mesi, v1.0.0, 263 issue aperte). Stabilità da
  verificare. Le feature più interessanti per te — *portable memory*
  (cross-agent/device), *skill generation*, *dashboard* — sono **roadmap, non
  ancora spedite**. La "portable memory" risolverebbe proprio il lock-in sopra.
- **Nessuna import di documenti**: è memoria *conversazionale*, non un ingestor
  di PDF/DOCX. Per la KB didattica non serve a nulla (vs llm_wiki/Cognee).

---

### 3.11 OB1 (NateBJones-Projects/OB1) — 4.1k ⭐, FSL-1.1-MIT

**Creato da Nate B. Jones.** Infrastructure layer per il pensiero: un
database, un AI gateway, un canale di chat per qualsiasi AI.

**Feature distintive:**
- **Supabase-based**: PostgreSQL + pgvector + Edge Functions
- **Estensioni a percorso di apprendimento**: Household Knowledge,
  Home Maintenance, Family Calendar, Meal Planning, CRM, Job Hunt
- **Primitives**: Edge Function deployment, Remote MCP, Row Level
  Security, Shared MCP server
- **Recipes community**: ChatGPT import, Obsidian import, Twitter/X
  import, Perplexity import, Google Activity, auto-capture, wiki
  compiler
- **Agent Memory schema**: provenance, review, use-policy sidecars
- **Skill packs**: Auto-Capture, Competitive Analysis, Financial Model
  Review, Deal Memo, Research Synthesis, Meeting Synthesis

**Pregi:**
- Ecosistema community molto attivo (20+ contributi recenti)
- Estensioni pratiche per vita quotidiana
- Agent Memory API pensata per workflow di coding

**Limiti:**
- **FSL-1.1 non è open source reale**: diventa MIT dopo 2 anni, ma
  prima ha restrizioni d'uso commerciale
- **Richiede Supabase**: account cloud o self-hosted (Kubernetes)
- **Nessuna release ufficiale**: il codice è su main branch, versioning
  non strutturato
- **Nessun benchmark indipendente** o validazione accademica
- **Nessuna synthesis layer**: è più un database con ricerca vettoriale
  che un vero "brain"

---

## 4. Confronto per use case 1: knowledge base didattica

Insegni informatica alle superiori. Hai bisogno di:
- Importare documenti (PDF, DOCX, slide, appunti)
- Strutturare argomenti collegati (algoritmi → strutture dati → complessità)
- Interrogare la knowledge base con linguaggio naturale
- Visualizzare connessioni tra argomenti
- Esportare/condividere materiale con studenti

| Tool | Import multi-formato | Graph viz | Community detection | UI | Temporal | Export Obsidian |
|---|---|---|---|---|---|---|
| **mem0** | Via API | No | No | Dashboard web | Temporal reasoning | No |
| **Graphiti** | No | No | No | No | **Bi-temporal** | No |
| **supermemory** | PDF, img, video, code | No | No | Web app | Auto-forgetting | No |
| **Cognee** | Sì (multi-formato) | Sì (UI locale) | No | CLI + UI web | No | No |
| **gbrain** | Markdown | Solo Obsidian | No | CLI | Dream cycle | Sì |
| **Letta** | No | No | No | Desktop app | No | No |
| **hindsight** | Via API | No | No | API/CLI | Mental models | No |
| **llm_wiki** | **PDF, DOCX, PPTX, XLSX, img** | **Sì (sigma.js)** | **Sì (Louvain)** | **Desktop (Tauri)** | No | **Sì (nativo)** |
| **claude-obsidian** | Markdown | Sì (Obsidian) | No | Obsidian | No | **Sì (nativo)** |
| **TencentDB Agent Memory** | No (solo conversazione) | Mermaid (task canvas) | No | Markdown (no GUI) | Persona L3 | No |
| **OB1** | Via recipe | No | No | Dashboard web | No | No |

**Verdetto knowledge base didattica:**

1. **llm_wiki** — il più adatto. Desktop app con graph visualization
   interattiva (sigma.js), import PDF/DOCX/PPTX/XLSX, Louvain community
   detection, deep research, chat multi-conversazione. Provider Custom
   per Opencode Go. Peccato per la licenza GPL v3.
2. **Cognee** — alternative valido se preferisci un approccio
   Python/Postgres a una desktop app. Knowledge graph + vector su
   Postgres, CLI + UI locale, import multi-formato, paper accademico.
3. **claude-obsidian** — ottimo se usi già Obsidian. Methodology modes
   (Zettelkasten per note atomiche), tutto in markdown, zero lock-in.
   Richiede Claude Code.
4. **TencentDB Agent Memory** — *non adatto* alla KB didattica: è memoria
   **conversazionale** (L0→L3), non un ingestor di documenti. Il suo Mermaid
   canvas comprime il contesto del *task in corso*, non struttura materiale
   didattico. Inoltre non importa PDF/DOCX.

---

## 5. Confronto per use case 2: memoria coding agent

Sviluppi progetti complessi con molte iterazioni e sessioni diverse.
Hai bisogno di:
- Persistenza del contesto tra sessioni di sviluppo
- Recall automatico di decisioni passate, pattern, bug fix
- L'agente (opencode, Claude Code) deve poter leggere e scrivere
  memoria senza attrito
- Bassa latenza, zero configurazione per il coding

| Tool | LongMemEval | Integrazione (OpenCode/CC) | LLM wrapper drop-in | Temporal handling | Self-hosted | Opencode Go nativo |
|---|---|---|---|---|---|---|
| **mem0** | **94.8** | **MCP cloud + skill** | Library | Temporal reasoning | REST (no MCP) | DeepSeek nativo |
| **hindsight** | 94.6 (S)¹ | MCP locale + plugin (auto) | Python SDK (drop-in tuo codice) | Mental models | **Sì** | **Nativo** |
| **Graphiti** | N/D | MCP | API | **Bi-temporal** | Sì (con Neo4j) | OpenAI-compat |
| **Cognee** | BEAM 0.79 | MCP + plugin CC | API | No | **Sì** | Custom |
| **gbrain** | N/D | MCP (30+ tools) | MCP | Dream cycle | **Sì** | Config |
| **Letta** | N/D | SDK + nativo CC | SDK | Memory hierarchy | Sì | Model-agnostic |
| **supermemory** | 81.6 (self)² | MCP cloud / plugin | No | Auto-forgetting | Self-host (no MCP) | Self-host |
| **llm_wiki** | N/D | MCP (base) | No | No | Sì (desktop) | Custom |
| **claude-obsidian** | N/D | Nativo CC | No | No | Sì (markdown) | Indiretto |
| **TencentDB Agent Memory** | N/D³ | ❌ (solo OpenClaw/Hermes) | No (Gateway HTTP) | Persona L3 + drill-down | Sì (SQLite) | ❌ (host lock-in) |
| **OB1** | N/D | Shared MCP | No | No | No (Supabase) | Indiretto |

¹ hindsight 94.6% su LongMemEval**S** (variante diversa), validato indipendentemente da Virginia Tech.
² supermemory 81.6% su LongMemEval, self-reported.
³ TencentDB usa benchmark **diversi** (WideSearch / SWE-bench / AA-LCR / PersonaMem) — misura *token reduction + task pass-rate su sessioni long-horizon*, NON recall-accuracy su LongMemEval. Non confrontabile. Vedi sez. 3.10 e 9.

**Verdetto memoria coding agent:**

> **Perché hindsight e non mem0, pur avendo mem0 il benchmark più alto?**
> Il gap (mem0 94.8 vs hindsight 94.6 su variante diversa) è rumore
> metodologico (LongMemEval vs LongMemEval**S**). Per il tuo profilo
> (singolo PC Windows, privacy, memoria trasparente, provider Opencode
> Go/Zai) hindsight vince su: auto-capture via plugin, 100% locale,
> provider nativi lato server, niente embedder separato. mem0 resta la
> scelta per il cloud e i fatti espliciti.

1. **hindsight** — raccomandazione principale per il coding.
   - **Memoria trasparente**: plugin ufficiali con auto-capture (hook su
     Claude Code, eventi su OpenCode) — l'agente ricorda senza dover
     chiamare un tool. Zero modifiche al codice agente
   - **100% locale** (pg0 embedded): nessuna dipendenza cloud, privacy
     totale, niente variazioni di pricing/API di terzi
   - Provider **opencode-go e zai nativi** sul server (zero config)
   - LongMemEvalS 94.6% validato indipendentemente (Virginia Tech)
   - Niente embedder separato (bundle locale nel full image)
2. **mem0** — la scelta se preferisci cloud e fatti espliciti.
   - LongMemEval **94.8** = più alto del settore, ma il gap vs hindsight
     (94.6 su variante diversa) è **rumore metodologico**, non un motivo
     per sceglierlo
   - **MCP cloud**, setup pulito, ma **niente auto-capture** e cloud-only
   - DeepSeek nativo solo in modalità library; nel cloud MCP l'LLM lo
     scelgono loro
   - Single-pass ADD-only = latenza ~1s, costo token basso
3. **gbrain** — migliore come brain autonomo.
   - Dream cycle notturno + gap analysis unici
   - Già installato e funzionante con le tue chiavi
   - Synthesis (`gbrain think`) restituisce risposte, non solo pagine

**Caso particolare — Graphiti**: se i tuoi progetti hanno decisioni di
design che cambiano nel tempo (architecture A → architecture B), il
bi-temporal tracking di Graphiti è insuperabile. Sai non solo cosa è
vero ora, ma quando è cambiato e perché.

**Caso particolare — TencentDB Agent Memory**: architetturalmente il più
innovativo del lotto (Mermaid offload del contesto + piramide L0→L3), con i
risultati di *token reduction* più forti per task lunghi (−33% token su
SWE-bench, −61% su WideSearch; +58% accuratezza PersonaMem). Ma è
**inutilizzabile nel tuo stack** senza OpenClaw/Hermes come host: niente
plugin/MCP per OpenCode/Claude Code. Da tenere d'occhio (la *portable memory*
in roadmap rimuoverebbe il lock-in); da non adottare ora. Dettagli operativi
in `guida-integrazione-memory-tools.md` sez. 6.

---

## 6. Raccomandazione finale

### 6.1 Strategia consigliata: due tool complementari

**Per la knowledge base didattica → llm_wiki + Obsidian**

Nessun tool batte llm_wiki per UI desktop + graph viz + import
multi-formato + community detection. Cognee è alternative valido se
preferisci Python/Postgres a una desktop app.

**Per la memoria coding agent → hindsight** (cambiato a luglio 2026)

Per il tuo profilo hindsight è ora la raccomandazione principale per il
coding; mem0 resta l'alternativa cloud (sez. 6.2). Motivazione: memoria
**trasparente** via plugin (auto-capture, zero modifiche al codice
agente), **100% locale**, provider **opencode-go/zai nativi** sul server,
niente embedder separato. Il gap di benchmark (mem0 94.8 vs hindsight
94.6 su variante diversa) è rumore metodologico, non decisivo. Dettagli
operativi in `guida-integrazione-memory-tools.md`.

**Setup hindsight (pip, più leggero su Windows):**
```bash
pip install hindsight-api
export HINDSIGHT_API_LLM_PROVIDER=opencode-go    # o zai, nativi
export HINDSIGHT_API_LLM_API_KEY=sk-y...          # tua Zen key
hindsight-api         # API su http://localhost:8888, UI su :9999
```

**Memoria trasparente (auto-capture, raccomandata):**
- **Claude Code**: `claude plugin marketplace add vectorize-io/hindsight`
  → `claude plugin install hindsight-memory` (hook UserPromptSubmit→recall,
  Stop→retain)
- **OpenCode**: plugin `@vectorize-io/opencode-hindsight` in `opencode.json`
- In entrambi i casi, punta il plugin al server (che usa opencode-go
  nativo) via `hindsightApiUrl`

**Memoria esplicita (MCP, l'agente chiama retain/recall/reflect):**
```bash
claude mcp add --transport http hindsight http://localhost:8888/mcp/
```

### 6.2 Alternative valide per la memoria coding

- **mem0**: se preferisci il **cloud** (zero processi da mantenere,
  memoria cross-dispositivo) e **fatti espliciti** controllati
  dall'agente. Benchmark top (94.8) ma **niente auto-capture** e
  cloud-only. Setup: cloud MCP `claude mcp add --transport http mem0-mcp
  https://mcp.mem0.ai/mcp` (API key su `app.mem0.ai`). Dettagli in
  `guida-integrazione-memory-tools.md`.
- **gbrain**: se vuoi synthesis + gap analysis + dream cycle autonomo.
  Già installato. Approfondimento backend Postgres/dream cycle in
  `guida-gbrain-postgres-e-dreamcycle.md`.
- **Graphiti**: se i tuoi progetti hanno decisioni temporali che cambiano
  (bi-temporal tracking unico).

### 6.3 Se vuoi un solo tool per entrambi i casi → gbrain

L'unico già installato, con synthesis + gap analysis uniche, e funziona
per entrambi gli use case anche se non specializzato. Compromesso:
nessuna UI grafica, single-writer PGLite.

### 6.4 Cosa NON consiglio

- **OB1**: FSL-1.1 (non vera open source), nessuna release, dipendenza
  da Supabase, nessuna synthesis layer.
- **claude-obsidian**: dipende da Claude Code, nessun LLM proprio.
- **supermemory**: self-hosted castrato (no MCP, no connettori), cloud
  non è sul tuo dispositivo. I modelli proprietari migliori richiedono
  il cloud.
- **Letta**: eccellente come piattaforma agent stateful, ma overkill
  per questi use case. Da considerare se in futuro vuoi agenti
  autonomi self-improving.
- **TencentDB Agent Memory**: architettura la più interessante del lotto
  (memoria simbolica Mermaid + layering L0→L3, token-reduction record su task
  lunghi), ma **host lock-in** — gira solo in OpenClaw/Hermes, niente plugin/MCP
  per OpenCode/Claude Code; embedding remoto di default. Da **osservare** (la
  *portable memory* in roadmap rimuoverebbe il lock-in), **non da adottare ora**.
  Se in futuro migrassi qualche agente su OpenClaw/Hermes, diventerebbe
  candidato per *memoria live del task + persona* affiancando gbrain e graphify.

---

## 7. Prossimi passi concreti

### 7.1 Provare hindsight (pip, più leggero su Windows) — raccomandato

```bash
pip install hindsight-api
export HINDSIGHT_API_LLM_PROVIDER=opencode-go    # o zai, nativi
export HINDSIGHT_API_LLM_API_KEY=sk-y...          # tua Zen key
hindsight-api         # API su http://localhost:8888, UI su :9999
```

Provider `opencode-go`/`zai` sono **nativi** (zero config). Per la
**memoria trasparente** (auto-capture): Claude Code → plugin ufficiale
(`claude plugin marketplace add vectorize-io/hindsight` + `claude plugin
install hindsight-memory`); OpenCode → plugin `@vectorize-io/opencode-hindsight`.
In entrambi i casi, punta il plugin al server (che usa opencode-go nativo)
via `hindsightApiUrl`. Dettagli in `guida-integrazione-memory-tools.md`.

Oppure in **Docker**:
```bash
docker run -d --name hindsight --restart unless-stopped \
  -p 8888:8888 -p 9999:9999 \
  -e HINDSIGHT_API_LLM_PROVIDER=opencode-go \
  -e HINDSIGHT_API_LLM_API_KEY=sk-y... \
  -v hindsight-data:/home/hindsight/.pg0 \
  ghcr.io/vectorize-io/hindsight:latest
```

### 7.2 Provare mem0 (alternativa cloud)

Via **MCP cloud**, in Claude Code:
```bash
mem0 init --agent              # API key su app.mem0.ai
claude mcp add --transport http mem0-mcp https://mcp.mem0.ai/mcp
```

Via **CLI** (terminale) + skill per OpenCode/Claude Code:
```bash
npm install -g @mem0/cli
mem0 add "Test: sto valutando mem0 per memoria coding agent"
mem0 search "cosa sto valutando?"
npx skills add https://github.com/mem0ai/mem0 --skill mem0 -g --copy
npx skills add https://github.com/mem0ai/mem0 --skill mem0-cli -g --copy
```

### 7.3 Provare llm_wiki per la knowledge base didattica

Scaricare da https://github.com/nashsu/llm_wiki/releases (Windows .msi),
configurare provider Custom con endpoint Opencode Go (`https://opencode.ai/zen/go/v1`).

### 7.4 Continuare con gbrain

Già attivo. Popolarlo con contenuti reali (appunti dei corsi, note di
sviluppo) **prima** di schedulare il dream cycle (su 5 pagine è sprecato).
Per multi-client simultaneo e/o dream cycle notturno: vedi
`guida-gbrain-postgres-e-dreamcycle.md` (PGLite + server HTTP, o
migrazione a Postgres Docker).

---

## 8. Riferimenti

### Tool (in ordine di stars)

| Tool | Stars | Repo | Docs | Licenza |
|---|---|---|---|---|
| mem0 | 60.2k | https://github.com/mem0ai/mem0 | https://docs.mem0.ai | Apache 2.0 |
| Graphiti | 28.4k | https://github.com/getzep/graphiti | https://help.getzep.com/graphiti | Apache 2.0 |
| supermemory | 28.2k | https://github.com/supermemoryai/supermemory | https://supermemory.ai/docs | MIT |
| Cognee | 27.2k | https://github.com/topoteretes/cognee | https://docs.cognee.ai | Apache 2.0 |
| gbrain | 25.2k | https://github.com/garrytan/gbrain | docs/ nel repo | MIT |
| Letta | 23.7k | https://github.com/letta-ai/letta | https://docs.letta.com | Apache 2.0 |
| hindsight | 18k | https://github.com/vectorize-io/hindsight | https://hindsight.vectorize.io | MIT |
| llm_wiki | 13.8k | https://github.com/nashsu/llm_wiki | README | GPL v3 |
| claude-obsidian | 8.9k | https://github.com/AgriciDaniel/claude-obsidian | docs/ nel repo | MIT |
| TencentDB Agent Memory | 7.46k | https://github.com/TencentCloud/TencentDB-Agent-Memory | README + openclaw.plugin.json | MIT |
| OB1 | 4.1k | https://github.com/NateBJones-Projects/OB1 | docs/ nel repo | FSL-1.1-MIT |

### Benchmark reference

- **mem0 memory-benchmarks** (open-source, riproducibile):
  https://github.com/mem0ai/memory-benchmarks
- **Agent Memory Benchmark** (indipendente, dati pubblici):
  https://agentmemorybenchmark.ai
- **MemoryBench** (framework open-source di supermemory):
  https://supermemory.ai/docs/memorybench/overview
- **LongMemEval** (standard accademico):
  https://github.com/xiaowu0162/LongMemEval
- **BEAM benchmark** (Cognee): https://github.com/topoteretes/cognee

### Paper accademici

- **mem0**: arxiv.org/abs/2504.19413 (Mem0: Production-Ready AI Agents
  with Scalable Long-Term Memory)
- **Letta/MemGPT**: paper originale MemGPT (fondazione del settore)
- **Cognee**: arxiv.org/abs/2505.24478 (Optimizing Knowledge Graphs and
  LLMs for Complex Reasoning)
- **Graphiti/Zep**: arxiv.org/abs/2501.13956 (Zep: Temporal Knowledge
  Graph Architecture for Agent Memory)
- **hindsight**: arxiv.org/abs/2512.12818

---

## 9. Note di trasparenza metodologica

- **Benchmark non confrontabili direttamente.** mem0 (94.8 LongMemEval),
  hindsight (94.6 LongMemEvalS — variante diversa), supermemory (81.6%
  self-reported), Cognee (BEAM 0.79 — benchmark diverso) usano dataset,
  varianti e metodologie diverse. Sono indicativi, non definitivi. **TencentDB
  è il caso più estremo**: non misura recall-accuracy ma *token reduction +
  task pass-rate* (WideSearch/SWE-bench/AA-LCR/PersonaMem) — un asse diverso e
  argomentabilmente più rilevante per i coding agent, ma comunque **non
  confrontabile** né con LongMemEval né con BEAM.

- **Punteggi verificabili vs self-reported:**
  - **Verificabili** (dati pubblici, framework open-source): mem0
    (memory-benchmarks), hindsight (Agent Memory Benchmark / Virginia Tech),
    Cognee (BEAM)
  - **Self-reported** (metodo non riproducibile dalle docs pubbliche):
    supermemory (81.6%), **TencentDB** (WideSearch/SWE-bench/AA-LCR/PersonaMem
    — misurati dal team Tencent con OpenClaw come host; nessun framework
    esterno riproducibile pubblicato)

- **Solo gbrain è testato personalmente nel tuo ambiente.** Gli altri
  10 tool (= 11 totali − gbrain) sono analizzati sulla base della
  documentazione pubblica.
  Le raccomandazioni sono basate su feature dichiarate e benchmark
  pubblicati, non su test diretti (eccetto gbrain).

- **Le raccomandazioni** tengono conto dei due use case specifici
  (didattica informatica + coding agent) e delle sottoscrizioni
  (Opencode Go + Zai). Per use case diversi le raccomandazioni
  potrebbero cambiare.

- **Aggiornamento luglio 2026**: mem0 ha rilasciato (aprile 2026) un
  nuovo algoritmo che ha cambiato significativamente il panorama. I
  benchmark qui riportati riflettono la situazione a luglio 2026;
  verificare eventuali aggiornamenti prima di decidere.

- **Verifica operativa luglio 2026 (correzioni)**: l'analisi
  approfondita dei percorsi di integrazione (in
  `guida-integrazione-memory-tools.md`) ha corretto alcuni punti:
  (1) il "LLM Wrapper" di hindsight è una classe Python nel codice
  che scrivi tu, **non un proxy HTTP** — per Claude Code/OpenCode la
  memoria trasparente usa i plugin ufficiali; (2) l'MCP ufficiale di
  mem0 è **solo cloud** (`mcp.mem0.ai/mcp`) — il repo MCP self-hosted
  è archiviato; (3) llm_wiki **non** ha embedder locale di default
  (richiede endpoint `/v1/embeddings` separato).

- **Nota TencentDB Agent Memory (aggiunta luglio 2026)**: (1) progetto
  **giovane** (nato aprile 2026, v1.0.0 giugno 2026, 263 issue aperte) ma con
  **backing Tencent** e crescita 0→7.46k ⭐ in 3 mesi — longevità probabile,
  maturità da verificare; (2) **host lock-in strutturale** (solo OpenClaw/Hermes)
  — non è una limitazione "da risolvere con config", ma l'assenza di plugin/MCP
  per OpenCode/Claude Code; la *portable memory* in roadmap è l'unica uscita;
  (3) benchmark su **asse diverso** (token/pass-rate, non recall) e
  **self-reported** — vanno presi come indicazione di direzione, non come numero
  da mettere a confronto con LongMemEval; (4) lo star-count in 3 mesi è alto:
  possibile che includa Boost iniziale da comunità OpenClaw/Hermes.
