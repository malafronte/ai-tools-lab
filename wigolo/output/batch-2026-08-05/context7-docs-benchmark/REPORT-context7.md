# Benchmark dedicato "coding docs" — wigolo vs Context7 (5 agosto 2026)

> Confronto mirato al caso d'uso **coding agent** (target dichiarato di entrambi):
> domande di documentazione di librerie, dove Context7 è il concorrente naturale
> di wigolo (search+fetch) e dove invece le 5 query del benchmark generale
> (Q1–Q5) non sono applicabili (Context7 non cerca il web generico).
> Hardware/software come nel batch principale (`REPORT-elaborazione.md`).
> Output grezzi: `context7-docs-benchmark/query-D*-search/`.

## Metodo

5 domande di docs di librerie, stesse per entrambi i tool:

| # | Domanda | Libreria |
|---|---|---|
| D1 | Flask routing with URL decorators and URL variables | Flask |
| D2 | sqlite-vec vector search virtual tables usage | sqlite-vec |
| D3 | FastAPI dependency injection with Depends | FastAPI |
| D4 | python-docx create and modify tables | python-docx |
| D5 | Playwright Python locators and assertions | playwright |

- **wigolo**: `search` + `fetch` del top result (CLI locale, `wigolo/node-test`).
- **Context7**: API REST (endpoint del MCP ufficiale `@upstash/context7-mcp` v3.2.5:
  `GET context7.com/api/v2/libs/search` → `GET context7.com/api/v2/context`),
  chiave fornita dall'utente via env, mai persistita nel repo.
  Script riproducibile: `wigolo/scripts/batch-context7.ps1`.

## Risultati

| # | wigolo (search + fetch top) | Context7 (resolve + docs) |
|---|---|---|
| D1 | 11,9 + 2,5 = **14,4 s** — top: **GeeksforGeeks** (non ufficiale) | 1,5 + 2,1 = **3,6 s** — docs ufficiali `pallets/flask` (api.md, aggiornata 2026-08-01) |
| D2 | 14,4 + 2,7 = **17,1 s** — top: GitHub `asg017/sqlite-vec` (ufficiale) | 1,5 + 2,1 = **3,6 s** — `site/index.md` con query SQL pronte |
| D3 | 11,8 + 2,9 = **14,7 s** — top: `fastapi.tiangolo.com/tutorial/dependencies` (ufficiale) | 1,8 + 2,3 = **4,1 s** — `reference/dependencies`: **firma esatta di `Depends`** + parametri + esempi |
| D4 | 13,1 + 2,5 = **15,6 s** — top: **GeeksforGeeks** (non ufficiale) | 1,6 + 2,3 = **3,9 s** — `python-docx.readthedocs.io` (ufficiale) |
| D5 | 11,2 + 4,6 = **15,8 s** — top: `playwright.dev/python` (ufficiale) | 1,3 + 2,4 = **3,7 s** — docs `microsoft/playwright` (ufficiale) |

## Analisi

| Dimensione | wigolo (search+fetch) | Context7 (resolve+docs) |
|---|---|---|
| Tempo per domanda | 14,4–17,1 s | **3,6–4,1 s** (circa 4× più veloce) |
| Fonte del top | ⚠️ dipende dal ranking dei motori: 2/5 volte fonte non ufficiale (GfG su D1/D4) | ✅ **sempre fonti ufficiali** (repo docs / docs ufficiali) |
| Formato | Markdown della pagina intera (rumore da filtrare) | ✅ **Chunk LLM-ready**: sezione + firma/parametri + esempio runnable + URL fonte |
| Freschezza | Fetch live (fresco per definizione), ma il *search* può promuovere pagine vecchie | ✅ `lastUpdateDate` esplicito per libreria (D1: 2026-08-01, 4 giorni prima del test) |
| Pertinenza top (5/5) | ✅ | ✅ |
| Costo | $0 | $0 (free tier; la chiave alza i limiti) |
| Copertura | Web intero (docs, blog, forum, man page…) | Solo librerie/framework/SDK noti (risolve l'ID e cerca nelle docs indicizzate) |
| Casi in cui fallisce | — | Qualsiasi domanda non di libreria (notizie, concetti, man page POSIX, embedding) |

## Verdetto

**Non sono sostituti, sono complementari — e per il caso "docs di libreria" Context7 vince
su wigolo in questo test.**

- Per **domande di API/libreria** (il caso più frequente di un coding agent) Context7 è
  nettamente superiore: più veloce (4×), fonti sempre ufficiali, output già strutturato
  per il contesto LLM (firma + parametri + esempi), freschezza esplicita. Le docs live
  battono la memoria dell'LLM *e* il fetch generico.
- wigolo resta superiore dove Context7 non arriva: ricerca web generale, notizie,
  concetti, man page, e l'ecosistema fetch/crawl/extract/cache completo.
- Corrisponde a quanto già scritto nel documento teorico (sez. 10 e 16, regola 3:
  "Per coding, Context7 prima di WebFetch"): ora è **misurato** su questo setup.

### Raccomandazione operativa

In un agente, la regola del documento teorico si applica anche a wigolo: per domande di
libreria usare Context7 (`query-docs`) e riservare wigolo a search/fetch generali.
Entrambi sono $0, entrambi keyless nel core (Context7 free tier generoso).

### Evidenze

- `context7-docs-benchmark/query-D1-search/` … `query-D5-search/`: `context7-resolve.json`,
  `context7-docs.json`, `wigolo-search.json`, `wigolo-fetch.json`
- Script: `wigolo/scripts/batch-context7.ps1`
