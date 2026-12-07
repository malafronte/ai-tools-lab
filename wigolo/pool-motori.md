# Pool dei motori di ricerca di wigolo — stato misurato, leve testate, bug trovati

> Sessione di misurazione del **18 ottobre 2026**, wigolo **v0.2.1**, installazione locale
> `node-test/` (la stessa usata dai test di agosto). Ambiente: Windows 11, Node 24.16.0.
>
> Documento complementare a [`installazione.md`](installazione.md) (installazione) e
> [`output/batch-2026-08-05/REPORT-elaborazione.md`](output/batch-2026-08-05/REPORT-elaborazione.md)
> (claim C1–C7). Qui l'oggetto è uno solo: **quali motori di ricerca consegnano risultati
> davvero, e cosa si può fare per migliorarli.**

---

## 1. Perché serve una misura dedicata

`wigolo doctor` riporta `Search engines: 18 adapter core, di cui 16 ok` — ma quel
controllo verifica solo la **registrazione** degli adapter, non se rispondono. Nei test
reali la differenza è netta: Bing risulta `ok` e risponde in ~300 ms, ma nella maggior
parte dei probe **non consegna nessun risultato** alla lista finale.

La metrica che conta è quindi `dedup_kept > 0` nella `engine_telemetry`: il motore ha
contribuito **almeno un risultato dopo la deduplicazione**. Su questa base è stato
costruito `scripts/wigolo-engine-probe.ps1`.

---

## 2. Metodo

- **Un probe per verticale** (general ×2, code, docs, news ×2, papers, images), con
  `--category=<verticale> --limit=3 --json --force-refresh`.
- **`--force-refresh` è obbligatorio per la misura**: wigolo mette in cache i risultati di
  ricerca (`cacheSearchResults` in `core-provider.js`) e un secondo run della stessa query
  riuserebbe la telemetria del primo. Il flag bypassa quel percorso.
- **Il CLI one-shot è rappresentativo dell'MCP.** Sembra il contrario (`tool-run.js` passa
  solo `[DuckDuckGoEngine, BingEngine]` a `executeSearch`), ma con il backend di default
  `core` il provider è `CoreSearchProvider`, che costruisce il pool verticale completo e
  ignora quegli engine. Quelli servono solo al percorso legacy `searxng`.
- **`Resa`** = consegnati / tentativi. È la metrica da confrontare fra run con un numero di
  probe diverso: il conteggio assoluto premia i motori sondati più spesso.
- Baseline salvata in `output/batch-2026-10-18/engine-probe-baseline/engine-probe.json`;
  confronto con `-Compare <baseline>`.

---

## 3. Stato misurato del pool

16 motori sondati, **10 hanno consegnato almeno un risultato, 6 mai**.

| Motore | Verticali | Tentativi | Consegnati | Resa | Latenza media | Nota |
|---|---|---|---|---|---|---|
| duckduckgo | code,docs,general,news | 6 | 6 | 100% | 919 ms | il motore portante del pool |
| mdn | code,docs | 2 | 2 | 100% | 101 ms | |
| arxiv | papers | 1 | 1 | 100% | 118 ms | unica fonte papers funzionante |
| ddg-image | images | 1 | 1 | 100% | 540 ms | |
| stackoverflow | code | 1 | 1 | 100% | 289 ms | |
| wikipedia | general | 2 | 1 | 50% | 155 ms | |
| bing_news | news | 2 | 1 | 50% | 362 ms | |
| hn-algolia | news | 2 | 1 | 50% | 1604 ms | latenza alta |
| rss-feed | news | 2 | 1 | 50% | **4 ms** | aggiunto in questa sessione |
| bing | docs,general | 3 | 1 | **33%** | 302 ms | intermittente: risponde sempre, consegna a volte |
| devdocs | code,docs | 2 | 0 | 0% | 4 ms | risponde in 4 ms e non consegna **mai** |
| mojeek | general,news | 2 | 0 | 0% | 158 ms | risponde, non consegna mai |
| github-code | code | 1 | 0 | 0% | 352 ms | `GitHub code returned 401` |
| lobsters | news | 2 | 0 | 0% | 1306 ms | `Lobsters returned 400` — muro Anubis |
| marginalia | general | 2 | 0 | 0% | 348 ms | `Marginalia returned 429` |
| semantic-scholar | papers | 1 | 0 | 0% | 861 ms | `Semantic Scholar returned 429`, intermittente |

