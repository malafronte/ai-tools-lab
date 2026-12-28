# Riferimento della CLI `cli.mjs`

Dalla radice del progetto usa `codex-orchestrator` oppure `cxo`. Vedi [installazione dei comandi e PATH](../STRATEGIA.md).

La versione **3.2.0** aggiunge ambito e durata ai comandi Smart. Senza `--scope` il consenso resta limitato alla chat. Per confrontare i comandi con le richieste in linguaggio naturale consulta la [guida in chat](../GUIDA-IN-CHAT.md).

### Verifica dell’hook dopo l’installazione

Chiedi all’agente «Controlla se Smart Delegation può partire automaticamente in questa chat». Da terminale usa `cxo setup verify` per il progetto e `cxo smart doctor` per la diagnostica. Entrambi mostrano `hookTrust`. La dashboard segnala i problemi anche se la raccolta Smart è disattivata. In **Impostazioni** puoi controllare lo stato e selezionare **Verifica di nuovo**.

| Stato | Cosa fare |
|---|---|
| `trusted` o `managed` | L’hook è autorizzato o gestito da Codex. Verifica separatamente il consenso Smart e le capacità della chat. |
| `untrusted` o `modified` | In **Settings → Hooks** controlla il comando di **codex-orchestrator → UserPromptSubmit** e scegli **Trust** se lo riconosci. |
| `disabled` o `missing` | Verifica che il plugin sia installato e attivo e che l’hook sia abilitato. |
| `unknown` | Codex non ha fornito un esito affidabile. Riprova dal terminale locale e controlla `/hooks` nella CLI di Codex. |

Il controllo interroga `hooks/list` sul server locale di Codex, senza eseguire l’hook o concedere autorizzazioni. Un hash già salvato non prova che lo script corrente sia autorizzato. Se il controllo non è disponibile, Smart Doctor può riconoscere il promemoria del turno tramite il trace più recente della stessa chat, valido per un’ora. In questo caso `observedThisTurn` conferma la ricezione del promemoria e lo stato del trust resta `unknown`. Un diniego esplicito prevale sempre. La verifica manuale resta disponibile anche senza promemoria automatico.

Il campo `ready` descrive i prerequisiti della richiesta manuale. Per l’attivazione automatica consulta `automaticReady` e `issues`. Un problema con l’hook genera un codice `hook_<stato>`. La dashboard legge `GET /api/hook-trust`, che restituisce solo stato, indicatore di fiducia, etichetta e istruzioni.

## Review singola dalla 3.2.8

Anche `smart status` accetta `--trace` senza modificare lo storico. Riusa lo stesso `--trace` dell’hook per `smart plan`, `smart record` e `smart start`. La CLI ricava automaticamente la richiesta da chat e turno. Per `spawned` e `complete` riusa `event.requestGroupId` e `runRef` restituiti da `start`. Con `nextAction: replay` non avviare un altro worker. Per richieste manuali distinte senza trace del turno, scegli un `--request` diverso per ciascuna e mantienilo nei tentativi successivi. Gli ID espliciti hanno precedenza. Non occorre cancellare lo storico.

Per una verifica singola in sola lettura usa direttamente Smart. Con quattro file osservati, ad esempio, esegui `smart plan review moderate private medium analysis --guided --files=4 --independent --readonly` con i dati host e il trace del turno. Controlla `diagnostics.reviewWorkflow`. Con `standalone` e decisione `delegate`, ripeti gli stessi parametri con `smart start`. Non aprire una campagna e non inviare `snapshot_sealed` o `tests_completed`.

Con `started: true`, `nextAction: spawn_agent` e permessi validi, avvia il revisore con contesto pulito e sola lettura. Rispetta il perimetro del brief. Se è richiesta solo la conferma di modello ed effort, fermati dopo la conferma. Registra `smart spawned` solo dopo l’avvio confermato dall’host, poi `smart complete` con l’identità osservata. Un replay non autorizza un altro avvio.

## Campagna strutturata richiesta esplicitamente

Solo in questo percorso aggiungi `--review-loop` ai comandi Smart di pianificazione e avvio. Il flag indica il flusso della campagna, senza crearla. Un collegamento `--review-link` implica lo stesso percorso. Con `nextAction: worker_reserved` attendi la prenotazione della campagna prima dello spawn. Non passare alla review singola per aggirare un blocco di una campagna richiesta.

1. Per un audit passa a `review-loop start` le stesse dimensioni di `smart plan`. Per `review moderate private medium analysis` usa `--audit --complexity=2 --risk=1 --uncertainty=1 --category=analysis`. Mantieni lo stesso catalogo osservato in tutti i passaggi.
2. Dopo `run_linked`, leggi la rotta della campagna e confrontala con il piano. Il valore `delegate: false` è normale. Usa due UUID distinti per il run della campagna e il run Smart, con la stessa unità. Ogni run ha un proprio file di stato.
3. Esegui `smart start` con gli stessi parametri del piano. Per uno split passa `--plan` e seleziona il figlio con `--unit`. Ogni figlio usa il proprio ruolo, rischio e complessità. La CLI ricalcola il piano corrente e avvia direttamente quello in memoria. Un piano fornito da fuori serve solo a rilevare cambiamenti.
4. Verifica `started: true` e la rotta in `run.current`. Invia `worker_reserved` alla campagna con la stima e la disponibilità corrente. Avvia il worker una sola volta, dopo `delegate: true`. Un replay non autorizza una seconda delega. Registra `smart spawned` solo dopo la conferma dell’host.
5. Registra separatamente l’esito nella campagna e in `smart complete`. Un ID già associato a una rotta diversa resta protetto da `SMART_ROUTE_MISMATCH`. Non riutilizzare i run di prove precedenti.

Il consenso Smart permanente resta valido fino a revoca. Dopo `setup apply`, la sezione `projectRequirements` segnala subito eventuali permessi mancanti o blocchi nel progetto corrente. Per un supervisore esterno, `cxo setup current` indica in `supervisorApprovalRequired` se manca il consenso all’invio del contesto del progetto. Un divieto dell’host, un modello assente o un diniego esplicito restano vincolanti.

## Setup inclusi

| Comando | Risultato |
| --- | --- |
| `cxo setup list` | Nomi, modalità, supervisori, worker e ID mancanti nel catalogo globale. |
| `cxo setup show NOME` | Stampa il JSON incluso. Usa il nome senza estensione. |
| `cxo setup current` | Mostra file globale e locale, origine del setup effettivo, preset riconosciuto e risoluzione. |
| `cxo setup apply project NOME --dry-run` | Verifica la configurazione e mostra file e autorizzazioni previste senza scrivere. |
| `cxo setup apply project NOME` | Sostituisce gli override locali con un solo backup e registra i permessi dei worker. |
| `cxo setup apply global NOME --dry-run` / `cxo setup apply global NOME` | Anteprima o applicazione del preset come default personale, conservando catalogo e preferenze. |
| `cxo setup reset project --dry-run` / `cxo setup reset project` | Anteprima o rimozione del setup locale riconosciuto, con revoca del consenso al supervisore esterno e senza cancellare fiducia e preferenze indipendenti. |

