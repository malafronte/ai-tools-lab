# wigolo — test diretto, benchmark e guida all'uso negli agenti

## Introduzione: cos'è wigolo

[wigolo](https://github.com/KnockOutEZ/wigolo) è un **MCP server + REST API + SDK**
(TypeScript e Python) che dà a un agente AI "una superficie unica per tutto ciò che è
web": **ricerca, fetch, crawl, estrazione strutturata, cache persistente, ricerca di
simili, research e loop di raccolta autonomi** — dieci tool in un unico processo locale.

Il modello è **local-first**: le funzioni core (search, fetch, crawl, extract, cache,
find_similar) non richiedono **nessuna API key**, nessun dato esce dalla macchina
(tutto vive in `~/.wigolo/`), e il costo è **$0 per query**. Le parti "costose" che i
servizi cloud fatturano — ranking, embeddings, browser headless — girano sull'hardware
dell'utente: il download iniziale è di circa **1,5 GB** (misurati ~1,4 GB: 222 MB di
modelli e cache in `~/.wigolo/` più ~1,17 GB di browser engine nella cache condivisa di
Playwright). Il progetto è **AGPL-3.0**, in **public beta** (v0.2.1 al momento del test)
e si dichiara concorrente di **Firecrawl + Tavily + Exa combinati**.

### Cosa offre (i 10 tool)

| Tool | Funzione |
|---|---|
| `search` | Ricerca multi-motore (18 adapter diretti) con rank fusion, reranker ML locale e punteggio per risultato decomponibile (`evidence_score`) |
| `fetch` | Lettura di un URL con escalation automatica da HTTP a browser headless su anti-bot/SPA; markdown pulito, PDF, sezioni, screenshot |
| `crawl` | Crawl multi-pagina (BFS, DFS, sitemap, map-only) con rate limit per dominio e rispetto di `robots.txt` |
| `extract` | Dati strutturati da una pagina: tabelle, metadata, JSON-LD, named schema (Article, Recipe, Product…) o JSON Schema custom |
| `cache` | Query su tutto ciò che è già stato visto: ricerca keyword (FTS) o ibrida semantica, statistiche, pulizia, rilevamento modifiche |
| `find_similar` | Pagine simili a un URL o a un concetto, via fusione keyword + semantica + web live |
| `research` | Scomposizione di una domanda → sotto-query in parallelo → fetch fonti → sintesi citata (LLM opzionale) |
| `agent` | Loop autonomo plan → search → fetch → extract → synthesize, con budget di tempo e schema di output opzionale |
| `diff` | Confronto di una pagina con la sua copia in cache (o di due testi inline) |
| `watch` | Monitoraggio programmato di una pagina con notifica a webhook quando cambia |

Ogni tool è disponibile anche da terminale (`wigolo search "..." --json`), via REST
(`wigolo serve` su `127.0.0.1:3333`), e attraverso gli SDK (pacchetto npm `wigolo-sdk`,
pacchetto PyPI `wigolo`) e i wrapper per framework (LangChain, CrewAI, LlamaIndex,
Vercel AI SDK).

### Inquadramento teorico

Il documento orizzontale
[`ai-io/come-recuperano-informazioni-web-gli-agenti.md`](../ai-io/come-recuperano-informazioni-web-gli-agenti.md)
(sez. 11, 12, 13, 16, 18) colloca wigolo nel mercato dei servizi di retrieval per agenti
(Firecrawl, Exa, Tavily, Context7, Jina) e ne dichiarava, prima di questo lavoro, le
asserzioni di parità come **non validate da test indipendente**. Questo repository
contiene quel test.

---

## Documentazione del test in questo repo