### Distinzione che conta: guasto vs tassa di latenza

Il probe separa due categorie, perché richiedono interventi diversi:

- **In errore** (non rispondono affatto): `github-code` (401), `lobsters` (400),
  `marginalia` (429), `semantic-scholar` (429 intermittente).
- **Rispondono ma non consegnano** (costo puro): `devdocs` (0/2), `mojeek` (0/2),
  `bing` (1/3). Consumano latenza senza contribuire al ranking.

### Intermittenza: un singolo campione inganna

Due motori hanno invertito il risultato fra run consecutivi a parità di query:

- `bing`: 0/3 nella baseline → **1/3** dopo (33%). Non è "sempre morto".
- `semantic-scholar`: consegnava 1 volta nella baseline → 429 nel run successivo.

Conseguenza pratica: **un run singolo non basta per bollare un motore come morto**, ed è
esattamente l'errore simmetrico a quello che commette `doctor` con Bing.

---

## 4. Le tre leve testate

### 4.1 Chiave Brave — **scartata**, per due motivi indipendenti

**La carta di credito è obbligatoria su tutte le tariffe.** Dalla FAQ ufficiale Brave
(`api-dashboard.search.brave.com/documentation/resources/help-feedback`):

> *"Does Brave offer a free API plan? We do not offer a standalone free plan."*

Il vecchio piano gratuito da 2.000 query/mese è stato sostituito dal 12 febbraio 2026 da
**$5 di credito mensile** (~1.000 query a $5/1.000). Si può impostare il prepagato a **$0**
per non pagare nulla, ma la carta resta registrata e serve comunque una verifica con
addebito di $0/$1 stornato.

