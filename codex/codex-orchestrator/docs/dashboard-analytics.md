# Dashboard e Analytics locali

La dashboard locale di Codex Orchestrator permette di consultare per progetto, chat attribuibile e intera installazione quanti task sono stati svolti, quali modelli ed effort sono stati usati, gli esiti verificati, la copertura delle attribuzioni, l'equivalente API stimato e i suggerimenti statistici locali.

**La raccolta, l'aggregazione, i calcoli economici e i suggerimenti richiedono zero chiamate LLM aggiuntive.**

## Architettura e fonti dati

- **Database locale**: `$CODEX_HOME/orchestrator/analytics/analytics.db` (SQLite via `node:sqlite`, protetto con permessi utente).
- **Codex Orchestrator** (attivo per impostazione predefinita): importa in sola lettura i metadati dei run (`.orchestrator/runs/<run>.json` e `<run>.events.jsonl`), lo storico globale deduplicato e i soli campi numerici delle preferenze (nessun commento libero né prompt).
- **Codex nativo** (opt-in): legge in sola lettura `state_5.sqlite` (esclusi i titoli) e i rollout JSONL in `$CODEX_HOME/sessions/` e `archived_sessions/` tramite allowlist chiusa. Deduplica le notifiche cumulative e apre nuovi segmenti in caso di reset.
- **Codex Router** (opt-in): legge in sola lettura `usage-events.jsonl` e `cache-requests.jsonl` a livello installazione. Le due fonti non vengono sommate tra loro; lo sconto cache (`savingsUsd`) resta separato dal risparmio di orchestrazione.
- **Interfaccia web**: servita solo su `127.0.0.1` con token di sessione effimero, cookie `HttpOnly; SameSite=Strict`, protezione CSRF e **Apache ECharts distribuito localmente** (nessun CDN).

## Comandi CLI

Entrambi i prefissi `cxo` e `codex-orchestrator` supportano gli stessi comandi:

