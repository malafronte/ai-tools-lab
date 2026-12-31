# Changelog

Tutte le modifiche rilevanti a **Codex Orchestrator (`cxo`)** sono documentate in ordine cronologico inverso.

Il formato si ispira a [Keep a Changelog](https://keepachangelog.com/it/1.1.0/) e il versionamento segue il [Semantic Versioning](https://semver.org/lang/it/).

## [4.0.7] — 2026-12-31

- Elenca i formati `chats.csv` e `chats` nell’aiuto integrato di `analytics`, allineandolo ai formati già gestiti dal parser.
- Completa `docs/cli.md` con i formati di export `chats.csv` e `chats`, i valori ammessi di `--state` nelle revisioni, la descrizione corretta dell’export `json` e il launcher `codex-orchestrator`.

## [4.0.6] — 2026-12-31

- Usa lo stesso prompt di delega per tutti i preset. La chat consulta `cxo route` per ciascuna parte candidata e riceve dal motore la rotta richiesta.
- Passa al comando modello ed effort del turno quando disponibili, così il motore può riconoscere una rotta `direct` già coperta dalla chat.
- Verifica che il prompt sia identico con `openai`, `hybrid` ed `external` e che la CLI rispetti il preset effettivo.

## [4.0.5] — 2026-12-31

- L’hook chiede di avviare subito un agente per una parte con esito verificabile, se può procedere in parallelo o beneficia di una verifica indipendente e la rotta prevede la delega.
- La chat gestisce direttamente i chiarimenti rapidi, le attività inseparabili e le rotte `direct`. Integra i contributi e verifica il risultato finale.
- Il test dell’hook verifica che la regola di avvio anticipato arrivi nel contesto del modello.

## [4.0.4] — 2026-12-31

- A ogni turno il modello valuta anche la delega parziale e privilegia il lavoro autonomo in parallelo quando il beneficio giustifica il coordinamento.
- La chat mantiene la verifica finale e usa le rotte già calcolate dall’hook. La CLI conserva le azioni `direct` e `delegate`.
- Aggiunge un test con sviluppo in chat e documentazione delegabile. Dopo l’aggiornamento controlla il Trust con `cxo setup verify`.

## [4.0.3] — 2026-12-31

- Usa `direct` quando la lista dei modelli disponibili esclude tutti i candidati.
- Segnala il vecchio comando dell’hook come `outdated`. Solo `cxo setup verify` restituisce codice 1 in caso di verifica negativa o inconcludente.
- Aggiorna il trust nella dashboard al ritorno in primo piano e ogni minuto mentre è visibile.
- Allinea la guida di installazione e le FAQ al routing automatico.

## [4.0.2] — 2026-12-31

- A ogni richiesta principale l’hook usa il motore di `cxo route` in memoria. Il modello della chat valuta in silenzio se delegare in base al contesto e al costo di coordinamento.
- Dopo l’aggiornamento verifica il trust dello script modificato con `cxo setup verify`.

## 4.0.1 — 2026-12-31

- Separa UserPromptSubmit dalla CLI e conserva il comando `cxo hook`. Il nuovo comando richiede una prima autorizzazione in Codex.
- Mostra lo stato di trust restituito da Codex nella CLI e segnala eventuali problemi nella dashboard e all’avvio tramite `start.mjs`.

## [4.0.0] — 2026-12-29

Rework architetturale completo orientato a semplicità, zero attrito e compatibilità con i flussi avanzati.

### Aggiunto

- **Configurazione unica a 3 preset (`config.mjs`):** `openai` (default), `hybrid` e `external` con fasce `fast`, `standard`, `strong`, `escalation`, override di progetto `.orchestrator/config.json`, `cxo preset set` (passaggio automatico a `custom`) e migrazione automatica in memoria dai file `config.json` 3.x.
- **Motore decisionale puro e unificato (`routing.mjs`):** governa sia la chat diretta (`cxo route`) sia i piani multi-ticket (`cxo plan-run`), con down-routing, up-routing, contesto pulito (`fork_turns="none"`), escalation esplicita e fallback automatico sui modelli disponibili.
- **Nuova `cli.mjs` snella e hook `UserPromptSubmit` in sola lettura:** zero scritture su disco, zero SQLite e zero chiamate a `codex app-server`. Inclusi `cxo on/off`, `cxo preset list|use|set`, `cxo route` e gli alias di compatibilità `cxo setup verify|current|list|apply`.
- **`recommendedRoute` in `plan-run.mjs`:** i ticket accettano opzionalmente `role` e `complexity` (inferiti automaticamente se assenti) e `next` arricchisce ogni ticket eseguibile e il coordinatore di fase mantenendo piena compatibilità con `codex-web-graph` e `worktree.mjs`.
- **Nuove 3 skill essenziali:** `orchestrate`, `setup` e `analytics`.
- **Launcher `start.mjs` e `start.ps1` v4:** generazione atomica del profilo TOML per il preset attivo senza dipendenze legacy.

### Modificato

- **`analytics/` completamente disaccoppiata:** spostati listini, categorie ed helper storici in `analytics/catalog.mjs`; rimossi gli endpoint `/api/hook-trust`, `/api/ux/*` e `/api/analytics/smart/history` e i relativi pannelli in `analytics/web/`. Piena compatibilità con `analytics.db` v5, import Codex nativo, `codex-router` ed esclusione di `codex-auto-review`.
- **Manifest aggiornati a `4.0.0`** e documentazione riscritta in forma essenziale (`README.md`, `QUICKSTART.md`, `INSTALL.md`, `docs/preset-e-modelli.md`, `docs/piani-e-worktree.md`, `docs/dashboard.md`, `docs/cli.md`).

### Rimosso

- Eliminati i controlli interni di rischio/privacy, i consensi stratificati, `trust`, `policy_denied`, `ux/`, `smart/`, `review/`, `setups/`, `learning.mjs`, `preferences.mjs`, `labels.mjs` e `engine.mjs`.
- Eliminate le 5 skill obsolete (`orchestrator-config`, `orchestrator-feedback`, `orchestrator-preferences`, `orchestrator-setup`, `orchestrator-analytics`) e i file `analytics/*ux*` / `analytics/smart-history.mjs`.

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

## [3.2.1] — 2026-12-27

### Corretto

- `cxo dashboard` controlla la versione e le risorse dell’interfaccia prima di riutilizzare il server. Sostituisce l’istanza obsoleta identificata anche se il controllo di stato risponde ancora.
- Il pannello Risparmio avvisa quando il riferimento include i token di `codex-auto-review`. Il calcolo resta invariato.

## [3.2.0] — 2026-12-27

- Smart Delegation supporta consensi per la singola chat, per tutte le chat di un progetto e per tutti i progetti.
- Il test di anteprima dell’installer verifica che, senza marketplace locali, la CLI non interroghi l’inventario dei plugin.

## [3.1.1] — 2026-12-24

- Navigazione naturale del browser (Indietro / Avanti) tramite hash `#view=<scheda>`.
- Review Loop con filtri on-demand e dettaglio `Copertura costi`.

## [3.1.0] — 2026-12-23

- Sincronizzazione automatica dei listini da OpenRouter (`cxo analytics pricing sync-openrouter`).
- Filtri temporali `Oggi` e `Ultime 24 ore`, restyling Panoramica, paginazione tabelle lunghe e layout responsive mobile.

## [3.0.1] — 2026-12-23

- Validazione `--mode` su `cxo analytics savings` e installer locale più rapido con recupero lock stantii.

## [3.0.0] — 2026-12-23

- Introdotti Git worktree paralleli (`cxo worktree`), piani multi-ticket DAG (`cxo plan-run`), `--compact` / `CXO_COMPACT=1`, vista live e riepilogo risparmio a 3 modalità.

## [2.14.0] — 2026-12-22

- Configurazione guidata, continuità tra chat e policy dei permessi.

## [2.13.0] — 2026-12-21

- Profilo `Daily` e Smart Delegation.

## [2.12.0] — 2026-12-20

- Setup globali e modalità solo DeepSeek.

## [2.11.0] — 2026-12-20

- Ciclo automatico di revisione (`cxo review-loop`).

## [2.10.0] — 2026-12-20

- Dashboard locale di utilizzo e costi (`cxo dashboard` e `cxo analytics`).

## [2.9.0] — 2026-12-19

- Setup predefiniti e CLI portabile (`cxo`).

## [2.2.0] — 2026-12-19

- Aggiornamento pacchetto e guida alla prima chat.

## [2.0.0] — 2026-12-19

- Riorganizzazione della struttura del plugin, degli script e delle guide operative.

## [1.6.0] — 2026-12-19

- Prima pubblicazione pubblica di `codex-orchestrator`.
