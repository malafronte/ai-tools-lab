# Statistiche UX, assistenza e continuità (UX-09 e UX-10)

Il modulo misura il percorso richiesta → risposta → consegna → verifica usando
gli eventi operativi del protocollo assistenza, gli snapshot e i segmenti di
continuità, l'identità del supervisore e, quando attivati, i collegamenti Smart.
Ha uno schema SQLite proprio (`schemaVersion: 1`) e non modifica
`analytics.db`, `P/cli.mjs` o gli archivi operativi di UX-07/08.

## Proprietà e percorsi

| File | Responsabilità |
|---|---|
| `plugins/codex-orchestrator/analytics/sources/ux-sources.mjs` | Lettura sicura e validazione di assistenza, continuità, storico orchestrator, Smart e riepilogo policy privo di consensi |
| `plugins/codex-orchestrator/analytics/storage/ux-db.mjs` | Schema SQLite v1, import idempotente, esclusioni, tombstone, sync e cancellazione |
| `plugins/codex-orchestrator/analytics/metrics/ux-assistance.mjs` | Calcolo canonico puro, filtri, successi, latenza, costi, copertura, supervisori e identità |
| `plugins/codex-orchestrator/analytics/metrics/ux-export.mjs` | JSON locale, JSON portabile aggregato, CSV richieste e CSV indicatori |
| `plugins/codex-orchestrator/analytics/server/ux-http.mjs` | Rotte locali `/api/ux/*`, autorizzazione e filtri HTTP |
| `plugins/codex-orchestrator/analytics/ux-api.mjs` | API condivisa pronta per dashboard, CLI e HTTP |
| `plugins/codex-orchestrator/analytics/ux-cli.mjs` | Comandi `cxo analytics assistance ...` e ingresso diretto per collaudo |
| `plugins/codex-orchestrator/analytics/ux-demo.mjs` | Demo sintetica A–E ricavata dalla fixture chiusa |
| `plugins/codex-orchestrator/analytics/fixtures/ux-oracle.json` | Fixture sintetica A–E, senza dati reali |
| `ux-analytics.test.mjs` e `ux-analytics.api.test.mjs` | Prove A26–A29 per sorgenti, calcolo, persistenza, CLI, HTTP ed export |

## Stato e migrazione

Il database vive in `CODEX_HOME/orchestrator/analytics/ux-v1/ux-analytics.db`,
fuori dal progetto e senza seguire collegamenti. La migrazione v1 crea:

- `ux_assistance_events`, chiave primaria `(project_key, event_id)`;
- `ux_legacy_aggregates`, chiave primaria
  `(project_key, run_id, aggregate_id)`;
- `ux_continuity_snapshots` e `ux_supervision_segments`;
- `ux_smart_links`, solo con campi validati dal contratto Smart;
- `ux_exclusions`, `ux_tombstones` e `ux_sync_state`.

Una versione futura dello schema viene rifiutata con
`UX_ANALYTICS_SCHEMA_UNSUPPORTED`. Reimportare gli stessi eventi in ordine
invertito o duplicato non cambia le proiezioni. Un evento con lo stesso ID e
contenuto diverso viene conteggiato come conflitto e non sovrascrive il primo.

L'import storico dall'orchestrator riusa `migrateLegacyAssistance`: le righe
help/reply complete diventano eventi con provenienza `import`, mentre un run
con il solo contatore `help` resta un aggregato separato
(`timeBasis: "legacy_run_start"`). Non vengono inventati H1, risposte,
consegne o applicazioni.

## Calcolo canonico

`computeUxAnalytics(data, { filters, now, demo })` è l'unica sorgente dei
valori mostrati da dashboard, CLI, HTTP e file esportati. Riusa
`normalizeAssistanceEvent`/`projectAssistance`, `normalizeSupervisionSegment`/
`summarizeSupervisionSegments`, `identityFromRoute`/`observeIdentity` e i
ruoli di `ux/policy.mjs`.

Vincoli principali:

- La coorte usa `requestAt`, con `from` incluso e `to` escluso. Risposte ed
  esiti tardivi restano collegati alla richiesta.
