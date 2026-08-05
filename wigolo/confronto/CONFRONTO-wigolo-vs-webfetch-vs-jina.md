# Confronto A/B — wigolo vs WebFetch vs curl vs Jina Reader (5 query)

> Batch del 5 agosto 2026, Windows 11, Node 24.16.0. Output grezzi in
> `output/batch-2026-08-05/query-Q*-search/`.
>
> **Nota metodologica**: il "WebFetch nativo" di questo runtime non è invocabile da
> script; viene usato come equivalente **markitdown 0.1.6** (stessa pipeline di
> riferimento: HTTP GET + conversione HTML→markdown, senza JS). Tavily/Exa non sono
> confrontabili: nessuna API key nell'ambiente → esito INCONCLUSO (dichiarato, non
> validato per assimilazione).

## Le 5 query (identiche per tutti i tool)

| # | Tipologia | Query |
|---|---|---|
| Q1 | Tecnica | `latest stable version of Flask framework` |
| Q2 | Notizia | `PostgreSQL 18 latest point release news` |
| Q3 | Concettuale | `how to handle backpressure in async pipelines` |
| Q4 | Keyword esatta | `EINVAL pipe2 linux man page` |
| Q5 | Niche | `BGE-small-en-v1.5 embedding model dimension` |

## 1. Ricerca: chi trova gli URL?

| Query | wigolo `search` | curl + parsing (SERP) |
|---|---|---|
| Q1 | ✅ changelog ufficiale Flask in cima; risposta corretta (3.1.3) | ❌ **Bing → CAPTCHA** · DDG html → anomaly page · Mojeek → challenge · Marginalia → 0 risultati |
| Q2 | ⚠️ top = release notes **18.1** (nov 2025); la **18.4** è corrente (freshness gap) | ❌ idem |
| Q3 | ✅ rustfaq.org (pertinente) | ❌ idem |
| Q4 | ✅ `pipe(2)` man page (esatto) | ⚠️ Marginalia: ✅ mankier/dashdash (esatti) |
| Q5 | ✅ HF `BAAI/bge-small-en`; pagina con la risposta (dim 384) | ⚠️ Marginalia: solo risultati topicali, senza risposta |

**Lettura**: su 4 motori testati, **3 bloccano il curl raw** (captcha/anomaly/challenge)
persino da IP domestico; Marginalia (indice indipendente di nicchia) risponde ma non copre
le query tecniche/conceptual. La baseline "fai da te" non è solo scomoda: **non funziona**.
wigolo ottiene 5/5 set di risultati usabili perché i suoi adapter girano su motori pubblici
con fingerprint browser e rotation, e fonde le risposte (rank fusion + reranker locale).

## 2. Fetch dello stesso URL (top result wigolo): chi legge la pagina?

| Query | wigolo `fetch` | WebFetch-equiv (markitdown) | Jina Reader (`r.jina.ai`) |
|---|---|---|---|
| Q1 | ✅ 6,6 s · 57 KB | ✅ 4,6 s · 84 KB | ✅ 2,0 s · 85 KB |
| Q2 | ✅ 5,5 s | ✅ 4,4 s · 17 KB | ✅ 4,6 s · 15 KB |
| Q3 | ✅ 6,7 s | ✅ 7,5 s · 13 KB | ✅ 10,3 s · 13 KB |
| Q4 | ✅ 9,7 s · 7 KB | ❌ **fallisce** (exit 1, 0 byte su manpage.me) | ✅ 18,9 s · 10 KB |
| Q5 | ✅ 6,3 s · 24 KB | ✅ 4,5 s · 35 KB | ✅ 5,7 s · 30 KB |
| **Totale** | **5/5** | 4/5 | 5/5 |

**Lettura**: parità sostanziale sulla qualità del markdown (le tre pipeline puliscono
bene). wigolo è l'unico con 5/5 (gestisce URL anomali come `manpage.me/index.cgi?q=…`
che fa fallire markitdown); Jina è il più veloce in 3 casi su 5; nessuno vince sistematicamente.

## 3. Qualità dell'informazione (verità di riferimento nota)

| Query | Risposta attesa | wigolo la produce? |
|---|---|---|
| Q1 | Flask 3.1.3 (19/02/2026) | ✅ sì, cross-validata: changelog ufficiale + releasealert.dev + infobox Wikipedia estratta via `extract` |
| Q2 | PostgreSQL 18.x corrente (18.4) | ⚠️ no: promuove la pagina 18.1 (0,94) e mette 18.3 in posizione 6; la 18.4 non compare nei top 15 |
| Q3 | Spiegazione backpressure async | ✅ sì (Rust FAQ, articoli di system design) |
| Q4 | man page di `pipe(2)` con EINVAL | ✅ sì (3 man page nei primi 3 risultati) |
| Q5 | BGE-small-en-v1.5 → dim 384 | ✅ sì (pagina HF; verificato contro il `doctor` dello stesso wigolo) |

## 4. Tabella riassuntiva

| Dimensione | wigolo | WebFetch (markitdown) | curl + parsing | Jina Reader |
|---|---|---|---|---|
| Ricerca web | ✅ 5/5 | ❌ n/a | ❌ 0-2/5 (captcha) | n/a (solo fetch) |
| Fetch pagine | ✅ 5/5 | 4/5 | 5/5 (raw HTML) | ✅ 5/5 |
| JS rendering | ✅ browser headless | ❌ | ❌ | ❌ |
| Markdown pulito | ✅ | ✅ | ❌ manuale | ✅ |
| Estrazione strutturata | ✅ (`extract` + JSON-LD) | ❌ | ❌ | ❌ |
| Cache persistente | ✅ | ❌ | ❌ | ❌ |
| Costo | $0 | $0 | $0 | free tier |
| Anti-bot | ⚠️ base (challenge etichettate) | ❌ | ❌ | ⚠️ parziale |
| Freshness news | ⚠️ gap misurato (Q2) | ✅ alta (live) | ✅ alta (live) | ✅ alta (live) |
| Tavily/Exa (pagati) | — | — | — | — |

## 5. Verdetto sul benchmark dell'autore

Il README di wigolo dichiara (benchmark interno, 1 query live in Claude Fable 5) parità con
Tavily/Exa e vantaggio sul WebSearch nativo. Questo test indipendente su 5 query:

- **conferma** il vantaggio sui tool nativi: wigolo fa ricerca laddove curl+parsing fallisce
  e fetcha pagine che markitdown/WebFetch non legge;
- **non può confermare né smentire** la parità con Tavily/Exa (chiavi assenti) → INCONCLUSO;
- **qualifica** il vantaggio su WebSearch: sulla notizia (Q2) la freschezza è il punto debole
  (un WebSearch live avrebbe probabilmente dato la 18.4); sulle altre 4 query la qualità è
  buona o ottima;
- la **trasparenza** (telemetria motori, score decomponibili, fallimenti etichettati) è
  reale e misurabile, ed è il differenziale più tangibile rispetto alle baseline gratuite.

**Nota limite del test**: 5 query in una giornata da IP domestico non sono un benchmark
statistico; i motori pubblici sono soggetti a rate-limit e blocchi variabili nel tempo
(già osservato: verticale `news` degradato in 2 run su 3).