Consulta [il flusso completo](../examples/README.md#uso-in-un-progetto). Per un JSON personalizzato usa `cxo import project FILE`.

## Servizio di setup

Il servizio a due fasi, introdotto nella 2.14.0 e confermato nella 3.0.0, è usato da `$orchestrator-setup`, `$orchestrator-config` e dalla CLI. La sintassi storica di `setup list|show|current|apply NOME|reset project` resta disponibile. Quando `apply` riceve `--scope`, `--fingerprint` o `--confirm`, e quando `reset` riceve `--fingerprint` o `--confirm`, la CLI usa il servizio descritto qui. Il contratto completo è in [UX-SETUP.md](../UX-SETUP.md) e le chiavi in [Configurazione](configurazione.md#10-servizio-di-setup-guidato-e-ripristino).

| Comando | Effetto |
| --- | --- |
| `cxo setup verify [--available JSON]` | Sola lettura. Setup attivo e origine, limiti globali, policy e revoche, preset compatibili, differenze, blocchi, modelli mancanti rispetto a `--available` e fatti su Smart, parallelismo, H1/H2 e limiti review. |
| `cxo setup presets [--available JSON]` | Sola lettura. Preset catalogati con compatibilità, capacità richieste e motivi di indisponibilità. |
| `cxo setup prepare --scope global\|project (--preset NOME \| --patch JSON \| --file PRESET.json) [--available JSON]` | Sola lettura. Diff per campo con origine e valore efficace, voci inefficaci, simulazioni, revoche previste, richieste di autorizzazione e `fingerprint`. |
| `cxo setup apply --scope global\|project ... --fingerprint HASH --confirm` | Applica se l’impronta è ancora corrente. Una divergenza produce `STALE_PREVIEW`. |
| `cxo setup restore --scope global\|project [--target latest\|backup\|inherited] [--backup ID] [--confirm --fingerprint HASH]` | Senza conferma restituisce un’anteprima. Con conferma ripristina la configurazione senza toccare fiducia, revoche o consensi. |
| `cxo setup reset --confirm --fingerprint HASH` | Riporta il progetto all’eredità globale. Senza `--confirm` restituisce l’anteprima. |
| `cxo setup export [--scope global\|project]` | Esporta un preset portabile nel campo `preset` senza dati locali, fiducia, revoche, approvazioni, percorsi, chat o segreti. Salva quel solo oggetto per riutilizzarlo con `import`. |
| `cxo setup import --scope global\|project --file PRESET.json [--available JSON]` | Valida il file portabile e restituisce l’anteprima. Per applicare usa `apply --file PRESET.json --fingerprint HASH --confirm`. |
| `cxo setup backups --scope global\|project` | Elenca i backup dell’ambito con metadati e hash verificato. |
| `cxo setup recover --scope global\|project` | Completa un journal già scritto oppure ripristina il backup. Un journal incoerente produce `SETUP_JOURNAL_INVALID`. |
| `cxo setup paths [--scope global\|project]` | Percorsi di configurazione, backup, journal e lock dell’ambito. |

Esempio di passaggio da Astra First a Flash First solo nel progetto:

```powershell
cxo setup verify
cxo setup prepare --scope project --preset flash-first
cxo setup apply --scope project --preset flash-first --fingerprint HASH --confirm
cxo setup verify
```

`--patch` accetta un oggetto JSON parziale e fonde solo i campi indicati. Per il solo effort del livello 2: `--patch '{"profiles":{"Adaptive":{"levels":{"2":{"effort":"high"}}}}}'`. `--available` accetta una mappa modello → effort come `{"deepseek/deepseek-v4.1-flash":["low","high","max"]}` oppure l’elenco di rotte di Smart. Senza disponibilità esplicita le simulazioni dichiarano di non dimostrare la presenza dei modelli.

`apply` e `restore` non scrivono fiducia, decisioni policy, revoche, approvazioni provider o consenso al supervisore. Se il routing cambia, revocano le attivazioni Smart di sessione dell’ambito. Backup, journal e lock stanno in `$CODEX_HOME/orchestrator/ux-setup/v1/` e richiedono `CODEX_HOME` fuori dal progetto. Errori stabili frequenti: `STALE_PREVIEW`, `SETUP_BUSY`, `SETUP_BLOCKED`, `SETUP_CONFIRMATION_REQUIRED`, `SETUP_RECOVERY_REQUIRED`, `SETUP_JOURNAL_INVALID`, `SETUP_BACKUP_NOT_FOUND`, `SETUP_UNSAFE_PATH`, `SETUP_CONSENT_FORBIDDEN`, `SETUP_UNSUPPORTED_SCHEMA`, `SETUP_INVALID_CONFIG`, `SETUP_INVALID_PROJECT_CONFIG`.

## Convenzioni comuni

| Voce | Significato |
| --- | --- |
| `global` | File di override in `$CODEX_HOME/orchestrator/config.json` (predefinito `~/.codex/orchestrator/config.json`). Vale per tutti i progetti. |
| `project` | File di override in `.orchestrator/config.json` alla radice Git del progetto. |
| `RUOLO` | Uno tra `explore`, `develop`, `test`, `debug`, `review`, `docs`. |
| `CATEGORIA` | Una delle 30 specializzazioni restituite da `categories`. Facoltativa, predefinita `general`. |
| `VOTO` | Intero da `1` a `5`, oppure `-` per nessun voto. |
| `SINTESI` | Frase di massimo 300 caratteri tra virgolette, oppure `-`. |
| `RUN` | Identificativo UUID di un ciclo creato da `start`, oppure `-`. |

L'output è sempre JSON indentato. In caso di errore il messaggio va su `stderr`, il codice di uscita è `1` e l'output standard resta vuoto (tranne `hook`, che emette comunque `{}`).

## Novità della 3.0.0

Le aggiunte della 3.0.0 mantengono la retrocompatibilità: **senza i nuovi flag l'output resta quello della 2.14.0**. Il supervisore predefinito dei profili è ora `follow-chat`, cioè il modello della chat; `recommendedSupervisor` è soltanto informativo.

### Fiducia semplificata (`cxo trust`)

| Comando | Effetto |
| --- | --- |
| `cxo trust status` | Tabella leggibile (e report JSON) per provider o modello, con i badge `public`, `private`, `sensitive`, `negato` e `supervisore approvato`. Conserva i campi storici `global`, `project`, `source`, `effective`. |
| `cxo trust allow ID --up-to public\|private\|sensitive [--role worker\|reviewer\|supervisor] [--scope project\|global]` | Registra una regola esatta di attendibilità fuori dal progetto. |
| `cxo trust deny ID [--scope project\|global]` | Aggiunge un diniego esplicito, che prevale su preset, import, fiducia legacy e consenso esatto. |

```powershell
cxo trust status
cxo trust allow deepseek --up-to private --role worker
cxo trust allow azienda --up-to sensitive
cxo trust allow ollama --up-to public --scope global
cxo trust deny opencode-go
```

Nessun consenso viene dedotto da file del repository, preset o import. Con `CODEX_HOME` dentro il progetto il comando risponde `POLICY_HOME_INSIDE_PROJECT`.

### Risparmio e lavoro in corso

| Comando | Effetto |
| --- | --- |
| `cxo analytics savings [--mode openai-only\|hybrid\|external-only\|all] [--baseline CHIAVE] [--days N\|today] [--compact]` | Confronto economico nelle tre modalità. Senza `--mode` usa `all` e restituisce `savingsModes`. Le approvazioni sono escluse dal risparmio e riportate in [`savingsModes.autoReview`](dashboard-analytics.md#approvazioni-automatiche-di-codex). |
| `cxo analytics pricing show [--json]` | Mostra i listini attualmente salvati in `pricing.json`. |
| `cxo analytics pricing sync-openrouter [--dry-run] [--json]` | Scarica i listini equivalenti API dal catalogo pubblico OpenRouter e aggiorna `pricing.json` (preservando le regole manuali). |
| `cxo live [--compact]` / `cxo analytics live [--compact] [--json]` | Vista live «Lavoro in corso»: piano, ticket, subagenti, worktree e richieste `HELP` aperte. |

```powershell
cxo analytics savings
cxo analytics savings --mode hybrid --days 30
cxo analytics savings --mode external-only --baseline sol-medium
cxo live --compact
cxo analytics live --json
```

Un modello senza listino resta `N/D` (mai `0`) e le valute non vengono sommate. Definizioni e badge di stato sono in [Dashboard e analytics](dashboard-analytics.md#risparmio-nelle-tre-modalità-300).

### Worktree paralleli (`cxo worktree`)

```text
cxo worktree preflight [--compact]
cxo worktree create <ticketId> [--base=<ref>] [--plan=<id>] [--compact]
cxo worktree list [--compact]
cxo worktree inspect <id> [--compact]
cxo worktree merge-check <id> --into=<branch> [--compact]
cxo worktree merge <id> --into=<branch> --confirm [--compact]
cxo worktree cleanup <id> [--force] [--compact]
cxo worktree recover [--compact]
```

```powershell
cxo worktree preflight
cxo worktree create T-03 --base=main --plan=piano-2026
cxo worktree inspect T-03
cxo worktree merge-check T-03 --into=main
cxo worktree merge T-03 --into=main --confirm
cxo worktree cleanup T-03
cxo worktree recover
```

Stati: `active`, `ready`, `merged`, `merge_conflict`, `orphaned`, `cleaned`. `merge` e `cleanup` girano sotto lock esclusivo, il working tree sporco dell'utente resta intatto e `cxo worktree` non esegue alcuna operazione remota (`git push` esclusa). Guida completa in [Worktree paralleli](worktree-paralleli.md).

### Piani multi-ticket (`cxo plan-run`)

```text
cxo plan-run validate PLAN_ID [--file=PATH | --input=JSON] [--compact]
cxo plan-run import --format=json|markdown (--input=... | --file=PATH) [--plan-id=ID] [--autonomy=MODALITÀ] [--worktrees=auto|always|never] [--write] [--compact]
cxo plan-run next PLAN_ID [--state=JSON | --state-file=PATH] [--capabilities=JSON] [--compact]
cxo plan-run advance PLAN_ID (--report=JSON | --report-file=PATH) [--state=JSON | --state-file=PATH] [--write-state] [--compact]
```

```powershell
cxo plan-run import --file piano.json --worktrees auto --write
cxo plan-run validate piano-2026
cxo plan-run next piano-2026
cxo plan-run advance piano-2026 --report-file fase-F1.json --write-state
```

`advance` rifiuta un rapporto oltre `maxReportTokens` con `report_too_long`, senza avviare un riassuntore LLM. Un diagramma con cicli produce `PLAN_CYCLE` e una dipendenza sconosciuta `PLAN_UNKNOWN_DEPENDENCY`. Dettagli in [Orchestrazione avanzata](orchestrazione-avanzata.md#5-piani-multi-ticket-con-cxo-plan-run).

### Lotti atomici e idempotenti

```text
cxo review-loop submit-batch <ID> --available=<JSON> [--file=<path>] [--compact]
cxo event-batch [--file=<path>] [--compact]
```

Il payload è `{ "batchCommandId", "expectedRev", "commands": [...] }` (per `event-batch`, una lista di eventi run).

```powershell
cxo review-loop submit-batch CAMPAIGN_ID --file=batch.json
cxo event-batch --file=eventi.json
```

**Atomicità tutto-o-niente:** un comando non valido in mezzo al lotto non scrive nulla e la risposta riporta `failedIndex` e `code`. **Idempotenza su replay:** lo stesso `batchCommandId` restituisce `replayed: true` senza duplicare eventi né consumare contatori. Una `expectedRev` obsoleta produce `REV_MISMATCH`.

### Chiusura opzionale (`cxo continuity handoff`)

```powershell
cxo continuity handoff --phase closure --model deepseek/deepseek-v4.1-flash --effort max
```

Prepara uno snapshot `phaseScope: "closure-only"` che non autorizza modifiche al codice sorgente, nuove campagne di review o ampliamenti di budget, e apre un segmento di supervisione separato. Con un provider esterno senza consenso il comando risponde `closure_consent_required` senza sostituire il modello in silenzio. Senza `--model` restituisce un errore esplicito, mai un fallback.

### Flag trasversale `--compact`

`--compact` (o la variabile d'ambiente `CXO_COMPACT=1`) riduce l'output di almeno il 50% dei byte e conserva i campi essenziali (`ok`, `mode`, `profile`, `supervisor`, `blockedReason`, `campaignRev`, `state`, `nextAction`, `errors`, `fingerprint`). Vale per `status`, `doctor`, `plan`, `review-loop`, `event-batch`, `worktree`, `plan-run`, `analytics savings`, `analytics live`, `smart`, `setup` e i comandi `ux`.

```powershell
cxo plan-run next piano-2026 --compact
CXO_COMPACT=1 cxo worktree list
```

### Alias etichettati umane

Le etichette sono accettate nei comandi `plan`/`start` e nei campi etichettabili della configurazione; i numeri storici restano validi e il confronto è case-insensitive.

| Dominio | Etichetta | Numero (legacy) |
| --- | --- | --- |
| Rischio | `public` | `0` |
| Rischio | `private` | `1` |
| Rischio | `sensitive` | `2` |
| Complessità | `trivial` | `0` |
| Complessità | `simple` | `1` |
| Complessità | `moderate` | `2` |
| Complessità | `complex` | `3` |
| Incertezza | `low` | `0` |
| Incertezza | `medium` | `1` |
| Incertezza | `high` | `2` |

Sono accettati anche gli alias italiani `pubblico`, `privato`, `interno`, `sensibile`, `riservato`, `banale`, `semplice`, `moderata`, `complessa`, `bassa`, `alta` e `media`.

## Radice del progetto

La CLI risale dalla directory corrente fino alla cartella che contiene `.git` e la usa come radice del progetto. Fuori da un repository Git usa la cartella configurata più vicina che contiene `.orchestrator/config.json`, altrimenti la directory corrente. Eseguire i comandi da una sottocartella del progetto dà quindi lo stesso risultato della radice.

## Diagnostica

| Comando | Descrizione |
| --- | --- |
| `status` (predefinito) | Riepilogo effettivo: `paths` (file global e project), `enabled`, `profile`, `supervisor`, `parallel`, `openaiOnly`, `externalModels`, `loop`, `reviewLoop`, `flashWorkersOnly`, `flashReviewLimit`, `learning`, `feedback`, `smartDelegation`, `smart` con origine, attivazione, disponibilità e blocco, `policy` e `identity`. |
| `show` | Configurazione effettiva completa, con tutti i valori predefiniti fusi con gli override. |
| `doctor` | Come `status`, più la versione di `node`, il `catalog` dei modelli con gli effort ammessi, l'elenco `categories`, i requisiti dei profili (`required`) e lo stato dell’assistenza. |
| `check [ID=EFFORT[,EFFORT...]]...` | Senza argomenti elenca i requisiti dei profili. Con i modelli disponibili nella sessione restituisce `ok`, `missing` per profilo e `available`. Riporta anche `identity` quando sono presenti i flag chat. |
| `categories` | Le 30 categorie ammesse. |

`status`, `doctor`, `check`, `plan` e `start` accettano i flag di osservazione dell’identità del supervisore: `--chat-provider`, `--chat-model`, `--chat-effort` e `--chat-ref`. Un modello `provider/modello` non richiede il provider separato. Un nome senza provider richiede `--chat-provider` esplicito e un conflitto fra i due viene rifiutato. `identity` espone l’osservazione normalizzata, lo stato `observed`, `divergent` o `unknown`, `warningKey`, `emit`, la valutazione policy e l’eventuale blocco. Una divergenza stabile produce un solo avviso per chat, configurazione e stato di sicurezza e non riscrive il setup salvato. `unknown` blocca `start` e gli accessi che richiedono identità verificata. Vedi [UX-IDENTITY.md](../UX-IDENTITY.md).

```powershell
cxo status
cxo show
cxo doctor
cxo check gpt-6-luna=low,medium,high gpt-6.2-sol=low,medium,high,xhigh gpt-6.3-astra=low,medium,high,xhigh
cxo categories
cxo status --chat-provider=openai --chat-model=gpt-6.3-astra --chat-effort=medium
cxo status --chat-model=deepseek/deepseek-v4.1-flash --chat-effort=max
```

## Configurazione

| Comando | Descrizione |
| --- | --- |
| `init SCOPO` | Crea il file di override con `{}` solo se manca. Non sovrascrive mai. |
| `set SCOPO CHIAVE VALORE` | Imposta una chiave, con percorso puntato per i livelli interni. |
| `unset SCOPO CHIAVE` | Rimuove una chiave: il valore torna quello predefinito o, per il progetto, quello globale. |
| `import SCOPO FILE` | Sostituisce l'intero file di override con il contenuto di `FILE`. |
| `model list` | Catalogo personale registrato, modelli esterni autorizzati e stato di `openaiOnly`. |
| `model add ID EFFORT[,EFFORT...] [COSTO]` | Registra nel catalogo globale un nuovo ID OpenAI (senza `/`) oppure un modello esterno `provider/modello`, con gli effort ammessi e un costo relativo facoltativo. |
| `model remove ID` | Rimuove un modello dal catalogo personale e, se presente, dalla lista autorizzata. |
| `swap global\|project VECCHIO NUOVO [VECCHIO=NUOVO...]` | Sostituisce un modello non più disponibile nei profili dell'ambito scelto, mappando gli effort e aggiornando le alternative esterne. |

```powershell
cxo init project
cxo set project profile Balanced
cxo set global learning.minSamples 10
cxo set project profiles.Adaptive.levels.2.cost 2.5
cxo unset project profile
cxo import project .\mio-override.json
cxo model add gpt-6.4-luna low,medium,high 1.25
cxo model add provider/modello low,high 0.75
cxo model list
cxo model remove provider/modello
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Regole di `set` e `unset`:

- La chiave è un percorso puntato di sole lettere e cifre, per esempio `learning.minSamples` o `profiles.Balanced.roles.test.effort`. Le chiavi ignote vengono rifiutate, così come le chiavi non presenti nei valori predefiniti.
- I valori `true`, `false`, `null` e i numeri vengono interpretati come JSON. Per `externalModels` il valore è una lista separata da virgole. Ogni altro valore è una stringa.
- Per `profiles.Adaptive.levels.N.campo` la lista `levels` viene creata con otto posizioni se manca.
- Prima di ogni modifica la versione precedente del file viene copiata in `config.json.bak`.
- `import` sostituisce tutto il file dell'ambito. Includi nel file anche gli override da conservare. Per cambiare insieme modello ed effort usa assign.
- `model` agisce solo a livello globale: il catalogo personale non può stare nel progetto.

## Catalogo e sostituzione dei modelli

Il catalogo effettivo è formato dal catalogo integrato più il catalogo personale globale. La CLI accetta due famiglie di ID:

| ID | Tipo | Come si usa |
| --- | --- | --- |
| `gpt-6.4-luna` (senza `/`) | Modello OpenAI, anche nuovo rispetto al catalogo integrato | `model add`; poi si assegna in `profiles.*.roles.*.model`, `profiles.*.supervisor.model` o `profiles.Adaptive.levels.N.model` |
| `provider/modello` | Modello servito da un provider esterno | `model add`, autorizzazione in `externalModels`, associazione in `external` / `externalEffort` |

`check` non contatta provider e non consuma token: riceve i modelli disponibili della sessione (`list_agent_models` o equivalente) come argomenti `ID=EFFORT[,EFFORT...]`. Se un ID non è passato, usa gli effort del catalogo. Restituisce:

```json
{
  "profile": "Adaptive",
  "ok": false,
  "missing": [
    {"profile": "Adaptive", "where": "levels.2", "model": "gpt-6-luna", "effort": "high"}
  ],
  "available": {"gpt-6-luna": ["low", "medium"]},
  "catalog": {}
}
```

Se un modello OpenAI o un modello esterno non è più disponibile, l'orchestratore mostra `missing` all'utente, propone un sostituto presente in `available` e applica `swap` solo dopo la conferma. Un modello nuovo va prima registrato con `model add`:

```powershell
cxo model add gpt-6.4-luna low,medium,high
cxo swap global gpt-6-luna gpt-6.4-luna medium=high

cxo model add provider/modello-42 fast,deep
cxo swap global zai-coding/glm-5.3 provider/modello-42 low=fast high=deep max=deep
cxo swap project gpt-6.3-astra gpt-6.4-luna low=low medium=medium high=high xhigh=high
```

Regole di `swap`:

- `VECCHIO` deve essere usato da almeno un profilo; `NUOVO` deve essere già nel catalogo effettivo;
- un modello OpenAI si sostituisce con un altro ID OpenAI; un provider esterno può essere sostituito da un altro provider o da un ID OpenAI, che rimuove l'alternativa esterna;
- con swap project il sostituto esterno deve essere già autorizzato nel progetto.
- gli effort si conservano se hanno lo stesso nome; altrimenti passa le coppie `vecchio=nuovo` e il comando rifiuta la sostituzione se il nuovo modello non ammette un effort;
- `swap global` modifica il file globale, `swap project` scrive solo gli override necessari nel progetto; in entrambi i casi viene creato `config.json.bak` e la configurazione viene rivalidata;
- dopo `swap`, esegui di nuovo `check` per confermare che non restino modelli mancanti.

## Piano e ciclo di supervisione

[Numeri ed etichette di plan e start](../PIANO.md). Puoi combinare numeri ed etichette. Usa `cxo plan --help` per visualizzare le scale nel terminale.

| Comando | Descrizione |
| --- | --- |
| `plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--level=6 oppure --level=7]` | Calcola punteggio, rotte e raccomandazione senza scrivere nulla. |
| `start RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--level=6 oppure --level=7]` | Come `plan`, poi crea il registro del ciclo e restituisce `run` e `current`. |
| `event RUN REV EVENTO [Hn] [--cost=VALORE]` | Applica un evento alla revisione `REV` e restituisce lo stato aggiornato. |
| `state RUN` | Legge lo stato corrente del ciclo senza modificarlo. |

```powershell
cxo plan develop moderate public medium refactor
cxo plan review complex sensitive high security           # punteggio 7, partenza 5
cxo plan review complex sensitive high security --level=7 # richiesta esplicita per questa unità
cxo start develop moderate public medium refactor
cxo event RUN-ID 0 help H1
cxo event RUN-ID 1 reply H1
cxo event RUN-ID 2 verified
cxo state RUN-ID
```

[Numeri ed etichette di plan e start](../PIANO.md) · [Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Output di `start` (campi principali):

| Campo | Significato |
| --- | --- |
| `run` | UUID del ciclo, da usare in `event` e `state`. |
| `score` | Livello teorico da 0 a 7. |
| `current` | Combinazione `{model, effort}` del tentativo attivo. |
| `attempt`, `rev`, `corrections`, `help` | Contatori del ciclo. |
| `action` | Prossima azione del supervisore: `spawn`, `guide`, `resume`, `continue`, `correct`, `replace`, `verified`, `blocked`, `takeover`. |
| `pending` | Identificativo `Hn` della richiesta di aiuto in attesa di risposta, oppure `null`. |
| `feedback` | Solo Adaptive con apprendimento attivo: `level` scelto, `reason` ed `evidence` dei candidati. |
| `preferences` | Fino a cinque sintesi pertinenti alla categoria, da usare come indicazioni stilistiche. |

`event` rifiuta l'operazione se la revisione non è l'ultima («Revisione superata. Leggere state.») o se la configurazione è cambiata dopo `start` («Configurazione cambiata. Riesaminare il task.»). Se la copia nello storico globale fallisce restituisce comunque lo stato con un campo `warning`.

## Smart Delegation

Il sottocomando `smart` governa la decisione locale, la prenotazione del budget e il collegamento ai run. La CLI non lancia agenti: `smart start` prepara la prenotazione e usa il ciclo `start` soltanto per `delegate` o `split`; la consegna richiede l’identità osservata del modello. Tutti i comandi restituiscono JSON. Vedi [contratti e decisione](dashboard-analytics.md#smart-delegation), [configurazione](configurazione.md#9-smart-delegation-e-daily) e [protocollo H1/H2](protocollo-h1-h2.md).

| Comando | Effetto |
| --- | --- |
| `smart status` | Mostra `enabled`, `config`, `configVersion`, `origin`, `activation`, `availability`, `blockedReason` e `manualFallback`; non accetta opzioni. |
| `smart plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--context=N] [--already=N] [--report=N] [--overhead=N] [--verify=N] [--independent] [--isolatable=true\|false] [--operation=...] [--requested=...]` | Valuta la decisione `direct`, `delegate`, `split` o `blocked` con soglia, confidenza, limiti e budget residuo. Senza `--trace` rimane in sola lettura. Con `--trace=ID_TURNO` registra il piano nello storico locale autorizzato. Non prenota e non avvia worker. |
| `smart spawned --request=ID --run=ID [--trace=ID_TURNO]` | Il supervisore segnala lo spawn già confermato per un run collegato e aperto. Non avvia il worker. Il campo `recorded` indica se lo storico è disponibile. |
| `smart plan --input=JSON [--host=JSON] [--available=JSON] [--budget=JSON] [--history=JSON]` | Accetta uno `SmartInput` diretto oppure un bundle con `input`/`inputs`, `host`, rotte, budget e storico. Gli input non validi vengono rifiutati prima del calcolo. |
| `smart record ...` | Registra la decisione senza avviare worker; utile per un ciclo manuale o per un audit sintetico. |
| `smart start ... [--request=ID] [--decision=ID] [--run=UUID] [--unit=ID] [--wave=1] [--attempt=1]` | Accetta una sola unità, registra la decisione e, solo se autorizzata, prenota e delega al ciclo `start`. `direct` e `blocked` non avviano nulla. |
| `smart reserve --request=ID --decision=ID [--unit=ID] [--run=ID] [--wave=1] [--reservation=ID]` | Prenota un worker prima dell’avvio, con replay idempotente e limiti di richiesta, ondata e concorrenza. |
| `smart link --request=ID --decision=ID --run=ID [--unit=ID] [--reservation=ID] [--review-link=JSON]` | Collega un run alla prenotazione e, se presente, il relativo `ReviewLink` separato dal budget Smart. |
| `smart complete --request=ID --run=ID --outcome=verified [--model=ID --effort=EFFORT \| --delivered=RouteJSON] [--report-tokens=N] [--evidence=0..5] [--external-tokens=N] [--reasons=a,b] [--coverage=none\|partial\|complete]` | Registra l’esito reale e l’identità osservata alla consegna. Gli esiti ammessi includono `verified`, `failed`, `blocked`, `takeover`, `cancelled`, `unavailable` e `incomplete`. |
| `smart state --request=ID` / `smart reconcile --request=ID` | Legge lo stato derivato o riconcilia una prenotazione interrotta senza inventare un esito. |
| `smart activate [session\|auto] [--scope session\|project\|global] [--ttl-ms=N \| --ttl-hours=N \| --permanent]` | Registra il consenso esplicito per 12 ore se manca la durata. Solo `auto` ammette progetto e globale. Solo questi due ambiti ammettono `--permanent`. |
| `smart off` / `smart clear-activation` con `[--scope session\|project\|global]` | Blocca l’ambito o elimina la sua regola, rispettivamente. Senza ambito si applica alla chat. Vedi [precedenza ed esempi](configurazione.md#9-smart-delegation-e-daily). |

Il flag `--context` accetta un valore singolo oppure un intervallo `MIN..MAX`. `--already` è solo il dato già presente in chat e non viene sottratto due volte; il beneficio usa il limite inferiore di `--context`. Un lotto con `--repetitive` almeno 5 può ottenere `repetitive_batch` con confidenza `low` e risparmio `N/D` quando il volume è ignoto. Per una decisione reale servono `--can-delegate`, capacità dell’host, identità della chat (`--chat-model`, `--chat-effort`, `--chat-ref` o `--host`) e disponibilità osservata (`--available` o `--host`). Senza questi dati il piano espone lo stato esplicito, per esempio `unknown_identity`.

```powershell
cxo smart status
cxo smart plan explore simple public low analysis --context=12000 --already=0 --report=500 --overhead=800 --verify=700
cxo smart plan --input=smart-input.json --host=host.json --available=available.json --budget=budget.json
cxo smart start develop simple private low coding --request=req-demo --decision=dec-demo --unit=unit-demo --run=run-demo
cxo smart state --request=req-demo
cxo smart activate session --ttl-hours=8
cxo smart off
```

## Automatic Review Loop

Il sottocomando `review-loop` governa l’accettazione di un artefatto fra versioni. Tutti i comandi restituiscono JSON e la CLI non avvia agenti. Il registro sta in `$CODEX_HOME/orchestrator/review-loops/<projectKey>/<campaignId>/`. Per il contratto e i prompt consulta [Automatic Review Loop](automatic-review-loop.md).

| Comando | Effetto |
| --- | --- |
| `review-loop plan ID --criteria=AC1,AC2 [--audit] [--override=JSON] [--roots=JSON] [--available=JSON] [-s]` | Calcola ruoli, limiti, origini, riduzioni e rotte senza scrivere file né prenotare worker |
| `review-loop start ID --criteria=AC1,AC2 [--audit] [--override=JSON] [--roots=JSON] [--available=JSON] [-s]` | Avvia la campagna e restituisce `snapshot`, `actions`, `budgetReductions` e `delegate` |
| `review-loop list` | Elenca gli ID campagna nella cartella corrente |
| `review-loop status ID` | In sola lettura, restituisce snapshot, revisione, azioni, limiti effettivi e riduzioni del budget |
| `review-loop next ID [--available=JSON]` | Restituisce la prossima azione consentita senza prenotare lavoro |
| `review-loop submit ID --available=JSON` con JSON su stdin | Applica il comando del supervisore con `expectedRev` e `commandId` |
| `review-loop pause ID REV COMMAND_ID [MOTIVO]` | Sospende conservando stato, contatori e storico |
| `review-loop resume ID REV COMMAND_ID --available=JSON [--authorize-increase=...]` | Riprende dal primo passo valido dopo aver rivalutato policy, lease, disponibilità e budget |
| `review-loop stop ID REV COMMAND_ID [MOTIVO]` | Chiude come `cancelled` dopo aver riconciliato i worker e chiuso i run pendenti |
| `review-loop report ID` | Restituisce snapshot ed eventi senza modificare lo stato |
| `review-loop submit-batch ID --available=JSON [--file=path]` con JSON su stdin | Applica un lotto atomico e idempotente di comandi (`batchCommandId`, `expectedRev`, `commands`) |
| `event-batch [--file=path]` con JSON su stdin | Applica in una sola invocazione gli eventi conclusivi di più run, con la stessa atomicità e idempotenza |

Opzioni e semantica:

- `--criteria` è obbligatorio in `plan` e `start` ed è una lista di ID separati da virgola. `--audit` imposta `autoFix:false`. Se la review trova blocchi, `next` restituisce `paused` con motivo `audit_read_only`.
- `--override` accetta il blocco interno di `reviewLoop`, per esempio `{"maxRounds":8,"maxFixPasses":7,"maxFixAttemptsPerFinding":5,"maxStalledRounds":2,"maxWorkerStarts":60}`. Non è il frammento completo con la chiave esterna `reviewLoop` usato dai file di configurazione.
- `--available` accetta la mappa JSON modello → effort effettiva del host, per esempio `{"gpt-6.3-astra":["medium","high"],"gpt-6.2-sol":["medium","high","xhigh"]}`. È richiesta per `worker_reserved` con stima e per `resume`. `CODEX_ORCHESTRATOR_AVAILABLE` è un’alternativa. Una rotta assente produce `MODEL_UNAVAILABLE` o `ROUTE_MISMATCH` e non autorizza la delega.
- `--roots` congela più radici relative alla cartella del progetto, per esempio `[{"id":"app","path":"."},{"id":"lib","path":"../B"}]`, sullo stesso volume. I percorsi vengono normalizzati e salvati nello snapshot. Una lista diversa produce `ROOT_CONFIGURATION_MISMATCH`.
- `-s` o `--sensitive` estende la protezione a sviluppo, test, review e correzioni. La revoca durante la pausa blocca `resume` con `POLICY_CHANGED`.
- `--authorize-increase` accetta una foglia (`budget.maxTokens`, `budget.maxMinutes`, `budget.maxCost`, `budget.currency`, `budget.onUnknown`), una lista separata da virgole, JSON o `true`. Senza autorizzazione un aumento non viene applicato e compare in `budgetReductions` con `budget_increase_requires_authorization`. Le restrizioni più basse si applicano subito.
- `submit` aggiunge `schemaVersion` e `campaignId`. Un replay identico restituisce `replayed: true` e `delegate: false`. La delega è autorizzata solo quando una risposta fresca ha `delegate: true`.

Esempi verificati:

```powershell
$available = '{"gpt-6-luna":["low","medium"],"gpt-6.2-sol":["medium","high","xhigh"],"gpt-6.3-astra":["medium","high","xhigh"]}'
cxo review-loop plan C17 --criteria=AC-01,AC-02 --available=$available
cxo review-loop start C17 --criteria=AC-01,AC-02 --available=$available
cxo review-loop list
cxo review-loop status C17
cxo review-loop next C17 --available=$available
cxo review-loop report C17
Get-Content -Raw -Encoding UTF8 command.json | cxo review-loop submit C17 --available=$available
cxo review-loop pause C17 7 pause-1 user_pause
cxo review-loop resume C17 8 resume-1 --available=$available
cxo review-loop resume C17 9 resume-2 --available=$available --authorize-increase=budget.maxTokens
cxo review-loop stop C17 10 stop-1 user_stop
```

Con Flash First API diretta, `status` mostra `flashWorkersOnly: true` e `flashReviewLimit: 2`. Il piano riduce `maxRounds` a 2, `maxFixPasses` a 1, `maxFixAttemptsPerFinding` a 1 e `maxReviewRetries` a 0 con motivi `flash_review_limit`, `max_rounds_minus_one` e `limited_by_fix_passes`. Un `--override` non amplia questi limiti. Per configurare senza sovrascrivere usa `cxo set global|project reviewLoop.<chiave> <valore>` e `cxo unset`. I frammenti in [`examples/review-loop`](../examples/review-loop/README.md) sono parziali.

## Statistiche e storico

| Comando | Descrizione |
| --- | --- |
| `stats [RUOLO] [CATEGORIA]` | Righe del progetto nella finestra temporale. |
| `stats global [RUOLO] [CATEGORIA]` | Righe dello storico globale. Richiede `learning.global` attivo. |
| `sync` | Copia nell'archivio globale gli esiti locali nella finestra attiva. Richiede `learning.enabled` e `learning.global`. |

```powershell
cxo stats
cxo stats debug
cxo stats develop refactor
cxo stats global docs presentations
cxo sync
```

Ogni riga aggrega gli esiti per ruolo, categoria, punteggio, rischio, modello, effort e fase (`initial` o `replacement`). I campi sono descritti in [Apprendimento e statistiche](apprendimento.md).

## Feedback e preferenze

| Comando | Descrizione |
| --- | --- |
| `feedback SCOPO direct CATEGORIA DIMENSIONE VOTO "SINTESI" [RUN]` | Registra un voto o una preferenza dichiarati dall'utente. |
| `feedback SCOPO implicit CATEGORIA DIMENSIONE VOTO "SINTESI" [RUN]` | Registra una sintesi dedotta dalla chat. Richiede `feedback.implicit` attivo. |
| `preferences SCOPO list [CATEGORIA]` | Elenca le voci con peso corrente e i `ratings` per modello. |
| `preferences SCOPO edit ID VOTO "SINTESI"` | Modifica una voce. La voce diventa `direct`. |
| `preferences SCOPO delete ID` | Elimina una voce. |

```powershell
cxo feedback project direct presentations layout - "Preferisco slide con molto spazio bianco"
cxo feedback project direct presentations overall 5 - RUN-ID
cxo feedback project implicit writing style - "Preferisce frasi brevi" RUN-ID
cxo preferences project list presentations
cxo preferences project edit ID - "Preferisco un solo grafico per slide"
cxo preferences project delete ID
cxo preferences global list
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

## Riferimento rapido delle chiavi

| Chiave | Predefinito | Intervallo |
| --- | --- | --- |
| `profile` | `Adaptive` | `Adaptive`, `Economy`, `Balanced`, `Performance` |
| `enabled` | `true` | booleano |
| `openaiOnly` | `false` | Se attivato globalmente impedisce tutte le deleghe esterne. |
| `maxExternalRisk` | 0 | 0 oppure 1 |
| `externalModels` | `[]` | lista di ID `provider/modello` |
| `externalCatalog` | `[]` | lista di modelli personali OpenAI o `provider/modello`; solo globale |
| `feedback.implicit` | `true` | booleano; il progetto può solo restringere |
| `feedback.halfLifeDays` | `180` | 1–3650 |
| `learning.enabled` | `true` | booleano |
| `learning.global` | `true` | booleano; il progetto può solo restringere |
| `learning.maxSuccessGapPct` | `2` | 0–100 |
| `learning.helpCost` | `1` | numero ≥ 0 |
| `learning.minSamples` | `5` | 3–1000 |
| `learning.lookbackDays` | `90` | 1–3650 |
| `loop.enabled` | `true` | booleano |
| `loop.maxCorrections` | `2` | 0–2 |
| `loop.maxAttempts` | 2 in Adaptive Solo OpenAI, altrimenti 4 salvo override | 1–10 |
| `loop.maxEvents` | `16` | 1–100 |
| `smartDelegation.enabled` | `false` | booleano; Daily propone `true` |
| `smartDelegation.activation` | `invoked` | `invoked`, `session`, `auto` |
| `smartDelegation.minNetContextTokens` | `1500` | intero 0–100000 |
| `smartDelegation.maxReportTokens` | `600` | intero 100–4000 |
| `smartDelegation.maxWorkersPerRequest` | `2` | intero 1–8 |
| `smartDelegation.maxDispatchWaves` | `1` | intero 1–3 |
| `smartDelegation.preferCurrentSupervisor` | `true` | booleano |
| `reviewLoop.enabled` | `false` | booleano |
| `reviewLoop.mode` | `adaptive` | `adaptive`, `fixed` |
| `reviewLoop.maxRounds` | `5` | 1–30 |
| `reviewLoop.maxFixPasses` | `4` | 0–29, effettivo ≤ `maxRounds - 1` |
| `reviewLoop.maxFixAttemptsPerFinding` | `4` | 1–20 |
| `reviewLoop.maxStalledRounds` | `2` | 1–10 |
| `reviewLoop.maxReviewRetries` | `1` | 0–3 |
| `reviewLoop.maxWorkerStarts` | `40` | 1–200 |
| `reviewLoop.blockingSeverities` | `["P0","P1","P2"]` | senza duplicati, sempre con `P0` |
| `reviewLoop.budget.maxTokens`, `maxMinutes` | 300000, 120 | intero positivo o `null` |
| `reviewLoop.budget.maxCost`, `currency`, `onUnknown` | `null`, `null`, `warn` | costo positivo con valuta ISO, `warn` o `pause` |
| `profiles.<nome>.parallel` | 2–6 | 1–12 |
| `profiles.Adaptive.flashReviewLimit` | `0` | intero 0–2; Daily e Flash First usano `2` |
| `profiles.Adaptive.flashWorkersOnly` | `false` | booleano; `true` nel solo Flash First API diretta |
| `profiles.<nome>.levels[N].cost` | 1–8 | numero ≥ 0 |

## Hook

`hook` è il comando richiamato da Codex per l'evento `UserPromptSubmit`. Legge l'evento da `stdin`, non stampa nulla di sensibile e risponde `{}` quando non deve intervenire. Quando Smart Delegation è attiva con consenso di sessione o `auto`, può aggiungere un promemoria breve e deduplicato per turno, senza creare worker né registrare il testo del prompt. Il protocollo è descritto in [Feedback e preferenze](feedback-preferenze.md).

## Assegnazioni, report e preferenze

- `assign global|project profiles.PROFILO.PERCORSO ID EFFORT` aggiorna una coppia in modo atomico. Percorsi ammessi: supervisor, roles.RUOLO oppure levels.N in Adaptive. Un provider imposta l’alternativa per i worker o il modello principale per il supervisore senza concedere autorizzazioni. Anche swap non aggiunge ID alla lista autorizzata.
- `report [global] [RUOLO] [CATEGORIA]` restituisce performance con confidence95, costCoverage e sufficient.
- `preferences global|project archive ID` e `preferences global|project restore ID` sospendono e ripristinano l’uso della voce.
- `doctor` include hook.started, hook.enabled, hook.threadKnown e hook.lastHookAt.
- Le chiavi learning.explorationPct, learning.explorationBudget e learning.takeoverCost sono descritte nella [configurazione](configurazione.md). Consulta gli [esempi eseguibili](../README.md).

## Livello iniziale in Adaptive

Il limite automatico è 5. score indica la difficoltà originale, initialLevel la base di partenza e feedback.level la scelta dopo la raccomandazione, quando attiva. Le opzioni --level=6 e --level=7 sono alternative e valgono soltanto per una singola richiesta esplicita in Adaptive. I profili fissi le rifiutano. Vedi [strategia e regole](../STRATEGIA.md).

## Autorizzazioni dei provider

| Comando | Effetto |
|---|---|
| `set project providerPolicy.mode MODALITÀ` | Imposta `openai-only`, `hybrid` o `external-only`. Usa `unset project providerPolicy.mode` per ereditare la scelta globale. |
| `supervisor approve ID --allow-context` | Consenso al contesto per il supervisore esterno del progetto e del profilo attivo. Verifica prima ID e soglia con `status`. |
| `supervisor revoke` | Ritira il consenso del progetto. Non chiude sessioni aperte. |
| `trust status` | Mostra le liste globale e locale, la fonte e la lista effettiva. |
| `trust global set openai,azienda` | Sostituisce i provider attendibili per i progetti senza override. |
| `trust project set openai` | Consente solo OpenAI per i dati sensibili in questo progetto. Con `none` blocca tutti. |
| `trust project reset` e `trust global reset` | Ripristinano rispettivamente l’eredità dal globale e la lista di fabbrica. |
| `sensitive on`, `sensitive off`, `sensitive status` | Attiva, disattiva o controlla la protezione persistente del progetto. |
| `plan … -s`, `start … -s` | Alias di `--sensitive` per una singola unità. Con supervisore non attendibile blocca il piano. |

Controlla `mode`, `sensitive`, `supervisorApprovalRequired` e `blockedReason` in `status`. Il launcher accetta gli stessi flag per la sessione. Vedi [esempi e limiti](../PROVIDER.md#lavoro-sensibile).

Usa providerPolicy.allowedModels, providerPolicy.openaiOnly e providerPolicy.maxExternalRisk. La lista locale autorizzata prevale sulla globale. status espone providerPolicy, globalOpenaiOnly e providerApprovalRequired. Aggiungi --sensitive a plan o start per portare il rischio a 2 e usare solo i [provider attendibili](../PROVIDER.md#provider-attendibili). Consulta [esempi e consenso](../PROVIDER.md).

## Policy, fiducia e revoche

La policy UX v1 unifica decisioni esatte, blocchi, revoche e fiducia legacy sotto `$CODEX_HOME/orchestrator/ux-policy/v1/`, fuori dal progetto. Lo stato comprende `global.json`, `projects/<projectKey>.json` e `revocations.jsonl` append-only. Un diniego prevale su fiducia legacy, consenso esatto, preset e override locali. Una revoca resta autorevole anche se una configurazione o un backup vengono ripristinati e non annulla dati già trasferiti. Vedi [UX-POLICY.md](../UX-POLICY.md).

| Comando | Effetto |
| --- | --- |
| `cxo policy status` | Sola lettura. Riepilogo della policy, fonte della fiducia, decisioni e revoche. |
| `cxo policy allow global\|project JSON` | Registra una decisione esatta. Per `allow` indica `kind`: `sensitive-data`, `supervisor-context` o `model-role`. |
| `cxo policy deny global\|project JSON` | Registra un diniego esatto per modello, provider e ruolo. |
| `cxo policy revoke global\|project JSON` | Aggiunge una revoca idempotente per provider, modello o ruolo. |
| `cxo supervisor approve ID --allow-context` | Consenso esplicito al supervisore esterno del progetto e del profilo attivo. Registra anche la decisione `supervisor-context` con `contextApproved: true`. |
| `cxo supervisor revoke` | Revoca il consenso del progetto e aggiunge una revoca valida anche dopo un ripristino. |
| `cxo trust status` / `cxo trust migrate` | Mostra la fiducia effettiva oppure esegue la migrazione idempotente da `sensitive-trust/`. |
| `cxo trust global\|project set LISTA` / `reset` | Imposta o ripristina la lista dei provider attendibili per i dati sensibili. |
| `cxo sensitive on\|off\|status` | Attiva, disattiva o controlla la protezione persistente del progetto. |

```powershell
cxo policy status
cxo policy allow project '{"kind":"sensitive-data","model":"deepseek/deepseek-v4.1-flash","role":"worker"}'
cxo policy deny project '{"model":"deepseek/deepseek-v4.1-flash","role":"reviewer"}'
cxo policy revoke global '{"provider":"deepseek"}'
cxo trust migrate
```

Una decisione `sensitive-data` vale per modello e ruolo esatti, non per tutti i modelli del provider. `legacyProviders` resta la compatibilità per provider. I campi sconosciuti o una versione futura vengono rifiutati con `POLICY_UNKNOWN_FIELD` e `POLICY_UNSUPPORTED_SCHEMA`. Le scritture concorrenti produce `POLICY_BUSY` o `POLICY_CONFLICT`. Tenere `CODEX_HOME` fuori dal progetto è obbligatorio per scrivere la policy.

## Assistenza H1/H2/H3+

Gli eventi del protocollo assistenza vivono in `$CODEX_HOME/orchestrator/ux-assistance/v1/events.jsonl`, fuori dal progetto. Contengono solo campi enumerati e identificativi pseudonimi, senza prompt, log, testo libero o credenziali. Gli ID `H1`, `H2`, `H3` e successivi sono progressivi per run, con una sola richiesta pendente e una sola risposta dello stesso ID. I motivi ammessi sono `permissions`, `environment`, `ambiguous_requirement`, `technical_error`, `insufficient_proof`, `other` e `unknown`. Un incidente `permissions` non consuma correzioni.

| Comando | Effetto |
| --- | --- |
| `cxo assistance status [RUN] [--recover]` | Stato e cronologia dell’assistenza. `--recover` marca come `unknown` i tentativi non conclusi dopo un’interruzione. |
| `cxo assistance delivery RUN HELP_ID --worker-active\|--worker-inactive [--followup] [--no-channel] [--recipient=REF] [--event-id=ID]` | Pianifica il canale senza inviare messaggi. |
| `cxo assistance delivery-attempt RUN HELP_ID --channel=send_message\|followup_task\|final_response --recipient=REF [--requester=REF] [--event-id=ID]` | Registra il tentativo reale. |
| `cxo assistance delivery-result RUN HELP_ID --attempt=N --state=accepted\|error\|confirmed\|unknown [--event-id=ID]` | Registra l’esito del trasporto. |
| `cxo assistance application RUN HELP_ID --state=verified\|not_verified\|unknown\|abandoned [--event-id=ID]` | Registra l’applicazione della risposta. `verified` richiede una consegna confermata. |
| `cxo assistance control RUN --control=start\|pause\|resume_time\|resume\|replace\|stop\|end [--event-id=ID]` | Registra una transizione del run. `resume_time` autorizza il solo campo `time`. |

`send_message` è previsto per un worker attivo, `followup_task` per uno inattivo se supportato, `final_response` quando non esistono messaggi intermedi. La CLI non avvia worker, non invia messaggi e non riapre run fermati. Dopo un’interruzione un tentativo non concluso resta `unknown`: `RECONCILE_DELIVERY` richiede di riconciliare lo stesso tentativo senza un nuovo invio. Vedi [protocollo H1/H2](protocollo-h1-h2.md) e [UX-POLICY.md](../UX-POLICY.md).

## Continuità e ripresa

La continuità conserva lo snapshot sanificato in `$CODEX_HOME/orchestrator/ux-continuity/v1/state.json`, fuori dal progetto. Il ciclo è `suspended → prepared → claimed → reconciled`, con `stopped` ed `expired` terminali. Il codice `cxo_resume_…` è monouso, legato allo snapshot con HMAC e restituito una sola volta al momento della preparazione. Vedi [UX-CONTINUITY.md](../UX-CONTINUITY.md).

| Comando | Effetto |
| --- | --- |
| `cxo continuity status` | Riepilogo di snapshot, codici, preferenze e segmenti. |
| `cxo continuity create --input=JSON` / `suspend --input=JSON` | Crea o sospende uno snapshot da una bozza validata. |
| `cxo continuity prepare SNAPSHOT_ID [--expires-at=ISO]` | Prepara lo snapshot e restituisce il codice di ripresa una sola volta. |
| `cxo continuity preview CODE --chat-ref=REF [--recipient=REF] [--chat-provider=P --chat-model=M --chat-effort=E] [--resource-revision=REV]` | Sola lettura. Verifica codice, scadenza, progetto, impronta, revisioni, identità e policy senza consumare il codice. |
| `cxo continuity claim CODE --chat-ref=REF [...] [--event-id=ID]` | Presa in carico atomica una sola volta per il destinatario indicato. |
| `cxo continuity reconcile SNAPSHOT_ID --input=JSON` | Rilegge worker, H pendenti, consegne incerte e policy senza inviare messaggi o riassegnare worker. |
| `cxo continuity preference set --mode=activity\|session\|permanent --route=JSON [...]` | Registra una preferenza temporanea o permanente, separata da configurazione e consenso. |
| `cxo continuity preference resolve [...]` / `revoke --preference-id=ID` | Risolve una preferenza o la revoca. La revoca e la scadenza impongono una nuova verifica dell’identità. |
| `cxo continuity segment open --route=JSON` / `close SEGMENT_ID` | Registra i segmenti di supervisione con token e costo per valuta. |
| `cxo continuity read SNAPSHOT_ID` | Documento sanificato dello snapshot, senza codice di ripresa. |
| `cxo continuity stop SNAPSHOT_ID [--reason=TEST]` / `expire` / `revoke-code CODE` | Chiusura, scadenza o revoca del codice. |
| `cxo continuity handoff --phase closure --model ID --effort EFFORT [--provider P]` | Prepara la chiusura opzionale `closure-only`: snapshot e segmento di supervisione separato, senza autorizzare modifiche al codice, nuove campagne o aumenti di budget. Un provider esterno senza consenso produce `closure_consent_required`. |

Il launcher `start.mjs` applica gli stessi controlli con `--resume CODE`, `--chat-provider`, `--chat-model`, `--chat-effort`, `--chat-ref`, `--principal`, `--require-identity`, `--use-preference`, `--activity` e `--resource-revision`. Con `--preview` non scrive il profilo, non consuma il codice e non richiama Codex. Senza identità completa risponde `IDENTITY_REQUIRED`. Senza `--chat-ref` e senza `CODEX_THREAD_ID` non è possibile dedurre un riferimento pseudonimo. Il modulo non cambia il selettore della chat e non promette un ritorno automatico.

## Dashboard e analytics locali

Per architettura, fonti opt-in, privacy, costi e limiti consulta [Dashboard e Analytics](dashboard-analytics.md).

| Comando | Effetto |
| --- | --- |
| `cxo dashboard [--no-open] [--port N]` | Sincronizza, avvia il server locale su `127.0.0.1` e apre il browser (riutilizza l'istanza attiva). |
| `cxo dashboard stop` | Arresta solo il server della dashboard locale. |
| `cxo analytics status` | Stato delle fonti abilitate, statistiche DB e ultimo import. |
| `cxo analytics sync` | Importazione incrementale delle fonti abilitate. |
| `cxo analytics summary [--project] [--days N]` | Riepilogo aggregato e copertura delle attribuzioni. |
| `cxo analytics models [--category CAT] [--days N]` | Performance modello × effort con intervalli di Wilson 95%. |
| `cxo analytics smart [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--demo] [--csv] [--out FILE] [--json]` | Proiezione Smart con decisioni uniche, copertura, esclusioni, costo esterno e riduzione stimata; `--demo` usa dati sintetici senza database reale. |
| `cxo analytics assistance status\|sync\|summary\|requests\|demo\|export\|delete\|exclude\|enable\|disable [--help]` | Vista canonica di assistenza e continuità: richieste H1/H2/H3+, risposte, consegne, applicazioni, esiti, latenze, costi attribuibili, copertura, supervisori e identità. `export` accetta `json`, `portable.json`, `requests.csv` e `summary.csv`. |
| `cxo analytics reviews [--project] [--days N] [--campaign ID] [--state STATO] [--severity P1] [--page N] [--page-size N]` | Report delle campagne di review con KPI, difetti, copertura e costi per valuta. |
| `cxo analytics export reviews.csv\|review-findings.csv\|reviews.json [--project] [--days N] [--out FILE]` | Export di review con schema condiviso. `reviews.csv` ha una riga per campagna e valuta, `review-findings.csv` una per difetto senza costi duplicati. |
| `cxo analytics export smart.csv\|smart.json [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--out FILE]` | Export Smart con colonne canoniche, una riga per decisione, valori assenti distinti da zero e protezione da formule. |
| `cxo analytics savings [--mode openai-only\|hybrid\|external-only\|all] [--baseline CHIAVE] [--days N\|today] [--compact]` | Confronto del risparmio nelle tre modalità (Solo OpenAI, Ibrida, Solo Esterni); senza `--mode` usa `all`. |
| `cxo analytics pricing show \| sync-openrouter [--dry-run] [--json]` | Consulta o sincronizza i listini equivalenti API in `pricing.json` dal catalogo pubblico OpenRouter. |
| `cxo live [--compact]` / `cxo analytics live [--compact] [--json]` | Vista live «Lavoro in corso»: piano, ticket, subagenti, worktree e richieste H aperte. |
| `cxo analytics recommendations [--project] [--mode project\|global\|adaptive] [--days N]` | Suggerimenti statistici locali (zero chiamate LLM), isolati per progetto/periodo e casi insufficienti. |
| `cxo analytics doctor` | Verifica `node:sqlite`, fonti disponibili e stato del server. |
| `cxo analytics export csv\|strategies.csv\|models.csv\|json [--out FILE]` | Esportazione anonimizzata (CSV protetto da formula injection): strategie economiche, metriche individuali o JSON. |
| `cxo analytics disable` / `enable` | Sospende o ripristina la raccolta locale senza riattivare fonti non autorizzate. |

Per `cxo analytics assistance` i filtri sono `--from` e `--to` (ISO UTC, fine esclusa), `--project`, `--model`, `--role`, `--setup`, `--h` (`H1`, `H2`, `H3`, `other`), `--reason`, `--supervisor` e `--now`. Il database dedicato è `$CODEX_HOME/orchestrator/analytics/ux-v1/ux-analytics.db`, separato da `analytics.db`. Le rotte locali sono `GET /api/ux/status`, `GET /api/ux/assistance`, `GET /api/ux/assistance/summary`, `GET /api/ux/assistance/requests`, `GET /api/ux/demo`, `GET /api/ux/export/json`, `GET /api/ux/export/portable.json`, `GET /api/ux/export/requests.csv`, `GET /api/ux/export/summary.csv`, `POST /api/ux/sync`, `POST /api/ux/delete`, `POST /api/ux/exclude` e `POST /api/ux/settings`. Richiedono il cookie di sessione locale `cxo_session` e, per le mutazioni, `X-CSRF-Token`. I dettagli sono in [Dashboard e analytics](dashboard-analytics.md#assistenza-e-continuità).

I comandi `event` supportano inoltre i flag facoltativi `--worker-thread=<id>` e `--turn=<id>` per collegare esplicitamente un tentativo al thread del worker e al turno.

Gli endpoint HTTP di review sono `GET /api/reviews` (filtri e paginazione `page`, `pageSize`), `GET /api/reviews/:id`, `GET /api/export/reviews.csv`, `GET /api/export/review-findings.csv`, `GET /api/export/reviews.json` e `GET /api/demo`. CLI, HTTP e dashboard restituiscono lo stesso schema `schemaVersion: 1` con `total`, `page`, `pageSize`, `kpis` e `campaigns`. Gli endpoint Smart sono `GET /api/analytics/smart`, `GET /api/export/smart.csv` e `GET /api/export/smart.json`, con gli stessi filtri `project`, `days`, `setup` e `category`; `/api/demo` include anche `smart`. Maggiori dettagli in [Dashboard e analytics](dashboard-analytics.md).

### Come viene stimata la convenienza

Con la 3.2.4 puoi chiedere «Analizza i file di questo modulo e dimmi se conviene delegare la verifica». La skill usa `smart plan --guided` per stimare il lavoro nuovo e controllare gli strumenti disponibili nel turno. La soglia resta **1.500 token netti**. Il piano sottrae coordinamento, rapporto e verifica dal limite inferiore della stima. Con 8.000 token nuovi e costi di 400, 600 e 500 token, il beneficio stimato è 6.500 token. È una stima del contesto risparmiato al supervisore, non un risparmio economico misurato.

- **Direct** può dipendere da un beneficio sotto soglia oppure dalla necessità di mantenere il contesto nella chat.
- **Delegate** e **Split** richiedono un modello idoneo e disponibile, identità osservata, capacità di delegare e budget. Raggiungere la soglia consente di valutare la delega, senza garantirne l’avvio.
- **Dati insufficienti** indica che mancano elementi per stimare il volume. L’agente deve cercare i dati verificabili prima di concludere.
- **Blocked** indica un impedimento operativo o di policy. Se mancano modelli disponibili, la CLI evita di chiedere un consenso esterno senza evidenze.

L’hook trasmette solo informazioni presenti nell’evento corrente. Se Codex omette provider, modello, effort o capacità, l’agente può integrare solo dati che l’host rende verificabili. Il modello raccomandato dal profilo non certifica l’identità della chat. Il consenso globale resta distinto dalla disponibilità degli strumenti.

### Pianificazione guidata da CLI

```powershell
cxo smart plan explore simple private low analysis --guided --paths='["codex/codex-orchestrator/README.md"]'
cxo smart plan explore moderate private low analysis --guided --files=12 --already=2000
cxo smart plan test simple private low coding --guided --repetitive=8
cxo smart plan explore simple private low analysis --guided --context=8000 --overhead=400 --report=600 --verify=500
```

Gli esempi calcolano una stima senza creare worker. I percorsi partono dalla radice Git del progetto anche se esegui il comando in una sottocartella. Sostituisci il percorso di esempio con un file presente nel tuo repository. La CLI in un terminale senza le osservazioni dell’host può rispondere `blocked` anche con una stima alta.

| Dato | Regola della 3.2.4 |
|---|---|
| `--paths` | Array JSON di 1–256 file di testo pertinenti, relativi al progetto. Usa solo dimensioni, elimina duplicati ed esclude collegamenti e percorsi esterni. Intervallo euristico da byte/5 a byte/3. Per letture parziali preferisci `--context`. |
| `--files` e `--repetitive` | Usa il maggiore dei due conteggi. Per unità stima almeno 200, 450, 800 o 1.200 token secondo la complessità da trivial a complex. Limite superiore doppio. |
| `--already` | Sottrae i token già presenti dalla stima lorda basata su dimensioni o conteggi. |
| `--context=N` o `--context=MIN..MAX` | Volume nuovo esplicito, senza ulteriore sottrazione. Non combinare con `--paths`. |
| Costi predefiniti | Coordinamento 400 token per modifiche, 250 negli altri casi. Rapporto pari a `maxReportTokens`. Verifica 450 per modifiche e revisioni, 200 altrimenti, più 100 per livello di complessità da 0 a 3. I valori espliciti hanno precedenza. |

Per ogni unità riusa gli stessi parametri in `plan`, `record` e `start`. Con `--guided` il piano espone `diagnostics.status`, `source`, `estimates`, `net`, `identity`, `capabilities`, `availableRoutes` e `missing`. L’elenco indica i prerequisiti da verificare prima di delegare. Possono essere assenti anche se il lavoro diretto è conveniente. Il codice `unknown_volume` conserva l’azione prudenziale `direct` con stato `insufficient_data`. Solo `--trace` richiede la registrazione del piano nelle analytics autorizzate.

L’adattatore legge dall’evento le capacità booleane `capabilities.canDelegate/canRead/canWrite/canIsolate/canReview`, `capabilities.parallel` e le rotte `available_routes` o `availableRoutes` quando presenti. Per integrare osservazioni usa `--chat-provider`, `--chat-model`, `--chat-effort`, `--available`, `--can-delegate`, `--parallel` e le capacità specifiche solo se verificate. Queste opzioni descrivono l’host, non concedono autorizzazioni. Non dedurre la disponibilità dal preset.

### Verificare l’host con Smart Doctor

Nella chat chiedi **«Verifica con Smart Doctor se puoi delegare in questa chat e spiegami cosa manca»**. Dalla 3.2.5 l’hook e la skill `orchestrate` chiedono all’agente di recuperare a ogni turno il modello e l’effort della chat corrente, consultare il catalogo dei worker e controllare gli strumenti autorizzati. La procedura non richiede di trascrivere manualmente questi dati.

Dal terminale puoi eseguire `cxo smart doctor`. La diagnosi è in sola lettura. Mostra il consenso, l’identità osservata, le capacità, i modelli candidati e la provenienza delle informazioni. Un terminale autonomo non ha accesso agli strumenti dell’agente. Se mostra `unknown_identity` o `cannot_delegate`, ripeti la verifica in chat prima di cambiare il consenso.

- **ready** indica che sono presenti i prerequisiti generali per valutare l’avvio di un worker.
- **automaticReady** richiede anche il consenso automatico attivo.
- **issues** e **advice** elencano gli impedimenti e le verifiche utili. Un piano specifico può restare diretto o bloccato per motivi di costo, rischio, ruolo o budget.

Le osservazioni passano alla CLI nel turno corrente. Non vengono memorizzate come credenziali o permessi per le chat successive. Se le informazioni sono incomplete l’agente conserva i vincoli dell’host.

#### Trasporto dei metadati per integratori

Il flusso usa `read_thread` con `includeTurns:false` e `includeOutputs:false`, poi `list_agent_models` o strumenti equivalenti. L’agente seleziona solo `thread.id`, `thread.model` e `thread.reasoningEffort`, controlla i permessi di esecuzione e limita il catalogo ai modelli pertinenti. Non passare alla CLI anteprime, titoli, trascrizioni o risposte complete degli strumenti.

In PowerShell usa il launcher aggiornato. L’installer riconosce il vecchio script generato se il percorso del resolver è invariato e il contenuto è quello originale. Con un launcher personalizzato puoi richiamare direttamente `node "<percorso-del-plugin>/cli.mjs"`.

Invia la proiezione JSON su stdin con `cxo smart doctor --runtime=- --trace=ID_TURNO`. Usa gli stessi dati e flag osservati dall’hook con `smart plan --guided`, `smart record` e `smart start`. Per richieste esplicite senza hook usa `--trace=manual` e recupera le osservazioni da capo. Il valore manual non distingue i turni. La CLI controlla coerenza di chat e trace, mentre l’autenticità delle osservazioni dipende dall’agente.

| Campo | Valore |
|---|---|
| `threadId` o `chatRef` | ID corrente solo su stdin oppure riferimento pseudonimo della stessa chat. |
| `trace` | Codice di 16 cifre esadecimali del promemoria oppure `manual`. |
| `model`, `reasoningEffort`, `provider` | Terna corrente. Per ID GPT nativi è implicito OpenAI. Per altri modelli passa il provider o un ID qualificato. |
| `capabilities` | Booleani osservati canDelegate, canRead, canWrite, canIsolate e canReview. Il valore parallel indica gli slot utilizzabili, da 0 a 12. |
| `catalog` | Mappa da ID modello a elenco degli effort effettivamente selezionabili. |

Con `--runtime` usa parametri posizionali e non combinare `--host`, `--input`, `--permissions` o `--capabilities`. I flag dell’hook vengono confrontati con le osservazioni. Un’identità discordante interrompe il comando. Un diniego resta valido, per il parallelismo prevale il limite inferiore e per i modelli si usa l’intersezione. In `provenance`, `runtime` indica le osservazioni trasmesse dall’agente, `arguments` i parametri diretti, `intersection` il confronto fra le due fonti, `missing` un dato assente e `default` un valore predefinito.

#### Diagnostica della delega nella 3.2.6

Per il protocollo corrente invia un oggetto `delegation` distinto da `capabilities`. Per esempio, se lo strumento è presente, l’avvio è vietato e gli slot non sono stati rilevati, la parte corrispondente della proiezione è

```json
{
  "delegation": { "toolAvailable": true, "authorized": false },
  "capabilities": { "parallel": null }
}
```

Entrambi i campi di `delegation` accettano true, false o null. Il nuovo protocollo richiede due valori positivi per consentire la delega. I client 3.2.5 che inviano soltanto `canDelegate` conservano il comportamento precedente. Un diniego esplicito conserva la precedenza anche se l’agente dichiara entrambe le condizioni soddisfatte. Il consenso automatico è verificato separatamente tramite `activation` e `automaticReady`.

| Esito di Smart Doctor | Interpretazione |
|---|---|
| `tool_unavailable` / `tool_unknown` | Strumento assente o disponibilità non accertata. |
| `delegation_denied` / `authorization_unknown` | Permesso negato o non verificato per il turno. |
| `parallel_unknown` / `no_parallel_slot` | Limite non osservato oppure zero slot disponibili. Entrambi impediscono l’avvio. |
| `supervisor_only_catalog` | Il catalogo osservato contiene soltanto il modello del supervisore e il profilo prevede altri worker. |
| `incomplete_catalog` | Almeno un modello previsto manca dal catalogo osservato. Controlla `catalog.missingModels`. |

Gli avvisi in `catalog.warnings` non escludono un worker altrimenti idoneo. Verifica gli effort in `availableRoutes`. Il piano guidato espone anche `diagnostics.delegation` e `diagnostics.catalog`.

La regressione riproduce una revisione di livello 4, con Astra Medium, uno slot, consenso globale attivo e 6.500 token netti su soglia 1.500. Le osservazioni dell’host sono sintetiche.

| Avvio autorizzato | Modelli disponibili | Risultato del piano |
|---|---|---|
| No | Astra | `blocked · policy_denied` |
| Sì | Astra | `blocked · no_safe_route` |
| No | Astra, Luna, Sol | `blocked · policy_denied` |
| Sì | Astra, Luna, Sol | `delegate · GPT-6.2 Sol xhigh` |
