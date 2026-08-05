# Confronto A/B — wigolo vs WebFetch vs curl vs Jina Reader vs Firecrawl vs Tavily vs Exa (5 query)

> Batch del 5 agosto 2026, Windows 11, Node 24.16.0. Output grezzi in
> `output/batch-2026-08-05/query-Q*-search/`.
>
> **Nota metodologica**: il "WebFetch nativo" di questo runtime non è invocabile da
> script; viene usato come equivalente **markitdown 0.1.6** (stessa pipeline di
> riferimento: HTTP GET + conversione HTML→markdown, senza JS).
>
> **Firecrawl, Tavily ed Exa sono stati aggiunti al confronto** nella sessione successiva
> (stesso giorno): Firecrawl via skill ufficiale (`npx -y firecrawl-cli@latest init
> --all --browser`, CLI v1.19.29, auth OAuth); Tavily via **API REST** (POST
> `api.tavily.com/search`, `search_depth=basic`, chiave fornita dall'utente); Exa via
> **API REST** (POST `api.exa.ai/search`, `type=auto`, `numResults=5`,
> `contents.highlights=true`, chiave fornita dall'utente — mai scritte nei file del
> repo; per Tavily/Exa solo il prefisso del tipo di chiave è citato qui). Per la
> comparabilità, stesso protocollo e **stesse 5 query e stessi URL**.

## Le 5 query (identiche per tutti i tool)

| # | Tipologia | Query |
|---|---|---|
| Q1 | Tecnica | `latest stable version of Flask framework` |
| Q2 | Notizia | `PostgreSQL 18 latest point release news` |
| Q3 | Concettuale | `how to handle backpressure in async pipelines` |
| Q4 | Keyword esatta | `EINVAL pipe2 linux man page` |
| Q5 | Niche | `BGE-small-en-v1.5 embedding model dimension` |

## 1. Ricerca: chi trova gli URL?

| Query | wigolo `search` | curl + parsing (SERP) | Firecrawl `search` | Tavily `search` | Exa `search` |
|---|---|---|---|---|---|
| Q1 | ✅ changelog ufficiale Flask in cima; risposta corretta (3.1.3) | ❌ **Bing → CAPTCHA** · DDG html → anomaly page · Mojeek → challenge · Marginalia → 0 risultati | ✅ PyPI + docs 3.1.x (3.1.3 nel contenuto) | ✅ Wikipedia Flask + docs 3.1.x + GitHub releases | ✅ docs ufficiali + **GitHub tag "pallets/flask at 3.1.3"** (risposta esplicita nel titolo) |
| Q2 | ⚠️ top = release notes **18.1** (nov 2025); la **18.4** è corrente (freshness gap) | ❌ idem | ⚠️ top = release notes **18.0** (sett 2025, peggio) | ⚠️ top = "PostgreSQL 18 Released!" (sett 2025); nessuna point release nei top 5 | 🏆 **18.4 trovata** (14/05/2026) + 18.3, 18.2 con date nei top 5 |
| Q3 | ✅ rustfaq.org (pertinente) | ❌ idem | ✅ medium + dagster (ottimi) | ✅ CodeSignal + medium node.js streams + zendesk engineering (molto pertinenti) | ✅ palakorn + dev.to + aiohttp/asyncpg (molto pertinenti, 2026) |
| Q4 | ✅ `pipe(2)` man page (esatto) | ⚠️ Marginalia: ✅ mankier/dashdash (esatti) | ✅ man7.org (fonte canonica) | ✅ **`linux.die.net/man/2/pipe2`** (il più preciso: targeta `pipe2` e non solo `pipe`) | ✅ **man7 `pipe2.2.html`** + archlinux + POSIX (opengroup) |
| Q5 | ✅ HF `BAAI/bge-small-en`; pagina con la risposta (dim 384) | ⚠️ Marginalia: solo risultati topicali, senza risposta | ✅ HF + Cloudflare docs ("384-dimensional") | ✅ HF `bge-small-en-v1.5` + pagina "Finding embedding dimensions" | ✅ HF `bge-small-en-v1.5` + Cloudflare docs + Xinference |

**Lettura**: su 4 motori testati, **3 bloccano il curl raw** (captcha/anomaly/challenge)
persino da IP domestico; Marginalia (indice indipendente di nicchia) risponde ma non copre
le query tecniche/conceptual. La baseline "fai da te" non è solo scomoda: **non funziona**.
wigolo, Firecrawl, Tavily ed Exa ottengono 5/5 set di risultati usabili. **Freshness**:
su Q2 il gap (18.4 corrente non trovata) colpisce wigolo (18.1), Firecrawl (18.0) e Tavily
(major 18), ma **non Exa**, che è l'unico a restituire le point release correnti con date.

## 2. Fetch dello stesso URL (top result wigolo): chi legge la pagina?

| Query | wigolo `fetch` | WebFetch-equiv (markitdown) | Jina Reader (`r.jina.ai`) | Firecrawl `scrape` |
|---|---|---|---|---|
| Q1 | ✅ 6,6 s · 57 KB | ✅ 4,6 s · 84 KB | ✅ 2,0 s · 85 KB | ✅ 2,6 s · 92 KB |
| Q2 | ✅ 5,5 s | ✅ 4,4 s · 17 KB | ✅ 4,6 s · 15 KB | ✅ 2,4 s · 18 KB |
| Q3 | ✅ 6,7 s | ✅ 7,5 s · 13 KB | ✅ 10,3 s · 13 KB | ✅ 4,6 s · 14 KB |
| Q4 | ✅ 9,7 s · 7 KB | ❌ **fallisce** (exit 1, 0 byte su manpage.me) | ✅ 18,9 s · 10 KB | ✅ 2,7 s · 13 KB |
| Q5 | ✅ 6,3 s · 24 KB | ✅ 4,5 s · 35 KB | ✅ 5,7 s · 30 KB | ✅ 3,0 s · 39 KB |
| **Totale** | **5/5** | 4/5 | 5/5 | **5/5** |

**Lettura**: parità sostanziale sulla qualità del markdown (le quattro pipeline puliscono
bene). wigolo e Firecrawl sono gli unici con 5/5 (gestiscono URL anomali come
`manpage.me/index.cgi?q=…` che fa fallire markitdown); Firecrawl è il più veloce in ogni
caso (2,4–4,6 s, cloud) con i markdown più ricchi (Q1: 92 KB, Q5: 39 KB); Jina è
competitivo ma lento su Q4 (18,9 s); nessuno vince sistematicamente sulla qualità.

## 3. Qualità dell'informazione (verità di riferimento nota)

| Query | Risposta attesa | wigolo la produce? | Firecrawl la produce? | Tavily la produce? | Exa la produce? |
|---|---|---|---|---|---|
| Q1 | Flask 3.1.3 (19/02/2026) | ✅ sì, cross-validata: changelog ufficiale + releasealert.dev + infobox Wikipedia estratta via `extract` | ✅ sì: PyPI (Released Feb 18, 2026) + docs 3.1.x con "Version 3.1.3" nel contenuto scraped | ✅ sì (fonti corrette: docs 3.1.x + GitHub releases; 3.1.3 derivabile dalle pagine) | ✅ sì, la più esplicita: tag GitHub "pallets/flask at 3.1.3" |
| Q2 | PostgreSQL 18.x corrente (18.4) | ⚠️ no: promuove la pagina 18.1 (0,94) e mette 18.3 in posizione 6; la 18.4 non compare nei top 15 | ⚠️ no, **peggio**: il top result è la pagina release notes **18.0** (sett 2025) | ⚠️ no: top = annuncio della **major 18** (sett 2025); nessuna point release 18.1–18.4 nei top 5 | ✅ **sì: 18.4 (14/05/2026) al 3° posto** + 18.3, 18.2, docs release-18-4 nei top 5 — l'unico dei quattro |
| Q3 | Spiegazione backpressure async | ✅ sì (Rust FAQ, articoli di system design) | ✅ sì (medium "backpressure explained" + dagster con esempio Python) | ✅ sì, molto pertinenti (CodeSignal, node.js streams, zendesk engineering) | ✅ sì, molto pertinenti (palakorn, dev.to, aiohttp/asyncpg) |
| Q4 | man page di `pipe(2)` con EINVAL | ✅ sì (3 man page nei primi 3 risultati, top = manpage.me) | ✅ sì, top = **man7.org** (fonte canonica) | ✅ sì, top = **`linux.die.net/man/2/pipe2`** (targeta `pipe2` esattamente) | ✅ sì, top = **man7 `pipe2.2.html`** + archlinux + POSIX opengroup |
| Q5 | BGE-small-en-v1.5 → dim 384 | ✅ sì (pagina HF; verificato contro il `doctor` dello stesso wigolo) | ✅ sì, esplicito: Cloudflare docs "384-dimensional vector" + pagina HF | ✅ sì (pagina HF v1.5 + pagina "Finding embedding dimensions"; 384 derivabile) | ✅ sì (HF v1.5 + Cloudflare docs + Xinference) |

## 3bis. Servizi pagati vs wigolo in dettaglio

| Dimensione | wigolo (locale, $0) | Firecrawl (cloud, free tier) | Tavily (cloud, free tier) | Exa (cloud, chiave utente) |
|---|---|---|---|---|
| Tempo search (5 query) | 9,9–16,6 s (cold), 3–5 s cached | 2,0–3,5 s | **1,1–1,6 s** | 1,4–3,8 s |
| Tempo fetch/scrape (5 URL) | 5,5–9,7 s | 2,4–4,6 s | n/a (free tier: solo search; `/extract` non testato) | n/a (testato solo `/search`) |
| Ricerca | ✅ 5/5, motori pubblici + rank fusion locale | ✅ 5/5, indice proprio aggregato | ✅ 5/5, indice proprio | ✅ 5/5, ricerca neurale |
| Fetch | ✅ 5/5 (router locale HTTP→browser) | ✅ 5/5 (infrastruttura cloud) | ⚠️ n/a (no fetch nel piano usato) | ⚠️ n/a (non testato) |
| JS rendering / anti-bot | ⚠️ base: browser locale, challenge etichettate ma non sempre superate (g2.com) | ✅ maturo (browser cloud, proxy) | n/a (non fa fetch) | n/a (non testato) |
| Freshness notizie | ⚠️ gap (Q2: 18.1 vs 18.4) | ⚠️ gap (Q2: 18.0) | ⚠️ gap (Q2: major 18) | ✅ **nessun gap (Q2: 18.4 trovata)** |
| Qualità risultati (5 query) | ✅ buona/ottima | ✅ buona/ottima | ✅ buona/ottima (Q4: il più preciso tra i tre precedenti) | ✅ ottima (Q1/Q4 espliciti, Q3 eccellenti) |
| Metadati risultato | ✅ freshness_signal + published_date quando estratti | ❌ nessuno | ⚠️ `published_date` solo su alcuni | ✅ **`publishedDate` per risultato** |
| Trasparenza output | ✅ telemetria motori, `evidence_score` decomponibile, `source_span`, `cached`, fallimenti etichettati | ❌ markdown + "Scrape ID" soltanto | ❌ score semplice + URL; niente provenienza byte-pinned né telemetria | ⚠️ score assente nei risultati (campo non valorizzato su questo piano); niente telemetria |
| Cache | ✅ locale persistente (ri-query istantanea) | ❌ nessuna (ogni chiamata è pagata) | ❌ nessuna (ogni chiamata è pagata) | ❌ nessuna (ogni chiamata è pagata) |
| Costo per query | $0 | metered (free tier ~500 crediti/mese) | metered (free tier ~1000 query/mese) | metered (piano con chiave) |
| Privacy | dati su macchina locale | contenuti transitano dal cloud | query e risultati transitano dal cloud | query e risultati transitano dal cloud |
| Installazione | 1,4 GB di modelli/browser locali; `npx init` da sistemare su Windows | CLI leggero + auth OAuth; 33 skill installate | nessuna: API REST a curl; skill ufficiale disponibile ma non installata | nessuna: API REST a curl; MCP `exa-mcp-server` configurato in Claude Code e OpenCode |

**Lettura del confronto diretto** (primo test indipendente che mette wigolo a fianco di
tutti e tre i servizi a pagamento dichiarati, sullo stesso protocollo):

- **Parità funzionale confermata su search per tutti e quattro**: 5/5, stessi contenuti
  chiave recuperati (Q1/Q3/Q4/Q5). I servizi cloud sono sistematicamente più veloci
  (Tavily 1,1–1,6 s; Exa 1,4–3,8 s) e Tavily/Exa sono i più precisi su Q4 (`pipe2` esatto);
  Exa è il più esplicito su Q1 (tag GitHub "at 3.1.3") e l'unico a esporre `publishedDate`
  per risultato.
- **Freshness — finding chiave della sessione**: su Q2, il gap (18.4 corrente non trovata)
  colpisce wigolo (18.1), Firecrawl (18.0) e Tavily (major 18), ma **non Exa**, che
  restituisce 18.4 + 18.3 + 18.2 con date nei top 5. Il freshness gap è quindi un limite
  di 3 tool su 4, non della classe: **su query notizia Exa è il riferimento**.
- **Differenziale reale di wigolo**: trasparenza (score decomponibili, telemetria,
  provenienza byte-pinned) e cache/costo. Su query singole la qualità è alla pari.
- **Differenziale reale dei servizi**: velocità (Tavily), freshness (Exa), maturità
  anti-bot e scraping (Firecrawl), zero manutenzione locale.
- **Limiti del confronto**: 5 query, una giornata; Tavily ed Exa testati solo su `/search`;
  Exa non valorizza lo `score` nei risultati su questo piano (campo assente nel JSON);
  la ricerca degli aggregatori non espone telemetria verificabile; i free-tier possono
  avere cache/throttle propri.

## 4. Tabella riassuntiva

| Dimensione | wigolo | WebFetch (markitdown) | curl + parsing | Jina Reader | Firecrawl | Tavily | Exa |
|---|---|---|---|---|---|---|---|
| Ricerca web | ✅ 5/5 | ❌ n/a | ❌ 0-2/5 (captcha) | n/a (solo fetch) | ✅ 5/5 | ✅ 5/5 | ✅ 5/5 |
| Fetch pagine | ✅ 5/5 | 4/5 | 5/5 (raw HTML) | ✅ 5/5 | ✅ 5/5 | ⚠️ n/a (free tier) | ⚠️ n/a (non testato) |
| JS rendering | ✅ browser headless | ❌ | ❌ | ❌ | ✅ browser cloud | n/a | n/a |
| Markdown pulito | ✅ | ✅ | ❌ manuale | ✅ | ✅ | n/a | n/a |
| Estrazione strutturata | ✅ (`extract` + JSON-LD) | ❌ | ❌ | ❌ | ✅ (scrape/summary) | n/a | n/a |
| Cache persistente | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Costo | $0 | $0 | $0 | free tier | metered | metered | metered |
| Anti-bot | ⚠️ base (challenge etichettate) | ❌ | ❌ | ⚠️ parziale | ✅ maturo | n/a | n/a |
| Freshness news | ⚠️ gap (Q2) | ✅ alta (live) | ✅ alta (live) | ✅ alta (live) | ⚠️ gap (Q2) | ⚠️ gap (Q2) | ✅ **18.4 trovata** |
| Latenza search | 9,9–16,6 s | n/a | 0,7–1,4 s (poi wall) | n/a | 2,0–3,5 s | **1,1–1,6 s** | 1,4–3,8 s |
| Metadati data per risultato | ⚠️ parziali | ❌ | ❌ | ❌ | ❌ | ⚠️ parziali | ✅ `publishedDate` |

## 5. Verdetto sul benchmark dell'autore

Il README di wigolo dichiara (benchmark interno, 1 query live in Claude Fable 5) parità con
Tavily/Exa e vantaggio sul WebSearch nativo. Questo test indipendente su 5 query:

- **conferma** il vantaggio sui tool nativi: wigolo fa ricerca laddove curl+parsing fallisce
  e fetcha pagine che markitdown/WebFetch non legge;
- **conferma la parità funzionale con Firecrawl, Tavily ed Exa** (tutti e tre i servizi a
  pagamento dichiarati, testati testa a testa sullo stesso protocollo): 5/5 search per
  tutti e quattro, stessi contenuti chiave — vedi §3bis;
- **qualifica** il vantaggio su WebSearch: sulla notizia (Q2) la freschezza è il punto
  debole di wigolo, Firecrawl e Tavily, ma **non di Exa** (unico a trovare la 18.4
  corrente): chi ha bisogno di freschezza deve usare Exa, non un tool generico;
- la **trasparenza** (telemetria motori, score decomponibili, fallimenti etichettati) è
  reale e misurabile, ed è il differenziale più tangibile rispetto a tutte le altre baseline,
  servizi pagati inclusi (nessuno dei tre espone qualcosa di equivalente; Exa è l'unico a
  dare `publishedDate` per risultato ma non valorizza lo `score` su questo piano).

**Nota limite del test**: 5 query in una giornata da IP domestico non sono un benchmark
statistico; i motori pubblici sono soggetti a rate-limit e blocchi variabili nel tempo
(già osservato: verticale `news` degradato in 2 run su 3). Il confronto Firecrawl usa il
free tier autenticato via OAuth e non verifica telemetria lato Firecrawl; Tavily ed Exa
sono testati solo su `/search` con chiavi fornite dall'utente, mai persistite nel repo
(nei file compare solo il prefisso del tipo di chiave).

## 6. Benchmark dedicato "coding docs" — Context7 (categoria diversa)

Context7 non è un motore di ricerca web: è un servizio di **documentazione live per
librerie** (`resolve-library-id` + `query-docs`, MCP `@upstash/context7-mcp` v3.2.5,
free tier). Le 5 query Q1–Q5 non sono nel suo dominio (Q2–Q5 restituirebbero vuoto),
quindi è stato eseguito un **benchmark dedicato** con 5 domande di docs di librerie
(Flask routing, sqlite-vec, FastAPI Depends, python-docx tables, Playwright Python):
wigolo (search+fetch) vs Context7 (resolve+docs), stesso protocollo e stessa giornata.

| Metrica | wigolo (search+fetch) | Context7 (resolve+docs) |
|---|---|---|
| Tempo per domanda | 14,4–17,1 s | **3,6–4,1 s** (~4× più veloce) |
| Fonte top result | ⚠️ 2/5 non ufficiale (GeeksforGeeks su D1/D4) | ✅ sempre fonti ufficiali |
| Formato output | markdown pagina intera | ✅ chunk LLM-ready: firma + parametri + esempi + URL |
| Freschezza | fetch live; search può promuovere pagine vecchie | ✅ `lastUpdateDate` esplicito (D1: 2026-08-01) |
| Costo | $0 | $0 |
| Copertura | web intero | solo librerie/framework noti |

**Verdetto**: complementari, non sostituti. Per domande di API/libreria **Context7 vince**
(velocità, fonti ufficiali, formato LLM-ready, freschezza esplicita) — coerente con la
regola "Per coding, Context7 prima di WebFetch" del documento teorico, ora misurata.
wigolo resta superiore per ricerca web generale, notizie, concetti, man page, e per
l'ecosistema fetch/crawl/extract/cache. Dettagli ed evidenze:
`output/batch-2026-08-05/context7-docs-benchmark/REPORT-context7.md`.
