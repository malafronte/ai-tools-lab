# gbrain — Guida d'uso: ingestion, interrogazione, Obsidian, use case

Guida personale per **usare** [gbrain](https://github.com/garrytan/gbrain): come farci entrare i dati (ingestion), come interrogarlo (CLI, MCP, grafo), come generare una **visualizzazione Obsidian in stile LLM-wiki**, e gli **use case** da developer e da docente.

> **Backend attivo: Postgres su Docker** (container `gbrain-pg`, porta 5433, multi-writer). Installazione/setup/dream cycle in **[`guida-gbrain-postgres-e-dreamcycle.md`](guida-gbrain-postgres-e-dreamcycle.md)**. Ricette pronte in **[`g-brain-recipes/`](g-brain-recipes/)**.
>
> **Convenzione percorsi:** variabili semantiche (`$env:USERPROFILE` in PowerShell, `~`/`$HOME` in Git Bash), mai path hardcodati.
> **Versione gbrain:** v0.42.56.0 · **Schema pack attivo:** `gbrain-base-v2` (17 tipi, 14 link-verb).

---

## Indice
1. [Cos'è gbrain](#1-cose)
2. [Architettura e flussi (embedding vs LLM)](#2-architettura)
3. [Configurazione (modelli, due store, DeepSeek)](#3-config)
4. [Ingestion dei dati](#4-ingestion) ← sezione ampia
   - [4.1 Dal flusso di programmazione (Claude Code / opencode MCP)](#41-mcp)
   - [4.2 Documenti, didattica, materiale scolastico (file/cartelle/repo)](#42-didattica)
   - [4.3 Import Standard (CLI) vs Sincronizzazione Continua (Cron / Minions)](#43-import-vs-sync)
   - [4.4 Minions: sincronizzazione oraria automatica (ricetta testata)](#44-minions)
5. [Interrogare gbrain](#5-query)
   - [5.1 Via Claude Code / opencode (MCP, durante lo sviluppo)](#51-query-mcp)
   - [5.2 Via CLI (terminale standalone)](#52-query-cli)
   - [5.3 Query su grafo (relazioni tipizzate)](#53-query-graph)
6. [Visualizzazione per Obsidian (LLM-wiki)](#6-obsidian)
   - [6.1 Export → vault (testato)](#61-export)
   - [6.2 Schema Pack](#62-schema-pack)
   - [6.3 Report generativi](#63-report)
   - [6.4 Graph view in Obsidian](#64-graph-view)
   - [6.5 LLM Wiki Index](#65-wiki-index)
7. [Use case — Developer](#7-developer)
8. [Use case — Docente](#8-docente)
9. [Comandi di riferimento (CRUD, manutenzione, code indexing)](#9-riferimento)
10. [Risoluzione problemi](#10-problemi)

---

<a name="1-cose"></a>
## 1. Cos'è gbrain

gbrain NON è un semplice sistema di ricerca. combina tre cose che di solito sono separate:

- **Synthesis layer (`gbrain think`):** non restituisce "10 pagine che menzionano la query", ma una **risposta sintetizzata e citata**, con esplicita **gap analysis** (cosa il brain *non* sa, cosa è stale, cosa contraddice altro).
- **Knowledge graph auto-wiring:** ogni pagina scritta estrae riferimenti a entità e crea archi tipizzati (`works_at`, `invested_in`, `founded`, `mentions`, `derived_from`…) **senza chiamate LLM**. Query multi-hop che la sola vector search non sa fare.
- **Hybrid search (`search`/`query`/`think`):** vector (HNSW/pgvector) + BM25 keyword + reciprocal-rank fusion + reranker. `search` = keyword-only (veloce, no LLM); `query` = hybrid (usa embedding); `think` = hybrid + synthesis (usa LLM).

Più: **capture** universale (testo/file/stdin), **schema pack** (la "forma" del brain è personalizzabile), **dream cycle** (cron notturno di enrichment), **Minions** (coda job interna, solo Postgres), **code indexing** (indicia simboli di codice).

---

<a name="2-architettura"></a>
## 2. Architettura e flussi (embedding vs LLM)

gbrain usa **due modelli AI distinti** in momenti diversi:

- **Embeddinggemma (Ollama, 768d, locale, gratis):** converte testo in vettori per la similarità semantica.
- **DeepSeek V4 Flash (opencode go, ~$0.14/M input):** LLM chat che compone risposte sintetizzate con citazioni + gap analysis.

```
INGESTION (capture / import / put):  testo → chunking (~300 parole) → embeddinggemma → vettore 768d → DB  [una volta]
QUERY (search/query/think):          domanda → embeddinggemma → vettore → confronto cosine + BM25 (RRF) → chunk simili
SYNTHESIS (solo think):              chunk recuperati → DeepSeek V4 Flash → risposta + citazioni + gaps
```

| Comando | Embed chunk | Embed query | LLM synthesis |
|---|---|---|---|
| `capture` / `import` / `put` | sì | — | no |
| `search "keyword"` | — | no (solo BM25) | no |
| `query "domanda"` | — | sì | no (solo retrieval) |
| `think "domanda"` | — | sì | sì (DeepSeek) |
| `embed --all` / `--stale` | sì (rigenera) | — | no |

Tempi misurati: embed a caldo ~0.24s/chunk, `capture` ~2s, `query` ~2s, `think` ~3-10s (il collo di bottiglia è il synthesis LLM, non l'embedding). Ollama deve essere attivo (autostarta al login); se è giù, l'embedding fallisce con "connection refused su 127.0.0.1:11434".

**Modello a due store di config (importante):**
- **File plane** (`~/.gbrain/config.json`): `chat_model`, `provider_base_urls`, `embedding_model`, `schema_pack`…
- **DB plane** (`engine.getConfig()`, via `gbrain config set`): `models.default`, `models.tier.*`…

Non mischiarli (§3). Embedding alternative online (ZeroEntropy $0.025/M, OpenAI, Voyage) sono supportate ma per un brain personale resta embeddinggemma locale (gratis + privacy).

---

<a name="3-config"></a>
## 3. Configurazione

### 3.1 File plane — `~/.gbrain/config.json`
```json
{
  "engine": "postgres",
  "database_url": "postgresql://gbrain:***@localhost:5433/gbrain",
  "embedding_model": "ollama:embeddinggemma",
  "embedding_dimensions": 768,
  "schema_pack": "gbrain-base-v2",
  "chat_model": "deepseek:deepseek-v4-flash",
  "provider_base_urls": { "deepseek": "https://opencode.ai/zen/go/v1" }
}
```

### 3.2 DB plane — `gbrain config set`
```bash
gbrain config set models.default       deepseek:deepseek-v4-flash   # ⚠️ think/dream usano questo, NON chat_model
gbrain config set models.tier.deep     deepseek:deepseek-v4-flash
gbrain config get models.default                                    # verifica
```
> Regola: `chat_model`/`provider_base_urls`/`embedding_*` → **file**; `models.*` → **DB**. `migrate` NON copia `models.default` → reimpostalo a mano.

### 3.3 API key DeepSeek (opencode go)
`DEEPSEEK_API_KEY` è una **Zen key** (da [opencode.ai/auth](https://opencode.ai/auth), NON da platform.deepseek.com). Su Windows:
```powershell
[Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY", $env:OPENCODE_GO_API_KEY, "User")  # persistente (User)
```
L'override `provider_base_urls.deepseek` è **necessario** perché il recipe nativo punta a `api.deepseek.com`, mentre tu usi il proxy opencode go (`opencode.ai/zen/go/v1`). `DEEPSEEK_BASE_URL` NON è riconosciuta da gbrain → l'override va nel config.json.

Dettagli (chain resolver, tier, `patterns` Anthropic-only) in [`guida-gbrain-postgres-e-dreamcycle.md` §4](guida-gbrain-postgres-e-dreamcycle.md).

---

<a name="4-ingestion"></a>
## 4. Ingestion dei dati

Tre porte d'ingresso, a seconda di **dove** nasce il contenuto:

| Sorgente | Strumento | Quando |
|---|---|---|
| **Programmazione** (Claude Code/opencode scrivono durante il lavoro) | **MCP** (`put_page`, `capture`, `extract_facts`) | decisioni, contesto, fatti che l'agente impara |
| **Documenti / didattica** (file `.md`, cartelle, repo) | **`import`** (no git) o **`sync`** (git) | dispense, lezioni, appunti, ADR, doc di progetto |
| **Sincronizzazione automatica** (la cartella si aggiorna da sola) | **Minions** (`jobs submit`) o **`sync --watch`** | materiale didattico che modifichi spesso |

<a name="41-mcp"></a>
### 4.1 Dal flusso di programmazione (Claude Code / opencode MCP)

Con gbrain registrato come server MCP (`gbrain serve`, vedi [guida postgres §5](guida-gbrain-postgres-e-dreamcycle.md)), l'agente **scrive e legge il brain direttamente durante il lavoro**, senza che tu lanci comandi. Gli strumenti MCP principali:

| Strumento MCP | Cosa fa |
|---|---|
| `put_page` (slug, content) | Scrive/aggiorna una pagina markdown (frontmatter + `[[wikilinks]]` → auto-link + timeline). È il **write path** principale. |
| `capture` (content/file/stdin) | Inserimento rapido di una pagina (di default in `inbox/`). |
| `extract_facts` (turn_text) | Estrae fatti/commitment/preferenze da un turno di conversazione nell'hot-memory (`facts`). |
| `query` / `search` / `think` | Retrieval (hybrid/keyword/synthesis). |
| `code_def`/`code_refs`/`code_callers`/`code_callees` | Code indexing: definizioni, riferimenti, grafo delle chiamate. |
| `traverse_graph` | Traversata del grafo (link tipizzati). |

**Protocollo "brain-first" (da incollare in `CLAUDE.md` / `AGENTS.md`):**
> 1. **Prima di agire**, interroga il brain (`query`/`think`/`code_callers`) per recuperare contesto e decisioni pregresse.
> 2. **Dopo aver imparato qualcosa di durevole** (una decisione architetturale, un edge case, un fix), scrivila nel brain con `put_page` o `capture`.
> 3. Usa `extract_facts` per i fatti riguardanti entità/personhe/commitment emersi nella conversazione.

Esempio concreto — Claude Code durante lo sviluppo scrive nel brain:
```
put_page(slug="decisions/audit-postgres",
  content="---\ntype: note\ntags: [architettura, audit]\n---\n# Audit su Postgres\nDeciso Postgres
  (non SQLite) per il modulo audit: serve concurrency + PITR. Edge case: lock contention su batch >10k. Rif PR #234.")
```
Sessioni successive, l'agente recupera contesto con `think("perché Postgres per l'audit?")`.

> Da **terminale** gli stessi input si fanno con `gbrain put <slug> < file.md`, `gbrain capture "..."`, `gbrain capture --file ...`.

<a name="42-didattica"></a>
### 4.2 Documenti, didattica, materiale scolastico (file / cartelle / repo)

Una **source** = una cartella di `.md` registrata nel brain (stesso DB Postgres). Le pagine coesistono con la memoria di coding e sono cercabili da `search`/`think`/`query` e via MCP.

**Setup (una tantum):**
```bash
# Crea la cartella (variabili semantiche!)
mkdir -p ~/gbrain-md/didattica

# Registra la source
gbrain sources add didattica --path "$HOME/gbrain-md/didattica"
gbrain sources list                       # didattica  isolated  ~/gbrain-md/didattica
```

**Frontmatter consigliato per le lezioni:**
```markdown
---
title: Processi e Thread
type: concept
tags: [sistemi-operativi, concorsi-base]
---
# Processi e Thread
...contenuto della lezione. Riferimenti ad altre lezioni con [[wiki/scheduler]] ...
```
`type: concept` (lezioni), `atom` (fatti atomici), `source` (riferimenti/bibliografia), `analysis` (confronti/quadri sinottici). I `[[wikilinks]]` diventano archi del grafo.

**Multi-source e federation.** Un brain può contenere più source (es. `default` = memoria coding, `didattica` = lezioni, `gstack` = piani di progetto):
```bash
gbrain sources add gstack --path ~/.gstack --federated     # entra nel search globale
gbrain sources add didattica --path ~/gbrain-md/didattica --no-federated   # solo su --source esplicito
gbrain sources federate didattica                          # cambia idea: entra nel search globale
gbrain search "thread" --source didattica,default          # cerca su source specifiche
```
**Priorità di risoluzione** (quando un comando deve scegliere la source): flag `--source` > var `GBRAIN_SOURCE` > `.gbrain-source` dotfile nella CWD > source con `local_path` che contiene la CWD > default di brain > `default`. Quindi dentro `~/gbrain-md/didattica/` i comandi scrivono/leggono la source `didattica` automaticamente.

<a name="43-import-vs-sync"></a>
### 4.3 Import Standard (CLI) vs Sincronizzazione Continua (Cron / Minions)

Due modi per caricare i `.md` di una source nel DB:

| | **`gbrain import <dir>`** (Standard, no git) | **`gbrain sync [--source <id>]`** (Continua, richiede git) |
|---|---|---|
| Prerequisito | nessuno (legge i `.md`) | la cartella è un **repo git** |
| Cosa fa | bulk-load di tutti i `.md`; idempotente via `content_hash` (salta gli unchanged) | incrementale via `git diff` (importa solo i cambiati) |
| Rimozione orfani | ❌ non rimuove pagine di `.md` cancellati | ✅ allinea il brain al repo |
| Quando | didattica senza git, caricamento una tantum | repo di doc/lezioni versionate, sync automatico |
| Esempio | `gbrain import ~/gbrain-md/didattica` | `gbrain sync --source didattica && gbrain embed --stale` |

> **Catena canonica per il sync:** `gbrain sync --source <id> && gbrain embed --stale`. Senza `embed --stale`, i nuovi chunk esistono nel DB ma sono **invisibili** alla vector search.

**Sincronizzazione continua** — tre approcci (dal peggio al meglio per un laptop):
1. **`sync --watch`** (foreground, polling ogni 60s, `--interval N`): esce dopo 5 fallimenti consecutivi → va messo sotto un process manager.
2. **Cron / Task Scheduler** → ogni N minuti lancia `gbrain sync && gbrain embed --stale`. Robusto su laptop che dormono.
3. **Minions** (coda job interna di gbrain, solo Postgres): un worker persistente esegue i job asincroni con retry/backoff/DLQ. ← raccomandato per "sync oraria a livello di database".

<a name="44-minions"></a>
### 4.4 Minions: sincronizzazione oraria automatica (ricetta testata)

gbrain include una **coda job interna chiamata Minions** (`gbrain jobs ...`, **solo Postgres**): un worker esegue job asincroni con retry, exponential backoff e dead-letter queue, il tutto visibile da `gbrain jobs list`.

**Comando testato sul tuo ambiente** (didattica senza git → job `import`):
```bash
# TESTATO: importa la cartella didattica come job Minion, eseguito inline (--follow)
gbrain jobs submit import --params '{"dir":"C:/Users/genna/gbrain-md/didattica"}' --follow
# → Job #2 submitted (import). Executing inline...
#   Found 3 markdown files
#   2 pages imported, 1 pages skipped (1 unchanged), 2 chunks created
#   Job #2 completed in 8.3s   Result: {"imported":true}
```
> Nota: il job `import` vuole il parametro **`dir`** (la cartella), non `source`. L'import **auto-routes** alla source `didattica` (unica non-default). È idempotente: rilanciato, salta gli unchanged.

**Job names incorporati:** `sync`, `import`, `embed`, `lint`, `extract`, `backlinks`, `autopilot-cycle`, `shell` (quest'ultimo richiede `GBRAIN_ALLOW_SHELL_JOBS=1`).

**Due modi per renderlo orario:**

**(A) Worker Minions persistente + Task Scheduler orario** (raccomandato, "sync a livello di DB"):
```powershell
# 1) Avvia il worker supervisore (auto-restart su crash, PID file, backoff). Una tantum.
gbrain jobs supervisor start --detach --json
#   → {"event":"started","supervisor_pid":...,"worker_pid":...,"pid_file":"~/.gbrain/supervisor.pid"}

# 2) Task Scheduler: ogni ora sottopone un job (il worker lo claiming ed esegue async)
#    (vedi ricetta pronta g-brain-recipes/minions-hourly-didattica-sync/)
gbrain jobs submit import --params "{\"dir\":\"$env:USERPROFILE/gbrain-md/didattica\"}"

# Stato e stop:
gbrain jobs supervisor status --json
gbrain jobs list                 # cronologia job (waiting/active/completed/failed)
gbrain jobs supervisor stop
```

**(B) Inline (`--follow`) da Task Scheduler** (più semplice, niente daemon da mantenere):
```powershell
# Ogni ora: Task Scheduler lancia un worker breve che esegue il job inline
gbrain jobs submit import --params "{\"dir\":\"$env:USERPROFILE/gbrain-md/didattica\"}" --follow
```

> **Perché Minions e non un cron che lancia `gbrain import` direttamente?** Retry/backoff/DLQ su fallimenti temporanei (DB blip), visibilità unificata (`gbrain jobs list`/`stats`), e composabilità con gli altri job del brain (embed, autopilot). Per un laptop che dorme, l'approccio (B) inline è il più robusto (nessun daemon da tenere in vita). Ricetta completa e script PowerShell pronti in [`g-brain-recipes/minions-hourly-didattica-sync/`](g-brain-recipes/).

**Worker/supervisor — riferimenti:**
```bash
gbrain jobs work --concurrency 4             # worker nudo (Postgres only)
gbrain jobs supervisor --concurrency 4 --nice 10   # supervisore + priorità CPU abbassata
gbrain jobs supervisor start --detach --json       # detached, ritorna PID
gbrain jobs supervisor status --json               # liveness senza leggere i log
gbrain jobs supervisor stop                        # graceful (SIGTERM + drain + SIGKILL)
gbrain jobs stats                                  # dashboard salute coda
gbrain jobs get <id> ; gbrain jobs retry <id> ; gbrain jobs cancel <id> ; gbrain jobs prune
```
Exit code del supervisore: `0` clean shutdown, `1` max-crash, `2` un altro supervisore ha il lock, `3` PID file non scrivibile. Audit in `~/.gbrain/audit/`.

#### Cartelle git-versionate: `gbrain sync --source` (corso sotto git)

Se la cartella didattica è un **repo git** (con commit), il sync **git-aware incrementale** (solo i file cambiati via `git diff`) è più efficiente di `import`. Su **Windows** il path testato e funzionante è la **CLI lanciata da Task Scheduler** (il "cron daemon" di Windows):
```bash
# Prerequisito: la source è git con almeno un commit
cd "$HOME/gbrain-md/corso-so" && git init && git add -A && git commit -m "iniziale"
gbrain sources add corso-so --path "$HOME/gbrain-md/corso-so"

# Sync git-aware + embed (catena canonica) — TESTATO su Windows
gbrain sync --source corso-so --repo "$HOME/gbrain-md/corso-so" && gbrain embed --stale
```
> ⚠️ **Caveat Windows (testato):** il **job Minion built-in `sync`** su Windows targetta il repo **di default** del brain e ignora il repo per-source → "No repo path specified". Il **job Minion `shell`** su Windows fallisce (`uv_spawn '/bin/sh'`: bun è un processo Windows e non vede l'`sh` di MSYS; funziona solo su Linux/macOS). Quindi su Windows usa la **CLI** (sopra) schedulata, oppure il **job `import`** (idempotente, git-agnostic, funziona ovunque). Ricetta pronta (Task Scheduler orario + fallback automatico a `import`): [`g-brain-recipes/minions-sync-git-course/`](g-brain-recipes/).

---

<a name="5-query"></a>
## 5. Interrogare gbrain

Tre modalità, a seconda dello strumento in cui ti trovi.

<a name="51-query-mcp"></a>
### 5.1 Via Claude Code / opencode (MCP, durante lo sviluppo)

L'agente interroga il brain **automaticamente** come parte del suo ragionamento. Gli strumenti MCP di retrieval:
- `search(query)` — keyword (BM25), veloce, no LLM.
- `query(question)` — hybrid (vector + BM25 + RRF).
- `think(question)` — hybrid + **synthesis con citazioni + gap analysis** (DeepSeek). Accetta `--save`/`anchor` per persistere.
- `code_callers`/`code_callees`/`code_def`/`code_refs` — grafo del codice.
- `traverse_graph(slug, depth, link_type, direction)` — grafo tipizzato.

In pratica **non scrivi tu la query**: l'agente la formula in base alla tua domanda. Tu semplicemente chiedi ("come funziona il modulo auth?", "chi lavora ad Acme?") e l'agente chiama `think`/`query`/`traverse_graph` dietro le quinte. Puoi anche forzarlo: *"prima cerca nel brain, poi rispondi"*.

<a name="52-query-cli"></a>
### 5.2 Via CLI (terminale standalone)

```bash
gbrain search "keyword"                    # keyword-only (BM25, veloce, no LLM)
gbrain query "domanda semantica"           # hybrid (vector + BM25 + RRF)
gbrain query "..." --no-expand             # hybrid senza LLM expansion
gbrain query "..." --lang typescript       # filtra per linguaggio (code)
gbrain think "domanda complessa"           # hybrid + synthesis + gap analysis (DeepSeek)
gbrain think "..." --save                  # persiste una pagina di sintesi
gbrain think "..." --model deepseek:deepseek-v4-flash   # override (non necessario se models.default OK)
```

Esempi didattici:
```bash
gbrain search "thread"                                  # trova le lezioni che parlano di thread
gbrain think "spiega la differenza tra processo e thread per una classe di prima media"
gbrain think "quali esercizi ho assegnato sullo scheduling? cosa manca nel programma?"
```
Esempi developer:
```bash
gbrain think "come è strutturato il modulo auth e quali pattern di caching usiamo?"
gbrain think "quali edge case noti abbiamo nel modulo payments?"
```
La synthesis **cita le pagine sorgente** e ti dice **cosa manca** (gap analysis).

<a name="53-query-graph"></a>
### 5.3 Query su grafo (relazioni tipizzate)

Il grafo ha archi **tipizzati** (`works_at`, `invested_in`, `founded`, `mentions`, `discusses`, `derived_from`, `supersedes`, `attended`, `authored`, `attributed_to`…). Queste query fanno cose che la sola vector search non sa fare:

```bash
gbrain graph people/alice --depth 2                   # traversa il grafo (nodi)
gbrain graph-query people/alice --type works_at --direction in   # archi per tipo/direzione
gbrain graph-query companies/acme --type works_at                 # chi/cosa relazionato
gbrain backlinks people/alice                          # link in entrata (chi punta ad Alice)
gbrain link people/alice companies/acme --link-type works_at      # crea arco tipizzato
gbrain unlink people/alice companies/acme              # rimuovi arco
gbrain link-sources                                    # provenance degli archi in uso + conteggi
gbrain traverse  # (via MCP: traverse_graph(slug, depth, link_type, direction))
```

Esempi:
```bash
# Chi lavora ad Acme?
gbrain graph-query companies/acme --type works_at --direction in
# In cosa è menzionato un certo concetto? Quali lezioni derivano da quale fonte?
gbrain graph-query wiki/concepts/scheduling --type derived_from
gbrain backlinks wiki/concepts/scheduling
```

---

<a name="6-obsidian"></a>
## 6. Visualizzazione per Obsidian (LLM-wiki)

gbrain può **scrivere tutte le pagine come `.md`** in un vault Obsidian (frontmatter YAML + `[[wikilinks]]`) → navigabili come **grafo**. Si appoggia a tre feature: **export**, **schema pack** e **report generativi**.

<a name="61-export"></a>
### 6.1 Export → vault (testato)

```bash
# Esporta tutto il brain in un vault Obsidian (TESTATO sul tuo ambiente)
gbrain export --dir "$HOME/gbrain-vault"
# → Exporting 6 pages to .../gbrain-vault/
#   [export.pages] 6/6 (100%) done
# Struttura creata (le cartelle seguono lo slug):
#   gbrain-vault/companies/acme.md
#   gbrain-vault/people/alice.md
#   gbrain-vault/meetings/2026-07-06-alice.md   → contiene [[people/alice]] e [[companies/acme]]
#   gbrain-vault/processi-e-thread.md

# Filtri
gbrain export --dir "$HOME/gbrain-vault" --slug-prefix wiki/concepts   # solo un ramo
gbrain export --dir "$HOME/gbrain-vault" --type concept                # solo un tipo
gbrain export --restore-only --dir "$HOME/gbrain-vault"               # riallinea i .md orfani
```
Ogni `.md` ha frontmatter (`type`, `title`, …) e i `[[wikilinks]]` sono preservati → Obsidian li renderizza come nodi collegati nel **graph view**. Rilancia `export` dopo ogni cambiamento (sovrascrive; `--restore-only` per pulire gli orfani).

> Non editare gli export a mano come sorgente (verrebbero sovrascritti al prossimo export). Per il workflow "edito `.md` → brain" usa le **source** (§4.2) + `import`. Source (editi) e vault (consumi) sono due cartelle diverse.

<a name="62-schema-pack"></a>
### 6.2 Schema Pack

Lo **schema pack** dice a gbrain la **forma** del brain: quali **tipi di pagina** esistono, in quali **cartelle** (path prefix), quali **link-verb** li collegano, e quali sono *extractable* (estrazione entità/facts via LLM). È consultato a runtime da ogni skill quando archivia/query/routinga. È la **sorgente di verità** per "cosa c'è nel brain".

- **Pack attivo (di default):** `gbrain-base-v2` — 17 tipi (`person`, `company`, `media`, `tweet`, `concept`, `project`, `note`, `deal`, `email`, `slack`, `writing`, `analysis`, `atom`, `source`, `event`, `diary`, `social-digest`) + 14 link-verb (`works_at`, `founded`, `mentions`, `derived_from`, `supersedes`, `authored`…).
- **Bundled (installabili):** `gbrain-base` (v1, legacy), `gbrain-recommended`.
- **Custom:** in `~/.gbrain/schema-packs/<name>/pack.yaml`.

```bash
gbrain schema active                 # pack attivo + chi lo fornisce (tier)
gbrain schema list                   # bundled + installati
gbrain schema show [<pack>]          # pretty-print del manifest (tipi/link dichiarati)
gbrain schema graph                  # grafo ASCII tipi + link-verb
gbrain schema stats                  # conteggio pagine per tipo + coverage
gbrain schema explain <type>         # impostazioni risolte per un tipo
gbrain schema validate [<pack>]      # valida la shape del manifest
```

#### Devo aggiungere `gbrain-recommended`?
**Di solito no, per la didattica.** `gbrain-base-v2` (già attivo) ha già `concept`, `note`, `source`, `analysis`, `atom` — una base didattica solida. `gbrain-recommended` estende `gbrain-base` (v1) aggiungendo tipi orientati a un "operational brain" personale/VC (`deal`, `meeting`, `daily`, `personal`, `civic`, `trip`, `conversation`, `place`…) — **poco rilevanti per un docente**, e in v0.42 `schema show gbrain-recommended` risulta vuoto (probabilmente deprecato/stub). **Consiglio:** resta su `gbrain-base-v2`; se ti servono tipi/link dedicati (lezione, esercizio, modulo, prerequisito), crea un **pack custom** (sotto) invece di switchare a `gbrain-recommended`.

#### Creare un nuovo schema pack (comandi testati)
```bash
# 1) scaffold (standalone; di default extends gbrain-base)
gbrain schema init didattica          # crea ~/.gbrain/schema-packs/didattica/pack.yaml

# 2) aggiungi tipi/link via CLI (oppure edita pack.yaml a mano)
gbrain schema add-type lesson --primitive concept --prefix lessons/ --extractable --pack didattica
gbrain schema add-link-type prerequisite_of --inverse enables --pack didattica
gbrain schema add-alias lesson lezione --pack didattica

# 3) valida e attiva
gbrain schema validate didattica       # ✓ valid manifest
gbrain schema use didattica            # attiva (scrive schema_pack in ~/.gbrain/config.json)
gbrain schema active                   # verifica
```
> I **primitive validi** sono solo: `entity | media | temporal | annotation | concept` (`source` è un *tipo*, non un primitive — per un riferimento usa `media`).
>
> ⚠️ **`extends` NON eredita i tipi a runtime** (testato su 0.42: un pack `extends: gbrain-base` → `schema explain concept` dice *"not in active pack"*; `schema active` conta solo i tipi dichiarati). Anche `gbrain-base-v2` è **standalone (`extends: null`)** per questo motivo. **Conseguenza pratica:** un pack custom ha **solo i tipi che dichiara** — se lo attivi come default senza dichiarare i tipi standard, li perdi (le pagine `concept` esistenti restano senza tipo). Per non perderli, il pack deve essere **self-contained** (dichiara tutti i tipi che ti servono). È ciò che fa il pack `didattica` qui sotto (21 tipi).

**Pack didattico pronto e validato (21 tipi, 17 link):** [`g-brain-recipes/schema-pack-didattica/`](g-brain-recipes/schema-pack-didattica) — **self-contained**, dichiara tutti i 15 tipi del v2 + `lesson`/`exercise`/`module`/`syllabus` + 3 link didattici. Copia `pack.yaml` in `~/.gbrain/schema-packs/didattica/`, `schema validate didattica`, `schema use didattica`. Attivarlo **non fa perdere** nessun tipo standard (è un superset). Gotcha validazione: i `subtypes[].when` vanno in **block-style** (il flow `{...}` fallisce).

#### Rimuovere o sostituire un pack (testato)
- **Sostituire** (attivarne un altro): `gbrain schema use <pack>` (scrive `schema_pack` in `config.json`).
- **Tornare a `gbrain-base-v2`:** ⚠️ `schema downgrade` ripristina il **parent `extends`** del pack attivo (per un pack **standalone** come `didattica`, `extends: null` → non torna a v2), e `schema use gbrain-base-v2` è rifiutato ("Unknown pack"). Ripristina **editando `~/.gbrain/config.json`** con `"schema_pack": "gbrain-base-v2"`.
- **Rimuovere un pack custom:** cancella `~/.gbrain/schema-packs/<name>/` (poi ripristina `gbrain-base-v2` in `config.json`). I pack **bundled** (`gbrain-base`, `gbrain-recommended`) non si rimuovono.
- **Verifica** dopo ogni cambio: `gbrain schema active`, `gbrain schema explain <tipo>`, `gbrain doctor`.

#### Caso d'uso didattico
Con il pack `didattica` attivo, una lezione scritta così:
```markdown
---
title: Lo Scheduler
type: lesson
tags: [sistemi-operativi]
---
Lo scheduler decide chi va in CPU. Vedi [[modules/gestione-processi]].
```
viene riconosciuta come `lesson` (extractable → estrazione entità), e `[[modules/gestione-processi]]` diventa un arco tipizzato nel grafo. Scopri i tipi dal tuo filesystem: `schema detect` → `schema suggest` → `schema review-candidates --apply`. Per cambiare idea sull'estrazione: `schema set-extractable <type> false`.

<a name="63-report"></a>
### 6.3 Report generativi

`gbrain report` scrive un **report timestampato** su filesystem (non nel brain) — utile per digest, brief, indici generati:
```bash
# TESTATO: scrive <CWD>/reports/weekly-digest/<YYYY-MM-DD-HHMM>.md
cd "$HOME/gbrain-vault" && gbrain report --type weekly-digest --content "Riepilogo settimanale..."
# → reports\weekly-digest\2026-07-08-1633.md
#   frontmatter: { title, type: report, report_type: weekly-digest, date, time }
```
Il `--content` è letterale; per un report **sintetizzato dall'LLM**, pipe di `think` nel content:
```bash
gbrain report --type course-index --content "$(gbrain think 'genera un indice del corso di sistemi operativi con i collegamenti ai concetti' --no-save 2>/dev/null)"
```
> `report` scrive nella **CWD**: lancialo dalla cartella dove vuoi il file (es. dentro il vault). Non crea una pagina brain.

<a name="64-graph-view"></a>
### 6.4 Graph view in Obsidian

1. Crea/usa un vault: Obsidian → **Open folder as vault** → `$HOME/gbrain-vault`.
2. `gbrain export --dir "$HOME/gbrain-vault"` → i `.md` con `[[wikilinks]]` sono nodi collegati.
3. Apri **Graph View** (icona grafo): vedi la mappa delle conoscenze e navighi cliccando i nodi.
4. Re-export periodico per aggiornare; `--restore-only` per rimuovere i `.md` orfani.

<a name="65-wiki-index"></a>
### 6.5 LLM Wiki Index

Un "LLM Wiki Index" è una **pagina indice sintetizzata** che linka i concetti del brain. Si genera combinando `think --save` (sintesi → pagina brain) + `export` (pagina → `.md` nel vault):

```bash
# 1) Genera e SALVA una pagina indice nel brain (sintesi LLM con citazioni [[wikilinks]])
gbrain think --save "Genera un indice wiki del corso di Sistemi Operativi: elenca i concetti chiave (processi, thread, scheduler, ...) come elenco puntato con collegamenti [[]] alle pagine corrispondenti. Aggiungi una sezione 'argomenti non ancora trattati'."

# 2) Rigenera il vault (l'indice appare come nuova pagina con i suoi [[]])
gbrain export --dir "$HOME/gbrain-vault"
```
Alternative: `gbrain report --type course-index --content "$(gbrain think '...')"`. L'indice, esportato nel vault, diventa una **mappa cliccabile** nel graph view di Obsidian.

Ricetta pronta: [`g-brain-recipes/llm-wiki-index/`](g-brain-recipes/).

---

<a name="7-developer"></a>
## 7. Use case — Developer

gbrain brilla come **memoria cross-sessione** per progetti complessi.

### 7.1 Code brain del progetto + code indexing
Indicizza doc e decisioni, e (v0.20 "Cathedral II") **indicia i simboli del codice**:
```bash
cd ~/mio-progetto
gbrain import docs/ ADR/ README.md ARCHITECTURE.md     # documentazione
gbrain sync --strategy code                             # indicizza il codice (simboli)

# Query sul codice:
gbrain code-def parseMarkdown                 # dov'è definito un simbolo
gbrain code-refs parseMarkdown                # tutti i riferimenti
gbrain code-callers performSync               # chi chiama questa funzione (blast radius pre-refactor)
gbrain code-callees performSync               # cosa chiama
gbrain query "validazione input" --lang typescript
```
Poi: `gbrain think "come è strutturato il modulo auth?"`, `gbrain think "dov'è gestita la validazione in payments?"` → sintesi che cita i file (`docs/auth.md`, `ADR/0007-caching.md`) + gap analysis.

### 7.2 Memoria cross-sessione delle decisioni
Registra **perché** hai scelto X, **cosa** hai provato, **quali edge case** sono noti — via `capture` o (meglio) MCP `put_page` durante il lavoro con Claude Code:
```bash
gbrain capture "Deciso Postgres (non SQLite) per audit: serve concurrency + PITR. Edge case: lock contention su batch >10k. Rif PR #234."
gbrain capture "Race condition nel cart: optimistic locking non propagato nel cache layer. Passati a pessimistic solo sul checkout. Rif PR #234."
# poi: gbrain think "cosa abbiamo già provato per la race del cart?"
```

### 7.3 Integrazione con gstack — `/sync-gbrain`
In un progetto con gstack: `/sync-gbrain` registra il repo come source del brain (crea `.gbrain-source`); poi `/review`, `/ship`, `/qa`, `/investigate` attingono alla memoria. `/sync-gbrain --full` per re-sync. Complementa `gstack-decision-log` (decisioni nel repo) con il contesto più ampio nel brain.

### 7.4 Onboarding / context recovery
```bash
gbrain think "riepilogo architettura e moduli principali"
gbrain think "punti deboli noti del sistema?"
gbrain think "su cosa sta lavorando il team ultimamente?"
```
Dopo una pausa: `/context-restore` (gstack) + `gbrain think` ti rimettono in contesto in secondi.

### 7.5 Debug e root cause
Cattura i dettagli del bug nel brain; in futuro `gbrain think "bug simili al crash del checkout con sconti?"`.

### 7.6 Flusso tipico (gbrain + gstack)
```
/spec o /office-hours → definisci feature · gbrain capture "decisione" → implementa
→ /qa, /investigate se serve · gbrain capture "edge case" → /review (gbrain think storico)
→ /ship (gbrain capture "ship di X, razionale") → /context-save
```

---

<a name="8-docente"></a>
## 8. Use case — Docente

gbrain come **archivio semantico del materiale didattico**: lezioni, dispense, esercizi, programmi, bibliografia — ricercabili per significato (non per parola chiave) e navigabili come grafo in Obsidian.

### 8.1 Archiviare il materiale (una tantum)
```bash
mkdir -p ~/gbrain-md/didattica/{sistemi-operativi, basi-dati, programmazione}
#   - metti qui i .md delle lezioni (frontmatter: title, type: concept, tags)
gbrain sources add didattica --path "$HOME/gbrain-md/didattica"
gbrain import "$HOME/gbrain-md/didattica"          # indicizza + embed
gbrain federate... # se vuoi le lezioni nel search globale: gbrain sources federate didattica
```
Organizza per `type`: `concept` (lezioni), `atom` (definizioni/fatti), `source` (bibliografia/riferimenti), `analysis` (quadri sinottici/confronti). Collega le lezioni tra loro con `[[wiki/concetto]]`.

### 8.2 Preparare una lezione / spiegare un concetto
```bash
gbrain think "spiega la differenza tra processo e thread per una classe di prima media, con un esempio quotidiano"
gbrain think "quali esempi ho già usato per lo scheduler? quale taglio funziona meglio?"
gbrain search "semafori" --source didattica          # trova lezioni/esercizi su un tema
```
La synthesis attinge alle **tue** dispense (non a conoscenza generica) e cita i file.

### 8.3 Verificare la copertura del programma (gap analysis)
```bash
gbrain think "quali argomenti del programma di Sistemi Operativi ho già trattato nel materiale, e cosa manca?"
```
Il brain confronta ciò che hai indicizzato con la query e ti dice i **buchi** (es. "hai 5 lezioni su processi/thread ma nulla sulla memoria virtuale").

### 8.4 Q&A e ripasso per gli studenti
Costruisci un vault **read-only** da dare/proiettare:
```bash
gbrain export --dir "$HOME/gbrain-vault" --type concept     # solo le lezioni
gbrain export --dir "$HOME/gbrain-vault" --slug-prefix wiki  # un ramo specifico
```
Apri in Obsidian → graph view → gli studenti navigano i concetti collegati. Genera un **indice del corso** (LLM Wiki Index, §6.5) come mappa cliccabile.

### 8.5 Sincronizzazione automatica del materiale
Modifichi le dispense in `~/gbrain-md/didattica` e vuoi che il brain si aggiorni da solo ogni ora → **Minions** (§4.4, ricetta [`g-brain-recipes/minions-hourly-didattica-sync/`](g-brain-recipes/)):
```powershell
gbrain jobs supervisor start --detach --json     # worker persistente
# Task Scheduler orario:
gbrain jobs submit import --params "{\"dir\":\"$env:USERPROFILE/gbrain-md/didattica\"}"
```

### 8.6 Bibliografia e riferimenti (source type)
Le pagine `type: source` (con `[[wikilinks]]` alle lezioni che le citano) diventano un **grafo di provenanza**: `gbrain graph-query wiki/concepts/scheduler --type sourced_from` mostra da quali fonti deriva un argomento.

### 8.7 Materiale scolastico non-markdown (PDF, slide)
`gbrain import` legge `.md`. Per PDF/slide: convertili in `.md` (es. `pandoc lezione.pdf -o lezione.md`) nella cartella della source, poi `import`. Per file binari come allegati a una pagina: `gbrain files upload <file> --page <slug>`.

---

<a name="9-riferimento"></a>
## 9. Comandi di riferimento (CRUD, manutenzione, code indexing)

### Pagine (CRUD)
```bash
gbrain list [--type T] [--tag T] [-n N]      # lista pagine
gbrain get <slug>                            # leggi
gbrain put <slug> < file.md                  # scrivi/aggiorna (auto-link + timeline)
gbrain delete <slug>                         # soft-delete (recuperabile 72h)
gbrain pages purge-deleted                   # hard-delete delle soft-deleted >72h
gbrain tags <slug> ; gbrain tag <slug> <t> ; gbrain untag <slug> <t>
gbrain history <slug> ; gbrain revert <slug> <vid>
gbrain timeline [<slug>] ; gbrain timeline-add <slug> <date> <text>
```

### Eliminare (3 livelli)
```bash
gbrain delete <slug>                  # 1 pagina (soft, 72h)
gbrain sources remove didattica       # tutta una source (cascade FK — drastico)
gbrain pages purge-deleted            # hard-delete delle soft-deleted scadute
```

### Schema
```bash
gbrain schema active|list|show|graph|stats|explain <type>
gbrain schema use <pack> ; gbrain schema downgrade --to <pack>
gbrain schema detect ; gbrain schema suggest ; gbrain schema review-candidates --apply
gbrain schema init <name> ; gbrain schema fork <a> <b> ; gbrain schema diff <a> <b>
```

### Sources
```bash
gbrain sources list ; gbrain sources add <id> --path <p> [--federated|--no-federated]
gbrain sources remove <id> ; gbrain sources rename <id> <n> ; gbrain sources default <id>
gbrain sources attach <id> ; gbrain sources detach
gbrain sources federate <id> ; gbrain sources unfederate <id>
```

### Code indexing (v0.20)
```bash
gbrain sync --strategy code ; gbrain reindex-code [--source <id>] [--yes]
gbrain code-def <sym> ; gbrain code-refs <sym> ; gbrain code-callers <sym> ; gbrain code-callees <sym>
gbrain reconcile-links [--dry-run]
```

### Manutenzione
```bash
gbrain doctor                  # health check
gbrain doctor --remediate --yes --target-score 90 --max-usd 5   # self-heal
gbrain embed --all ; gbrain embed --stale
gbrain dream [--dry-run]       # ciclo enrichment notturno
gbrain check-backlinks check|fix
gbrain orphans ; gbrain salience --days 14 ; gbrain anomalies
gbrain upgrade ; gbrain check-update
```

### Backup (backend Postgres) — testato
Il brain è nel **volume `gbrain-pgdata`** + **`~/.gbrain/config.json`**. Primario: dump logico `pg_dump -Fc`; secondario: `tar` del volume.
```bash
# Backup logico (bash — testato)
docker exec gbrain-pg pg_dump -U gbrain -Fc gbrain > "$HOME/gbrain-backup-$(date +%Y%m%d).dump"
cp "$HOME/.gbrain/config.json" "$HOME/gbrain-config-$(date +%Y%m%d).json"
# Backup fisico del volume (Git Bash: MSYS_NO_PATHCONV=1 obbligatorio)
MSYS_NO_PATHCONV=1 docker run --rm -v gbrain-pgdata:/data:ro alpine tar czf - -C /data . > "$HOME/gbrain-pgdata-$(date +%Y%m%d).tgz"
# Restore (DB fresco): down -v -> up -> CREATE EXTENSION vector,pg_trgm -> pg_restore -c -1 < dump -> ripristina config.json
```
Sezione completa (cosa salvare, restore da dump e da volume, automazione Task Scheduler, test-restore in container temporaneo): [`guida-gbrain-postgres-e-dreamcycle.md` §9](guida-gbrain-postgres-e-dreamcycle.md) e ricetta [`g-brain-recipes/backup-restore/`](g-brain-recipes/backup-restore).

---

<a name="10-problemi"></a>
## 10. Risoluzione problemi

| Sintomo | Causa | Fix |
|---|---|---|
| `think` → "no LLM available — set ANTHROPIC_API_KEY" | `models.default` su Anthropic | `gbrain config set models.default deepseek:deepseek-v4-flash` (scrive nel **DB**) |
| `think` usa modello sbagliato ma `models.default` OK | `chat_model`/`provider_base_urls` non nel **config.json** | `gbrain config show` verifica file plane |
| `providers test --model deepseek:` → "Authentication Fails" | bug noto (droppa base_urls) | falso negativo; testa con `gbrain think --model deepseek:deepseek-v4-flash "ping"` |
| embedding "connection refused 127.0.0.1:11434" | Ollama giù | riavvia Ollama (autostarta al login); `ollama pull embeddinggemma` |
| embedding lento al primo uso | caricamento modello in RAM (~6s) | normale; i successivi ~0.24s |
| `sync` → "requires a git-initialized repo" | la cartella non è git | usa `import` (no git) o `git init` |
| `jobs work` rifiutato | PGLite non supporta il worker | Minions solo Postgres (vedi guida postgres) |
| brain score basso | brain nuovo/vuoto | cresce popolandolo + `gbrain dream` + `check-backlinks fix` |
| Invalid API key | key non Zen o con spazi | `echo "${DEEPSEEK_API_KEY:0:4}"` → deve essere `sk-y` (Zen), senza spazi |

---

## Riferimenti rapidi

### Config — dove va ogni cosa
| Chiave | Store | Come |
|---|---|---|
| `chat_model`, `provider_base_urls.deepseek`, `embedding_*`, `schema_pack` | File (`config.json`) | edit diretto |
| `models.default`, `models.tier.*` | DB | `gbrain config set ...` |
| `DEEPSEEK_API_KEY` | Env (User) | `[Environment]::SetEnvironmentVariable(...)` |

### Copia-incollabili
```bash
gbrain doctor && gbrain stats && gbrain config show
gbrain capture "..." && gbrain embed --stale
gbrain think "domanda"                                   # synthesis (DeepSeek)
gbrain search "keyword"                                  # veloce, no LLM
gbrain import "$HOME/gbrain-md/didattica"               # carica didattica
gbrain export --dir "$HOME/gbrain-vault"                # → Obsidian vault
gbrain dream --dry-run && gbrain dream                   # enrichment
```

### Endpoint opencode go (DeepSeek V4 Flash)
Base `https://opencode.ai/zen/go/v1` · Chat `…/chat/completions` · Modello `deepseek-v4-flash` (~$0.14/M in, ~$0.28/M out) · Auth `Bearer sk-y…` (Zen key). Altri modelli su opencode go: `glm-5.2`, `kimi-k2.7-code`, `qwen3.7-max`, `deepseek-v4-pro`, …

### Link
- Repo/docs: https://github.com/garrytan/gbrain · https://github.com/garrytan/gbrain/tree/master/docs
- Console Zen (key/utilizzo): https://opencode.ai/auth
- Guide interna setup: [`guida-gbrain-postgres-e-dreamcycle.md`](guida-gbrain-postgres-e-dreamcycle.md)
- Ricette testate: [`g-brain-recipes/`](g-brain-recipes/)