- H1, H2 e H3+ sono separati. ID uguali in progetti diversi restano distinti.
  Eventi rifiutati dal protocollo restano fuori dai conteggi e compaiono in
  `summary.orphans`.
- Una risposta registrata non dimostra la consegna. Per il successo
  `sameWorker` servono esito run verificato, consegna confermata e assenza di
  richieste o sostituzioni successive. Sostituzioni e subentri sono conteggiati
  a parte; il denominatore Hn comprende i run conclusi con risposta Hn.
- Una risposta H2 successiva esclude il successo H1. Con denominatore zero,
  `rate` è `null` e `display` è `N/D`.
- Latenza: mediana aritmetica, p95 per rango più vicino superiore, tempi
  mancanti o negativi esclusi con motivo.
- I token e gli importi provengono solo dai campi attribuibili agli eventi
  dello scambio. Le valute restano separate, senza conversioni. Costo mancante
  produce copertura parziale o `N/D`.
- I costi dei segmenti di continuità sono mostrati nella sezione supervisione e
  non vengono mai ripartiti tra le richieste. Un segmento con più run è
  segnalato come condiviso.
- Le osservazioni identità derivano dal confronto tra supervisore configurato
  ed effettivo degli snapshot. Il riepilogo policy contiene solo stato,
  revisioni e conteggi, senza decisioni, fiducia o consensi.

## Risparmio nelle tre modalità ed efficienza

Il pannello **Risparmio 3 modalità** in dashboard e il comando
`cxo analytics savings` usano lo stesso motore (`analytics/metrics/costs.mjs`,
`queries.mjs`, `economics.mjs`) e la stessa risposta di `GET /api/savings`, così
UI, HTTP e CLI restano in parità.

- `openai-only` — risparmio rispetto alla baseline top (`astra-medium`): mostra
  quanti task semplici sono stati gestiti da modelli leggeri preservando il
  modello potente per i complessi.
- `hybrid` — doppia KPI: `quotaOpenAiSavedPct` (percentuale di token e turni
  fuori da OpenAI) e risparmio economico equivalente API rispetto al 100%
  OpenAI, con supervisore e recuperi inclusi.
- `external-only` — `quotaOpenAiSavedPct = 100`, risparmio equivalente rispetto
  alla baseline OpenAI e breakdown tra tier esterni (`low`/`high` vs `max`).

```text
cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline CHIAVE] [--days N] [--compact] [--json]
```

Metriche di efficienza dell'orchestrazione: `rootTurns`, `coordinatorTurns`,
`workerTurns` e `waitTurns` (turni di attesa/polling), con il rapporto tra turni
di coordinamento e turni produttivi, la distribuzione semplici vs complessi e le
metriche di fasi/worktree. Integrità dei dati: `pricedPct` esplicito e valori
mancanti mostrati come `N/D` (mai `0`); le valute restano separate (`EUR`/`USD`)
senza conversioni.

## Vista live «Lavoro in corso»

La vista live mostra in tempo reale ticket, worker, modelli/effort, worktree e
richieste `HELP Hn` pendenti. È una proiezione in sola lettura
(`analytics/metrics/live.mjs`) che aggrega solo metadati strutturati già su
disco:

- `.orchestrator/plans/*.json` — piano attivo, macro-fasi, ticket, dipendenze e
  stati;
- `.orchestrator/runs/*.json` — worker invocati, modello, effort, fase, stato e
  `HELP` pendenti;
- campagne `review-loop` — stato, round corrente e difetti bloccanti aperti;
- `.orchestrator/worktrees-state.json` — worktree paralleli, branch e stato;
- `ux/continuity` — segmento di supervisione corrente (Root o chiusura Flash).

Real-time tramite l'infrastruttura esistente: `GET /api/live` restituisce lo
snapshot completo e il canale SSE `GET /api/events` emette eventi `live_update`
(con debounce) al cambio dei file di stato. Il browser mostra un badge di
connessione: **Live** (SSE attivo e aggiornamenti recenti), **Riconnessione**
(tentativo di ripristino), **Stale** (nessun evento oltre soglia) e **Nessun
lavoro attivo**. Il comando equivalente è `cxo analytics live`, con alias breve
`cxo live`.

