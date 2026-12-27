# Dashboard e Analytics locali

La dashboard locale di Codex Orchestrator permette di consultare per progetto, chat attribuibile e intera installazione quanti task sono stati svolti, quali modelli ed effort sono stati usati, gli esiti verificati, la copertura delle attribuzioni, l'equivalente API stimato e i suggerimenti statistici locali. Dalla versione 3.0.0 aggiunge il **pannello Risparmio nelle tre modalità**, le **metriche di efficienza dell'orchestrazione** e la **vista live «Lavoro in corso»**, aggiornata senza ricaricare la pagina.

**La raccolta, l'aggregazione, i calcoli economici e i suggerimenti richiedono zero chiamate LLM aggiuntive.**

## Architettura e fonti dati

- **Database locale**: `$CODEX_HOME/orchestrator/analytics/analytics.db` (SQLite via `node:sqlite`, protetto con permessi utente).
- **Assistenza e continuità**: un database dedicato `$CODEX_HOME/orchestrator/analytics/ux-v1/ux-analytics.db` (schema SQLite `schemaVersion: 1`) raccoglie dal protocollo assistenza richieste, risposte, consegne e applicazioni, dagli snapshot e dai segmenti di continuità supervisori, preferenze, token e costi, e un riepilogo policy privo di consensi. Non modifica `analytics.db` né gli archivi operativi.
- **Codex Orchestrator** (attivo per impostazione predefinita): importa in sola lettura i metadati dei run (`.orchestrator/runs/<run>.json` e `<run>.events.jsonl`), lo storico globale deduplicato e i soli campi numerici delle preferenze (nessun commento libero né prompt).
- **Automatic Review Loop** (sotto `$CODEX_HOME/orchestrator/review-loops/`): importa eventi e snapshot delle campagne con checkpoint e deduplicazione, pseudonimizzati nella proiezione SQLite. Non copia prompt, patch, percorsi assoluti, `proofRef` grezzi o comandi nei log analytics.
- **Smart Delegation** (opt-in, `sources.smart: false`): legge i registri operativi in `$CODEX_HOME/orchestrator/smart/` solo quando la fonte è autorizzata, con checkpoint, deduplicazione e riconciliazione tardiva. Non ricostruisce decisioni per run storici e non richiede chiamate LLM; il budget operativo resta indipendente dalla telemetria.
- **Codex nativo** (opt-in): legge in sola lettura `state_5.sqlite` (esclusi i titoli) e i rollout JSONL in `$CODEX_HOME/sessions/` e `archived_sessions/` tramite allowlist chiusa. Deduplica le notifiche cumulative e apre nuovi segmenti in caso di reset.
- **Codex Router** (opt-in): legge in sola lettura `usage-events.jsonl` e `cache-requests.jsonl` a livello installazione. Le due fonti non vengono sommate tra loro; lo sconto cache (`savingsUsd`) resta separato dal risparmio di orchestrazione.
- **Interfaccia web**: servita solo su `127.0.0.1` con token di sessione effimero, cookie `HttpOnly; SameSite=Strict`, protezione CSRF e **Apache ECharts distribuito localmente** (nessun CDN).

## Primo avvio: perché vedi `N/D` (attivare le fonti opt-in)

Per impostazione predefinita, dopo l'installazione è attiva soltanto la fonte **`orchestrator`**, che registra la struttura di run e tentativi ma **non** i token né i costi API. Le tre fonti che alimentano consumi, costi, risparmio e decisioni Smart restano spente per scelta *opt-in*:

- **`codexNative`** (`Codex nativo`) — token e modelli delle sessioni Codex locali;
- **`codexRouter`** (`Codex Router`) — consumi e costi dei modelli esterni (`usage-events.jsonl` e `cache-requests.jsonl`);
- **`smart`** (`Smart Delegation`) — decisioni di instradamento Smart Delegation.

Finché restano disattive, la **Panoramica** mostra `0 richieste attribuite su 0 osservate` e le schede di **Risparmio 3 modalità** riportano **`N/D`** (per scelta progettuale `cxo` non sostituisce mai i dati mancanti con `0`), **anche se i file esistono già sul computer**.

Per popolare subito la dashboard:

1. *(Facoltativo)* Esegui `cxo analytics doctor` per verificare quali fonti hanno già dati sul PC (`stateDbExists`, `sessionsExists`, `usageExists`, `cacheExists`, `eventsExists`).
2. Nella dashboard apri la scheda **Impostazioni** (oppure modifica `$CODEX_HOME/orchestrator/analytics/settings.json`) e attiva in sola lettura le fonti desiderate (`Codex nativo`, `Codex Router`, `Smart Delegation`).
3. Clicca **↻ Sincronizza** in alto nella dashboard (oppure esegui `cxo analytics sync` da terminale) e ricarica la **Panoramica**.

## Comandi CLI

Entrambi i prefissi `cxo` e `codex-orchestrator` supportano gli stessi comandi:

| Comando | Funzione |
| --- | --- |
| `cxo dashboard` | Sincronizza, avvia il server locale su loopback e apre il browser (riutilizza solo la versione corrente con pagina, script e stili disponibili) |
| `cxo dashboard --no-open` | Avvia senza aprire il browser |
| `cxo dashboard stop` | Arresta solo il server della dashboard |
| `cxo analytics status` | Stato delle fonti abilitate, conteggi nel DB e ultimo import |
| `cxo analytics sync` | Importazione incrementale delle fonti abilitate |
| `cxo analytics summary [--project] [--days N]` | Riepilogo sintetico e copertura |
| `cxo analytics models [--category CAT] [--days N]` | Performance modello × effort con intervalli di Wilson 95% |
| `cxo analytics smart [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--json]` | Decisioni Smart, richieste uniche, worker per richiesta, esiti, copertura, costo esterno e riduzione stimata |
| `cxo analytics assistance status\|sync\|summary\|requests\|demo\|export\|delete\|exclude\|enable\|disable [--help]` | Assistenza H1/H2/H3+ e continuità: richieste, risposte, consegne confermate, applicazioni, esiti, latenze, costi attribuibili, supervisori, identità e copertura. `export` accetta `json`, `portable.json`, `requests.csv` e `summary.csv` |
| `cxo analytics reviews [--project] [--days N] [--campaign ID] [--state STATO] [--severity P1] [--provider P] [--model M] [--effort E] [--page N] [--page-size N]` | Campagne di review, copertura, difetti, lateness, escalation e costi per valuta |
| `cxo analytics export reviews.csv\|review-findings.csv\|reviews.json [--project] [--days N] [--out FILE]` | Export di review con lo stesso serializzatore di CLI, HTTP e dashboard |
| `cxo analytics export smart.csv\|smart.json [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--out FILE]` | Export Smart con una riga per decisione, identificativi opachi, `N/D` e protezione da formule |
| `cxo analytics savings [--mode openai-only\|hybrid\|external-only\|all] [--baseline REF] [--days N] [--compact]` | Confronto economico nelle tre modalità (senza `--mode` usa `all` e restituisce `savingsModes`) |
| `cxo live [--compact]` / `cxo analytics live [--compact]` | Vista live «Lavoro in corso»: piano corrente, ticket, subagenti, worktree e richieste H aperte |
| `cxo analytics recommendations [--days N]` | Suggerimenti statistici locali e casi con campione insufficiente |
| `cxo analytics doctor` | Verifica `node:sqlite`, fonti, compatibilità e stato del server |
| `cxo analytics export csv\|strategies.csv\|models.csv\|json [--out FILE]` | Esportazione anonimizzata: strategie economiche (`csv`/`strategies.csv`), metriche individuali dei modelli (`models.csv`) o JSON (`json`); CSV protetto da formula injection |
| `cxo analytics disable` / `enable` | Sospende o ripristina la raccolta locale senza attivare fonti non autorizzate |

