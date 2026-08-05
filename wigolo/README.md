# wigolo — test diretto su questo setup

> Test indipendente e documentato di [wigolo](https://github.com/KnockOutEZ/wigolo)
> (v0.2.1, public beta, AGPL-3.0) eseguito il **5 agosto 2026** su Windows 11
> (AMD Ryzen 7 8845HS, 62 GB RAM, RTX 4060 Laptop 8 GB VRAM, Node 24.16.0).
> Inquadramento teorico: [`ai-io/come-recuperano-informazioni-web-gli-agenti.md`](../ai-io/come-recuperano-informazioni-web-gli-agenti.md)
> (sez. 11, 12, 13, 16, 18).

## Cos'è wigolo (in sintesi)

MCP server + REST + SDK (TypeScript/Python) local-first che espone 10 tool
(`search`, `fetch`, `crawl`, `extract`, `cache`, `find_similar`, `research`, `agent`,
`diff`, `watch`) con **nessuna API key per le funzioni core**, ~1,5 GB di modelli locali
e costo $0/query. Concorrente dichiarato di Firecrawl + Tavily + Exa combinati.

## Claim verificate (esiti sintetici)

| # | Claim | Esito | Dettaglio |
|---|-------|-------|-----------|
| C1 | Installabile su Windows 11 + Node ≥ 20 | **PARZIALMENTE VALIDATA** | `npx wigolo init` fallisce su reranker/embeddings (`onnxruntime-*` mancanti nel contesto npx); install locale + `warmup --all` + `doctor` OK |
| C2 | 10 tool funzionanti, < 60 s/query | **VALIDATA** | Tutti i tool rispondono con JSON strutturato; `search` ≤ 16,6 s; eccezioni: crawl 5 pagine 67,8 s e research 65–68 s (operazioni multi-step) |
| C3 | Output trasparente (`evidence_score`, `source_span`, fallimenti etichettati) | **VALIDATA** | Tutti i marker presenti, ma struttura reale ≠ sample README (`components{}`; `source_span` in `evidence[]`) |
| C4 | Parità vs Tavily/Exa/WebSearch | **VALIDATA** | Su 5 query: wigolo ≥ baseline gratuite (curl/markitdown/Jina) e **parità confermata testa a testa vs Firecrawl, Tavily ed Exa** (5/5 search per tutti e quattro; i servizi più veloci — Tavily 1,1–1,6 s —, wigolo più trasparente e $0); **Exa è l'unico senza freshness gap** sulle notizie (trova la 18.4 corrente, gli altri no) |
| C5 | $0/query, nessuna credenziale | **VALIDATA** | Core interamente keyless; LLM opzionale via Ollama locale (gratis); telemetria opt-in off |
| C6 | Cache persistente | **VALIDATA** | Seconda query identica: 16,6 s → 4,2 s (`cached: true`); `cache stats` con 27 URL |
| C7 | Limiti dichiarati (anti-bot) | **VALIDATA** | g2.com: 403 → escalation browser → errore etichettato `blocked_by_challenge`, mai silenzio |

## Documenti

| File | Contenuto |
|---|---|
| [`installazione.md`](installazione.md) | Log di installazione commentati (init → warmup → doctor), workaround npx, ingombro disco |
| [`output/batch-2026-08-05/REPORT-elaborazione.md`](output/batch-2026-08-05/REPORT-elaborazione.md) | Report completo C1–C7: test, risultati, evidenze, sorprese, conclusione |
| [`confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md`](confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md) | A/B su 5 query: wigolo vs curl+parsing vs WebFetch-equivalente (markitdown) vs Jina Reader **vs Firecrawl, Tavily ed Exa** (+ §6 benchmark dedicato vs Context7) |
| `output/batch-2026-08-05/query-Q*-search/` | Output di ogni tool per le 5 query di confronto |
| `output/batch-2026-08-05/raw/` | Log grezzi (init, warmup, doctor, 10 tool, research/agent, C7) |
| `scripts/batch-tools.ps1` | Script riproducibile del batch dei 10 tool |
| `node-test/` | Installazione locale (`npm install wigolo`) usata per i test — vedere sotto |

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

## Verdetto in una riga

Usabile in produzione per casi **non news-critical**: ricerca/fetch/crawl/extract/cache
keyless di qualità buona e trasparenza esemplare, a patto di installare via `npm install`
locale e di non affidarsi a wigolo per freschezza di notizie o per siti dietro challenge
aggressive (li supera solo con IP domestici puliti, e comunque non sempre). I confronti
testa a testa con Firecrawl, Tavily ed Exa (sessioni aggiuntive) confermano la parità
funzionale su search: i servizi cloud vincono su velocità (Tavily 1,1–1,6 s), scraping/anti-bot
(Firecrawl) e **freshness (Exa, unico a trovare la point release corrente)**; wigolo vince
su trasparenza, cache persistente e costo $0. Per query notizia: usare Exa, non wigolo.
Per domande di **docs di librerie**: usare **Context7** (benchmark dedicato: 4× più veloce,
fonti ufficiali, output LLM-ready) — wigolo resta per il web generale.

## Stato rispetto al documento teorico

La sezione 18 di `ai-io/come-recuperano-informazioni-web-gli-agenti.md` dichiarava le
asserzioni di parità "non validate da test indipendente": questo batch le trasforma in
esiti misurabili (tabella sopra). Il documento teorico è stato aggiornato di conseguenza.