| Comando | Funzione |
| --- | --- |
| `cxo dashboard` | Sincronizza, avvia il server locale su loopback e apre il browser (riutilizza l'istanza già attiva) |
| `cxo dashboard --no-open` | Avvia senza aprire il browser |
| `cxo dashboard stop` | Arresta solo il server della dashboard |
| `cxo analytics status` | Stato delle fonti abilitate, conteggi nel DB e ultimo import |
| `cxo analytics sync` | Importazione incrementale delle fonti abilitate |
| `cxo analytics summary [--project] [--days N]` | Riepilogo sintetico e copertura |
| `cxo analytics models [--category CAT] [--days N]` | Performance modello × effort con intervalli di Wilson 95% |
| `cxo analytics savings [--baseline REF] [--days N]` | Confronto economico a token costanti |
| `cxo analytics recommendations [--days N]` | Suggerimenti statistici locali e casi con campione insufficiente |
| `cxo analytics doctor` | Verifica `node:sqlite`, fonti, compatibilità e stato del server |
| `cxo analytics export csv\|strategies.csv\|models.csv\|json [--out FILE]` | Esportazione anonimizzata: strategie economiche (`csv`/`strategies.csv`), metriche individuali dei modelli (`models.csv`) o JSON (`json`); CSV protetto da formula injection |
| `cxo analytics disable` / `enable` | Sospende o ripristina la raccolta locale senza attivare fonti non autorizzate |

## Costi, listini e limiti

- Configura i listini verificati in `$CODEX_HOME/orchestrator/analytics/pricing.json` (o dalla sezione **Impostazioni** della dashboard).
- I modelli privi di listino restano **`N/D`** (mai sostituiti da zero).
- Gli **addebiti osservati**, il **costo riportato dal provider**, l'**equivalente API** e lo **sconto cache** restano sempre separati.
- Per abbonamenti a canone fisso, un minor consumo equivalente non riduce il canone mensile già pagato.
- Nella modalità `per_verified_task`, il **costo della strategia per task verificato** include anche i fallimenti definitivi e le interruzioni concluse, mentre il **costo medio delle sole esecuzioni riuscite** resta un indicatore distinto. Le **attività ancora in corso** sono escluse dal costo per risultato e la loro spesa è esposta a parte (`activeCost`, `activeTasks`), mentre la spesa osservata complessiva resta visibile.
- Il **costo osservato** è canonico e indipendente dalla baseline (`observedStrategyCost`, `observedCurrency`, `observedCostPerVerifiedTask`) ed è separato dalla valuta del confronto (`comparisonCurrency`): anche con una baseline in valuta incompatibile o priva di listino il KPI osservato resta disponibile e invariato. I task con valuta incompatibile sono esclusi dal confronto, mentre quelli confrontabili nella stessa valuta vengono preservati.
- Il **costo effettivo della strategia** (`effectiveStrategyCost`, `effectiveStrategyCostPerVerifiedTask`) è valorizzato solo se tutte le esecuzioni concluse sono completamente valorizzate. `verifiedTaskCoveragePct`, `strategyCoveragePct` e `unpricedConcludedRuns` distinguono la copertura dei risultati verificati da quella dell'intera strategia ed estendono la stessa regola a Costi, Modelli, strategie miste, esportazioni e simulazioni.
- Il **confronto con la baseline** usa esclusivamente i task interamente confrontabili (tutte le richieste valorizzate): costo corrente, costo alternativo, risparmio assoluto e percentuale derivano dallo stesso campione. I contatori `comparableRuns`, `comparableVerifiedTasks`, `comparableFailedRuns` e `comparableStoppedRuns` distinguono esecuzioni confrontabili e risultati verificati. Senza almeno un risultato verificato confrontabile il risparmio percentuale è `N/D` e il campione lo segnala esplicitamente; gli importi aggregati del campione restano disponibili a parte (`comparableSavingsTotal`).
- La **supervisione condivisa** tra Task Unit contemporanee viene ripartita prima dei filtri e applicata in modo coerente a panoramica, modelli, costi, grafici ed esportazioni.
- Il **risparmio** viene calcolato sul solo campione confrontabile con la baseline selezionata e accompagnato dalla copertura del confronto. Il costo osservato generale resta un indicatore separato e indipendente dalla baseline scelta; nella tabella delle simulazioni compaiono esclusivamente importi riferiti allo stesso campione.
- I tentativi `unavailable` sono distinti dai tentativi eseguiti: non producono esiti di apprendimento e non richiedono telemetria, salvo eventuali costi già addebitati dal provider. Sono esclusi dal percorso eseguito e dall'attribuzione economica dei modelli: `plannedPath`, `executedPath` e `unavailableAttempts` conservano separatamente il percorso pianificato da quello realmente eseguito, mentre le statistiche individuali dei tentativi restano visibili. Lo schema SQLite v4 ricostruisce automaticamente lo stato operativo storico dei tentativi dagli eventi già registrati, anche per i database già aggiornati alla v3, senza alterare gli esiti di apprendimento.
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

## Privacy e cancellazione

- Nessun prompt, risposta, trascrizione, commento libero o percorso assoluto viene memorizzato nel database analytics o nelle esportazioni.
- Gli identificatori di chat e progetto sono pseudonimizzati con HMAC-SHA256 e chiave locale protetta (`.hmac-key`).
- La cancellazione selettiva dalla dashboard registra marcatori minimi (`exclusions`) per impedire la reimportazione alla sincronizzazione successiva, senza mai modificare i registri sorgente di Codex o del Router.
- Per disattivare la raccolta: `cxo analytics disable`. Per rimuovere i dati locali, elimina `$CODEX_HOME/orchestrator/analytics/`.

## Skill dedicata

La skill `$orchestrator-analytics` interroga esclusivamente i comandi aggregati `cxo analytics ... --json`, segnalando sempre copertura, denominatori e limiti senza leggere file grezzi o trascrizioni.