## Risparmio nelle tre modalità (3.0.0)

Il pannello **Risparmio** confronta il consumo osservato con una baseline OpenAI e mostra, per ciascuna modalità, quanto lavoro è cambiato e quanta quota OpenAI è stata risparmiata. Le tre viste condividono lo stesso perimetro e la stessa classificazione dei turni: cambiano solo l'etichetta e la chiave di lettura.

| Modalità | Che cosa misura |
| --- | --- |
| **Solo OpenAI** (`openai-only`) | Quanto lavoro è stato smistato su modelli OpenAI più leggeri rispetto alla baseline top (`astra-medium`). Con tutti i token su OpenAI la quota risparmiata è zero, anche se il costo equivalente diminuisce. |
| **Ibrida** (`hybrid`) | Quanta parte del lavoro è uscita da OpenAI verso un provider esterno e quanta quota OpenAI è stata preservata, includendo supervisore e recuperi. Le percentuali per token e per turni sono distinte. |
| **Solo Esterni** (`external-only`) | Con tutto il lavoro su provider esterni la `quota OpenAI risparmiata` è `100%`; il pannello mostra il risparmio equivalente API rispetto alla baseline OpenAI e il breakdown dei tier esterni (`low`/`high` contro `max`). |

Campi e regole comuni:

- `quotaOpenAiSavedPct` è la quota di lavoro OpenAI non consumata; `quotaOpenAiSavedTokensPct` e `quotaOpenAiSavedTurnsPct` la dettagliano per token e per turni.
- il **risparmio equivalente API** (`savingsAbsolute`, `savingsPct`) confronta il costo osservato con la baseline selezionata (`astra-medium` per impostazione predefinita). Un minor consumo equivalente **non riduce** il canone di un abbonamento già pagato.
- `pricedPct` è la percentuale di turni con un listino noto. Il confronto usa le sole richieste valorizzabili su entrambi i lati nella stessa valuta. `comparableTurns` riporta la copertura del confronto e `missingPrices` elenca i prezzi effettivi mancanti.
- le **valute restano separate**: `EUR` e `USD` non vengono sommati né convertiti e i totali per valuta vivono in `byCurrency`. Un perimetro multivaluta marcato `MIXED` mostra `N/D` sugli aggregati invece di una somma inventata.
- con dati insufficienti la modalità può essere dichiarata incoerente (`modeConsistent: false`) senza alterare i conteggi reali. Una modalità o una baseline sconosciuta produce un errore esplicito, mai un risultato inventato.

```powershell
cxo analytics savings                          # confronto completo delle tre modalità
cxo analytics savings --mode hybrid            # sola vista Ibrida
cxo analytics savings --mode external-only --baseline sol-medium
cxo analytics savings --days 30
```

### Approvazioni automatiche di Codex

Dalla 3.2.2 il pannello **Approvazioni automatiche di Codex** mostra separatamente le registrazioni di `codex-auto-review` per il periodo selezionato. Mostra il numero di registrazioni, i token, l’equivalente API e il valore degli stessi token al prezzo di riferimento. Se manca un prezzo necessario al totale, la scheda mostra `N/D`. Un prezzo di listino pari a zero non prova che il servizio sia gratuito.

Il calcolo esclude queste registrazioni da entrambi i costi confrontati, dalle percentuali di risparmio, dalla quota OpenAI e dalle statistiche di efficienza del pannello. Se nel periodo ci sono solo approvazioni, il risparmio è `N/D`. Se il lavoro è tutto su Astra Medium e il riferimento è lo stesso, il risparmio è zero. I totali di utilizzo e la vista Modelli conservano anche i controlli automatici. Lo storico viene ricalcolato in lettura senza modificare i dati salvati.

La modalità **Solo esterni** riguarda il lavoro orchestrato. Le approvazioni possono continuare a usare il revisore nativo. Se Codex Router inoltra una richiesta a un provider a consumo come DeepSeek, l’eventuale addebito segue il piano di quel provider. Il filtro riconosce il nome `codex-auto-review` e non scarta automaticamente le richieste registrate con il nome di un altro modello.

La CLI espone il dettaglio in `savingsModes.autoReview` con `cxo analytics savings --days today --mode all --json`. L’API lo restituisce in `autoReview` su `GET /api/savings`. I campi `actual` e `baseline` riportano le registrazioni valorizzate e gli importi distinti per valuta.

## Metriche di efficienza dell'orchestrazione

Lo stesso pannello mostra anche **come** è stato speso il lavoro, non solo quanto è costato. L'efficienza riusa la classificazione dei turni della vista Risparmio.

- `rootTurns`: turni del Root (il modello della chat).
- `coordinatorTurns`: turni dei coordinatori di fase.
- `workerTurns`: turni dei worker foglia.
- `reviewerTurns`: turni dei revisori indipendenti.
- `waitTurns`: turni di attesa o polling, cioè interrogazioni senza un nuovo evento utile.
- `coordinationToProductiveRatio`: rapporto tra turni di coordinamento e turni produttivi.

La **distribuzione compiti semplici vs complessi** (`distribution.simpleVsComplex`) ripartisce i turni per complessità (`trivial`, `simple`, `moderate`, `complex`, `unknown`) e ne calcola la percentuale. Le metriche di fase e di worktree (`phases`, `worktrees`) compaiono solo quando i dati esistono: senza di essi restano **non disponibili** (`available: false`, valori `null`), mai `0`.

## Vista live «Lavoro in corso»

La vista **Lavoro in corso** mostra in tempo reale a che ticket è arrivato il piano, quali subagenti sono attivi e quali richieste `HELP H1/H2` sono aperte, **senza esporre contenuti**.

