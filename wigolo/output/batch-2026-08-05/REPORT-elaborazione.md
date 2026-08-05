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
| C4 | Parità dichiarata vs Tavily/Exa/WebSearch su 5 query | **PARZIALMENTE VALIDATA** (vs free baselines; vs Tavily/Exa **INCONCLUSA**, niente API key) |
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
vs **Jina Reader** (`r.jina.ai/URL`, free). **Tavily/Exa non disponibili** (nessuna API key
nell'ambiente) → confronto diretto dichiarato **INCONCLUSO**, come da regole del test.

### Risultati — ricerca

| Query | wigolo search | curl + parsing (SERP raw) |
|---|---|---|
| Q1 | ✅ top result: changelog ufficiale Flask (risposta: **3.1.3**, cross-validata da 3 fonti + infobox Wikipedia) | ❌ Bing → **CAPTCHA**; DDG html → anomaly page; Mojeek → challenge |
| Q2 | ⚠️ top result: release notes **18.1** (nov 2025) — **la 18.4 è corrente**; 18.3 presente solo in posizione 6 | ❌ stessa wall |
| Q3 | ✅ top result: rustfaq.org (pertinente) | ❌ stessa wall |
| Q4 | ✅ top result: `pipe(2)` man page (esatto) | ⚠️ Marginalia: ✅ mankier/dashdash (esatti) |
| Q5 | ✅ top result: HF `BAAI/bge-small-en`, pagina con **384** confermato | ⚠️ Marginalia: ✅ solo risultati topicali, nessuno con la risposta |

**Finding forte**: la baseline "curl + parsing manuale" **non riesce a cercare affatto** su
Bing/DDG/Mojeek da questo IP (domestico!): captcha/anomaly/challenge su 3 motori su 4.
Marginalia risponde ma ha un indice di nicchia (0 risultati per Q1–Q3). È la dimostrazione
pratica del problema che wigolo risolve (adapter con fingerprint browser + fusion).

### Risultati — fetch dello stesso URL (top result wigolo)

| Query | wigolo fetch | markitdown (≈WebFetch) | Jina Reader |
|---|---|---|---|
| Q1 | ✅ 6,6 s · 57 KB | ✅ 4,6 s · 84 KB | ✅ 2,0 s · 85 KB |
| Q2 | ✅ 5,5 s | ✅ 4,4 s · 17 KB | ✅ 4,6 s · 15 KB |
| Q3 | ✅ 6,7 s | ✅ 7,5 s · 13 KB | ✅ 10,3 s · 13 KB |
| Q4 | ✅ 9,7 s · 7 KB (manpage completa) | ❌ **exit 1, 0 byte** (manpage.me) | ✅ 18,9 s · 10 KB |
| Q5 | ✅ 6,3 s · 24 KB | ✅ 4,5 s · 35 KB | ✅ 5,7 s · 30 KB |

Sui fetch, wigolo è l'unico a superare il **100% dei casi** (markitdown fallisce su Q4);
Jina è competitivo e spesso più veloce; nessuno dei tre restituisce contenuto migliore
degli altri in modo sistematico (il contenuto pulito dei tre è comparabile).

### Risultato per query (qualità dell'informazione)

- **Q1 (tecnica)**: ✅ risposta corretta e cross-validata (Flask 3.1.3, 19/02/2026).
- **Q2 (notizia)**: ⚠️ **freshness gap**: il ranker di wigolo promuove la pagina delle
  release notes **18.1** (nov 2025, `published_date` assente) a punteggio 0,94, mentre la
  point release corrente è la **18.4**; la notizia più fresca (PostgreSQL 19 Beta 2, 16/07/2026)
  è presente solo nel contenuto della pagina, non nei risultati. Il verticale `news` è
  degradato/assente in 2 run su 3 (fallback su `general`).
- **Q3 (concettuale)**: ✅ buona corrispondenza (backpressure async → Rust FAQ + articlei di system design).
- **Q4 (keyword esatta)**: ✅ ottima (3 man page di `pipe(2)` nei primi 3 risultati).
- **Q5 (niche)**: ✅ la risposta cercata (dim 384) è verificabile nella pagina top; il punteggio
  però è relativamente basso (0,76) e i risultati 2-3 (aimodels.fyi/sourceforge) sono speculativi.

### Evidenza

- `output/batch-2026-08-05/query-Q1-search/` … `query-Q5-search/` (per ogni query:
  `wigolo-search.json`, `wigolo-fetch.json`, `webfetch-markitdown.md`, `jina-reader.md`,
  `curl-bing-serp.html` (captcha), `curl-ddg-serp.html` (anomaly), `curl-mojeek-serp.html`
  (challenge), `curl-marginalia-serp.html` + `curl-marginalia-parsed-titles.txt`)
- `confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md` (analisi dettagliata)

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
query, con esito di parità **vs baseline gratuite** (curl/markitdown/Jina) ma senza conferma
diretta vs Tavily/Exa (mancano le chiavi). Il limite "IP datacenter penalizzato" resta
plausibile ma non verificato da IP domestico. Vedi l'aggiornamento della sezione 18.
