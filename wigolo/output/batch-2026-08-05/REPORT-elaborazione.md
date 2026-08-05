# Report di elaborazione batch wigolo — 5 agosto 2026

> **wigolo**: 0.2.1 (npm, installazione locale in `wigolo/node-test/`)
> **Node**: 24.16.0 · **npm**: 11.13.0 · **OS**: Windows 11
> **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
> **Runtime LLM locale**: Ollama 0.32.5, `qwen3.5:4b` per la sintesi (`WIGOLO_LLM_PROVIDER=ollama`)
> **Baseline di confronto**: curl 8.18.0, markitdown 0.1.6 (pipx), Jina Reader (`r.jina.ai`)
> **Data di esecuzione**: 2026-08-05 (batch `output/batch-2026-08-05/`)

---

## Sintesi esiti (claim C1–C7)

| # | Claim | Esito |
|---|-------|-------|
| C1 | Installabilità su Windows 11 + Node ≥ 20 (`npx wigolo init` + `doctor` healthy) | **PARZIALMENTE VALIDATA** |
| C2 | Funzionamento dei 10 tool (< 60 s per query, output conforme al README) | **VALIDATA** (2 eccezioni di tempo su operazioni multi-step) |
| C3 | Trasparenza dell'output (`evidence_score` decomponibile, `source_span`, fallimenti etichettati) | **VALIDATA** (struttura reale diversa dal sample del README) |
| C4 | Parità dichiarata vs Tavily/Exa/WebSearch su 5 query | **VALIDATA** (parità vs **Firecrawl, Tavily ed Exa confermata** testa a testa; **Exa è l'unico senza freshness gap** sulle notizie) |
| C5 | Costo effettivo $0/query, nessuna credenziale per le funzioni core | **VALIDATA** |
| C6 | Cache persistente: seconda query identica istantanea, `cache stats` con hit | **VALIDATA** |
| C7 | Limiti dichiarati: siti protetti etichettati, non silenzio | **VALIDATA** |

---

## C1 — Installabilità

### Test eseguito

```powershell
npx -y wigolo init          # primo tentativo (da cartella node-test)
npx wigolo warmup --all     # retry dopo init parziale
npm install wigolo          # workaround: installazione locale
npx wigolo doctor
```

### Risultato

`npx wigolo init` **completa con exit 0** ma NON raggiunge l'obiettivo "2/6 → 6/6 ready":

| Componente | Primo `init` (npx) | Dopo `warmup --all` (npx) | Dopo install locale + warmup |
|---|---|---|---|
| Browser (chromium) | ❌ timeout download (transitorio) | ✅ | ✅ |
| Firefox | ✅ | ✅ | ✅ |
| WebKit | ✅ | ✅ | ✅ |
| ML reranker | ❌ `Cannot find package 'onnxruntime-common'` | ❌ idem | ✅ `Xenova/ms-marco-MiniLM-L-6-v2` |
| Embeddings | ❌ `onnxruntime-node` mancante | ❌ idem | ✅ `BGE-small-en-v1.5` (dim 384) |
| Search backend | ✅ core | ✅ | ✅ |

**Failure mode reale**: eseguito via `npx -y`, il pacchetto carica le dipendenze native da
`C:\Users\genna\AppData\Local\npm-cache\_npx\<hash>\node_modules\`, dove **mancano
`onnxruntime-common` e `onnxruntime-node`** (dipendenze di `@huggingface/transformers` e
`fastembed` che npm non materializza nel contesto `npx`). Stesso errore per reranker e
embeddings, deterministico, su Windows. Il problema **sparisce con un'installazione locale**
(`npm install wigolo` in un progetto), dopo la quale `warmup --all` scarica tutto
correttamente e `doctor` riporta **Overall: OK** con tutti i componenti installati.

Nota: il timeout del primo download chromium è transitorio — il retry `warmup --all` lo
risolve — e il README dichiara correttamente che "a failed component download never fails
setup" (init esce comunque 0 e riporta lo stato per componente). Comportamento confermato.

### Evidenza

- `output/batch-2026-08-05/raw/02-init.txt` — log init (primo tentativo, 520,8 s)
- `output/batch-2026-08-05/raw/03-warmup-all.txt` — retry via npx (fallisce reranker/embeddings)
- `output/batch-2026-08-05/raw/04-warmup-local.txt` — warmup da install locale (tutto OK, 247,9 s)
- `output/batch-2026-08-05/raw/05-doctor.txt` — `doctor`: Overall OK
- `wigolo/installazione.md` — log di installazione commentato

**Disco**: ~1,4 GB totali (installazione `wigolo/node-test` esclusa):
`~/.wigolo` 222 MB (modelli + cache) + `ms-playwright` 1.174 MB (browser engine).
Il claim "~1,5 GB" è corretto in ordine di grandezza, ma la maggior parte dello spazio
non sta in `~/.wigolo` bensì nella cache browser condivisa di Playwright.

---

## C2 — Funzionamento dei 10 tool

### Test eseguito

18 invocazioni one-shot (`--json`) via CLI locale, con timing. Script riproducibile:
`wigolo/scripts/batch-tools.ps1` (lancia `node <abs>\node_modules\wigolo\dist\index.js <tool>`).

### Risultati

| Tool | Test | Tempo (s) | Esito |
|---|---|---|---|
| `search` | Q1 Flask (cold) | 16,6 | ✅ 8 risultati, score + telemetria |
| `fetch` | `example.com` / docs Flask | 2,8 / 2,9 | ✅ markdown pulito + metadata + links |
| `crawl` | `example.com` (map) | 5,9 | ✅ URL discovery |
| `crawl` | flask.palletsprojects.com (5 pagine) | **67,8** | ✅ 2/5 pagine crawlate (67 trovate, 3 droppate su budget) |
| `extract` | Wikipedia (Article schema) | 3,1 | ✅ titolo/autore/data/linguaggio + infobox strutturata |
| `extract` | docs Flask (metadata / tables) | 2,3 / 2,2 | ✅ |
| `cache` | `stats` / `search` FTS / hybrid | 2,2 / 2,1 / 2,4 | ✅ |
| `find_similar` | URL / concept | 3,4 / 2,1 | ✅ |
| `research` | depth=quick (con Ollama) | **65–68** | ✅ brief strutturato + citazioni (sintesi euristica, vedi C5) |
| `agent` | "latest Flask release…" | 26,6 | ✅ risposta sintetizzata *con LLM* (23 s) + step log |
| `diff` | pagina in cache / inline | 3,1 / 2,2 | ✅ `changed: false` + conteggi |
| `watch` | add → run → list → rm | 2,2–5,3 | ✅ ciclo di vita completo (i job girano con `serve` attivo) |

**Eccezioni al claim "< 60 s per query singola"**: il `crawl` di 5 pagine (67,8 s) e il
`research --depth=quick` (65–68 s) superano i 60 s — sono però operazioni multi-step
(molte pagine / 3 sotto-query + fetch + sintesi), non query singole; il `search` singolo
non supera mai 16,6 s. Da considerare se il requisito è su latenza end-to-end di tool
compositi.

**Conformità al README**: output strutturato JSON su tutti i tool, con i campi documentati
(`url`, `title`, `markdown`/`snippet`, `evidence`, `citations`, `metadata`, `links`,
`response_time_ms`, …). Divergenze strutturali su `evidence_score`/`source_span`: vedi C3.

### Evidenza

- `output/batch-2026-08-05/raw/10-*.txt` … `27-watch-rm.txt` (output grezzi con tempi)
- `output/batch-2026-08-05/raw/28-research-quick.txt`, `29-research-quick-warm.txt`, `30-agent.txt`

---

## C3 — Trasparenza dell'output

### Test eseguito

Analisi del JSON di `search` (Q1–Q5) e dei log di fetch/ricerca per i marker di trasparenza.

### Risultato

Tutti i marker dichiarati esistono, ma **la forma reale differisce dal sample del README**:

| Claim README | Reale (v0.2.1) | Giudizio |
|---|---|---|
| `evidence_score: { final, semantic, lexical, engine_consensus }` | `evidence_score.final` + `evidence_score.components.{ base_rrf, context_cosine, domain_quality, lexical_alignment, recency_boost, engine_consensus, rare_terms, cross_encoder }` + `evidence_score.explanation` (stringa human-readable) | **Divergenza**: niente chiavi top-level `semantic`/`lexical`; il componente semantico è `context_cosine` (0 finché la cache non ha vettori per la query), quello lessicale è `lexical_alignment`. La decomposizione è comunque completa ed esplicata |
| `source_span` nel risultato | `source_span: {start, end}` (byte) presente nell'array `evidence[]` (uno per excerpt), **non dentro `results[]`** | **Divergenza di posizione**: il riferimento byte-pinned esiste e accompagna ogni excerpt con `citation_id` |
| Fallimento etichettato (`blocked_by_challenge`) | Codice interno `blocked_by_challenge` nel layer fetch; in CLI il JSON riporta `error: "The site's bot protection served a challenge page that could not be cleared automatically"` | ✅ presente (visto su g2.com, vedi C7) |
| Engine degradati riportati | `engine_telemetry[]` (outcome/latency/error per engine), `engine_warnings[]` (es. `http_429` Marginalia), `engine_pool.degraded`, log `returning degraded result` | ✅ |
| Cache etichettata | `"cached": true` + `"cached_at"` per risultato; `fetch_method: "cache"` nel fetch | ✅ |
| Fetch falliti visibili | `"fetch_failed": "timeout"` + `"content_from_snippet": true` (risultati costruiti dallo snippet senza contenuto) | ✅ — molto onesto |
| Junk flaggato | score negativi nei risultati riordinati + `rejected_sources[{reason, stage}]` in research | ✅ |
| Sintesi euristica | `"Summary (heuristic)"` nel report quando l'LLM non risponde | ✅ (vedi C5) |

### Evidenza

- `output/batch-2026-08-05/query-Q1-search/wigolo-search.json` (struttura `results`/`evidence`/`citations`)
- `output/batch-2026-08-05/raw/06-search-q1.txt` (telemetria: `http_429`, `degraded`, `fetch_failed`)

---

## C4 — Parità dichiarata vs tool a pagamento

### Test eseguito

5 query identiche per tutti i tool confrontati (le stesse in ogni cartella `query-Q*-search/`):

| # | Tipologia | Query |
|---|---|---|
| Q1 | tecnica | `latest stable version of Flask framework` |
| Q2 | notizia | `PostgreSQL 18 latest point release news` |
| Q3 | concettuale | `how to handle backpressure in async pipelines` |
| Q4 | keyword esatta | `EINVAL pipe2 linux man page` |
| Q5 | niche | `BGE-small-en-v1.5 embedding model dimension` |

Confronto: **wigolo search** vs **curl + parsing manuale** (baseline minima) vs
**markitdown** (equivalente WebFetch nativo di questo runtime: HTTP GET + HTML→markdown)
vs **Jina Reader** (`r.jina.ai/URL`, free) vs **Firecrawl** (skill ufficiale installata
via `npx -y firecrawl-cli@latest init --all --browser`, CLI v1.19.29, autenticato via
OAuth su team free "Personal"; 33 skill installate per claude-code/opencode) vs
**Tavily** (API REST `api.tavily.com/search`, `search_depth=basic`) vs
**Exa** (API REST `api.exa.ai/search`, `type=auto`, `numResults=5`,
`contents.highlights=true`; MCP `exa-mcp-server` v3.4.0 configurato in Claude Code e
OpenCode con la stessa chiave). Le chiavi Tavily/Exa sono state fornite dall'utente e
**mai persistite nei file del repo** (nei documenti compare solo il prefisso del tipo).

### Risultati — ricerca

| Query | wigolo search | curl + parsing (SERP raw) | Firecrawl search | Tavily search | Exa search |
|---|---|---|---|---|---|
| Q1 | ✅ top: changelog ufficiale Flask (risposta: **3.1.3**, cross-validata) | ❌ Bing → **CAPTCHA**; DDG html → anomaly; Mojeek → challenge | ✅ PyPI + docs 3.1.x (3.1.3 nel contenuto) | ✅ Wikipedia + docs 3.1.x + GitHub releases | ✅ docs ufficiali + **tag GitHub "at 3.1.3"** (il più esplicito) |
| Q2 | ⚠️ top: release notes **18.1** (nov 2025) — **la 18.4 è corrente** | ❌ stessa wall | ⚠️ top: release notes **18.0** (sett 2025) | ⚠️ top: "PostgreSQL 18 Released!" (sett 2025) | 🏆 **18.4 (14/05/2026) + 18.3 + 18.2 nei top 5** |
| Q3 | ✅ top: rustfaq.org (pertinente) | ❌ stessa wall | ✅ medium + dagster (ottimi) | ✅ CodeSignal + node.js streams + zendesk | ✅ palakorn + dev.to + aiohttp/asyncpg (2026) |
| Q4 | ✅ top: `pipe(2)` man page (esatto) | ⚠️ Marginalia: ✅ mankier/dashdash | ✅ man7.org (canonica) | ✅ **`linux.die.net/man/2/pipe2`** | ✅ **man7 `pipe2.2.html`** + archlinux + POSIX |
| Q5 | ✅ top: HF `BAAI/bge-small-en`, pagina con **384** confermato | ⚠️ Marginalia: ✅ solo topicali | ✅ HF + Cloudflare docs ("384-dimensional") | ✅ HF `bge-small-en-v1.5` + "Finding embedding dimensions" | ✅ HF v1.5 + Cloudflare docs + Xinference |

**Finding forte**: la baseline "curl + parsing manuale" **non riesce a cercare affatto** su
Bing/DDG/Mojeek da questo IP (domestico!): captcha/anomaly/challenge su 3 motori su 4.
Marginalia risponde ma ha un indice di nicchia (0 risultati per Q1–Q3). È la dimostrazione
pratica del problema che wigolo risolve (adapter con fingerprint browser + fusion).

**Finding freshness — corretto dopo la sessione Exa**: su Q2 wigolo (18.1), Firecrawl
(18.0) e Tavily (major 18) mancano la point release corrente (18.4), ma **Exa la trova**
(con `publishedDate` per risultato). Il gap è quindi un limite di 3 tool su 4, **non della
classe**: per freschezza notizie il riferimento misurato è Exa.

### Risultati — fetch dello stesso URL (top result wigolo)

| Query | wigolo fetch | markitdown (≈WebFetch) | Jina Reader | Firecrawl scrape |
|---|---|---|---|---|
| Q1 | ✅ 6,6 s · 57 KB | ✅ 4,6 s · 84 KB | ✅ 2,0 s · 85 KB | ✅ 2,6 s · 92 KB |
| Q2 | ✅ 5,5 s | ✅ 4,4 s · 17 KB | ✅ 4,6 s · 15 KB | ✅ 2,4 s · 18 KB |
| Q3 | ✅ 6,7 s | ✅ 7,5 s · 13 KB | ✅ 10,3 s · 13 KB | ✅ 4,6 s · 14 KB |
| Q4 | ✅ 9,7 s · 7 KB (manpage completa) | ❌ **exit 1, 0 byte** (manpage.me) | ✅ 18,9 s · 10 KB | ✅ 2,7 s · 13 KB |
| Q5 | ✅ 6,3 s · 24 KB | ✅ 4,5 s · 35 KB | ✅ 5,7 s · 30 KB | ✅ 3,0 s · 39 KB |

Sui fetch, wigolo e Firecrawl superano il **100% dei casi** (markitdown fallisce su Q4);
Firecrawl è il più veloce in ogni caso (2,4–4,6 s, cloud) e produce i markdown più ricchi;
Jina è competitivo ma lento su Q4; il contenuto pulito dei quattro è comparabile.

### Sessione aggiuntiva — servizi pagati testa a testa (stesso giorno)

**Firecrawl**: `npx -y firecrawl-cli@latest init --all --browser` (78,4 s) → autenticazione
OAuth via browser (nessuna API key manuale), CLI v1.19.29 installato globalmente, **33
skill installate** per claude-code/codex/opencode/ecc. (verificate in
`~/.config/opencode/skills/firecrawl-*`). Log: `raw/34-firecrawl-init.txt`.

**Tavily**: nessuna skill installata (esiste `tavily@claude-plugins-official` a catalogo, non
installata); nessun CLI ufficiale standalone → usata l'**API REST** (`POST api.tavily.com/search`,
`search_depth=basic`, `max_results=5`) con chiave fornita dall'utente.

**Exa**: nessuna skill installata; **MCP ufficiale `exa-mcp-server` v3.4.0 configurato** in
Claude Code (`~/.claude.json` → `mcpServers.exa`) e in OpenCode (`~/.config/opencode/opencode.json`
→ `mcp.exa`) con la chiave fornita dall'utente (handshake JSON-RPC verificato; file di config
fuori dal repo). Benchmark via **API REST** (`POST api.exa.ai/search`, `type=auto`,
`numResults=5`, `contents.highlights=true`) per comparabilità col protocollo degli altri.
Le chiavi Tavily/Exa sono **mai persistite nei file del repo**.

| Metrica | wigolo | Firecrawl | Tavily | Exa |
|---|---|---|---|---|
| Search (5 query, cold) | 9,9–16,6 s | 2,0–3,5 s | **1,1–1,6 s** | 1,4–3,8 s |
| Search 5/5 | ✅ | ✅ | ✅ | ✅ |
| Q1 risposta (3.1.3) | ✅ | ✅ | ✅ | ✅ (tag GitHub esplicito) |
| Q2 freschezza (18.4 corrente) | ⚠️ 18.1 | ⚠️ 18.0 | ⚠️ major 18 | ✅ **18.4 trovata** |
| Q4 fonte | manpage.me | man7.org | linux.die.net pipe2 | man7 pipe2.2.html + POSIX |
| Q5 risposta (dim 384) | ✅ | ✅ esplicito | ✅ | ✅ |
| Metadati data per risultato | ⚠️ parziali | ❌ | ⚠️ parziali | ✅ `publishedDate` |
| Trasparenza | ✅ score/telemetria/source_span | ❌ markdown + "Scrape ID" | ❌ score + URL | ⚠️ score assente, niente telemetria |
| Cache | ✅ locale | ❌ | ❌ | ❌ |
| Costo | $0 | metered (free tier) | metered (free tier) | metered (piano con chiave) |

**Verdetto servizi pagati**: parità funzionale confermata su search per **tutti e tre** —
primo test indipendente che mette wigolo a fianco di Firecrawl, Tavily ed Exa (i tre
concorrenti dichiarati nel README) sullo stesso protocollo. Firecrawl vince su scraping e
anti-bot, Tavily su velocità, **Exa su freschezza (unico a trovare la 18.4) e metadati**;
wigolo vince su trasparenza, cache e costo. Output: `query-Q*-search/firecrawl-search.txt`,
`firecrawl-scrape.md`, `tavily-search.json`, `exa-search.json`. Analisi completa:
`confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md` (§3bis).

### Risultato per query (qualità dell'informazione)

- **Q1 (tecnica)**: ✅ risposta corretta e cross-validata (Flask 3.1.3, 19/02/2026).
- **Q2 (notizia)**: ⚠️ **freshness gap su wigolo/Firecrawl/Tavily** (wigolo promuove le
  release notes **18.1** del nov 2025 con punteggio 0,94; Firecrawl la **18.0**; Tavily la
  major 18), mentre la point release corrente è la **18.4**. **Exa è l'unico dei quattro a
  trovarla** (18.4, 18.3, 18.2 con `publishedDate` nei top 5) — per le notizie è il
  riferimento misurato.
- **Q3 (concettuale)**: ✅ buona corrispondenza (backpressure async → Rust FAQ + articlei di system design).
- **Q4 (keyword esatta)**: ✅ ottima (3 man page di `pipe(2)` nei primi 3 risultati);
  Firecrawl punta a **man7.org** (canonica), Tavily a **`linux.die.net/man/2/pipe2`**, Exa a
  **man7 `pipe2.2.html`** + archlinux + POSIX.
- **Q5 (niche)**: ✅ la risposta cercata (dim 384) è verificabile nella pagina top; il punteggio
  però è relativamente basso (0,76) e i risultati 2-3 (aimodels.fyi/sourceforge) sono speculativi;
  Firecrawl la dà esplicita ("384-dimensional vector", docs Cloudflare), Tavily/Exa puntano alla HF v1.5.

### Evidenza

- `output/batch-2026-08-05/query-Q1-search/` … `query-Q5-search/` (per ogni query:
  `wigolo-search.json`, `wigolo-fetch.json`, `webfetch-markitdown.md`, `jina-reader.md`,
  `firecrawl-search.txt`, `firecrawl-scrape.md`, `tavily-search.json`, `exa-search.json`,
  `curl-bing-serp.html` (captcha), `curl-ddg-serp.html` (anomaly), `curl-mojeek-serp.html`
  (challenge), `curl-marginalia-serp.html` + `curl-marginalia-parsed-titles.txt`)
- `output/batch-2026-08-05/raw/34-firecrawl-init.txt` (installazione skill Firecrawl)
- `confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md` (analisi dettagliata, incl. §3bis servizi pagati e §6 Context7)

---

## C4-bis — Benchmark dedicato "coding docs" vs Context7 (categoria diversa)

Context7 (MCP `@upstash/context7-mcp` v3.2.5, API REST con chiave fornita dall'utente,
mai persistita) non è un motore di ricerca: è un servizio di **docs live per librerie**.
Le 5 query Q1–Q5 non sono nel suo dominio, quindi è stato eseguito un benchmark dedicato
su 5 domande di documentazione (Flask routing, sqlite-vec, FastAPI Depends, python-docx,
Playwright Python): wigolo (search+fetch) vs Context7 (resolve+docs).

| Metrica | wigolo | Context7 |
|---|---|---|
| Tempo per domanda | 14,4–17,1 s | **3,6–4,1 s** |
| Fonti ufficiali nei top | 3/5 (D1/D4 → GeeksforGeeks) | **5/5** |
| Formato | markdown pagina intera | **chunk LLM-ready** (firma+parametri+esempi) |
| Freschezza esplicita | no (fetch live sì) | **`lastUpdateDate`** (D1: 2026-08-01) |
| Costo | $0 | $0 |

**Verdetto**: per domande di API/libreria Context7 vince (4× più veloce, fonti ufficiali,
output già pronto per l'LLM) — coerente con la regola "Per coding, Context7 prima di
WebFetch" del documento teorico, ora misurata su questo setup. wigolo resta superiore per
ricerca web generale e per l'ecosistema fetch/crawl/extract/cache. Sono **complementari**:
in un agente, `query-docs` per le librerie + wigolo per il resto.
Report dedicato: `context7-docs-benchmark/REPORT-context7.md`; output per domanda in
`context7-docs-benchmark/query-D*-search/`; script `scripts/batch-context7.ps1`.

---

## C5 — Costo effettivo $0/query

### Test eseguito

Intera sessione senza alcuna API key (`env` verificato: nessuna `TAVILY_*`, `EXA_*`,
`GEMINI_*`, `OPENAI_*`, `ANTHROPIC_*`). `doctor` con tutti i provider "no key".
Configurazione LLM: `WIGOLO_LLM_PROVIDER=ollama` + `WIGOLO_LLM_MODEL=qwen3.5:4b`
(Ollama locale, `localhost:11434`).

### Risultato

- **Funzioni core (search, fetch, crawl, extract, cache, find_similar)**: funzionano
  completamente keyless. Costo effettivo $0 per query (energia elettrica esclusa). ✅
- **LLM esterno**: nessuno configurato/necessario. `research`, `agent` e `search format=answer`
  usano l'LLM solo per la sintesi; senza LLM restituiscono brief grezzi + evidenza (comportamento
  documentato nel README e confermato: con Ollama raggiungibile ma non configurato, `init`
  riportava "research/agent disabled").
- **LLM locale (Ollama)**: funziona (agent con sintesi via `qwen3.5:4b`, 23 s). Costo $0.
- **Telemetria**: opt-in disabilitata di default (`WIGOLO_TELEMETRY=1` per attivarla). ✅
- **Limite scoperto**: la sintesi di `research` va **sempre in timeout** con Ollama su questo
  hardware: `DEFAULT_TIMEOUT_MS = 60_000` è **hardcoded** in `integrations/cloud/llm/run.js`
  (nessun env per allungarlo) e il prompt di sintesi research supera i 40.000 caratteri di
  fonti → `qwen3.5:4b` non risponde entro 60 s (misurato 2/2 tentativi, anche a modello caldo).
  wigolo **etichetta onestamente** il degradamento: `local synthesis request failed … using
  heuristic fallback` e il report riporta "Summary (heuristic)". Il `brief` strutturato
  (highlights con `source_span`, key findings, cross-references) resta comunque utile.
  `agent` (prompt piccolo) non soffre del problema.

### Evidenza

- `output/batch-2026-08-05/raw/28-research-quick.txt`, `29-research-quick-warm.txt` (timeout LLM + fallback)
- `output/batch-2026-08-05/raw/30-agent.txt` (sintesi LLM ok, 23 s)
- `output/batch-2026-08-05/raw/05-doctor.txt` (providers no key, telemetria off)

---

## C6 — Cache persistente

### Test eseguito

Stessa query (`latest stable version of Flask framework`) eseguita due volte di seguito, poi
`cache stats` e `cache search` (FTS + hybrid).

### Risultato

| Misura | Prima esecuzione | Seconda esecuzione |
|---|---|---|
| Tempo wall | 16,6 s | **4,2 s** (di cui ~4 s di avvio processo; `total_time_ms: 4`) |
| Contenuto | fresco | identico, con `"cached": true` + `"cached_at"` per ogni risultato |

`cache stats` a fine batch: **27 URL, 6,13 MB** (popolati da search/fetch/crawl).
`cache search "flask latest version"` in modalità `fts` e `hybrid` restituisce i contenuti
cachati con markdown completo e `fetched_at`. La cache è persistente su disco
(`~/.wigolo`) tra processi diversi (ogni test era un processo nuovo).

### Evidenza

- `output/batch-2026-08-05/raw/06-search-q1.txt` (prima run) e `07-search-q1-cached.txt` (seconda run)
- `output/batch-2026-08-05/raw/17-cache-search-fts.txt`, `18-cache-search-hybrid.txt`, `19-cache-stats.txt`

---

## C7 — Limiti dichiarati (anti-bot, IP reputazione)

### Test eseguito

`fetch --force-refresh` su 3 siti con protezione nota + confronto curl sullo stesso URL.

### Risultato

| Sito | curl | wigolo fetch | Failure mode wigolo |
|---|---|---|---|
| `g2.com/products/trello/reviews` (Cloudflare) | 403 in 0,7 s | 9,6 s | 403 → `anti-bot challenge: escalating to browser` → `bot-protection challenge detected, polling to completion` → `challenge auto-passed but hydrated body is near-empty — labeling blocked` → JSON: `"error": "The site's bot protection served a challenge page that could not be cleared automatically"` (codice interno `blocked_by_challenge`) |
| `foxnews.com` | 200 (816 KB) | 7,1 s ✅ | nessun blocco (contenuto reale, notizie di agosto 2026) |
| `linkedin.com` | — | 4,0 s | 200 ma **solo pagina di login pubblica** (contenuto limitato; nessun label di blocco — da annotare: il contenuto "pagina di accesso" non è marcato come non-informativo) |

### Verdetto

- La **trasparenza anti-bot è confermata**: la challenge non superata produce un errore
  etichettato e un output vuoto, **non** un guscio di challenge spacciato per contenuto.
- **IP datacenter penalizzato**: non direttamente testabile (questo IP è domestico e passa
  senza sfide su foxnews; g2.com blocca chiunque via Cloudflare bot-fight, curl incluso).
  Coerente con il claim del progetto: da datacenter ci si aspettano più sfide, ma il
  comportamento di labeling è identico.
- **Osservazione aggiuntiva**: anche con IP domestico, i **motori di ricerca** (Bing/DDG/Mojeek)
  bloccano il curl raw (vedi C4) — il problema non è solo di IP datacenter.
- In `research` un altro caso è gestito: `python.libhunt.com` 403 → escalation browser →
  risultato scartato con `reason: "shell-content"` (v. `29-research-quick-warm.txt`).

### Evidenza

- `output/batch-2026-08-05/raw/31-fetch-g2.txt`, `32-fetch-foxnews.txt`, `33-fetch-linkedin.txt`

---

## Sorprese e note

1. **`npx wigolo init` è rotto su Windows per le dipendenze native** (`onnxruntime-common`/
   `onnxruntime-node` mancanti nel contesto `npx`), mentre il README lo propone come comando
   primario. Il workaround (installazione locale) è banale ma non documentato per questo caso.
2. **I motori di ricerca bloccano curl anche da IP domestico** — Bing, DuckDuckGo e Mojeek
   rispondono con captcha/anomaly/challenge a un semplice GET: la baseline "curl + parsing"
   fallisce strutturalmente, rinforzando la tesi del documento teorico (sez. 12).
3. **Timeout LLM hardcoded a 60 s** e senza override: rende la sintesi `research` inutilizzabile
   con Ollama locale su questo hardware (ma non `agent`). Il fallback euristico è ben etichettato.
4. **Freshness gap su query notizia** (Q2): rank fusion + recency boost promuovono contenuto
   vecchio (18.1 vs 18.4) quando i motori sottostanti lo fanno; il verticale `news` era
   degradato in 2 run su 3.
5. **Struttura JSON reale ≠ sample README** per `evidence_score` (componenti sotto
   `components{}`, semantica sotto `context_cosine`) e posizione di `source_span`
   (in `evidence[]`, non in `results[]`). La sostanza (decomponibilità, byte-pinning) c'è;
   chi si integra via SDK deve adeguarsi alla forma reale.
6. **Trasparenza di livello alto**: `fetch_failed`, `content_from_snippet`, `engine_pool.degraded`,
   `rejected_sources`, `cached_at`, "Summary (heuristic)" — raro vedere questo livello di onestà
   nei concorrenti commerciali.
7. **Sessione servizi pagati**: la skill di Firecrawl risultava installata solo "a catalogo" (mai
   scaricata) e senza chiave; l'init del CLI (`firecrawl-cli init --all --browser`) ha risolto
   con **auth OAuth via browser** (nessuna chiave manuale) e ha installato **33 skill** in
   claude-code/opencode ecc. Tavily non ha skill installate né CLI ufficiale: API REST a curl
   con chiave fornita dall'utente. **Exa**: MCP ufficiale `exa-mcp-server` configurato in
   Claude Code e OpenCode; benchmark via API REST con chiave fornita. Le chiavi non sono mai
   state persistite nel repo. Il benchmark ha confermato la parità funzionale di wigolo con
   **tutti e tre**, con una sorpresa: il **freshness gap sulle notizie** (Q2) colpisce wigolo,
   Firecrawl e Tavily ma **non Exa**, l'unico a trovare la point release corrente (18.4) con
   date — i servizi pagati non sono tutti uguali su questo asse.

## Conclusione — usabile in questo setup?

**Sì, per casi d'uso selezionati**, con due accorgimenti:

- **Punti di forza misurati**: search keyless su motori pubblici (5/5 query con risultati
  usabili), fetch robusto (5/5 URL, incl. pagine che markitdown non legge), crawl e extract
  strutturato di qualità alta, cache persistente che rende la ri-query istantanea, telemetria
  e labeling dei fallimenti esemplari, costo $0 reale (LLM via Ollama incluso).
- **Punti deboli misurati**: install via `npx` rotta su Windows (usare `npm install` locale);
  freshness debole su query notizia (basso affidamento per news/eventi recenti);
  sintesi `research` con LLM locale in timeout (60 s hardcoded) → meglio usare `agent` o
  il brief euristico; `watch` richiede un daemon attivo; contenuti dietro login non
  raggiungibili (LinkedIn) e challenge Cloudflare non superate etichettate ma non risolte.
- **Raccomandato per**: coding agent con budget zero, ricerca tecnica/documentazione,
  RAG personale con cache, estrazione strutturata di pagine note, monitoraggio diff.
- **Sconsigliato per**: breaking news/freshness critica, siti dietro challenge aggressive,
  volumi enterprise con bisogno di proxy residenziali.

### Comparazione con il documento teorico (sez. 18)

Le voci della sezione 18 sono ora parzialmente validabili su questo setup: il "benchmark
interno dell'autore su una singola query" è stato replicato (con strumenti diversi) su 5
query, con esito di parità **vs baseline gratuite** (curl/markitdown/Jina) e **vs Firecrawl,
Tavily ed Exa** (5/5 search, stesso protocollo — prime verifiche dirette con i servizi a
pagamento dichiarati), con la qualifica importante che **Exa è l'unico senza freshness gap
sulle notizie**. Il limite "IP datacenter penalizzato" resta
plausibile ma non verificato da IP domestico. Vedi l'aggiornamento della sezione 18.
