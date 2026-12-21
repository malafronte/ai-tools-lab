# Contratti Smart Delegation v1

Questi fixture e `plugins/codex-orchestrator/smart/contracts.mjs` congelano le strutture condivise dei ticket SD-03…SD-12. Il modulo dei contratti è puro: non usa file system, rete, timer, casualità, sessioni o configurazioni reali. I validatori restituiscono l'input invariato oppure lanciano un errore con `code` stabile.

La tabella macchina delle proprietà e degli export è in [`contracts/interfaces.json`](contracts/interfaces.json). Ogni ticket scrive soltanto i percorsi elencati in `tickets[].writes`. I percorsi comuni del plugin sono esportati anche come `PLUGIN_PATHS`.

## File

| File | Contenuto |
|---|---|
| `contracts/interfaces.json` | Proprietà SD-03…SD-12, export richiesti, firme di integrazione, endpoint e colonne CSV. |
| `config-and-host.json` | Configurazioni Smart, disponibilità sintetica dell'host, identità osservata, rotta divergente e conversioni `provider/model`. |
| `actions.json` | Input e decisioni `direct`, `delegate`, `split`, `blocked`, caso ripetitivo a volume ignoto, snapshot di budget e prenotazioni. |
| `events.json` | Traccia terminale diretta e bloccata, delega con `reconciled`, split con collegamento review. |
| `review.json` | `ReviewLink` valido per review nativa e `review_loop` al secondo round dopo una correzione. |
| `economics.json` | Caso A/B/C, costi, prezzo esterno mancante, valute miste e proiezione canonica. |
| `paths.json` | Layout sotto `CODEX_HOME`, casi di traversal e controllo di contenimento. |
| `rejections.json` | Mutazioni negative con codice d'errore atteso. |

## Versioni e identificativi

Tutte le strutture hanno `schemaVersion: 1`. `SMART_CONTRACT_VERSION` vale `smart-delegation-v1`.

Gli ID opachi seguono `[A-Za-z0-9][A-Za-z0-9_-]{0,127}`. Gli identificativi di versione seguono `[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}`. I riferimenti a progetto, chat, supervisore e run devono essere già pseudonimizzati. Le chiavi sconosciute sono rifiutate, quindi non possono entrare campi come `prompt`, `patch`, `report`, `command`, percorsi, chiavi o trascrizioni.

Una `Route` è `{ provider, model, effort }`, con `provider` e `model` separati. `routeFromModelId` converte l'ID `deepseek/deepseek-v4.1-flash` nella rotta `{ provider: "deepseek", model: "deepseek-v4.1-flash", effort }`. `modelIdFromRoute` esegue l'operazione inversa e lascia nativi i modelli OpenAI.

## Configurazione e host

`DEFAULT_SMART_CONFIG` contiene i valori iniziali del blocco `smartDelegation`. `enabled` è `false`, l'attivazione è `invoked`, soglia 1500, rapporto massimo 600 token, due worker per richiesta e una ondata. I limiti ammessi sono soglia 0…100000, rapporto 100…4000, worker 1…8 e ondate 1…3.

`validateSmartConfig` controlla il blocco risolto e completo. Un file precedente senza `smartDelegation` resta valido nel motore, che applica `DEFAULT_SMART_CONFIG` prima della validazione.

`HostInput` separa tre informazioni.

- `chat`: identità `observed`, `divergent` o `unknown`, ID pseudonimo quando noto, rotta effettiva e rotta configurata. Una rotta `observed` coincide con quella configurata, una `divergent` la contraddice e un'identità ignota impone `route: null`.
- `routes`: disponibilità sintetica `available`, `unavailable` o `unknown` per ogni terna provider, modello ed effort.
- `capabilities` e `permissions`: facoltà dell'host, consenso esplicito, fiducia, invio esterno e consenso di sessione. Nessun valore proviene implicitamente da un file del repository.

## Input e decisione

`SmartInput` contiene ruolo, categoria, complessità 0…3, rischio 0…2, incertezza 0…2, indipendenza, operazione, azione richiesta, isolabilità, permessi e rotta della chat se nota. `estimates` è facoltativo: `newContextTokens` usa l'intervallo `{ low, high }`, con `null` per volume ignoto, gli altri campi sono interi non negativi o `null`.

`Decision` contiene `schemaVersion`, `action`, `reasons`, `score`, `level`, `route`, `estimatedNetContextTokens`, `confidence`, `reportTokenLimit` e `workerBudgetRemaining`. Campi facoltativi: `threshold`, `estimatedCosts` e `units`.

- `direct` e `blocked` hanno `route: null`, `level: null` e `reportTokenLimit: null`.
- `delegate` richiede rotta, livello e limite del rapporto.
- `split` richiede `units`. Ogni unità lavorativa può dipendere solo da unità precedenti. L'ultima unità è l'unica `synthesis`, ha ruolo `supervisor`, azione `direct`, rotta nulla e dipende da tutte le unità lavorative. Non è ammesso uno split annidato.
- Il beneficio netto può essere negativo. Un batch ripetitivo ammette stima `null` con confidenza `low` e motivo `repetitive_batch`.

I motivi stabili comprendono esplicitamente `unavailable`, `risk_exceeds_limit`, `unknown_identity`, `report_too_long`, `human_intervention`, `already_handled` e `no_comparison`. L'elenco completo è in `SMART_REASONS`.

## Budget, prenotazioni e review

