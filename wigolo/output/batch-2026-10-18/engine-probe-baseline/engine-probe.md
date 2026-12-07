# Probe liveness pool motori wigolo

- **Data**: 2026-10-18 22:33:12
- **wigolo**: v0.2.1
- **index**: `C:\Users\genna\source\repos\ai-tools-lab\wigolo\node-test\node_modules\wigolo\dist\index.js`
- **Modalita cache**: force-refresh (rete)
- **Probe eseguiti**: 7

## 1. Esito per probe

| Verticale | Query | Risultati | Motori usati | Pool | ms |
|---|---|---|---|---|---|
| general | Model Context Protocol | 3 | duckduckgo, wikipedia | 3/4 degraded | 5134 |
| general | PostgreSQL 18 latest point release | 3 | duckduckgo | 1/5 degraded | 6059 |
| code | react useState not updating | 3 | stackoverflow, duckduckgo, mdn | 4/5 degraded | 3494 |
| docs | MDN fetch API abort signal | 3 | mdn, duckduckgo | 3/4 degraded | 6931 |
| news | AI regulation Europe | 3 | bing_news, duckduckgo | 2/4 degraded | 5017 |
| papers | retrieval augmented generation evaluation | 3 | arxiv, semantic-scholar | 2/2 | 4482 |
| images | mountain landscape | 3 | ddg-image | 1/1 | 2621 |

## 2. Salute per motore

`Consegnati` = probe in cui il motore ha contribuito almeno un risultato dopo la dedup (`dedup_kept > 0`), cioe' la metrica che conta.

| Motore | Verticali | Tentativi | ok | Consegnati | Errori | Latenza media |
|---|---|---|---|---|---|---|
| duckduckgo | code,docs,general,news | 5 | 5 | 5 | - | 832 |
| mdn | code,docs | 2 | 2 | 2 | - | 78 |
| arxiv | papers | 1 | 1 | 1 | - | 133 |
| bing_news | news | 1 | 1 | 1 | - | 247 |
| ddg-image | images | 1 | 1 | 1 | - | 576 |
| semantic-scholar | papers | 1 | 1 | 1 | - | 1719 |
| stackoverflow | code | 1 | 1 | 1 | - | 508 |
| wikipedia | general | 2 | 2 | 1 | - | 170 |
| bing | docs,general | 3 | 3 | 0 | - | 313 |
| devdocs | code,docs | 2 | 2 | 0 | - | 4 |
| github-code | code | 1 | 0 | 0 | 1xGitHub code returned 401 | 360 |
| hn-algolia | news | 1 | 1 | 0 | - | 465 |
| lobsters | news | 1 | 0 | 0 | 1xLobsters returned 400 | 641 |
| marginalia | general | 2 | 0 | 0 | 2xMarginalia returned 429 | 374 |
| mojeek | general | 1 | 1 | 0 | - | 336 |

## 3. Diagnosi

**Motori in errore** (3) — non rispondono affatto:
- `github-code`: 1xGitHub code returned 401
- `lobsters`: 1xLobsters returned 400
- `marginalia`: 2xMarginalia returned 429

**Motori che rispondono ma non consegnano** (4) — costo di latenza senza contributo:
- `bing`: 3/3 ok, 0 consegnati, ~313 ms
- `devdocs`: 2/2 ok, 0 consegnati, ~4 ms
- `hn-algolia`: 1/1 ok, 0 consegnati, ~465 ms
- `mojeek`: 1/1 ok, 0 consegnati, ~336 ms

**Motori che consegnano** (8): duckduckgo, mdn, arxiv, bing_news, ddg-image, semantic-scholar, stackoverflow, wikipedia

## 4. Nota metodologica

- `doctor` verifica solo la **registrazione** degli adapter; questo probe misura la **consegna**.
- Con backend `core` (default) il CLI one-shot usa `CoreSearchProvider`, lo stesso pool verticale del server MCP.
- `--force-refresh` evita che la cache di ricerca restituisca la telemetria di un run precedente.
- Latenze e fallimenti dei tier browser possono essere alterati dal sandbox in cui gira lo script.