Privacy: `/api/live`, gli eventi SSE e `cxo live` non espongono mai prompt,
contenuti di file, trascrizioni, segreti o credenziali; solo conteggi,
identificativi pseudonimi, ruoli, modelli, effort, stati e date.

## API pronta per la dashboard (UX-11)

Da `plugins/codex-orchestrator/analytics/ux-api.mjs`:

- `getUxAnalyticsView({ codexHome, projectRoot, filters, now, demo })`
  restituisce la vista canonica completa;
- `getUxAnalyticsStatus({ codexHome, projectRoot })` restituisce stato DB,
  sincronizzazione e riepilogo policy;
- `selectUxSummaryPayload(view)` e `selectUxRequestsPayload(view)` isolano le
  viste parziali;
- `syncUxAnalyticsAndView(...)` e `deleteUxAnalyticsAndView(...)` compongono
  mutazione e rilettura.

Da `metrics/ux-export.mjs`: `serializeUxJson`, `portableUxView`,
`serializeUxExport`, `buildUxRequestsCsv`, `buildUxSummaryCsv`.
Da `ux-demo.mjs`: `buildUxDemoView({ filters, now })`, con `demo: true`.

### Forma della vista

La vista espone `schemaVersion`, `generatedAt`, `demo`, `sourceState`,
`filters`, `summary`, `supervisors`, `identity`, `policy`, `requests`,
`legacyAggregates` e `availableFilters`.

`summary` contiene `requests`/`replies` per H1/H2/altro, `deliveries`
(`confirmed`, `unknown`, `accepted`, `attempted`, `error`, `missing`),
`pending`, `unansweredClosed`, `orphans`, `legacy`, `replacements`,
`takeovers`, `appliedVerified`, `permissionIncidents`, `successAfter`,
`latency`, `costs`, `supervisors` e `coverage`.

Ogni elemento di `requests` contiene identificativi pseudonimi, ruolo,
modello/provider/effort, setup, motivo, risposta, supervisore, latenza,
consegna, applicazione, esito run, esito del calcolo, `checks`, token e importi.
Non contiene testo libero.

### Filtri

Ambito: `from`, `to`, `projectKey`, `model`, `role`, `setup`, `help`
(`H1`, `H2`, `H3`, …, `other`), `reason`, `supervisorRef`. Valori sconosciuti
o incoerenti danno `UX_ANALYTICS_UNKNOWN_FILTER` o
`UX_ANALYTICS_INVALID_FILTER`.

## HTTP locale

Le rotte sono servite dal server dashboard esistente su `127.0.0.1`:

| Metodo e percorso | Risultato |
|---|---|
| `GET /api/ux/status` | Stato e copertura sorgenti |
| `GET /api/ux/assistance` | Vista canonica completa |
| `GET /api/ux/assistance/summary` | Indicatori e filtri disponibili |
| `GET /api/ux/assistance/requests` | Dettaglio richieste |
| `GET /api/ux/demo` | Vista demo riconoscibile |
| `GET /api/ux/export/json` | JSON locale |
| `GET /api/ux/export/portable.json` | JSON portabile aggregato |
| `GET /api/ux/export/requests.csv` | CSV richieste |
| `GET /api/ux/export/summary.csv` | CSV indicatori |
| `POST /api/ux/sync` | Sincronizzazione e vista aggiornata |
| `POST /api/ux/delete` | Cancellazione con tombstone |
| `POST /api/ux/exclude` | Esclusione permanente del progetto |
| `POST /api/ux/settings` | Attivazione/sospensione raccolta |
| `GET /api/live` | Snapshot della vista live «Lavoro in corso» |
| `GET /api/events` | Canale SSE (`text/event-stream`) con eventi `live_update` |
| `GET /api/savings` | Riepilogo del risparmio nelle tre modalità |

Tutte le rotte `/api/ux/*` richiedono il cookie di sessione locale
`cxo_session` emesso da `/api/session` o dal caricamento della dashboard.
Le mutazioni richiedono anche `X-CSRF-Token`. Host e Origin sono verificati dal
server; non è abilitato CORS. Senza sessione la risposta è `403` con
`UX_LOCAL_AUTH_REQUIRED`.

