# Confronto memory/knowledge tool per agenti AI (11 tool)

Analisi per uso duplice: (1) knowledge base didattica (insegnamento di
informatica alle superiori) e (2) memoria smart per agenti AI nello
sviluppo di progetti complessi con molte iterazioni e sessioni diverse.

> **Leggere prima la sez. 0.** I due use case **non sono simmetrici**.
> La distinzione che orienta le scelte non è "didattica vs coding" ma
> l'**archetipo di agente** a cui la memoria serve: **coding agent
> interattivo** (context window da tenere *scarica*, la memoria
> auto-iniettata rischia di essere dannosa) vs **agente
> autonomo/long-horizon** (OpenClaw, Hermes, "AI employees": la memoria
> esterna è la tecnologia abilitante). Vedi sez. 0, 5, 6.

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

## 0. La distinzione chiave: coding agent vs agente autonomo

I due use case (KB didattica + memoria per agenti) non sono *simmetrici*
rispetto alla context window. La distinzione che conta non è "didattica
vs coding" ma l'**archetipo di agente** a cui la memoria serve — e i due
archetipi hanno bisogni *opposti*. Tutte le raccomandazioni che seguono
vanno lette attraverso questa lente.

### 0.1 Archetipo A — Agente di coding interattivo (Claude Code, OpenCode, Cursor, Codex)

Orizzonte breve/medio, **umano nel ciclo**, e soprattutto: la codebase +
gli output dei tool (ricerche, diff, stacktrace) **già riempiono** la
context window. Per questo archetipo il nemico numero uno è il **context
rot**, ed è documentato alla fonte:

> "as the number of tokens in the context window increases, the model's
> ability to accurately recall information from that context decreases."
> — Anthropic, *Effective context engineering for AI agents* (set. 2025)

> "Most best practices are based on one constraint: Claude's context
> window fills up fast, and performance degrades as it fills. […] During
> long sessions, Claude's context window can fill with irrelevant
> conversation, file contents, and commands. This can reduce performance
> and sometimes distract Claude."
> — Anthropic, *Best practices for Claude Code*

Fondamento accademico: Liu et al. 2023, *Lost in the Middle*
(arXiv 2307.03172) — *"performance is often highest when relevant
information occurs at the beginning or end of the input context, and
significantly degrades when models must access relevant information in the
middle of long contexts, even for explicitly long-context models."*

**Conseguenza per la memoria.** Per questo archetipo la memoria ideale
*non* è un layer che **auto-inietta** ricordi nel prompt a ogni turno:
questo aggiunge token e rumore → peggiora il context rot. Il pattern che
Anthropic *endorsa* per Claude Code è ibrido:

> "Claude Code is an agent that employs this hybrid model: CLAUDE.md
> files are naively dropped into context up front, while primitives like
> glob and grep allow it to navigate its environment and retrieve files
> just-in-time, effectively bypassing the issues of stale indexing."
> "This self-managed context window keeps the agent focused on relevant
> subsets rather than drowning in exhaustive but potentially irrelevant
> information." — Anthropic, *Effective context engineering*

