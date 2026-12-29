# Changelog

Tutte le modifiche rilevanti a **Codex Orchestrator (`cxo`)** pubblicate in questa raccolta sono documentate in ordine cronologico inverso.

Il formato si ispira a [Keep a Changelog](https://keepachangelog.com/it/1.1.0/) e il versionamento segue il [Semantic Versioning](https://semver.org/lang/it/).

## [3.2.11] — 2026-12-28

### Corretto

- Esegue un probe reale di scrittura per l’archivio operativo Smart e usa automaticamente `.orchestrator/runs/smart` nel workspace quando `CODEX_HOME` è in sola lettura nella sandbox Windows, preservando la protezione dai duplicati e i limiti di budget.
- Espone `storage` (`mode`, `primary`, `fallback`, `writable`) in `cxo smart doctor` e segnala `storage_unwritable` solo quando nessun archivio è scrivibile.
- Applica il fallback locale anche a `hook-turns` così `observedThisTurn` resta coerente e isola la delega da eventuali errori dello storico locale o di SQLite.
- Sostituisce `JSON.stringify` con `isDeepStrictEqual` nel confronto `--plan`, aggiunge retry brevi per `EPERM`/`EACCES` transitori del lock su Windows e riduce il timeout di `inspectHookTrust` a 2,5 secondi.

## [3.2.10] — 2026-12-28

- Accetta il trace del turno anche in `smart status`.
- Corregge `DECISION_CONFLICT` tra chat e turni diversi mantenendo il riuso della stessa prenotazione nei tentativi ripetuti.
- Separa i round delle revisioni Smart indipendenti e verifica tutti i preset sullo stesso archivio temporaneo.

## [3.2.9] — 2026-12-28

- Mostra lo stato di fiducia di UserPromptSubmit in Smart Doctor, durante il setup e nella dashboard. L’installer ricorda la verifica dopo ogni aggiornamento.
- Distingue il trust dichiarato da Codex dalla ricezione del promemoria nel turno corrente.
- Verifica la review indipendente con Daily, Flash First, Solo DeepSeek e i quattro profili di Solo OpenAI in ambienti isolati.

## [3.2.8] — 2026-12-28

- Separa le review singole in sola lettura dalle campagne esplicite del Review Loop.
- Indica il percorso in `diagnostics.reviewWorkflow` e la prossima azione in `smart start`. Un replay non richiede un altro avvio.
- Riproduce il caso v4 con quattro file, host simulato, verifica di identità e chiusura senza campagna. Copre anche il divieto di delega e il ciclo strutturato.

## [3.2.7] — 2026-12-28

- Unifica la scelta della rotta fra CLI, Smart e review Adaptive. L’avvio riusa il piano interno per evitare `SMART_ROUTE_MISMATCH` su un nuovo run.
- Segnala già in `setup apply` gli eventuali permessi mancanti nel progetto corrente.
- Calcola il piano di ogni unità split e mantiene stabile l’identificativo del padre.
- Riproduce l’audit v3 con host simulato e verifica prenotazione, replay, avvio e chiusura. Estende le prove a Daily, Flash First, Astra Only e DeepSeek Only.

## [3.2.6] — 2026-12-27

- Richiede la delega automatica quando piano, consenso e regole dell’host la consentono.
- Distingue strumento, autorizzazione e slot in Smart Doctor e nel piano guidato. Uno stato sconosciuto resta distinto da zero slot.
- Segnala il catalogo limitato al supervisore e i modelli mancanti. Verifica i quattro scenari di regressione con e senza autorizzazione.

## [3.2.5] — 2026-12-27

- La skill recupera i metadati della chat e il catalogo dell’host a ogni valutazione Smart.
- Corregge il passaggio del JSON tramite pipeline nei launcher PowerShell generati e preserva gli script personalizzati.
- Aggiunge `cxo smart doctor` per distinguere i prerequisiti operativi dal consenso all’automazione.
- Verifica la coerenza delle osservazioni con la chat e il turno e conserva le restrizioni dell’hook.

## [3.2.4] — 2026-12-27

- Stima il contesto dai metadati dei file o dai conteggi di lavoro e mantiene la soglia inclusiva di 1.500 token.
- Trasmette le osservazioni dell’host disponibili nel turno e segnala i prerequisiti mancanti senza assumere l’identità del supervisore.
- Distingue l’assenza di rotte dal consenso esterno e verifica il ciclo guidato con un host sintetico.

## [3.2.3] — 2026-12-27

- Introduce l’indicatore in chat configurabile con `smartDelegation.chatIndicator`.
- Aggiunge lo storico locale di hook, piani, avvii dichiarati ed esiti per chat e il controllo della sorgente Smart nelle impostazioni.
- Gestisce il filtro Oggi nella vista Smart e mostra fino a sei decimali per gli importi inferiori a un’unità monetaria.

## [3.2.2] — 2026-12-27

### Corretto

- Esclude `codex-auto-review` dal costo confrontato, dal riferimento e dalle percentuali di risparmio in dashboard, CLI, API ed esportazioni. Le revisioni del codice svolte dai worker continuano a contare.
- La [scheda delle approvazioni automatiche](docs/dashboard-analytics.md#approvazioni-automatiche-di-codex) mostra separatamente registrazioni, token, equivalente API e valore al riferimento. I dati storici restano intatti.

## [3.2.1] — 2026-12-27

### Corretto

- `cxo dashboard` controlla la versione e le risorse dell’interfaccia prima di riutilizzare il server. Sostituisce l’istanza obsoleta identificata anche se il controllo di stato risponde ancora.
- Il pannello Risparmio avvisa quando il riferimento include i token di `codex-auto-review`. Il calcolo resta invariato.

## [3.2.0] — 2026-12-27

### Aggiunto

- La [guida in chat](GUIDA-IN-CHAT.md) confronta profili e preset e mostra come configurare Smart Delegation con l’agente o dalla CLI.

- Smart Delegation supporta consensi per la singola chat, per tutte le chat di un progetto e per tutti i progetti. I consensi condivisi possono avere una scadenza oppure restare validi fino alla revoca esplicita con `--permanent`.
- `cxo smart status` mostra l’ambito effettivo e le regole registrate. Un blocco esplicito prevale sui consensi ereditati. I consensi di sessione esistenti restano compatibili.

### Corretto

- Il test di anteprima dell’installer verifica che, senza marketplace locali, la CLI non interroghi l’inventario dei plugin.

## [3.1.1] — 2026-12-24

### Migliorato

- **Navigazione naturale del browser (Indietro / Avanti):** ogni cambio scheda nella dashboard aggiorna l'hash `#view=<scheda>` (inclusi gli scope Review Loop `projectId`, `threadId`, `runId`) tramite `history.pushState` / `popstate`, consentendo di tornare alla vista precedente con i pulsanti del browser senza uscire dall'app.
- **Review Loop — filtri e introduzione on-demand:** il pannello descrittivo e il form di ricerca completa sono chiusi di default e richiamabili dal pulsante **Filtri e info** (con contatore dei filtri attivi), mantenendo subito visibili KPI, campagne e chip di scope.
- **Review Loop — `Copertura costi` e telemetria dei worker:** aggiunto `coverageDetail` nel backend (`reviews.mjs`), rinominata la colonna in **Copertura costi** con tooltip e riga esplicativa (es. `0/3 run completi · telemetria worker assente`) sia in tabella sia nel dettaglio campagna, e documentato in [docs/dashboard-analytics.md](docs/dashboard-analytics.md) come ottenere la telemetria completa sui worker OpenAI nativi ed esterni (`codex-router`).

## [3.1.0] — 2026-12-23

### Aggiunto

- **Sincronizzazione automatica dei listini da OpenRouter:** nuovi comandi CLI `cxo analytics pricing show` e `cxo analytics pricing sync-openrouter [--dry-run]`, endpoint `POST /api/pricing/sync-openrouter` e pulsante **↻ Aggiorna listini da OpenRouter** nella scheda **Impostazioni**. Mappa automaticamente OpenAI, DeepSeek, OpenRouter, Z.ai e OpenCode Go, imposta a `0` i modelli gratuiti/locali/di sistema e preserva le regole manuali non presenti su OpenRouter.
- **Filtri temporali `Oggi` e `Ultime 24 ore`:** aggiunti nella tendina **Intervallo temporale** (`--days today` e `--days 1`) e gestiti uniformemente su tutte le schede della dashboard.

### Migliorato

- **Restyling della Panoramica:** card attiva evidenziata con badge **Modalità attiva**, tipografia più leggibile (`22px` sui KPI), KPI suddivisi in **Riepilogo economico** e **Attività e qualità**, copertura listini esplicita al posto dell'ambiguo `cop. 0,0%`, deduplica dell'avviso di perimetro incoerente ed eliminazione di `N/D N/D`.
- **Formattazione numerica e tipografia uniformi:** `formatMoney` mostra 2 decimali per tutti gli importi normali (fino a 4 solo per micro-importi `< 0,01`), `fmtCompact` introduce il prefisso `B` per i miliardi, `table` sale a `14px` con `white-space: nowrap` sui numeri e le sotto-etichette minime salgono a `12px`.
- **Scheda Conversazioni:** pannello dettaglio `#chatDetail` spostato **sopra** la tabella, scorrimento automatico, riga selezionata evidenziata (`tr.is-selected`), stato di caricamento e pulsante **Chiudi**.
- **Paginazione nelle tabelle lunghe:** aggiunti i paginatori con scelta righe per pagina (`10`, `20`, `50`, `100`, default `20`), contatore elementi e pulsanti `← Precedente` / `Successiva →` in **Conversazioni**, **Progetti**, **Modelli ed effort** (inclusa **Strategie miste**) e **Costi e risparmio** (`Confronto scenari`).
- **Scheda Specializzazioni:** heatmap ECharts ridisegnata con altezza dinamica, etichette asse X su due righe, margini puliti per `visualMap`, palette leggibile, asterisco `*` sotto soglia, tooltip ricco e matrice tabellare con badge colorati.
- **Scheda Suggerimenti:** suggerimenti azionabili in primo piano e combinazioni ancora sotto soglia minima raggruppate in un `<details>` chiuso di default.
- **Documentazione:** spiegazione operativa delle fonti *opt-in* al primo avvio (perché si vede `N/D`), sincronizzazione listini da OpenRouter e personalizzazione delle tendine in [docs/dashboard-analytics.md](docs/dashboard-analytics.md) e [docs/riferimento-cli.md](docs/riferimento-cli.md).

### Corretto

- **Tendina e badge `Riferimento` (`baseline`):** `getOverview` e `GET /api/settings` espongono ora `baselines` (inclusi i modelli di `pricing.json`), `fetchSavingsModes()` trasmette correttamente `baseline` e filtro temporale, e la tendina resta sincronizzata su tutte le schede.
- **Decodifica `threadId` in `GET /api/chats/:id`:** applicato `decodeURIComponent` sicuro sul percorso della richiesta.
- **Retrocompatibilità `cxo analytics savings --mode`:** ammesse sia le 4 viste risparmio (`openai-only`, `hybrid`, `external-only`, `all`) sia le 3 modalità storiche di simulazione costi (`constant_tokens`, `historical_effort`, `per_verified_task`), mantenendo `UX_CLI_INVALID_FLAG` per i valori sconosciuti.
- **Layout responsive su mobile:** aggiunti `min-width: 0; max-width: 100%` su `.content`, `.card`, `.topbar`, `.table-wrap`, `.tree-block` e `minmax(0, 1fr)` su `.app-shell`, eliminando l'overflow orizzontale su smartphone (`390×850`) in **Panoramica**, **Lavoro in corso** e **Conversazioni** (verificato 36/36 su desktop, tablet e mobile).

## [3.0.1] — 2026-12-23

### Corretto

- **Validazione `--mode` su `cxo analytics savings`:** `analytics/index.mjs` ora rifiuta i valori vuoti o sconosciuti con codice `UX_CLI_INVALID_FLAG`, allineandosi al comportamento di `analytics/ux-cli.mjs`. Valori ammessi: `openai-only`, `hybrid`, `external-only`, `all`.
- **Test di distribuzione (`ux-distribution.test.mjs`):** resa dinamica su `expectedVersion` la verifica del numero di versione in output di `install.mjs`.
- **Allineamento documentazione:** aggiornati alla `3.0.1` i riferimenti alla versione corrente in [README.md](README.md), [docs/riferimento-cli.md](docs/riferimento-cli.md), [docs/configurazione.md](docs/configurazione.md) e [docs/installazione.md](docs/installazione.md).

### Migliorato

- **Installer più rapido e affidabile (`install.mjs` e `codex-process.mjs`):**
  - inventario solo locale tramite `codex plugin marketplace list --json` e `codex plugin list --marketplace <nome> --json`, evitando attese su marketplace remoti;
  - `stdin` chiuso e timeout predefinito di 30 secondi su ogni invocazione `codex`;
  - recupero automatico dei file di lock stantii (`.orchestrator-install.lock`) appartenenti a processi terminati;
  - retry automatico su errori temporanei Windows (`EPERM`, `EBUSY`, `EACCES`);
  - esecuzione dei test resa opzionale tramite `--with-tests` (default più veloce; `--skip-tests` mantenuto per retrocompatibilità).
- **`.gitignore`:** aggiunte le regole per `__pycache__/` e `*.pyc`.

## [3.0.0] — 2026-12-23

Major release retrocompatibile con la `2.14.0`: senza i nuovi flag l'output dei comandi esistenti resta invariato.

### Aggiunto

- **Etichette umane bidirezionali (IT/EN):** alias leggibili per sensibilità, complessità e priorità (`public`/`private`/`sensitive`, `trivial`..`complex`, `low`..`high`), mantenendo compatibilità con i valori numerici storici.
- **Supervisore `follow-chat`:** il supervisore effettivo coincide con il modello selezionato nella chat; `recommendedSupervisor` diventa puramente informativo.
- **Comandi rapidi di fiducia (`cxo trust`):** `cxo trust status|allow|deny` con report badge v3 e preservazione dei campi storici.
- **Preset semplificati e `DeepSeek V4.1 Flash`:** quattro profili principali (`openai-only`, `daily`, `flash-first`, `external-only`); profili esterni e ibridi Go migrati a `opencode-go/deepseek-v4.1-flash`.
- **Operazioni batch atomiche e output compatto:**
  - `review-loop submit-batch` ed `event-batch` atomici tutto-o-niente, idempotenti (`replayed: true`) e protetti da `REV_MISMATCH`;
  - flag `--compact` e variabile `CXO_COMPACT=1` per ridurre i byte di output nella CLI.
- **Git worktree paralleli (`cxo worktree`):** `preflight`, `create`, `list`, `inspect`, `merge-check`, `merge`, `cleanup`, `recover`, lock esclusivo di integrazione e fallback automatico non-Git (`logical-file-locks`). Vedi [docs/worktree-paralleli.md](docs/worktree-paralleli.md).
- **Piani multi-ticket e Coordinatori di fase:** validazione delle dipendenze tra ticket come **DAG** (*Directed Acyclic Graph*, grafo orientato aciclico): Codex lo usa per validare il piano prima dell'avvio (bloccando eventuali cicli), calcolare quali ticket indipendenti lanciare in parallelo a ogni ondata (`plan-run next`) e sbloccare automaticamente i ticket successivi al completamento dei prerequisiti (`plan-run advance`); import JSON/Markdown, `autonomyMode: "full-until-blocked"`, contratti Coordinatori di fase e chiusura opzionale Flash tramite `cxo continuity handoff --phase closure`. Vedi [docs/orchestrazione-avanzata.md](docs/orchestrazione-avanzata.md).
- **Dashboard risparmio a 3 modalità e vista live «Lavoro in corso»:**
  - KPI dedicate per Solo OpenAI, Ibrida e Solo Esterni con valute separate e valori mancanti mostrati come `N/D`;
  - endpoint `GET /api/live` e `GET /api/savings`, aggiornamenti in tempo reale via SSE (`live_update`), comandi CLI `cxo live` e `cxo analytics savings|live`. Vedi [docs/dashboard-analytics.md](docs/dashboard-analytics.md).
- **Nuove guide pubbliche:** [docs/scenari-di-configurazione.md](docs/scenari-di-configurazione.md), [docs/orchestrazione-avanzata.md](docs/orchestrazione-avanzata.md) e [docs/worktree-paralleli.md](docs/worktree-paralleli.md).

### Modificato

- **Documentazione `overview-first`:** riscritti [README.md](README.md) e [QUICKSTART.md](QUICKSTART.md) con esempi pratici e scenari concreti; snellita la skill `orchestrate/SKILL.md` per velocizzare il routing degli intenti.

## [2.14.0] — 2026-12-22

### Aggiunto

- **Configurazione guidata a due fasi:** servizio unico di setup, anteprima, backup e ripristino usato da `$orchestrator-setup`, `$orchestrator-config` e CLI. Vedi [UX-SETUP.md](UX-SETUP.md).
- **Continuità tra chat:** salvataggio e ripresa strutturata delle sessioni. Vedi [UX-CONTINUITY.md](UX-CONTINUITY.md).
- **Identità del supervisore in chat:** controllo e segnalazione chiara del modello supervisore effettivo. Vedi [UX-IDENTITY.md](UX-IDENTITY.md).
- **Policy dei permessi e protocollo di assistenza:** gestione unificata dei consensi e delle regole di sicurezza. Vedi [UX-POLICY.md](UX-POLICY.md).

## [2.13.0] — 2026-12-21

### Aggiunto

- **Profilo `Daily` e Smart Delegation:** delega automatica semplificata per il lavoro quotidiano bilanciando quota OpenAI e modelli esterni.

## [2.12.0] — 2026-12-20

### Aggiunto

- **Setup globali e modalità solo DeepSeek:** profili riutilizzabili a livello utente e documentazione dedicata a H1/H2 ed effort adattivo.

## [2.11.0] — 2026-12-20

### Aggiunto

- **Ciclo automatico di revisione (`cxo review-loop`):** orchestrazione multi-round tra implementazione e review. Vedi [AUTOMATIC-REVIEW-LOOP.md](AUTOMATIC-REVIEW-LOOP.md).

## [2.10.0] — 2026-12-20

### Aggiunto

- **Dashboard locale di utilizzo e costi:** `cxo dashboard` e `cxo analytics` per monitorare modelli, effort, esiti verificati ed equivalente API stimato in sola lettura su `127.0.0.1`.

## [2.9.0] — 2026-12-19

### Aggiunto

- **Setup predefiniti e CLI portabile (`cxo`):** introduzione dei preset di configurazione, dell'interfaccia a riga di comando portabile e delle guide alle deleghe con piani gratuiti e a pagamento.

## [2.2.0] — 2026-12-19

### Aggiunto

- **Aggiornamento pacchetto e guida alla prima chat:** miglioramenti all'installazione e guida introduttiva per la prima sessione orchestrata.

## [2.0.0] — 2026-12-19

### Modificato

- **Seconda generazione del pacchetto:** riorganizzazione della struttura del plugin, degli script e delle guide operative.

## [1.6.0] — 2026-12-19

### Aggiunto

- **Prima pubblicazione pubblica:** rilascio iniziale del plugin `codex-orchestrator` e della documentazione utente nella raccolta `ai-tools-lab`.