| Documento | Contenuto |
|---|---|
| [`installazione.md`](installazione.md) | Log di installazione commentati (`init` → `warmup` → `doctor`), workaround per Windows, ingombro su disco |
| [`pool-motori.md`](pool-motori.md) | Pool dei motori di ricerca: quali consegnano risultati davvero (non solo quali sono registrati), le tre leve testate — chiave Brave, PAT GitHub, feed RSS — e i bug trovati (18 ottobre 2026) |
| [`output/batch-2026-08-05/REPORT-elaborazione.md`](output/batch-2026-08-05/REPORT-elaborazione.md) | Report completo delle claim C1–C7: test eseguiti, risultati, evidenze, sorprese, conclusione |
| [`confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md`](confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md) | Benchmark A/B su 5 query contro curl+parsing, WebFetch-equivalente (markitdown), Jina Reader, Firecrawl, Tavily ed Exa, più il benchmark dedicato vs Context7 |
| [`output/batch-2026-08-05/context7-docs-benchmark/REPORT-context7.md`](output/batch-2026-08-05/context7-docs-benchmark/REPORT-context7.md) | Benchmark dedicato "coding docs": wigolo vs Context7 su 5 domande di documentazione di librerie |
| `output/batch-2026-08-05/query-Q*-search/` | Output di ogni tool per le 5 query di confronto |
| `output/batch-2026-08-05/raw/` | Log grezzi (installazione, 10 tool, research/agent, C7) |
| [`output/batch-2026-10-18/`](output/batch-2026-10-18/) | Misura del pool dei motori (18 ottobre 2026): report del probe prima e dopo la configurazione dei feed RSS, con confronto dei delta per motore |
| `scripts/batch-tools.ps1` · `scripts/batch-context7.ps1` | Script riproducibili dei batch |
| `scripts/wigolo-engine-probe.ps1` · `scripts/wigolo-rss-poll.mjs` · `scripts/wigolo-set-engine-keys.ps1` | Probe di liveness del pool motori (con confronto su baseline), primer dei feed RSS e utilità per le chiavi motore |
| `node-test/` | Installazione locale (`npm install wigolo`) usata per i test |

---

## Verdetto onesto: wigolo mantiene le promesse?

**Sì, in generale: a costo zero wigolo pareggia con gli strumenti a pagamento sul caso
d'uso che gli è proprio — il retrieval web generico per agenti.** Il benchmark
indipendente su 5 query (tecnica, notizia, concettuale, keyword esatta, niche) ha dato
**5/5 risultati usabili** sia a wigolo sia a Firecrawl, Tavily ed Exa, con la stessa
qualità di informazione sulle risposte verificabili (versione stabile di Flask, man page
di `pipe(2)`, dimensione degli embeddings BGE). wigolo è l'unico dei quattro a farlo
**senza chiavi, con cache persistente e con telemetria completa** (motori, punteggi
decomponibili, provenienza byte-pinned dei passaggi). La trasparenza dell'output è
superiore a quella di tutti i concorrenti testati: nessuno di loro espone qualcosa di
paragonabile a `evidence_score` e `source_span`.

**Con le eccezioni che vanno dichiarate, perché il pareggio non è assoluto:**