| Superficie | Funzione |
| --- | --- |
| `GET /api/live` | Snapshot completo: piano corrente, fasi, ticket, subagenti per ruolo/modello/effort, worktree e campagne review. |
| `GET /api/savings` | Riepilogo del risparmio nelle tre modalità, in parità con `cxo analytics savings`. |
| `GET /api/events` (SSE) | Canale server-sent events: a ogni cambiamento reale emette un evento `live_update`, così la pagina si aggiorna senza ricaricare. |
| `cxo live [--compact]` | Alias CLI della vista live. |
| `cxo analytics live [--compact] [--json]` | La stessa proiezione del comando precedente. |
| `cxo analytics savings [--mode ...] [--compact]` | Riepilogo del risparmio da terminale. |

Badge di stato della connessione mostrati dalla pagina:

| Badge | Significato |
| --- | --- |
| **Live** | Dati freschi, lavoro attivo in corso. |
| **Riconnessione** | Il canale SSE è caduto e la pagina sta riconnettendosi. |
| **Stale** | Nessun aggiornamento oltre la soglia di inattività: il lavoro potrebbe essere fermo. |
| **Nessun lavoro attivo** | Non c'è un piano in esecuzione; l'ultima sessione conclusa resta visibile a parte. |

Gli endpoint `GET /api/live`, `GET /api/savings` e il canale `GET /api/events` seguono le protezioni locali delle altre rotte: ascolto solo su `127.0.0.1`, verifica di `Host` e `Origin` e nessun CORS. Le fonti sono in sola lettura (`.orchestrator/plans/`, `.orchestrator/runs/`, `.orchestrator/worktrees-state.json`, campagne `review-loop` e continuità) e non vengono mai scritte.

### Privacy della vista live

- Lo snapshot live e gli eventi `live_update` non contengono prompt, contenuti dei file, trascrizioni, segreti o credenziali.
- I thread dei worker sono pseudonimizzati (`w_<hash>`); i campi testuali liberi (dettaglio dei blocchi, titoli dei difetti, note) non entrano nella proiezione.
- La vista non registra telemetria aggiuntiva e non modifica `analytics.db`: legge solo gli artefatti operativi già presenti.

## Costi, listini e limiti

- Configura i listini verificati in `$CODEX_HOME/orchestrator/analytics/pricing.json` (dalla sezione **Impostazioni** della dashboard) oppure aggiornali automaticamente dal catalogo pubblico di OpenRouter:
  - dalla dashboard: scheda **Impostazioni → ↻ Aggiorna listini da OpenRouter** (aggiorna il JSON dei listini e preserva eventuali regole manuali);
  - da terminale: `cxo analytics pricing sync-openrouter --dry-run` per l'anteprima e `cxo analytics pricing sync-openrouter` per salvare.