## CLI ed export

Comandi previsti dall'adattatore, collegato in `analytics/index.mjs` per
`cxo analytics assistance ...` senza toccare `P/cli.mjs`:

```text
cxo analytics assistance status
cxo analytics assistance sync [--project-root DIR] [--now ISO]
cxo analytics assistance summary [--demo] [filtri] [--summary-only]
cxo analytics assistance requests [--demo] [filtri]
cxo analytics assistance demo [filtri]
cxo analytics assistance export json|portable.json|requests.csv|summary.csv [--out FILE]
cxo analytics assistance delete --project KEY | --run ID --project KEY | --before ISO | --all
cxo analytics assistance exclude --project KEY
cxo analytics assistance enable|disable
cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline CHIAVE] [--days N] [--compact] [--json]
cxo analytics live [--project-root DIR] [--compact] [--json]
cxo live [--project-root DIR] [--compact]
```

Con `--out` viene scritto un file locale `0600`; senza `--out`, gli export CSV
scrivono il contenuto su stdout. `analytics/ux-cli.mjs` può essere eseguito
anche direttamente per i collaudi. `--now` rende deterministici i confronti.

L'export portabile è deliberatamente un riepilogo aggregato: rimuove
identificativi di progetto, run, evento e supervisore, filtri, richieste,
aggregati legacy e decisioni policy. Non è un backup dei dati locali. Il CSV
richieste non è disponibile in modalità portabile e riusa la sanificazione
contro CSV formula injection.

## Privacy, disattivazione e cancellazione

- Campi chiusi e normalizzatori dei moduli proprietari rifiutano campi liberi,
  prompt, trascrizioni, credenziali e percorsi. Le righe non valide non vengono
  copiate né riportate nel messaggio di errore.
- Gli identificativi sono quelli pseudonimi del protocollo; nessun contenuto
  sintetico di prova compare nelle viste, negli export o nei dati persistiti.
- Con raccolta disattivata (`analytics disable` o
  `POST /api/ux/settings`), `sync` restituisce `telemetry_disabled` e non
  importa nuovi eventi. Intervalli disabilitati ed esclusioni del progetto
  vengono applicati anche durante la sincronizzazione.
- La cancellazione per progetto/esclusione impedisce il reimport. La
  cancellazione per run o per intervallo rimuove le righe e registra tombstone,
  così una successiva sincronizzazione della stessa sorgente non le ripristina.
- Il documento di ripresa in `CODEX_HOME` non viene modificato dalla
  sincronizzazione o dalla consultazione analitica.

## Decisioni e limiti

| Decisione | Effetto |
|---|---|
| DB dedicato `ux-analytics.db` | Evita di cambiare lo schema legacy e consente migrazione indipendente |
| `projectAssistance` come autorità | Replay, stato e numero H restano coerenti con UX-07 |
| Segmenti mai ripartiti per richiesta | Nessuna attribuzione fittizia di supervisione condivisa |
| Solo consegna confermata per il successo | Una risposta o accettazione non dimostra l'applicazione |
| Quote per valuta in unità minori | Nessuna conversione o somma tra valute |
| Export portabile aggregato | Nessun identificativo, consenso o dettaglio privato esce nel file condivisibile |

Il ramo storico di `getOrchestration` in `metrics/queries.mjs` è stato
allineato: H3 e altri HELP non vengono più conteggiati come H1, gli HELP
ignoti restano separati e i contatori aggregati senza eventi sono esposti in
`legacyHelpAggregate`/`legacyAggregateRuns`. In `getModels` il totale del run
non viene più moltiplicato per le righe dei modelli: vengono attribuiti solo
gli HELP espliciti legati al singolo tentativo.

Limiti noti: `setup` è disponibile quando lo snapshot di continuità o il
collegamento Smart lo associa al run, altrimenti resta sconosciuto. Gli
aggregati storici senza timestamp restano visibili senza filtri temporali e
sono esclusi quando si applica un intervallo. La verifica end-to-end del
rendering e dell'accessibilità appartiene a UX-11; la suite isolata
`node --test ux-analytics*.test.mjs` va eseguita in una copia fisica di N con
profili e temporanei sintetici.