`BudgetSnapshot` confronta limiti e utilizzo. Impone `startedWorkers <= reservedWorkers <= maxWorkersPerRequest`, `activeWorkers <= startedWorkers` e `wavesStarted <= maxDispatchWaves`. Lo stato di archiviazione è `writable`, `read_only` o `unavailable`. `canReserveWorker` rifiuta con `budget_unverifiable`, `worker_budget_exhausted`, `dispatch_wave_exhausted` o `concurrency_exhausted`. La concorrenza effettiva è `min(parallel, hostParallel)`.

`Reservation` collega richiesta, decisione, unità, `runRef`, ondata, rotta e limite del rapporto. La prenotazione precede sempre l'avvio e non viene duplicata da un replay.

`ReviewLink` usa sempre `budgetBucket: "review"`, `readOnly: true` e `automaticRepeats: 0`. Il massimo è di due round e una correzione fra i round. Se `independent` è vero servono `freshContext: true` e un `reviewerRunRef` diverso da `authorRunRef`. Il collegamento vale sia per `native` sia per `review_loop`.

## Eventi

L'involucro comune contiene `schemaVersion`, `eventId`, `type`, `requestGroupId`, `decisionId`, `revision`, `at`, `supervisorRef`, `algorithmVersion`, `configVersion` e `runRef`. `eventId` vale `<decisionId>-E<revision>`.

`configVersion` identifica la configurazione o il setup rilevante e viene proiettato come `setupVersion` nelle righe analitiche.

| Evento | Campi specifici e vincoli |
|---|---|
| `decided` | Decisione completa, ruolo, categoria, tre assi, indipendenza, stime, provenienza, copertura e `verification: "not_verified"`. `runRef` è null. |
| `worker_linked` | `runRef`, `unitId`, tentativo, prenotazione, ruolo, rotta, stima netta, limite del rapporto e `reviewLink` facoltativo. |
| `finished` | Prenotazione, esito, verifica, motivi, stima e limite del rapporto, massimo cinque evidenze, token esterni osservati e copertura. |
| `reconciled` | `replacesEventId` riferito a un evento precedente, esito, verifica, motivi, rapporto o evidenze facoltativi, token osservati e copertura. |

`direct` e `blocked` sono terminali. Un assetto verificato ammette il rapporto oltre limite con motivo `report_too_long`, senza creare un riassuntore. Un esito `takeover` richiede `human_intervention`. Un rifiuto della policy produce verifica `not_verified`, non un fallimento del modello.

`validateSmartEventStream` controlla revisioni sequenziali, stesso supervisore, link univoci, collegamento prima della chiusura, corrispondenza della prenotazione e riferimenti di riconciliazione. Lo stream può restare aperto dopo un errore o un'interruzione.

## Percorsi condivisi

`resolveSmartPaths` colloca i dati operativi in `$CODEX_HOME/orchestrator/smart`, fuori dal repository. La tabella completa è in `SMART_PATH_LAYOUT`.

| Dato | Percorso relativo a `CODEX_HOME` |
|---|---|
| Stato per richiesta | `orchestrator/smart/state/<projectKey>/<requestGroupId>.json` |
| Registro append-only | `orchestrator/smart/events/<projectKey>/<requestGroupId>.jsonl` |
| Lock | `orchestrator/smart/locks/` |
| Attivazioni di sessione | `orchestrator/smart/activations.json` |
| Database analitico | `orchestrator/analytics/analytics.db` |
| Impostazioni analitiche | `orchestrator/analytics/settings.json` |
| Configurazione globale | `orchestrator/config.json` |

`projectKey` e `requestGroupId` devono essere ID opachi validi. Non sono ammessi traversal, percorsi assoluti, link simbolici o directory condivise. Gli store applicano scritture atomiche e permessi ristretti. `isPathInside` verifica il contenimento sintattico prima di ogni accesso.

## Economia e proiezione

`economics.json` fissa il caso obbligatorio.

| Richiesta | Riferimento OpenAI | OpenAI osservati | Esterni | Delta token |
|---|---:|---:|---:|---:|
| A | 10000 | 3000 | 8500 | 7000 |
| B | 2000 | 2500 | 1500 | −500 |
| C | assente | 1000 | 600 | N/D |

Il campione confrontabile A+B ha riferimento 12000, osservato OpenAI 5500, delta 6500, riduzione `54,1666…%`, visualizzata `54,17%`, copertura `2/3`. B ha riduzione `−25%`. C resta escluso e non cambia il rapporto. Per A il costo di riferimento 0,10 EUR meno supervisione 0,03 EUR e provider esterno 0,02 EUR produce 0,05 EUR. Un prezzo esterno mancante lascia N/D la differenza economica e conserva i token. Valute diverse non vengono convertite.

`AnalyticsProjection` contiene `rows`, `summary`, `costsByCurrency` ed `exclusions`. `summary.uniqueRequests` conta gruppi di richiesta e `summary.decisions` conta decisioni. Le righe espongono i totali osservati anche quando il riferimento è assente. `SMART_EXPORT_COLUMNS` è l'ordine condiviso per l'esportazione CSV. L'endpoint condiviso è `GET /api/analytics/smart` e il comando è `cxo analytics smart`.

## Prove isolate

`smart-contracts.test.mjs` usa soltanto fixture sintetiche, un `CODEX_HOME` temporaneo e il modulo puro. Non crea sessioni, non contatta provider, non modifica cache o configurazioni personali e non esegue deleghe reali.