- Usa `pricing.json` per l'**equivalente API** dei token (coerente tra provider e modelli, compresi piani a canone fisso come OpenCode Go o Z.ai Coding Plan) e `subscriptions.json` per dichiarare i piani a canone fisso: i modelli gratuiti (`opencode-free`, `*-free`), locali (`colab-colibri`) e di sistema (`codex-auto-review`) vengono impostati a `0`.
- La tendina **Riferimento** (in alto nella barra filtri) si popola automaticamente anche dai modelli presenti in `pricing.json`: cambiando riferimento, il badge `baseline` e i calcoli del pannello **Risparmio 3 modalità** si aggiornano immediatamente.
- Dalla tendina **Intervallo temporale** puoi filtrare anche **Oggi** (`--days today`, dall'inizio del giorno locale corrente) e **Ultime 24 ore** (`--days 1`).
- I modelli privi di listino restano **`N/D`** (mai sostituiti da zero).

### Filtri condivisi e personalizzazione delle tendine

Le due tendine in alto nella barra filtri si applicano in modo uniforme a **tutte le schede** della dashboard (**Panoramica**, **Conversazioni**, **Progetti**, **Modelli ed effort**, **Specializzazioni**, **Costi e risparmio**, **Orchestrazione**, **Review Loop**, **Smart Delegation**, **Suggerimenti**):

1. **Intervallo temporale:** permette di scegliere `Oggi`, `Ultime 24 ore`, `Ultimi 7 giorni`, `Ultimi 30 giorni`, `Ultimi 90 giorni` oppure `Tutto lo storico`.
2. **Riferimento (`baseline`):** determina il modello di confronto per il calcolo del risparmio equivalente API. L'elenco viene generato automaticamente unendo:
   - i profili OpenAI del catalogo del motore (`Astra`, `Sol`, `Luna` con i relativi effort);
   - ogni modello aggiunto in `$CODEX_HOME/orchestrator/analytics/pricing.json`.
   Per **aggiungere, modificare o rimuovere** modelli nella tendina **Riferimento**: apri **Impostazioni → Listini prezzi**, modifica il JSON (o clicca **↻ Aggiorna listini da OpenRouter** / esegui `cxo analytics pricing sync-openrouter`) e premi **Salva listini**. Le nuove voci compaiono subito nella tendina in alto su tutte le schede.

### Navigazione del browser (Indietro / Avanti)

Ogni cambio scheda aggiorna l'hash dell'URL (`#view=<scheda>`, inclusi gli eventuali filtri di scope `projectId`, `threadId`, `runId` quando apri **Review Loop** da un progetto, una conversazione o una Task Unit). Puoi quindi usare normalmente i pulsanti **Indietro** e **Avanti** del browser per muoverti tra le viste senza chiudere la dashboard.
- Gli **addebiti osservati**, il **costo riportato dal provider**, l'**equivalente API** e lo **sconto cache** restano sempre separati.
- Per abbonamenti a canone fisso, un minor consumo equivalente non riduce il canone mensile già pagato.
- Nella modalità `per_verified_task`, il **costo della strategia per task verificato** include anche i fallimenti definitivi e le interruzioni concluse, mentre il **costo medio delle sole esecuzioni riuscite** resta un indicatore distinto. Le **attività ancora in corso** sono escluse dal costo per risultato e la loro spesa è esposta a parte (`activeCost`, `activeTasks`), mentre la spesa osservata complessiva resta visibile.
- Il **costo osservato** è canonico e indipendente dalla baseline (`observedStrategyCost`, `observedCurrency`, `observedCostPerVerifiedTask`) ed è separato dalla valuta del confronto (`comparisonCurrency`): anche con una baseline in valuta incompatibile o priva di listino il KPI osservato resta disponibile e invariato. I task con valuta incompatibile sono esclusi dal confronto, mentre quelli confrontabili nella stessa valuta vengono preservati.
- Il **costo effettivo della strategia** (`effectiveStrategyCost`, `effectiveStrategyCostPerVerifiedTask`) è valorizzato solo se tutte le esecuzioni concluse sono completamente valorizzate. `verifiedTaskCoveragePct`, `strategyCoveragePct` e `unpricedConcludedRuns` distinguono la copertura dei risultati verificati da quella dell'intera strategia ed estendono la stessa regola a Costi, Modelli, strategie miste, esportazioni e simulazioni.
- Il **confronto con la baseline** usa esclusivamente i task interamente confrontabili (tutte le richieste valorizzate): costo corrente, costo alternativo, risparmio assoluto e percentuale derivano dallo stesso campione. I contatori `comparableRuns`, `comparableVerifiedTasks`, `comparableFailedRuns` e `comparableStoppedRuns` distinguono esecuzioni confrontabili e risultati verificati. Senza almeno un risultato verificato confrontabile il risparmio percentuale è `N/D` e il campione lo segnala esplicitamente; gli importi aggregati del campione restano disponibili a parte (`comparableSavingsTotal`).
- La **supervisione condivisa** tra Task Unit contemporanee viene ripartita prima dei filtri e applicata in modo coerente a panoramica, modelli, costi, grafici ed esportazioni.
- Il **risparmio** viene calcolato sul solo campione confrontabile con la baseline selezionata e accompagnato dalla copertura del confronto. Il costo osservato generale resta un indicatore separato e indipendente dalla baseline scelta; nella tabella delle simulazioni compaiono esclusivamente importi riferiti allo stesso campione.
- I tentativi `unavailable` sono distinti dai tentativi eseguiti: non producono esiti di apprendimento e non richiedono telemetria, salvo eventuali costi già addebitati dal provider. Sono esclusi dal percorso eseguito e dall'attribuzione economica dei modelli: `plannedPath`, `executedPath` e `unavailableAttempts` conservano separatamente il percorso pianificato da quello realmente eseguito, mentre le statistiche individuali dei tentativi restano visibili. Lo schema SQLite v5 conserva la ricostruzione dello stato operativo storico dei tentativi dagli eventi già registrati, senza alterare gli esiti di apprendimento, e aggiunge le proiezioni di Automatic Review Loop.
- I percorsi con più modelli, effort o provider nello stesso tentativo sono rappresentati come **strategie miste** autonome, senza attribuire il costo complessivo all'ultimo effort osservato. Il percorso conserva l'identità dei provider (`provider · modello · effort`) ed espone `strategySteps` con il canale di accesso quando disponibile. Il raggruppamento usa una chiave strutturata indipendente dall'etichetta: esecuzioni con provider diversi restano strategie distinte in Modelli e Raccomandazioni, con etichetta arricchita del provider quando serve a distinguerle.
- Il percorso delle strategie miste è ricostruito sull'intera esecuzione includendo tutti i tentativi eseguiti in ordine temporale, anche quelli ordinari iniziali o di recupero. Ogni esecuzione appartiene a una sola aggregazione economica strategica principale: la somma delle strategie ordinarie e miste coincide con il costo strategico complessivo a parità di filtri e valuta. Nelle raccomandazioni l'esito della strategia mista deriva dallo stato finale del run (`verified`, `failed`, `stopped`), così un tentativo recuperato con successo non viene più classificato come fallito.
- Le esecuzioni multivaluta completamente valorizzate non perdono importi: `observedStrategyByCurrency` ed `effectiveStrategyByCurrency` espongono i totali per valuta, `singleCurrencyCostedTasks` e `multiCurrencyCostedTasks` distinguono le esecuzioni concluse, e le strategie miste espongono gli stessi importi per valuta e per task verificato. `observedCostPerSuccessByCurrency` ed `effectiveCostPerSuccessByCurrency` calcolano il costo unitario dai soli successi valorizzati (`costedVerifiedNano` / `costedVerifiedAttempts`), mai dal consumo complessivo del modello, e nella dashboard la colonna `Costo/succ.` mostra gli importi per valuta oppure `N/D` senza successi valorizzati. Il confronto con una baseline monovaluta esclude i task multivaluta senza sommarli a una valuta diversa.
- `pricingCoveragePct` misura la disponibilità dei listini sulle richieste, `requestCoveragePct` le richieste effettivamente incluse nel confronto confrontabile e `comparisonTaskCoveragePct` i task inclusi. Anche quando tutti i risultati sono interruzioni o fallimenti definitivi, gli importi aggregati del campione confrontabile restano disponibili; il costo per risultato verificato e il risparmio percentuale restano `N/D`.
- Le raccomandazioni ordinarie usano la stessa identità strutturata `provider · modello · effort` delle metriche, includono il provider in chiavi, titoli, evidenze e patch proposte e mantengono separati i campioni locali e globali nel fallback adattivo. La scelta della valuta di confronto privilegia quelle con risultati verificati confrontabili, poi il numero di verificati, il totale delle esecuzioni e la valuta predefinita del listino.
- I tentativi sono classificati in modo disgiunto come `executed`, `unavailable` o `unknown` (`planned = executed + unavailable + unknown`). I consumi reali collegati a un tentativo indisponibile o in stato sconosciuto restano nel totale osservato (`observedTotalCost`, `observedTotalByCurrency`) ma sono separati dal costo della strategia eseguita (`executedStrategyCost`): `unavailableAttemptCost`, `unavailableAttemptByCurrency`, `unavailableAttemptsWithUsage`, `unknownAttemptCost`, `unknownAttemptByCurrency`, `unknownAttemptsWithUsage`, `unreconciledAttemptCost`. Un consumo con run ma senza tentativo resta non attribuito alla strategia (`unreconciledAttemptCost`).
- La rappresentazione canonica delle esecuzioni (`buildCanonicalRuns` / `buildCanonicalRunStrategy` in `analytics/metrics/economics.mjs`) è condivisa da Modelli, Raccomandazioni ed Export: il percorso eseguito include i tentativi eseguiti con telemetria oppure, in assenza di telemetria, il fallback ai metadati del tentativo; `unavailable` e `unknown` restano esclusi dal percorso eseguito. Modelli e Raccomandazioni producono lo stesso `strategyKey`, lo stesso percorso e gli stessi conteggi per strategia.
- Le raccomandazioni separano la selezione delle esecuzioni concluse (`verified`, `failed`, `stopped`) dalla selezione degli esiti utilizzabili per l'apprendimento individuale: le strategie miste interrotte restano visibili con `stoppedCount`, senza essere trattate come fallimenti del modello.
- Le strategie ordinarie espongono la distribuzione dei percorsi effettivi (`executedPaths` con `path`, `tasks`, `verified`, oltre a `directSuccessCount`, `recoveredSuccessCount` e `recoveryRatePct`), indipendente dall'ordine dei run; Modelli, export e raccomandazioni usano ordinamenti deterministici.
- Le esportazioni distinguono `strategies.csv` (`exportStrategiesCsv` / `exportModelsCsv`) e `models.csv` (`exportModelMetricsCsv`). `strategies.csv` contiene una riga per strategia e valuta con campi esclusivamente strategici (`strategy_tokens`, `strategy_attempts`, `strategy_observed_by_currency`, `strategy_effective_by_currency`, `executed_paths`, `direct_success_count`, `recovered_success_count`, `recovery_rate_pct`), costo osservato/effettivo e costo per successo riconciliati con il motore economico per valuta; le righe per valuta condividono `strategy_id` e i token strategici vanno deduplicati per `strategy_id`. `models.csv` riporta le metriche e i consumi individuali dei modelli senza aggregazione strategica. CLI (`cxo analytics export strategies.csv|models.csv`), HTTP (`/api/export/strategies.csv`, `/api/export/models.csv`) e dashboard condividono le stesse funzioni; `/api/export/csv` è mantenuto come alias di `strategies.csv`.

### Come leggere i risultati delle strategie

Un successo è diretto se basta un solo tentativo eseguito. Cambiare effort durante quel tentativo resta un successo diretto. Se il primo tentativo fallisce e il secondo riesce, il successo è recuperato anche quando modello ed effort restano identici. Le indisponibilità e gli stati sconosciuti sono esclusi dal conteggio dei tentativi eseguiti.

- In `strategies.csv`, `recovery_rate_pct` indica la percentuale dei successi verificati che hanno richiesto più tentativi. Senza successi il campo resta vuoto.
- `evaluated_attempts` conta i tentativi della strategia con esito autonomo, assistito o fallito. È il denominatore di `autonomous_pct`, `assisted_pct` e `failed_pct`. Un fallimento seguito da un successo autonomo dà il 50% di tentativi falliti e un successo recuperato.
- Per le strategie ordinarie, `strategy_id` dipende dal provider, dal modello e dall’effort del primo tentativo eseguito. La fase iniziale o sostitutiva non cambia l’identificativo. Rigenera gli export precedenti prima di confrontarne gli ID con quelli nuovi.
- Per aggregare più valute, somma gli importi separatamente per valuta e conta token, tentativi e task una sola volta per `strategy_id` in ogni esportazione. Per i risultati del singolo modello usa `models.csv`.
- Una richiesta collegata al task senza un numero di tentativo valido resta nel totale osservato. In `taskUnits` trovi i token in `tokens.unreconciled` e il costo in `costs.unreconciledAttemptCost`. La richiesta non completa la copertura del primo tentativo.

## Smart Delegation

La vista **Smart Delegation** risponde alla domanda «Ho risparmiato con Flash sui test?» e mostra decisioni `direct`, `delegate`, `split` e `blocked`, worker per richiesta, esiti verificati, costo esterno, copertura e riduzione stimata. È raggiungibile dalla navigazione principale e dagli approfondimenti in Panoramica, Orchestrazione, Progetti, Conversazioni e Costi e risparmio. I filtri coprono periodo, progetto, chat attribuita, setup e categoria. Le stesse combinazioni sono disponibili su CLI, API HTTP ed export.

La colonna finale `projectKey` del CSV distingue i progetti. Per collegare righe, dettagli e costi usa la coppia `projectKey` e `decisionId`. Anche i gruppi di richiesta restano separati per progetto. Gli importi sono distinti per valuta. Se manca un prezzo, il totale della valuta interessata appare come `N/D`.

La proiezione ha `schemaVersion: 1` e conserva una riga per decisione. `summary.decisions` conta le decisioni, `summary.uniqueRequests` i gruppi di richiesta; una richiesta condivisa non viene duplicata nei totali. Per una richiesta confrontabile il riferimento esplicito è `B` e il consumo OpenAI effettivo della strategia è `A`, comprensivo di coordinamento, H1/H2, output del supervisore, lettura dei rapporti, verifiche e tentativi falliti. `delta = B − A`; la percentuale aggregata è `100 × (ΣB − ΣA) / ΣB` e non la media delle percentuali. Il costo della strategia include il provider esterno; una richiesta con supervisore esterno e senza confronto OpenAI lascia la riduzione `N/D` e mostra solo il consumo osservato.

La **copertura del confronto** è il numero di richieste uniche con almeno una decisione confrontabile diviso per le richieste uniche concluse ammissibili. Le esclusioni distinte sono `nonEquivalent`, `incompleteAttribution`, `noReference`, `active` e `blocked`; una richiesta bloccata non è un’esecuzione e viene mostrata a parte. I campi `observedOpenAiTokens`, `referenceOpenAiTokens`, `deltaTokens`, `comparable`, `excludedReason` e `costsByCurrency` mantengono gli assenti come `N/D` o `null`, non come zero. I segni negativi e gli zeri reali sono conservati. Gli importi si sommano per valuta, mai fra valute diverse, e senza un listino completo nella stessa valuta la differenza economica resta `N/D`.

Nel campione canonico A/B/C, A ha riferimento 10000, OpenAI osservati 3000, esterni 8500; B ha 2000, 2500 e 1500; C non ha riferimento. Il totale OpenAI osservato è 6500, gli esterni 10600, il riferimento del campione 12000, l’osservato del campione 5500, il delta 6500 e la riduzione **54,17%** con copertura **2/3**. B ha delta −500 e riduzione −25%; C è escluso senza migliorare la percentuale. Se per A il riferimento costa 0,10 EUR, la supervisione 0,03 EUR e Flash 0,02 EUR, la differenza economica è 0,05 EUR.

La card «Riduzione stimata dei token OpenAI» mostra sempre «La quota dell’abbonamento non è misurata» e distingue input stimato da totale confrontabile. Un costo esterno espresso in token non diventa automaticamente una fattura, e la quota di un abbonamento già pagato non si riduce al calare delle chiamate. Senza dati la vista indica quali fonti opzionali servono e mette a disposizione il pulsante **Demo**; attivare una fonte non è necessario per usare Daily o Smart Delegation.

## Assistenza e continuità

La vista **Assistenza e continuità** misura il percorso richiesta → risposta → consegna → applicazione → esito usando gli eventi operativi del protocollo assistenza, gli snapshot e i segmenti di continuità, l’identità del supervisore e, quando attivati, i collegamenti Smart. Dashboard, CLI, HTTP ed export usano la stessa funzione di calcolo, `computeUxAnalytics`.

La coorte usa `requestAt`, con `from` incluso e `to` escluso. Risposte ed esiti tardivi restano collegati alla richiesta. H1, H2 e H3+ sono separati e gli ID uguali in progetti diversi restano distinti. Una risposta registrata non dimostra la consegna: per il successo `sameWorker` servono esito del run verificato, consegna confermata e assenza di richieste o sostituzioni successive. Sostituzioni e subentri sono conteggiati a parte. Una risposta H2 successiva esclude il successo H1. Con denominatore zero `rate` vale `null` e la visualizzazione mostra `N/D`.

Le latenze usano la mediana e il p95 per rango più vicino superiore, escludendo tempi mancanti o negativi con il motivo. Token e importi provengono solo dai campi attribuibili allo scambio. Le valute restano separate senza conversioni e un costo mancante produce copertura parziale o `N/D`. I costi dei segmenti di continuità compaiono nella sezione supervisione e non vengono ripartiti tra le richieste. Un segmento con più run viene segnalato come condiviso. Gli eventi rifiutati dal protocollo restano fuori dai conteggi e compaiono in `summary.orphans`.

Filtri: `--from`, `--to`, `--project KEY`, `--model ID`, `--role worker|reviewer|supervisor`, `--setup VERSION`, `--h H1|H2|H3|other`, `--reason MOTIVO`, `--supervisor REF`, `--now ISO` e `--demo`. Un filtro sconosciuto o incoerente produce `UX_ANALYTICS_UNKNOWN_FILTER` o `UX_ANALYTICS_INVALID_FILTER`.

```powershell
cxo analytics assistance status
cxo analytics assistance sync
cxo analytics assistance summary --h H2 --from 2026-12-01T00:00:00.000Z --to 2026-12-22T00:00:00.000Z
cxo analytics assistance requests --role worker --reason permissions
cxo analytics assistance demo
cxo analytics assistance export portable.json --out .\riepilogo.json
cxo analytics assistance export requests.csv --out .\richieste.csv
cxo analytics assistance disable
cxo analytics assistance enable
cxo analytics assistance delete --project project_...
cxo analytics assistance exclude --project project_...
```

`demo` produce la vista sintetica A–E riconoscibile da `demo: true`, senza scrivere nel database reale. L’export portabile è un riepilogo aggregato: rimuove identificativi di progetto, run, evento e supervisore, filtri, richieste, aggregati legacy e decisioni policy. Non è un backup dei dati locali. Il CSV delle richieste riusa la sanificazione contro formula injection. Con `--out` il file viene scritto con permessi `0600`. Senza `--out`, gli export CSV scrivono su stdout.

Le rotte locali della dashboard sono `GET /api/ux/status`, `GET /api/ux/assistance`, `GET /api/ux/assistance/summary`, `GET /api/ux/assistance/requests`, `GET /api/ux/demo`, `GET /api/ux/export/json`, `GET /api/ux/export/portable.json`, `GET /api/ux/export/requests.csv`, `GET /api/ux/export/summary.csv`, `POST /api/ux/sync`, `POST /api/ux/delete`, `POST /api/ux/exclude` e `POST /api/ux/settings`. Tutte richiedono il cookie di sessione locale `cxo_session` emesso da `/api/session` o dal caricamento della dashboard. Le mutazioni richiedono anche `X-CSRF-Token`. Host e Origin sono verificati dal server e il CORS non è abilitato. Senza sessione la risposta è `403` con `UX_LOCAL_AUTH_REQUIRED`.

Con la raccolta disattivata (`cxo analytics disable` o `POST /api/ux/settings`), `sync` restituisce `telemetry_disabled` e non importa nuovi eventi. Intervalli disabilitati ed esclusioni del progetto vengono applicati anche durante la sincronizzazione. La cancellazione per progetto o per esclusione impedisce il reimport. La cancellazione per run o per intervallo rimuove le righe e registra tombstone, così una sincronizzazione successiva non le ripristina. Il documento di ripresa in `$CODEX_HOME` non viene modificato dalla consultazione analitica. I dettagli del contratto sono in [UX-ANALYTICS.md](../UX-ANALYTICS.md).

## Review Loop: vista, KPI e avvisi

La vista **Review Loop** è raggiungibile dalla navigazione principale e dai dettagli di progetto, chat e Task Unit. Il primo rilascio è in sola lettura. In alto mostra stato, motivo di pausa, round consumati e residui, costo, copertura e difetti aperti. Al centro espone la cronologia per round con difetti nuovi, persistenti, chiusi, riaperti, tardivi ed escalation motivate. In basso confronta ruoli e prove. I filtri coprono periodo, progetto, campagna, stato, ruolo, categoria, provider, modello, effort e severità. Filtrare le campagne agisce sull’intera campagna, mentre la ripartizione per fase o ruolo non riduce il denominatore dei KPI di campagna.

| KPI | Definizione e denominatore |
| --- | --- |
| Accettazione | Campagne `accepted` divise per campagne chiuse. Di default le `cancelled` sono escluse dal denominatore e mostrate a parte. `paused` e `unknown` sono evidenziati. |
| Successo al primo intervento | Difetti chiusi alla prima verifica senza riapertura entro fine campagna, divisi per difetti con prima verifica conclusiva. I sospesi restano separati. |
| Completezza iniziale del reviewer | Difetti validi rilevabili in R1 e trovati in R1, divisi per tutti i difetti dimostrati rilevabili in R1, inclusi quelli scoperti dopo. È una stima retrospettiva provvisoria fino alla chiusura. |
| Rilievi tardivi | Conteggi separati di `late_missed`, `new_evidence`, `introduced` e causa `unknown`, con severità e round. Escludono i duplicati senza controprova. |
| Precisione del reviewer | Confermati divisi per confermati più respinti con prova. Pendenti e duplicati non entrano nel denominatore. |
| Persistenza | Verifiche fallite sullo stesso ID divise per interventi verificati. Le riaperture e i passaggi senza intervento restano distinti. |
| Consumi per fase | Token e importi per sviluppo, test, review, correzione, supervisione e residui, per provider, modello, effort e valuta. Ogni richiesta viene contata una volta. |
| Costo per campagna accettata | Costi delle campagne concluse nel campione divisi per campagne accettate valorizzate. Se la copertura è incompleta mostra copertura e costo effettivo `N/D`. Senza successi resta `N/D` mentre i totali restano visibili. |
| Budget e tempo | Spesa misurata, stima, riserve, consumo ignoto, durata attiva e totale, motivo di arresto. L’equivalente API resta separato da addebiti e abbonamento. |

Ogni rapporto quantitativo espone `{numerator, denominator, value}` e usa `value: null` quando il denominatore è zero. Le percentuali non vengono fabbricate per dataset vuoti. Le campagne con qualità diversa da `complete`, con `pendingRuns` o con una lacuna sono mostrate come `unknown`/non attendibili. Il costo assente resta `null` e l’interfaccia mostra `N/D`.

Gli avvisi accompagnano sempre il testo del colore e sono distinguibili da tastiera:

- campagna `paused` o `incomplete` con motivo esplicito, per esempio `insufficient_budget`, `unknown_cost`, `round_limit`, `review_incomplete`, `worker_start_limit` o `audit_read_only`.
- budget con consumo ignoto o copertura monetaria incompleta, senza conversione automatica fra valute.
- reviewer con omissioni confermate o copertura incompleta, senza trasformare il punteggio in un blocco automatico delle segnalazioni.
- difetto bloccante ancora aperto o cella obbligatoria `blocked`, che impediscono l’accettazione.
- dataset vuoto o progetto escluso, con istruzioni per il primo utilizzo e nessun successo fittizio.

### Filtri on-demand e «Copertura costi» (telemetria dei worker)

- **Filtri e descrizione on-demand:** il pannello introduttivo e il form di ricerca completa sono chiusi per impostazione predefinita, così la pagina mostra subito KPI, costi e campagne (o lo scope attivo di chat/progetto/Task Unit). Clicca **Filtri e info** nell'intestazione per aprire o chiudere i filtri; il pulsante indica il numero di filtri attivi quando presenti.
- **Che cosa misura «Copertura costi»:** indica la percentuale di run collegati alla campagna con **telemetria worker completa e tutti i consumi valorizzati** dal listino (`run completi / run collegati`). Può risultare **`0,0% · Parziale (telemetria worker assente)`** anche quando vedi un importo in dollari: quell'importo proviene solo dal supervisore Codex, mentre per il worker mancano le righe di utilizzo collegate al `run_id`. Per integrità contabile `cxo` non inventa né stima i token mancanti.
- **Come ottenere la telemetria dei worker:**
  - **Worker OpenAI nativi (subagenti Codex):** la raccolta è automatica tenendo attivo **`Codex nativo`** (`codexNative: true` in **Impostazioni**) e con il modello presente in `pricing.json`. `cxo` legge i token del subagente dai rollout JSONL di Codex (`$CODEX_HOME/sessions/`) e li aggancia al `worker_thread_id`.
  - **Worker esterni (`deepseek`, `openrouter`, `opencode-go`, `zai`, ecc.):** Codex nativo non vede i token consumati da CLI/provider esterni. Servono **`Codex Router`** attivo (`codexRouter: true`) **e** il passaggio delle chiamate del worker attraverso **`codex-router`** (che registra `usage-events.jsonl` e `cache-requests.jsonl` correlati al run/thread), oppure un adattatore che riporti esplicitamente token e costi nell'evento del run. Se il worker gira fuori da `codex-router`, la campagna resta correttamente segnalata come **`Parziale · telemetria worker assente`**.

### Schema JSON, CLI, HTTP ed export

`cxo analytics reviews`, `GET /api/reviews`, `GET /api/reviews/:id`, `GET /api/export/reviews.json`, `GET /api/export/reviews.csv` e `GET /api/export/review-findings.csv` usano lo stesso oggetto:

```text
schemaVersion: 1
total: numero di campagne filtrate
page, pageSize: paginazione
kpis: acceptance, cancelled, paused, unknown, firstFix, provisional,
      completeness, precision, persistence, reopened, pending, late,
      costs, phases
campaigns: elenco di campagne con stato, qualità, budget, difetti,
           round, prove, ruoli, costi, fasi e attribuzione
```

La CLI usa `--page` e `--page-size` (oppure `--page-size=N`), l’HTTP usa `page` e `pageSize`. Un filtro non valido produce `400`, una campagna inesistente `404`. La paginazione non cambia i totali delle campagne filtrate. `reviews.csv` contiene una riga per campagna e valuta con `campaignId`, progetto pseudonimo, stato, qualità, round, difetti aperti, durata, valuta, token, costo osservato, copertura e completezza. `review-findings.csv` contiene una riga per difetto con `campaignId`, `findingId`, criterio, severità, round, classificazione iniziale, stato, causa tardiva, riapertura e numero tentativi, senza token o importi duplicati. I campi CSV sono protetti da formula injection.

### Modalità demo e schema `/api/demo`

`GET /api/demo` restituisce un payload sintetico con `demo: true`, `notice`, `overview`, `chats`, `projects`, `models`, `tasks`, `costs`, `orchestration`, `recommendations`, `reviews` e `smart`. `reviews` è prodotto dallo stesso serializzatore del report reale. Nel campione corrente `reviews.schemaVersion` è 1, `reviews.total` è 2, `reviews.page` è 1, `reviews.pageSize` è 25, le campagne sono `demo-open` in `paused` e `demo-done` in `accepted`, e `reviews.kpis.acceptance.value` è 1. `smart` è costruito da dati sintetici deterministici con lo stesso schema della proiezione reale. La demo è esplicita, in sola lettura, non scrive in `analytics.db`, non accede ai registri personali e non mescola dati sintetici con quelli utente.

## Privacy e cancellazione

- Nessun prompt, risposta, trascrizione, commento libero o percorso assoluto viene memorizzato nel database analytics o nelle esportazioni.
- Gli identificatori di chat e progetto sono pseudonimizzati con HMAC-SHA256 e chiave locale protetta (`.hmac-key`).
- Per Automatic Review Loop vengono importati soltanto ID pseudonimi, stati, severità, date, misure, round, conteggi e riferimenti tecnici resi pseudonimi. I `proofRef`, gli ID run, le versioni e i riferimenti alle prove non vengono esportati in chiaro. I registri operativi completi restano nella cartella privata `$CODEX_HOME/orchestrator/review-loops/`.
- Per Smart Delegation vengono importati solo decisioni, azioni, motivi stabili, categorie, ruoli, assi, modelli, effort, setup, esiti, copertura, token e costi. Prompt, testi liberi, patch, percorsi assoluti, ID chat in chiaro e segreti non entrano nelle righe o negli export. Fonti Smart e native seguono opt-in, esclusioni, retention e cancellazione; un purge non viene riproposto dalla sync.
- Per assistenza e continuità vengono importati solo eventi, snapshot, segmenti e collegamenti validati dai rispettivi contratti: identificativi pseudonimi, ruoli, modelli, provider, effort, motivi, stati, latenze, token e importi. Campi liberi, prompt, trascrizioni, credenziali e percorsi vengono rifiutati dai normalizzatori. Il riepilogo policy contiene solo stato, revisioni e conteggi, senza decisioni, fiducia o consensi. Il documento di ripresa non viene modificato dalla sincronizzazione o dalla consultazione.
- La cancellazione selettiva dalla dashboard registra marcatori minimi (`exclusions`) per impedire la reimportazione alla sincronizzazione successiva, senza mai modificare i registri sorgente di Codex o del Router.
- Retention, intervalli disabilitati, esclusione del progetto, cancellazione di una campagna e purge valgono anche per gli eventi `review-loop`. Un purge non viene ripristinato dalla sincronizzazione successiva. L’esclusione di un progetto ne rimuove le campagne dalla proiezione analytics.
- Per disattivare la raccolta: `cxo analytics disable`. Per rimuovere i dati locali, elimina `$CODEX_HOME/orchestrator/analytics/`.
- Disattivare la raccolta non disattiva Automatic Review Loop. Il ciclo operativo e `cxo review-loop report ID` continuano a funzionare senza analytics. Non riattivare la raccolta per aggirare un’esclusione o un purge.

## Migrazione, backup e rollback

La proiezione corrente porta lo schema SQLite alla versione 5 con migrazione transazionale da v4 e tabelle dedicate a campagne, eventi, collegamenti ai run e difetti. Prima di migrare dati reali prepara un backup consistente di `analytics.db` e prova la copia. I registri operativi e le configurazioni non vanno cancellati per eseguire un rollback.

Assistenza e continuità usano un database separato, `$CODEX_HOME/orchestrator/analytics/ux-v1/ux-analytics.db`, con schema proprio `schemaVersion: 1` e tabelle `ux_assistance_events`, `ux_legacy_aggregates`, `ux_continuity_snapshots`, `ux_supervision_segments`, `ux_smart_links`, `ux_exclusions`, `ux_tombstones` e `ux_sync_state`. Una versione futura viene rifiutata con `UX_ANALYTICS_SCHEMA_UNSUPPORTED`. Reimportare gli stessi eventi, anche in ordine invertito o duplicato, non cambia le proiezioni. Un evento con lo stesso ID e contenuto diverso viene conteggiato come conflitto senza sovrascrivere il primo. L’import storico riusa `migrateLegacyAssistance` e non inventa H1, risposte, consegne o applicazioni.

Per tornare a una versione software precedente ripristina software e schema compatibili conservando i dati dell’utente. Disattivare `analytics` o `reviewLoop` non retrocede lo schema del database. Un purge già applicato non viene annullato dal rollback. Le quote di supervisione già attribuite restano canoniche e non vanno ricalcolate a mano nei report. Il ripristino di una configurazione con `cxo setup restore` non modifica `analytics.db` né `ux-analytics.db`.

## Skill dedicata

Le skill `$orchestrator-analytics` e `$analytics` interrogano esclusivamente i comandi aggregati `cxo analytics ... --json` e l’API locale protetta, segnalando sempre copertura, denominatori e limiti senza leggere file grezzi o trascrizioni. Gli endpoint Smart sono `GET /api/analytics/smart`, `GET /api/export/smart.csv` e `GET /api/export/smart.json`. Gli endpoint di assistenza e continuità sono `GET /api/ux/assistance` e gli altri descritti in [Assistenza e continuità](#assistenza-e-continuità). Tutti mantengono i controlli locali su sessione, Host e Origin e restituiscono gli stessi risultati di CLI e dashboard.

## Come verificare Smart Delegation

Con Smart attiva, il promemoria dell’hook chiede all’agente di aprire la risposta con la decisione, il motivo e il codice breve della chat. Per esempio, **Smart Delegation · Direct** può indicare che il contesto netto stimato è sotto soglia. Se il piano manca, l’agente deve indicare **Non valutata**. La riga è generata dall’agente e può mancare se l’hook non viene eseguito o il formato della risposta è vincolato.

Puoi chiedere «Nascondi l’indicatore Smart solo in questo progetto» oppure eseguire `cxo set project smartDelegation.chatIndicator false`. Usa `global` per tutte le chat e `true` per mostrarlo. Il valore predefinito è attivo. Con `cxo unset project smartDelegation.chatIndicator` torni alla preferenza globale. Questa opzione non cambia il consenso alla delega.

In **Impostazioni → Fonti e raccolta locale** seleziona **Smart Delegation** e salva. La raccolta è facoltativa e locale. Puoi sospenderla senza disabilitare Smart né cancellare lo storico. Nella vista **Smart Delegation → Storico per chat** scegli il codice della chat e confronta le righe con lo stesso turno. I filtri per periodo e progetto valgono anche per lo storico. Categoria e setup riguardano le statistiche delle decisioni.

- **Hook** indica che il plugin ha generato il promemoria. Da solo non dimostra che l’agente lo abbia seguito.
- **Piano valutato** riporta l’azione, i motivi, i modelli proposti e la stima netta quando disponibile. Un piano diretto può non generare alcun run.
- **Run collegato** indica la registrazione operativa. **Avvio dichiarato** richiede la conferma del supervisore dopo lo spawn. **Esito** mostra l’identità osservata se disponibile.

Lo storico usa identificativi pseudonimi e non conserva prompt né trascrizioni. Registra gli eventi dalla 3.2.3 durante la raccolta autorizzata. I dati precedenti non consentono di ricostruire gli hook. Se la sorgente è spenta, il database non è scrivibile o manca l’identificativo della chat, l’assenza di una riga non prova che l’azione non sia avvenuta.

La vista interroga `GET /api/analytics/smart/history` con `days`, `project`, `chat` e `offset`. Ogni pagina contiene fino a 50 eventi, dal più recente. La cancellazione della sorgente Smart e la retention includono queste righe. Le pianificazioni non incrementano i conteggi delle decisioni operative.

### Come viene stimata la convenienza

Con la 3.2.4 puoi chiedere «Analizza i file di questo modulo e dimmi se conviene delegare la verifica». La skill usa `smart plan --guided` per stimare il lavoro nuovo e controllare gli strumenti disponibili nel turno. La soglia resta **1.500 token netti**. Il piano sottrae coordinamento, rapporto e verifica dal limite inferiore della stima. Con 8.000 token nuovi e costi di 400, 600 e 500 token, il beneficio stimato è 6.500 token. È una stima del contesto risparmiato al supervisore, non un risparmio economico misurato.

- **Direct** può dipendere da un beneficio sotto soglia oppure dalla necessità di mantenere il contesto nella chat.
- **Delegate** e **Split** richiedono un modello idoneo e disponibile, identità osservata, capacità di delegare e budget. Raggiungere la soglia consente di valutare la delega, senza garantirne l’avvio.
- **Dati insufficienti** indica che mancano elementi per stimare il volume. L’agente deve cercare i dati verificabili prima di concludere.
- **Blocked** indica un impedimento operativo o di policy. Se mancano modelli disponibili, la CLI evita di chiedere un consenso esterno senza evidenze.

L’hook trasmette solo informazioni presenti nell’evento corrente. Se Codex omette provider, modello, effort o capacità, l’agente può integrare solo dati che l’host rende verificabili. Il modello raccomandato dal profilo non certifica l’identità della chat. Il consenso globale resta distinto dalla disponibilità degli strumenti.

Nello storico il piano guidato conserva il beneficio netto stimato anche se la delega è bloccata. Non salva nomi di file né contenuti.