Cioè: (1) **contesto piccolo e curato** caricato up-front (CLAUDE.md /
AGENTS.md — *"Keep it concise… Bloated CLAUDE.md files cause Claude to
ignore your actual instructions!"*); (2) **retrieval on-demand** via tool
(l'agente va a pescare solo quando serve); (3) **note scritte
dall'agente** fuori contesto e *riportate selettivamente* — la cosiddetta
*"agentic memory"* / *"structured note-taking… provides persistent memory
with minimal overhead."*

> "good context engineering means finding the smallest possible set of
> high-signal tokens that maximize the likelihood of some desired
> outcome." — Anthropic, *Effective context engineering*

→ **Per un coding agent interattivo, una memoria che si auto-inietta a
ogni turno è potenzialmente dannosa** (più rumore, più context rot); una
memoria *on-demand e curata* — interrogata quando serve, popolata
deliberatamente da utente o agente — è invece coerente con il pattern
endorsement.

### 0.2 Archetipo B — Agente autonomo / long-horizon / conversazionale (OpenClaw, Hermes, chatbot, "AI employees")

Orizzonte **lungo** (ore o giorni), task aperti, umano spesso fuori dal
ciclo, non sta tutto in una context window: deve ricordare interazioni
passate, apprendere dai feedback, mantenere coerenza tra sessioni. Qui la
memoria esterna è **la tecnologia abilitante**, non un optional:

> "The core challenge of long-running agents is that they must work in
> discrete sessions, and each new session begins with no memory of what
> came before." — Anthropic, *Effective harnesses for long-running
> agents* (nov. 2025)

> "After context resets, the agent reads its own notes and continues
> multi-hour training sequences or dungeon explorations. This coherence
> across summarization steps enables long-horizon strategies that would
> be impossible when keeping all the information in the LLM's context
> window alone." — Anthropic, *Effective context engineering*

È esattamente il caso d'uso che **Hindsight** dichiara come *ideale*
(fonte primaria, README ufficiale del repo):

> "Hindsight is built to support conversational AI agents as well as
> agents that are intended to perform tasks autonomously. The ideal use
> case for Hindsight are agents that require a blend of these features
> such as AI employees that need to handle open-ended tasks, change
> behavior based on user feedback, and learn to perform complex tasks to
> automate work at a level that approximates a human work. Hindsight can
> be used with simple AI workflows like those built with n8n and other
> similar tools, but may be overkill for such applications."

Coerentemente, Hindsight integra esplicitamente gli host di questo
archetipo — **OpenClaw** e **Hermes Gateway** — nei propri blog ufficiali
(*Adding memory to OpenClaw with Hindsight*, *OpenClaw shared memory*,
*Hermes agent memory*, *Hermes native memory provider*). TencentDB Agent
Memory (sez. 3.10) conferma la stessa mappa: gira nativamente solo in
OpenClaw/Hermes.

### 0.3 Cosa cambia nelle raccomandazioni

| Archetipo / use case | Raccomandazione (luglio 2026) |
|---|---|
| **KB didattica** (archivio documentale) | non è "memoria di coding agent". Vincitori: **llm_wiki**, Cognee, claude-obsidian (sez. 4). |
| **Memoria per coding agent *interattivo*** (Archetipo A) | Default: nessun memory layer auto-iniettato; CLAUDE.md/AGENTS.md piccolo + retrieval on-demand (git, grep, codebase). Per persistere pattern/convenzioni: **gbrain *on-demand e curato*** (pattern "agentic memory"), **non** auto-capture. hindsight/mem0 **non** più raccomandazione primaria qui. |
| **Memoria per agente *autonomo/long-horizon/conversazionale*** (Archetipo B: OpenClaw, Hermes, chatbot, AI employee) | Qui **hindsight** (e mem0) tornano centrali. È la loro nicchia dichiarata e validata. |

### 0.4 Onestà metodologica

Anthropic **non** dice "la memoria è controproducente per i coding agent":
dice che **conta il meccanismo**. L'auto-iniezione indiscriminata a ogni
turno causa context rot; i pattern vincenti sono contesto piccolo+curato
up-front + retrieval on-demand + note dell'agente riportate selettivamente.
L'analisi applica quel principio alla scelta dei tool — non sostituisce
un dogma ("memoria sempre") con l'altro ("memoria mai").

Il caso **gbrain** è speciale proprio perché si presta a *entrambi* gli
archetipi: come KB/wiki curata (didattica) e come memoria *on-demand* di
pattern/convenzioni (coding), perché l'utente o l'agente la popola
*deliberatamente* e la interroga *quando serve* (`think`, `search`,
`volunteer_context` zero-LLM) — mai auto-iniettata a ogni turno. È il tool
del lotto che più si avvicina al pattern "agentic memory" endorsement di
Anthropic, pur restando interrogabile come knowledge base.

**Fonti della sez. 0** (tutte verificate HTTP 200, citazioni verbatim):
arXiv 2307.03172 · anthropic.com/engineering/effective-context-engineering-for-ai-agents ·
anthropic.com/engineering/claude-code-best-practices ·
anthropic.com/engineering/effective-harnesses-for-long-running-agents ·
README ufficiale di hindsight (github.com/vectorize-io/hindsight).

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

> **Posizionamento (verificato al README ufficiale).** Il caso d'uso
> *ideale* dichiarato di hindsight è **agenti conversazionali + agenti
> autonomi / "AI employees"**, non il coding agent interattivo (sez. 0.2).
> È uno strumento eccellente per il suo archetipo (B); usarlo come
> memoria *auto-iniettata a ogni turno* su un coding agent interattivo
> (Archetipo A) significa applicarlo fuori dalla sua nicchia e peggiorare
> il context rot. Le integrazioni OpenCode/Claude Code esistono, ma il
> loro pattern di default (auto-recall a ogni turno) è proprio quello da
> usare con cautela sull'Archetipo A.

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

## 5. Memoria per coding agent interattivo (Archetipo A)

> **Lettura obbligatoria: sez. 0.** Per un coding agent interattivo la
> memoria *auto-iniettata a ogni turno* è proprio il pattern che il
> context rot penalizza. La domanda non è "quale memory layer installo"
> ma "serve davvero un memory layer, o mi basta CLAUDE.md/AGENTS.md +
> retrieval on-demand?". Il **verdetto** qui sotto: per il coding
> interattivo, hindsight **non** è la raccomandazione primaria.

La tabella compara i tool che *potrebbero* entrare in questo ruolo, ma il
fit va giudicato sul **meccanismo** (on-demand vs auto-iniezione), non sul
benchmark di recall.

Bisogni reali dell'Archetipo A (dopo la rielaborazione):
- Persistenza *selettiva* di pattern/convenzioni/decisioni che hanno
  funzionato — non "ricordare tutto"
- Contesto che **resta scarico**: niente auto-iniezione a ogni turno
- L'agente (opencode, Claude Code) deve poter **leggere e scrivere**
  memoria *on-demand* quando serve, non dietro le quinte a ogni prompt
- Bassa latenza, zero configurazione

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

**Verdetto memoria per coding agent interattivo:**

> **Perché hindsight non è la scelta qui.** Il suo punto di forza —
> l'auto-capture (recall a ogni `UserPromptSubmit`, retain a ogni `Stop`)
> — è esattamente il pattern che il context rot penalizza sull'Archetipo
> A: più memoria auto-iniettata a ogni turno = più rumore nel contesto
> che la codebase già satura. hindsight resta uno strumento eccellente,
> ma per il suo archetipo (B); qui è fuori nicchia.

1. **Default: nessun memory layer auto-iniettato.** Per un coding agent
   interattivo il pattern endorsement (Anthropic, sez. 0.1) è
   **CLAUDE.md / AGENTS.md piccolo e curato + retrieval on-demand** (git,
   grep, la codebase stessa). Prima di aggiungere *qualsiasi* memoria,
   chiediti se il tuo CLAUDE.md + il repo non coprano già il caso.
   Spesso sì.
2. **gbrain (on-demand e curato) — l'unico memory layer che si addice
   all'Archetipo A.** Se vuoi davvero persistere pattern/convenzioni/
   decisioni che hanno funzionato in un progetto, gbrain implementa il
   pattern "agentic memory" endorsement: l'utente o l'agente lo popola
   **deliberatamente** (`put_page`, `capture`), e lo interroga **quando
   serve** (`think`, `search`) — `volunteer_context` è zero-LLM e push
   confidenza-gated, non un'iniezione massiva. Non reprocessa il
   transcript a ogni turno (costo flat, sez. 5 della guida
   integrazione). È l'unico già installato e testato nel tuo ambiente.
3. **hindsight / mem0 → spostati all'Archetipo B.** Il loro pattern di
   punta (auto-capture dell'intera sessione, recall a ogni turno) è la
   "auto-iniezione" da evitare sull'Archetipo A. **Eccezione onesta:**
   entrambi *possono* girare in modalità manuale (hindsight:
   `autoRecall:false`/`autoRetain:false` o MCP esplicito; mem0: MCP cloud
   a chiamata esplicita). In quella modalità diventano uno store
   on-demand *accettabile* — ma allora gbrain lo fa già meglio per il
   tuo profilo (locale, synthesis, KB). La vera forza di hindsight
   (memoria biomimetica, mental models, apprendimento dai feedback) si
   esprime sull'Archetipo B, che è il suo caso d'uso dichiarato.
4. **mem0 (MCP cloud, chiamata esplicita)** — nota di equità: il suo
   modello "l'agente chiama `add`/`search` quando lo ritiene utile"
   (niente auto-capture) è *più* allineato al pattern on-demand di
   hindsight-auto-capture. Resta però **cloud** (privacy per il tuo
   profilo) e l'agente deve "ricordarsi di ricordare". Se ti sta bene il
   cloud, è un'alternativa on-demand ragionevole; in locale gbrain vince.

**Caso particolare — Graphiti**: se i tuoi progetti hanno decisioni di
design che cambiano nel tempo (architecture A → architecture B), il
bi-temporal tracking di Graphiti è insuperabile. Qui la "memoria" è
*interrogata on-demand* (non auto-iniettata), quindi è coerente con
l'Archetipo A — a costo di un Neo4j/FalkorDB da gestire.

**Caso particolare — TencentDB Agent Memory**: architetturalmente il più
innovativo del lotto (Mermaid offload del contesto + piramide L0→L3), con i
risultati di *token reduction* più forti per task lunghi (−33% token su
SWE-bench, −61% su WideSearch; +58% accuratezza PersonaMem). La sua anima
"symbolic memory / context offload" è anzi **direttamente rilevante per il
context rot** (comprime il contesto del task invece di gonfiarlo) — ma è
**inutilizzabile nel tuo stack** senza OpenClaw/Hermes come host: niente
plugin/MCP per OpenCode/Claude Code. È un tool dell'Archetipo B (e la sua
compressione di contesto lo rende interessante proprio lì). Da tenere
d'occhio (la *portable memory* in roadmap rimuoverebbe il lock-in); da non
adottare ora. Dettagli operativi in `guida-integrazione-memory-tools.md`
sez. 6.

---

## 6. Raccomandazione finale

La raccomandazione segue i **due archetipi** della sez. 0. Sintesi:

| Archetipo | Raccomandazione | Tool |
|---|---|---|
| **KB didattica** | Archivio documentale curato | **llm_wiki** (+ Cognee, claude-obsidian) |
| **A — Coding interattivo** | Niente memoria auto-iniettata; CLAUDE.md + retrieval on-demand; se serve, memoria **on-demand/curata** | **gbrain** |
| **B — Autonomo/long-horizon** (OpenClaw, Hermes, chatbot) | Memoria esterna *è* la tecnologia abilitante | **hindsight** (mem0 cloud come alt.) |

### 6.1 Knowledge base didattica → llm_wiki + Obsidian

Nessun tool batte llm_wiki per UI desktop + graph viz + import
multi-formato + community detection. Cognee è alternative valido se
preferisci Python/Postgres a una desktop app. claude-obsidian se già
usi Obsidian. Una KB didattica è un archivio documentale, non "memoria
di coding agent": questa raccomandazione è indipendente dagli archetipi.

### 6.2 Coding agent interattivo (Archetipo A) → gbrain on-demand, non hindsight

**Default: non aggiungere un memory layer.** Per il coding interattivo il
pattern endorsement è **CLAUDE.md / AGENTS.md piccolo e curato +
retrieval on-demand** (sez. 0.1). La codebase, git e grep coprono già la
maggior parte dei "ricordi" di cui l'agente ha bisogno; gonfiare il
contesto con memoria auto-iniettata peggiora il context rot.

**Se vuoi persistere pattern/convenzioni che hanno funzionato → gbrain,
usato on-demand e curato:**
- L'utente o l'agente scrive *deliberatamente* (`put_page`, `capture`)
  le convenzioni del progetto; si interroga *quando serve* (`think`,
  `search`). `volunteer_context` è zero-LLM e confidenza-gated, non
  un'iniezione massiva.
- Non reprocessa il transcript a ogni turno → costo flat (sez. 5 della
  guida integrazione), nessun aggravio del context rot.
- Già installato e testato nel tuo ambiente. Backend Postgres/dream
  cycle: `gbrain/guida-gbrain-postgres-e-dreamcycle.md`.

> **Perché non hindsight qui.** Il suo punto di forza — l'auto-capture
> via plugin (recall a ogni turno) — è proprio il pattern da evitare
> sull'Archetipo A. hindsight *può* girare in modalità manuale (MCP
> esplicito, `autoRecall:false`), ma in quel caso è solo uno store
> on-demand che gbrain copre già meglio (locale, synthesis, KB). La sua
> forza vera si esprime sull'Archetipo B (6.3).

### 6.3 Agente autonomo / long-horizon / conversazionale (Archetipo B) → hindsight

Se fai girare agenti **autonomi a lungo orizzonte** (OpenClaw, Hermes
Gateway, chatbot personalizzati, "AI employees" che lavorano ore/giorni
su task aperti e devono ricordare interazioni passate e imparare dai
feedback), **qui hindsight torna a essere la raccomandazione principale**.
È il suo caso d'uso dichiarato (sez. 0.2), con architettura biomimetica,
mental models, retrieval a 4 strategie, provider `opencode-go`/`zai`
nativi, 100% locale.

**Setup hindsight (pip, più leggero su Windows):**
```bash
pip install hindsight-api
export HINDSIGHT_API_LLM_PROVIDER=opencode-go    # o zai, nativi
export HINDSIGHT_API_LLM_API_KEY=sk-y...          # tua Zen key
hindsight-api         # API su http://localhost:8888, UI su :9999
```

> ⚠️ **Per l'LLM di estrazione usa DeepSeek diretto, non l'endpoint Go**
> (throttle sui burst) — vedi sez. 4 della guida integrazione.

**Integrazione nell'host autonomo:** OpenClaw / Hermes hanno integrazioni
ufficiali (blog hindsight: *Adding memory to OpenClaw with Hindsight*,
*Hermes agent memory*, *Hermes native memory provider*). Per Claude
Code/OpenCode in *modalità manuale on-demand* (Archetipo A, opzionale):
MCP esplicito `claude mcp add --transport http hindsight
http://localhost:8888/mcp/` — ma vedi 6.2 prima di farlo.

### 6.4 Se vuoi un solo tool → gbrain (spans didattica + coding on-demand)

gbrain è l'unico che serve **più di un archetipo** senza forzature: KB
wiki curata (didattica) + memoria on-demand di pattern (coding
interattivo), perché è popolato e interrogato *deliberatamente*. Synthesis
(`think`) + gap analysis + dream cycle unici. Compromesso: nessuna UI
grafica, single-writer PGLite (risolvibile con backend Postgres).

### 6.5 Alternative valide

- **mem0 (MCP cloud)**: per l'Archetipo B in logica cloud, o per
  *fatti espliciti* on-demand. Modello "l'agente chiama `add`/`search`
  quando serve" (niente auto-capture) → on-demand, accettabile anche
  sull'Archetipo A **se** ti sta bene il cloud. Setup: `claude mcp add
  --transport http mem0-mcp https://mcp.mem0.ai/mcp`.
- **Graphiti**: decisioni di design temporali che cambiano (bi-temporal
  tracking unico); interrogazione on-demand → coerente con Archetipo A
  a costo di un graph DB.
- **Cognee**: KB didattica in stile Python/Postgres.

### 6.6 Cosa NON consiglio

- **OB1**: FSL-1.1 (non vera open source), nessuna release, dipendenza
  da Supabase, nessuna synthesis layer.
- **claude-obsidian**: dipende da Claude Code, nessun LLM proprio.
- **supermemory**: self-hosted castrato (no MCP, no connettori), cloud
  non è sul tuo dispositivo. I modelli proprietari migliori richiedono
  il cloud.
- **Letta**: eccellente come piattaforma agent stateful. Ora, alla luce
  della sez. 0, è un candidato naturale per l'**Archetipo B**
  (agenti autonomi self-improving), ma overkill per la KB didattica e
  non ottimale come "memoria leggera" per il coding interattivo.
- **TencentDB Agent Memory**: architettura la più interessante del lotto
  (memoria simbolica Mermaid + layering L0→L3, token-reduction record su task
  lunghi), ma **host lock-in** — gira solo in OpenClaw/Hermes, niente plugin/MCP
  per OpenCode/Claude Code; embedding remoto di default. Da **osservare** (la
  *portable memory* in roadmap rimuoverebbe il lock-in), **non da adottare ora**.
  Se in futuro migrassi qualche agente su OpenClaw/Hermes, diventerebbe
  candidato per *memoria live del task + persona* affiancando gbrain e graphify.

---

## 7. Prossimi passi concreti

### 7.1 Per il coding interattivo (Archetipo A) — curare CLAUDE.md + gbrain on-demand (raccomandato)

1. **Prima di tutto**: tieni **CLAUDE.md / AGENTS.md piccolo e curato**
   (Anthropic: *"Bloated CLAUDE.md files cause Claude to ignore your
   actual instructions!"*). È il "memoria" endorsement per l'Archetipo A.
2. **Per persistere pattern/convenzioni del progetto**: usa **gbrain**
   on-demand — l'agente o tu scrivete `put_page`/`capture` deliberatamente,
   interrogate `think`/`search` quando serve. Già attivo. Popolarlo con
   contenuti reali (convenzioni del progetto, note di sviluppo) **prima**
   di schedulare il dream cycle. Per multi-client/dream notturno:
   `gbrain/guida-gbrain-postgres-e-dreamcycle.md`.

### 7.2 Per agenti autonomi (Archetipo B: OpenClaw, Hermes, chatbot) — hindsight

Solo se fai girare agenti a lungo orizzonte che devono ricordare e
imparare. **pip** (più leggero su Windows):
```bash
pip install hindsight-api
export HINDSIGHT_API_LLM_PROVIDER=opencode-go    # o zai, nativi
export HINDSIGHT_API_LLM_API_KEY=sk-y...          # tua Zen key
hindsight-api         # API su http://localhost:8888, UI su :9999
```
> ⚠️ Per l'LLM di estrazione usa **DeepSeek diretto**, non l'endpoint Go
> (throttle sui burst) — sez. 4 della guida integrazione.

Oppure in **Docker**:
```bash
docker run -d --name hindsight --restart unless-stopped \
  -p 8888:8888 -p 9999:9999 \
  -e HINDSIGHT_API_LLM_PROVIDER=opencode-go \
  -e HINDSIGHT_API_LLM_API_KEY=sk-y... \
  -v hindsight-data:/home/hindsight/.pg0 \
  ghcr.io/vectorize-io/hindsight:latest
```
Integrazione nell'host autonomo: OpenClaw/Hermes via integrazioni
ufficiali (blog hindsight). *Non* usare il plugin auto-capture su un
coding agent interattivo a meno che tu non sappia perché (sez. 6.2).
Dettagli in `guida-integrazione-memory-tools.md`.

### 7.3 Provare mem0 (MCP cloud, on-demand)

Per fatti espliciti on-demand (Archetipo A se ti sta bene il cloud) o
memoria Archetipo B in cloud:
```bash
mem0 init --agent              # API key su app.mem0.ai
claude mcp add --transport http mem0-mcp https://mcp.mem0.ai/mcp
```

Via **CLI** (terminale) + skill per OpenCode/Claude Code:
```bash
npm install -g @mem0/cli
mem0 add "Test: sto valutando mem0 come memoria on-demand"
mem0 search "cosa sto valutando?"
npx skills add https://github.com/mem0ai/mem0 --skill mem0 -g --copy
npx skills add https://github.com/mem0ai/mem0 --skill mem0-cli -g --copy
```

### 7.4 Provare llm_wiki per la knowledge base didattica

Scaricare da https://github.com/nashsu/llm_wiki/releases (Windows .msi),
configurare provider Custom con endpoint Opencode Go (`https://opencode.ai/zen/go/v1`).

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

### Fonti della sez. 0 (coding agent vs agente autonomo)

Tutte verificate HTTP 200, citazioni verbatim:

- **Liu et al. 2023, *Lost in the Middle*** — arxiv.org/abs/2307.03172
  (degradazione posizionale nei contesti lunghi)
- **Anthropic, *Effective context engineering for AI agents*** (set. 2025) —
  anthropic.com/engineering/effective-context-engineering-for-ai-agents
  (definisce "context rot"; modello ibrido di Claude Code; "agentic memory")
- **Anthropic, *Best practices for Claude Code*** —
  anthropic.com/engineering/claude-code-best-practices
  ("context window fills up fast, performance degrades"; CLAUDE.md conciso)
- **Anthropic, *Effective harnesses for long-running agents*** (nov. 2025) —
  anthropic.com/engineering/effective-harnesses-for-long-running-agents
  (archetipo long-horizon: "each new session begins with no memory")
- **Anthropic, *Harness design for long-running application development***
  (mar. 2026) — anthropic.com/engineering/harness-design-long-running-apps
  ("context anxiety", run di ore)
- **README ufficiale di hindsight** — github.com/vectorize-io/hindsight
  (caso d'uso ideale dichiarato: conversazionale + autonomo / AI employees)
- **Blog hindsight** (sitemap ufficiale) — integrazioni OpenClaw e Hermes
  confermate come target dell'Archetipo B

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

- **Distinzione coding agent vs agente autonomo (sez. 0).** Per un
  coding agent *interattivo* la memoria *auto-iniettata a ogni turno*
  peggiora il **context rot** (context window già saturata dalla
  codebase), e il pattern endorsement è CLAUDE.md/AGENTS.md piccolo +
  retrieval on-demand + note agente riportate *selettivamente* (fonti
  primarie: Anthropic engineering blog + arXiv 2307.03172, verificate
  HTTP 200 con citazioni verbatim — sez. 8). hindsight/mem0 appartengono
  al loro caso d'uso dichiarato (agenti conversazionali + autonomi /
  "AI employees", Archetipo B), dove la memoria esterna è la tecnologia
  abilitante; **gbrain** è la memoria on-demand/curata coerente con
  l'Archetipo A. **Onestà metodologica:** Anthropic *non* afferma che la
  memoria sia controproducente in assoluto — afferma che conta il
  *meccanismo* (auto-iniezione massiva vs on-demand curato).
  **Gap dichiarato:** i nomi di prodotto OpenClaw e Hermes non sono stati
  verificati con ricerca web indipendente; la loro collocazione come host
  dell'Archetipo B è tratta dalla documentazione *primaria di hindsight*
  (blog/sitemap ufficiali) e dalla sez. 3.10 (TencentDB), non da fonti
  terze.