**Il ToS vieta la cache, che è la funzione centrale di wigolo.** Dai
[Terms of Use](https://api-dashboard.search.brave.com/terms-of-service):

> *"Customer shall not ... (i) **store, cache, or create a database of Search Results**, in
> whole or in part, **other than transient storage required for operation**..."*

wigolo conserva i risultati di ricerca in un database SQLite persistente (1.712 URL,
392 MB in `~/.wigolo/wigolo.db` al momento della misura) e chiama `cacheSearchResults()`
sul percorso di ricerca. Le due cose sono in conflitto. **Non è un parere legale**, ma la
ragione per cui la leva è stata scartata.

Nota tecnica utile se in futuro si volesse comunque provare: `brave` avrebbe il **peso più
alto del pool general (1.1**, contro 1.0 di Bing e DuckDuckGo) e sarebbe l'unico motore a
entrare in tre verticali (general, code, images).

### 4.2 PAT GitHub — **scartata**, nonostante il 401

Il token **risolve il sintomo**: `github-code` passa da `GitHub code returned 401` a
`outcome=ok, 5 risultati, ~450 ms` (il primo tentativo a 3,5 s era un cold start; i tre
successivi 409/482/455 ms).

Ma non produce nulla di utile. Misurato con un token reale su 4 query del verticale code:

| Query | outcome | grezzi | **trattenuti** | latenza |
|---|---|---|---|---|
| react useState not updating | ok | 5 | **0** | 433 ms |
| vite config defineConfig | ok | 5 | **0** | 1673 ms |
| python asyncio gather return_exceptions | error (timeout) | 0 | 0 | 7047 ms |
| TypeError cannot read properties of undefined | error (timeout) | 0 | 0 | 3532 ms |

**`dedup_kept` è 0 su 4 query su 4**: nessuno dei risultati entra nella lista finale, e su 2
query su 4 il motore va in timeout aggiungendo 3,5–7 s al verticale. Il PAT comprerebbe un
sintomo, non un risultato. Campione piccolo (4 query), ma il rapporto costo/beneficio è
chiaro.

### 4.3 Feed RSS — **funzionante**, dopo aver sbloccato un bug

Configurati tre feed in `~/.wigolo/rss-feeds.json`, **ognuno verificato prima
dell'inserimento**:

| Feed | Verifica |
|---|---|
| `https://www.postgresql.org/news.rss` | ✅ HTTP 200, item del giorno |
| `https://github.com/pallets/flask/releases.atom` | ✅ 200, mostra Flask **3.1.3** |
| `https://github.com/nodejs/node/releases.atom` | ✅ 200, v26.12.0 |
| ~~`https://palletsprojects.com/feed/`~~ | ❌ **404** — scartato |
| ~~`https://pythoninsider.blogspot.com/...`~~ | ❌ ultimo post: "il blog si è spostato" — scartato |

Prova che i feed colmino un gap già misurato: la query del benchmark di agosto C4/Q1
(*"latest stable version of Flask framework"*) cercava la 3.1.3, e il feed delle release
ufficiali la espone come primo risultato.

Risultato misurato: `rss-feed` entra nel pool con **resa 50% e 4 ms di latenza** (legge da
store locale), e nelle query pertinenti consegna 6/10 risultati su "PostgreSQL release" e
4/4 su "Flask security release".

---

## 5. Bug e attriti trovati (materiale per issue a monte)

### 5.1 Il poller RSS non è invocato da nessuna parte — **bug vero**

La catena è interrotta:

```
RssFeedEngine.search()  →  queryFeedStore()          [legge SOLO dallo store locale]
upsertFeedItems()       ←  feed-poller.js            [unico chiamante]
pollFeedsOnce()         ←  ???                       [ESPORTATO, MAI INVOCATO]
```

`pollFeedsOnce` e `pollFeedsForever` sono esportati da `dist/search/core/rss/feed-poller.js`
e **non compaiono in nessun altro punto di `dist/`**. Conseguenza: configurando dei feed, il
motore `rss-feed` viene registrato nel verticale news (con **peso 1.5, il più alto del
pool**) ma il suo store resta vuoto per sempre e restituisce **0 risultati**, qualunque feed
si configuri. `doctor` lo segnala senza mezzi termini: `0 items [never polled]`.

Il workaround è `scripts/wigolo-rss-poll.mjs`, che chiama il poller direttamente (con
`initDatabase()` prima, come fa `tool-run.js` — senza, `upsertFeedItems` lancia
`Database not initialized`).

### 5.2 `isKeyAvailable` legge due sorgenti diverse per due chiavi — **asimmetria**

In `dist/search/core/engine-health.js`:

```js
if (req.envVar === "BRAVE_API_KEY") return !!getConfig().braveApiKey;
return typeof process.env[req.envVar] === "string" && process.env[req.envVar].length > 0;
```

Brave passa da `getConfig()` (quindi legge anche `settings` di `config.json`), mentre
`github-code` legge `process.env` **grezzo**. Verificato: mettendo `githubToken` in
`config.json`, `doctor` continua a riportare `github-code needs-key` mentre `brave` diventa
`ok`. Una chiave valida inserita nel percorso documentato risulta quindi invisibile alla
diagnostica.

### 5.3 Motori registrati che non possono consegnare

`bing` (33%), `devdocs` (0/2), `mojeek` (0/2) rispondono con successo e non contribuiscono
mai; `devdocs` impiega 4 ms, quindi il costo è minimo, mentre `bing` è sondato su tre probe.
Controbilanciato in parte da `searchMojeekProbeOnly` (default `true`), che tiene Mojeek fuori
dall'onda primaria.

`lobsters` non è riparabile lato config: `lobste.rs/search.json` è protetto da **Anubis**
(proof-of-work anti-scraping) e restituisce una pagina di challenge, non JSON.

---

## 6. Dove vivono le configurazioni (per chi ci torna)

| Cosa | Percorso | Letto da |
|---|---|---|
| Chiavi motori (`settings.braveApiKey`, `settings.githubToken`) | `~/.wigolo/config.json` | tutti gli agenti |
| Feed RSS | `~/.wigolo/rss-feeds.json` | tutti gli agenti |
| Cache persistente, modelli, feed store | `~/.wigolo/` | tutti gli agenti |

**`config.json` e `rss-feeds.json` valgono per tutti e quattro gli agenti.** DSH, Codex,
OpenCode e Claude Code invocano lo stesso comando `wigolo-mcp`, cioè lo stesso shim, la
stessa installazione e la stessa data dir. Le variabili d'ambiente invece **no**: ogni
agente lancia il server ereditando il proprio ambiente, quindi una `env:` messa solo nella
config di DSH non varrebbe per gli altri.

Vincoli da rispettare scrivendo quei file a mano:

- `rss-feeds.json` deve essere un **array JSON top-level** di `{ "url": "...", "category"?, "intervalSec"? }`.
  Se non è un array viene ignorato **in silenzio** (`feed-config.js`).
- Scrivere **senza BOM**: `Set-Content -Encoding UTF8` su PowerShell 5.1 antepone un BOM e
  `JSON.parse` di wigolo rifiuta il file, disattivando la configurazione senza errori visibili.
- Le chiavi `braveApiKey`/`githubToken` sono in `SETTINGS_SECRETS_DENYLIST`: il percorso di
  scrittura interno di wigolo non le persiste, quindi `wigolo config --set` non funziona e
  la modifica va fatta a mano. Restano **in chiaro su disco**: in v0.2.1 il keychain cifrato
  copre solo i provider LLM.
- Dopo ogni modifica **va riavviato ogni agente**: i server MCP sono processi long-lived che
  leggono la configurazione all'avvio.

---

## 7. Gli script di questa sessione

| Script | Cosa fa |
|---|---|
| [`scripts/wigolo-engine-probe.ps1`](scripts/wigolo-engine-probe.ps1) | Sonda i 7 verticali, estrae `engine_telemetry`, produce report Markdown + JSON. Opzioni: `-Vertical`, `-Limit`, `-UseCache`, `-Compare <baseline.json>`, `-OutputDir` |
| [`scripts/wigolo-rss-poll.mjs`](scripts/wigolo-rss-poll.mjs) | Esegue il poll dei feed RSS che wigolo non invoca da solo, popolando il feed store |
| [`scripts/wigolo-set-engine-keys.ps1`](scripts/wigolo-set-engine-keys.ps1) | Inserisce/rimuove `braveApiKey` e `githubToken` in `config.json` con merge, backup e scrittura senza BOM. Utile solo se in futuro si aggiunge una chiave motore |

Uso:

```powershell
# stato del pool (baseline)
.\scripts\wigolo-engine-probe.ps1

# confronto con una misura precedente
.\scripts\wigolo-engine-probe.ps1 -Compare .\output\batch-2026-10-18\engine-probe-baseline\engine-probe.json

# popolamento dei feed RSS (da rilanciare quando si vuole aggiornare lo store)
node .\scripts\wigolo-rss-poll.mjs
```

**Nota importante sugli script**: `wigolo-engine-probe.ps1` è stato eseguito e validato
**dentro il sandbox di DSH**, dove i tier browser possono fallire per i limiti di
spawn/chmod. Per una misura di riferimento va lanciato da un terminale normale. I confronti
prima/dopo restano validi anche da sandbox, perché entrambe le misure stanno nella stessa
condizione.

---

## 8. Feed RSS: decisione operativa

I feed configurati sono **specifici per settore** (release PostgreSQL, Flask, Node.js).
Non è stato quindi predisposto alcun task automatico di polling: l'aggiornamento dello store
avviene lanciando `wigolo-rss-poll.mjs` a mano, quando serve.

Da tenere presente, perché limita il valore della leva:

- il motore RSS vive **solo nel verticale news** (`verticals/news.js` è l'unico punto che
  importa `RssFeedEngine`). Una query instradata a `docs` o `code` **non interroga i feed
  nemmeno se pertinente**. Per forzarli: `category: "news"` esplicito, oppure includere
  nella query termini come "release" / "news".
- i feed rispondono solo a query che **corrispondono al loro contenuto**: il campione news
  generico ("AI regulation Europe") ottiene 0 risultati da questi tre feed, ed è corretto
  che sia così.

---

## 9. Cosa non è stato testato

- **SearXNG**: non installato. Su Windows non esiste la modalità nativa (upstream è
  POSIX-only, `import pwd` in `searx/valkeydb.py`); servirebbe Docker/Podman — assente su
  questa macchina — oppure un'istanza esterna via `WIGOLO_SEARXNG_URL`, più
  `WIGOLO_SEARCH=hybrid`. Leva non esplorata.
- **Adapter custom** per API senza carta (Google CSE, Serper): tecnicamente possibile
  perché l'installazione è locale, ma il lavoro si perderebbe a ogni `npm install`.
- **Numero di campioni**: 7–8 probe per run. Sufficiente per distinguere "consegna" da "non
  consegna", non per stimare una resa stabile al punto percentuale. `bing` e
  `semantic-scholar` sono la prova che l'intermittenza richiede più run.
