# Probe liveness pool motori wigolo

- **Data**: 2026-10-18 23:01:52
- **wigolo**: v0.2.1
- **index**: `C:\Users\genna\source\repos\ai-tools-lab\wigolo\node-test\node_modules\wigolo\dist\index.js`
- **Modalita cache**: force-refresh (rete)
- **Probe eseguiti**: 8

## 1. Esito per probe

| Verticale | Query | Risultati | Motori usati | Pool | ms |
|---|---|---|---|---|---|
| general | Model Context Protocol | 3 | duckduckgo, wikipedia | 2/4 degraded | 6752 |
| general | PostgreSQL 18 latest point release | 3 | bing, duckduckgo | 2/5 degraded | 6234 |
| code | react useState not updating | 3 | stackoverflow, duckduckgo, mdn | 4/5 degraded | 3306 |
| docs | MDN fetch API abort signal | 3 | mdn, duckduckgo | 3/4 degraded | 6842 |
| news | AI regulation Europe | 3 | bing_news, duckduckgo | 2/6 degraded | 5977 |
| news | PostgreSQL release announcement | 3 | hn-algolia, duckduckgo, rss-feed | 4/5 degraded | 5317 |
| papers | retrieval augmented generation evaluation | 3 | arxiv | 1/2 degraded | 4184 |
| images | mountain landscape | 3 | ddg-image | 1/1 | 2511 |

## 2. Salute per motore

`Consegnati` = probe in cui il motore ha contribuito almeno un risultato dopo la dedup (`dedup_kept > 0`), cioe' la metrica che conta. `Resa` = consegnati/tentativi: e' la metrica da confrontare fra run con un numero di probe diverso, perche' il conteggio assoluto premia i motori sondati piu' spesso.

| Motore | Verticali | Tentativi | ok | Consegnati | Resa | Errori | Latenza media |
|---|---|---|---|---|---|---|---|
| duckduckgo | code,docs,general,news | 6 | 6 | 6 | 100% | - | 919 |
| mdn | code,docs | 2 | 2 | 2 | 100% | - | 101 |
| arxiv | papers | 1 | 1 | 1 | 100% | - | 118 |
| bing | docs,general | 3 | 3 | 1 | 33% | - | 302 |
| bing_news | news | 2 | 2 | 1 | 50% | - | 362 |
| ddg-image | images | 1 | 1 | 1 | 100% | - | 540 |
| hn-algolia | news | 2 | 2 | 1 | 50% | - | 1604 |
| rss-feed | news | 2 | 2 | 1 | 50% | - | 4 |
| stackoverflow | code | 1 | 1 | 1 | 100% | - | 289 |
| wikipedia | general | 2 | 2 | 1 | 50% | - | 155 |
| devdocs | code,docs | 2 | 2 | 0 | 0% | - | 4 |
| github-code | code | 1 | 0 | 0 | 0% | 1xGitHub code returned 401 | 352 |
| lobsters | news | 2 | 0 | 0 | 0% | 2xLobsters returned 400 | 1306 |
| marginalia | general | 2 | 0 | 0 | 0% | 2xMarginalia returned 429 | 348 |
| mojeek | general,news | 2 | 2 | 0 | 0% | - | 158 |
| semantic-scholar | papers | 1 | 0 | 0 | 0% | 1xSemantic Scholar returned 429 | 861 |

## 3. Diagnosi

**Motori in errore** (4) — non rispondono affatto:
- `github-code`: 1xGitHub code returned 401
- `lobsters`: 2xLobsters returned 400
- `marginalia`: 2xMarginalia returned 429
- `semantic-scholar`: 1xSemantic Scholar returned 429

**Motori che rispondono ma non consegnano** (2) — costo di latenza senza contributo:
- `devdocs`: 2/2 ok, 0 consegnati, ~4 ms
- `mojeek`: 2/2 ok, 0 consegnati, ~158 ms

**Motori che consegnano** (10): duckduckgo, mdn, arxiv, bing, bing_news, ddg-image, hn-algolia, rss-feed, stackoverflow, wikipedia

## 4. Confronto con baseline

- **Baseline**: `C:\Users\genna\Documents\deepseek-harness\default-workspace\wigolo-probe-full\engine-probe.json` (v0.2.1, 10/18/2026 22:33:13)
- **Probe**: 8 ora vs 7 nella baseline
- **Verticali**: code,docs,general,images,news,papers — identiche alla baseline
- **Nuovi motori**: rss-feed
- **Migliorati**: bing +1, duckduckgo +1, hn-algolia +1
- **Peggiorati**: semantic-scholar -1

| Motore | Consegnati prima | Consegnati dopo | Delta |
|---|---|---|---|
| rss-feed | nuovo | 1 | - |
| bing | 0 | 1 | 1 |
| duckduckgo | 5 | 6 | 1 |
| hn-algolia | 0 | 1 | 1 |
| arxiv | 1 | 1 | 0 |
| bing_news | 1 | 1 | 0 |
| ddg-image | 1 | 1 | 0 |
| devdocs | 0 | 0 | 0 |
| github-code | 0 | 0 | 0 |
| lobsters | 0 | 0 | 0 |
| marginalia | 0 | 0 | 0 |
| mdn | 2 | 2 | 0 |
| mojeek | 0 | 0 | 0 |
| stackoverflow | 1 | 1 | 0 |
| wikipedia | 1 | 1 | 0 |
| semantic-scholar | 1 | 0 | -1 |

## 5. Nota metodologica

- `doctor` verifica solo la **registrazione** degli adapter; questo probe misura la **consegna**.
- Con backend `core` (default) il CLI one-shot usa `CoreSearchProvider`, lo stesso pool verticale del server MCP.
- `--force-refresh` evita che la cache di ricerca restituisca la telemetria di un run precedente.
- Latenze e fallimenti dei tier browser possono essere alterati dal sandbox in cui gira lo script.