- **Freschezza delle notizie — Exa è migliore.** Su una query notizia (punto release
  corrente di PostgreSQL 18), wigolo, Firecrawl e Tavily hanno tutti promosso contenuti
  datati (rispettivamente 18.1, 18.0 e l'annuncio della major 18) mentre **Exa è stato
  l'unico a trovare la release corrente (18.4) con la data di pubblicazione**. Per query
  news-critical, il riferimento misurato è Exa, non wigolo.
- **Documentazione di librerie — Context7 è su un altro livello.** Sul benchmark dedicato
  "coding docs" (Flask routing, sqlite-vec, FastAPI, python-docx, Playwright), Context7
  è risultato ~4× più veloce (3,6–4,1 s contro 14,4–17,1 s), con fonti sempre ufficiali
  (wigolo 2 volte su 5 è finito su GeeksforGeeks) e output già strutturato per l'LLM
  (firma API, parametri, esempi). Per domande di libreria, Context7 vince.
- **Velocità — i servizi cloud sono più rapidi.** Search di wigolo a freddo: 9,9–16,6 s
  contro 1,1–1,6 s di Tavily, 1,4–3,8 s di Exa, 2,0–3,5 s di Firecrawl. Con la cache
  warm di wigolo (ri-query istantanea) il divario si riduce molto, ma sulla prima
  chiamata il cloud è più veloce.
- **Anti-bot — solo base.** Un IP domestico pulito passa su molti siti (Fox News,
  LinkedIn pubblico), ma le challenge aggressive non si risolvono (g2.com → errore
  etichettato `blocked_by_challenge`). Un IP datacenter è penalizzato, come dichiarato
  dal progetto. Firecrawl, con la sua infrastruttura, è più robusto.
- **Installazione su Windows — da sistemare.** Il percorso ufficiale `npx wigolo init`
  fallisce su reranker/embeddings (dipendenze `onnxruntime-*` mancanti nel contesto
  `npx`); l'installazione locale (`npm install wigolo` + `wigolo warmup --all`) risolve
  tutto e `doctor` riporta Overall OK. Da segnalare agli autori.

**In sintesi**: wigolo è uno strumento valido e affidabile per il retrieval web generico
a costo zero, con una trasparenza che i concorrenti non hanno; non è la scelta giusta per
notizie fresche (Exa), né per documentazione di librerie (Context7), né per siti dietro
challenge aggressive (Firecrawl). Per tutto il resto — ricerca tecnica e concettuale,
fetch di pagine note, estrazione strutturata, crawl, cache — pareggia con i servizi a
pagamento spendendo $0.

### Esiti delle claim C1–C7

| # | Claim | Esito |
|---|-------|-------|
| C1 | Installabilità su Windows 11 + Node ≥ 20 (`npx wigolo init` + `doctor` healthy) | **PARZIALMENTE VALIDATA** — `npx init` fallisce su reranker/embeddings (dipendenze `onnxruntime-*` mancanti nel contesto npx); install locale + `warmup --all` + `doctor` OK |
| C2 | Funzionamento dei 10 tool (< 60 s per query, output conforme al README) | **VALIDATA** — tutti i tool rispondono con JSON strutturato; `search` ≤ 16,6 s; crawl di 5 pagine (67,8 s) e `research` (65–68 s) superano i 60 s perché operazioni multi-step |
| C3 | Trasparenza dell'output (`evidence_score` decomponibile, `source_span`, fallimenti etichettati) | **VALIDATA** — tutti i marker presenti, ma struttura reale diversa dal sample del README (`components{}`, `source_span` in `evidence[]`) |
| C4 | Parità dichiarata vs Tavily/Exa/WebSearch su 5 query | **VALIDATA** — parità 5/5 vs Firecrawl, Tavily ed Exa; **Exa migliore su freshness**, Context7 migliore su docs di librerie (benchmark dedicato) |
| C5 | Costo effettivo $0/query, nessuna credenziale per le funzioni core | **VALIDATA** — core interamente keyless; LLM opzionale via Ollama locale (gratis); timeout fisso di 60 s sulla sintesi di `research` |
| C6 | Cache persistente: seconda query identica istantanea, `cache stats` con hit | **VALIDATA** — 16,6 s → 4,2 s con `cached: true`; 27 URL / 6,13 MB in cache a fine batch |
| C7 | Limiti dichiarati: siti protetti etichettati, non silenzio | **VALIDATA** — g2.com: 403 → escalation browser → errore etichettato; mai challenge spacciata per contenuto |

---

## Usare wigolo in Claude Code e OpenCode

wigolo è pensato per coprire i casi in cui i tool nativi non bastano — in primo
luogo la **ricerca web senza un URL specifico**, poi il fetch di pagine che
`WebFetch`/`curl` non leggono (SPA, anti-bot, PDF, sezioni) e l'ecosistema
extract/crawl/cache. Per una pagina statica con URL noto, il fetch nativo resta la
scelta migliore: nel benchmark i problemi dei tool nativi emergono proprio quando si
passa dalla lettura di una pagina nota alla ricerca (i motori bloccano le richieste
scriptate) e alle pagine difficili.

### Configurazione MCP

**Claude Code** — nel file `~/.claude.json`, dentro `mcpServers`:

```json
{
  "mcpServers": {
    "wigolo": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "wigolo", "mcp"],
      "env": {}
    }
  }
}
```

**OpenCode** — nel file `~/.config/opencode/opencode.json` (o `opencode.json` del
progetto), dentro `mcp`:

```json
{
  "mcp": {
    "wigolo": {
      "type": "local",
      "command": ["npx", "-y", "wigolo", "mcp"],
      "enabled": true
    }
  }
}
```

**Nota per Windows** (documentata in [`installazione.md`](installazione.md)): il
percorso `npx -y wigolo` può fallire nella risoluzione delle dipendenze native nel
contesto `npx`. La configurazione robusta punta all'installazione locale, senza
path assoluti hardcoded nella config: si crea uno **shim nel PATH** che usa la
variabile `%USERPROFILE%` per trovare la home dell'utente. In
`%USERPROFILE%\.local\bin\wigolo-mcp.cmd` (cartella già nel PATH di default su
questa macchina):

```cmd
@echo off
node "%USERPROFILE%\source\repos\ai-tools-lab\wigolo\node-test\node_modules\wigolo\dist\index.js" %*
```

Poi la config MCP non contiene alcun percorso: basta il nome dello shim.

```json
{
  "mcpServers": {
    "wigolo": {
      "type": "stdio",
      "command": "wigolo-mcp",
      "args": ["mcp"],
      "env": {}
    }
  }
}
```

I runtime MCP (Claude Code e OpenCode) eseguono i command con spawn diretto, senza
shell: le variabili d'ambiente (`%USERPROFILE%`, `~`) **non vengono espanse dentro
la config** — vanno usate dentro lo shim, non nel JSON. Se il repository viene
spostato, si aggiorna solo il percorso dentro lo shim.

**Lo shim è condiviso da tutti gli agenti.** Su questa macchina DSH
(`~/.dsh/profiles/desktop/cordis.patch.yml`), Codex (`~/.codex/config.toml`), OpenCode
(`~/.config/opencode/opencode.json`) e Claude Code (`~/.claude.json`) invocano lo stesso
`wigolo-mcp`, quindi condividono installazione e data dir `~/.wigolo/`. Ne segue una regola
operativa: **una configurazione scritta in `~/.wigolo/`** (chiavi motore in `config.json`,
feed RSS in `rss-feeds.json`) **vale per tutti e quattro**, mentre una variabile d'ambiente
messa nella config di un solo agente vale solo per quello. Formato dei file e vincoli
(BOM, array top-level, denylist dei segreti) in [`pool-motori.md`](pool-motori.md), sez. 6.

Dopo la configurazione, riavviare la sessione dell'agente: i tool appariranno con il
prefisso `wigolo_*` (es. `wigolo_search`, `wigolo_fetch`, `wigolo_extract`).

### Casi d'uso: quando l'agente deve usare wigolo

La regola di fondo è la stessa dell'albero di decisione del documento teorico
(sez. 16): **partire dal tool nativo** — se `WebFetch` o `curl` risolvono, sono la
scelta migliore (gratis, immediati, zero latenza di processo). wigolo interviene
quando il nativo non basta. Il caso d'uso primario di wigolo è la **ricerca senza un
URL specifico**: è lì che curl/WebFetch non possono fare nulla e i motori di ricerca
bloccano le richieste scriptate (misurato nel benchmark: Bing, DuckDuckGo e Mojeek
rispondono con captcha/challenge a un semplice GET).

**Usare il tool nativo (`WebFetch`/`curl`) quando:**

- Si ha già **un URL esatto** di una **pagina statica** (HTML server-side) e serve
  solo leggerla: il fetch nativo è sufficiente e più rapido.

**Usare wigolo (prefisso `wigolo_*`) quando:**

1. **Serve cercare senza conoscere l'URL** — `wigolo_search` (18 motori + rank fusion).
   È il caso d'uso principale: i tool nativi non cercano.
2. **La pagina nota non si legge col nativo** — `wigolo_fetch`: SPA/JS rendering
   automatico, anti-bot con escalation al browser, PDF, sezioni, pagine che il
   fetch semplice fallisce (nel benchmark markitdown/WebFetch è fallito 1 URL su 5
   che wigolo ha letto). Utile anche per il **riuso**: la seconda richiesta dello
   stesso URL viene servita dalla cache.
3. **Serve estrarre dati strutturati** — `wigolo_extract`: tabelle, JSON-LD, named
   schema, JSON Schema custom.
4. **Serve un sito intero o molte pagine** — `wigolo_crawl`.
5. **La stessa domanda torna più volte** — `wigolo_cache`: la seconda query è
   istantanea e funziona anche offline.
6. **Servono pagine correlate** — `wigolo_find_similar`.
7. **Serve una risposta sintetizzata con citazioni** — `wigolo_research` o
   `wigolo_agent` (con `WIGOLO_LLM_PROVIDER=ollama` per la sintesi locale gratuita).

**Non usare wigolo quando:**

- La domanda riguarda la **documentazione di una libreria** → usare Context7
  (`query-docs`): più veloce, fonti ufficiali, output già pronto per l'LLM.
- Serve **freschezza di notizie** (eventi recenti, release correnti) → usare Exa
  (`search` con highlights): è l'unico dei quattro testati a trovare la release
  corrente.
- La pagina è **dietro login o challenge aggressive** → la challenge viene etichettata
  (`blocked_by_challenge`) ma non risolta; servono sessione autenticata o proxy.

### Istruzioni per AGENTS.md / CLAUDE.md

Blocco pronto da incollare (in `AGENTS.md` per OpenCode, in `CLAUDE.md` per Claude Code):

```markdown
## Recupero di informazioni dal web

Ordine di preferenza:

1. `WebFetch` / `curl` — URL già noto, pagina statica: è il default, il fetch
   nativo basta e costa zero.
2. `wigolo_search` — non conosco l'URL e serve cercare: è il caso d'uso
   principale di wigolo (i motori bloccano le richieste scriptate, i tool
   nativi non cercano).
3. `wigolo_fetch` — URL noto ma la pagina non si legge col nativo (SPA/JS,
   anti-bot, PDF, sezioni) o serve il riuso dalla cache.
4. `wigolo_extract` — dati strutturati (tabelle, JSON-LD, schema JSON) da una
   pagina nota.
5. `wigolo_crawl` — molte pagine di un sito.
6. `wigolo_cache` — ri-query della stessa domanda (istantanea, offline).
7. `wigolo_research` / `wigolo_agent` — domande composite con sintesi citata.
8. `wigolo_diff` / `wigolo_watch` — cosa è cambiato su una pagina.

Eccezioni (strumenti dedicati, non wigolo):
- Documentazione di una libreria/framework → Context7 (`query-docs`).
- Notizie recenti / release correnti → Exa (`exa_search`, freshness superiore).

Note sull'output di wigolo: ogni risultato ha `evidence_score` (punteggio
decomponibile) e `source_span` (posizione byte-pinned dell'estratto); i fallimenti
sono etichettati (es. `blocked_by_challenge`): riportare l'etichetta, non
riprovare in loop.
```

---

## Setup riproducibile

```powershell
# 1. installazione locale (evita il bug di risoluzione dipendenze di `npx`)
mkdir wigolo/node-test; cd wigolo/node-test
npm install wigolo --no-audit --no-fund
npx wigolo warmup --all          # browser + reranker + embeddings
npx wigolo doctor                # atteso: Overall OK

# 2. (opzionale) LLM locale per research/agent
$env:WIGOLO_LLM_PROVIDER = "ollama"
$env:WIGOLO_LLM_MODEL     = "qwen3.5:4b"

# 3. uso one-shot (equivalenti al binario `wigolo`)
node node_modules\wigolo\dist\index.js search "query" --json
```

---

## Stato rispetto al documento teorico

La sezione 18 di
[`ai-io/come-recuperano-informazioni-web-gli-agenti.md`](../ai-io/come-recuperano-informazioni-web-gli-agenti.md)
dichiarava le asserzioni di parità "non validate da test indipendente": questo batch
le ha trasformate in esiti misurabili (tabella C1–C7 sopra) e il documento teorico è
stato aggiornato di conseguenza (sez. 11, 16 e 18). In una riga: **wigolo mantiene le
promesse sul retrieval web generico a $0; per notizie fresche usare Exa, per
documentazione di librerie usare Context7.**
