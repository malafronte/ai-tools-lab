# Installazione, aggiornamento, rimozione

> **Dopo la prima installazione e ogni aggiornamento**, controlla **Settings → Hooks → codex-orchestrator → UserPromptSubmit** in Codex oppure digita `/hooks` nella CLI. Se Codex richiede una revisione, verifica `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust** solo se riconosci il comando. Un aggiornamento dello script può richiedere una nuova approvazione. Senza trust manca il promemoria automatico anche con consenso Smart permanente. La CLI resta utilizzabile. [Guida ufficiale agli hook](https://developers.openai.com/codex/hooks).

Controlla `hookTrust` con `cxo setup verify` o `cxo smart doctor`. Nella dashboard apri **Impostazioni → Verifica di nuovo**. Se appare `unknown`, verifica direttamente in Codex prima di considerare attiva l’automazione.

**Solo OpenAI funziona senza Codex Router. Per i provider non OpenAI descritti in questa guida occorre Codex Router.** [Verifica i permessi necessari](../QUICKSTART.md#permessi-e-blocchi). Con i soli modelli OpenAI puoi già pianificare, delegare e verificare i ticket. Il [progetto di esempio con e senza Codex Router](../examples/progetto-router.md) confronta sei Task Unit e offre setup per OpenAI, OpenCode Go e modelli Free.

## 1. Prerequisiti

| Requisito | Perché | Come verificarlo |
| --- | --- | --- |
| Node.js 22.12 o successivo | La CLI e l'installer usano gli attributi di import JSON senza dipendenze | `node --version` |
| Codex CLI con supporto a plugin e subagent | Il plugin è installato come plugin Codex e delega ai subagenti nativi | `codex --version` |
| `codex` nel `PATH` | L'installer e il launcher lo richiamano | `codex plugin --help` |
| Un account con i modelli interessati | I valori predefiniti usano GPT-6 Luna, GPT-6.2 Sol e GPT-6.3 Astra | `list_agent_models` in una chat Codex |
| Git (facoltativo) | La radice del progetto è la cartella con `.git`; fuori da Git si usa la cartella configurata più vicina | `git rev-parse --show-toplevel` |

Per il promemoria automatico del feedback implicito serve anche che gli hook siano abilitati e autorizzati (sezione 6). Per i provider esterni servono credenziali e routing già configurati in Codex.

## 2. Ottenere il pacchetto

Clona il repository oppure scarica la cartella `codex/codex-orchestrator` sul disco. **Conserva la cartella**: il marketplace locale registrato in Codex punta a quel percorso e la copia installata viene presa da lì quando installi o aggiorni.

```powershell
git clone https://github.com/malafronte/ai-tools-lab.git
cd ai-tools-lab\codex\codex-orchestrator
```

Contenuto della cartella:

| Percorso | Ruolo |
| --- | --- |
| `.agents/plugins/marketplace.json` | Catalogo del marketplace locale `orchestrator-local`. |
| `plugins/codex-orchestrator/` | Il plugin: `plugin.json`, `hooks/hooks.json`, sette skill, `cli.mjs`, `engine.mjs`, `learning.mjs`, `preferences.mjs`, `review/`, `smart/`, `ux/`, `analytics/`, `defaults.json`. |
| `install.mjs`, `install.ps1` | Installer cross-platform e wrapper Windows. |
| `start.mjs`, `start.ps1` | Launcher CLI. |
| `test-runner.mjs` | Runner locale delle suite `unit`, `integration`, `browser` e `full` in ambienti isolati. |
| `orchestrator.test.mjs` | Suite di test (`node --test`). |
| `INSTALL.md` | Runbook per l'installazione assistita da Codex. |
| `docs/` | Questa documentazione. |

## 3. Installazione assistita da Codex

Apri la cartella in Codex (app o CLI) e chiedi:

> Leggi `INSTALL.md` in questa cartella e installa `codex-orchestrator` nel mio Codex, poi verifica che tutto funzioni.

Il runbook indica all'agente di eseguire l'installer, controllare il codice di uscita, verificare il plugin con `codex plugin list`, comunicare il messaggio finale e l'invito ad avviare `$orchestrator-setup` e ricordarti l'autorizzazione dell'hook. L'installer non avvia chat, hook, automazioni o chiamate remote.

Dopo l’installazione apri una nuova chat nel progetto e prova con «@Codex Orchestrator guidami nel setup. Aiutami a capire se cambiare profilo o applicare un preset». La [guida in chat](../GUIDA-IN-CHAT.md) mostra le risposte possibili e come autorizzare Smart separatamente.

## 4. Installazione da terminale

Dalla cartella `codex-orchestrator`:

```powershell
node .\install.mjs            # Windows, macOS, Linux
.\install.ps1                 # solo wrapper di comodo su Windows
```

| Opzione | Effetto |
| --- | --- |
| `--dry-run` (`-n`) | Legge versione e inventario e simula test, rimozioni, registrazione e verifica. Mostra solo righe `[ANTEPRIMA]` e `[SIMULAZIONE]` e non dichiara l'installazione riuscita. |
| `--with-tests` | Esegue anche la suite completa `orchestrator.test.mjs` prima della transazione (per default l'installer fa una verifica rapida). |
| `--skip-tests` | Flag retrocompatibile: mantiene la suite di test disattivata. |
| `--skip-init` | Non crea il file di override globale. |
| `--skip-shell` / `--remove-shell` | Non crea i comandi della shell oppure li rimuove. |
| `--bin-dir DIR` | Cambia la cartella dei comandi `codex-orchestrator` e `cxo`. |
| `--help` (`-h`) | Sintesi delle opzioni. |

Cosa fa l'installer, in ordine:

1. controlla la versione di Node.js e rileva la versione e controlla i manifest e l’inventario;
2. esegue la suite di test `orchestrator.test.mjs` solo se viene specificato `--with-tests` e non `--skip-tests`, interrompendo l'installazione se i test falliscono (per impostazione predefinita la suite viene saltata);
3. rimuove eventuali copie di `codex-orchestrator` installate da altri marketplace e ripulisce esplicitamente le voci legacy del vecchio marketplace pubblico `codex-orchestrator-marketplace`; eventuali altri marketplace vengono deregistrati solo se il loro manifest offre esclusivamente questo plugin;
4. registra il marketplace con `codex plugin marketplace add <cartella> --json` (e lo ripunta a questa cartella se `orchestrator-local` era già registrato altrove);
5. installa il plugin con `codex plugin add codex-orchestrator@orchestrator-local --json`;
6. crea `$CODEX_HOME/orchestrator/config.json` solo se manca (`init global`);
7. verifica che il plugin risulti installato e attivo;
8. stampa `Installato codex-orchestrator@orchestrator-local <versione>`, `Verifica: codex-orchestrator status` e «Avvia $orchestrator-setup per configurare il plugin o rivedere le tue scelte.». In un aggiornamento segnala che il setup esistente è stato conservato.

Su Windows la ricerca nel PATH considera `codex.exe` e il programma Node di `@openai/codex` senza passare per `cmd.exe`, con `stdin` chiuso e timeout esplicito (`30s` di default) per evitare attese infinite. L'inventario interroga soltanto i marketplace locali (`codex plugin list --marketplace <nome> --json`), così eventuali marketplace remoti lenti o offline non bloccano l'installazione. Prima di apportare modifiche il programma salva configurazione e cache interessate sotto `$CODEX_HOME`, con retry breve su `EPERM`/`EBUSY` su Windows. Se una fase fallisce ripristina i file precedenti; se il ripristino fallisce conserva la cartella `.orchestrator-backup-*` e indica il percorso. Il lock `.orchestrator-install.lock` registra `pid` e orario: un lock stantio di un processo non più attivo viene rimosso automaticamente al successivo avvio. Evita modifiche concorrenti durante la migrazione. Vedi la [guida operativa](../README.md) per i dettagli e il recupero manuale.

## 5. Installazione manuale

Se provieni dal vecchio marketplace pubblico, rimuovi prima le voci legacy `codex-orchestrator-marketplace` e l'eventuale plugin associato. Se `orchestrator-local` è già registrato su un'altra cartella, rimuovi la copia installata e il marketplace prima di registrare il nuovo percorso.

```powershell
node --test .\orchestrator.test.mjs
codex plugin marketplace add . --json
codex plugin add codex-orchestrator@orchestrator-local --json
node .\plugins\codex-orchestrator\cli.mjs init global
codex plugin list --marketplace orchestrator-local --json
```

`codex plugin marketplace add` accetta anche sorgenti Git (`owner/repo`, URL HTTPS o SSH, con `--sparse`). Il percorso verificato è quello locale: per una sorgente Git il catalogo deve stare in `.agents/plugins/marketplace.json` alla radice della sorgente.

## 6. Autorizzare l'hook per Smart Delegation e feedback implicito

Codex richiede una fiducia esplicita per gli hook dei plugin. Il promemoria per Smart Delegation usa lo stesso hook del feedback. Autorizzare l’hook e concedere il consenso Smart sono due operazioni distinte. La skill può ancora registrare giudizi se feedback.implicit è attivo.

1. Apri **Settings → Hooks** nell'app desktop, oppure **Review hooks** nella barra del messaggio; nella CLI digita `/hooks`.
2. Seleziona `codex-orchestrator → UserPromptSubmit`.
3. Verifica che il comando sia `node "${PLUGIN_ROOT}/cli.mjs" hook` (timeout 5 secondi).
4. Scegli **Trust**. Se la voce non compare, apri una nuova chat e riprova.

Dopo un aggiornamento che modifica lo script dell'hook la fiducia può essere richiesta di nuovo. Il comando `cxo status` da solo non prova che Codex abbia eseguito l’hook.

## 7. Verifica

L’installer crea `codex-orchestrator` e `cxo` in `~/.local/bin`. [Gestisci il PATH, cambia cartella con --bin-dir o escludi i comandi con --skip-shell](../STRATEGIA.md). Apri il terminale nella radice del progetto e controlla `paths.project` con `cxo status`. Per vedere gli esempi disponibili esegui `cxo setup list`. Per uno stato completo in sola lettura del setup attivo, dei limiti, delle revoche e delle simulazioni usa `cxo setup verify`.

Dopo la verifica scegli come lavorare. In chat la skill `$orchestrator-setup` propone un percorso guidato a tre scelte — **ambito**, **modalità** e **preset** — mentre da terminale usi `cxo setup presets` e `cxo setup apply project <preset>`. I quattro preset principali sono `openai-only`, `daily`, `flash-first` ed `external-only`. Le etichette umane con cui descrivi un’attività sono `public`/`private`/`sensitive`, `trivial`…`complex` e `low`…`high`. Per autorizzare un provider esterno usa i comandi rapidi `cxo trust status`, `cxo trust allow <provider-o-id> --up-to private` e `cxo trust deny <provider-o-id>`. Trovi le ricette complete per OpenAI, DeepSeek API, OpenCode Go e OpenRouter in [scenari di configurazione](scenari-di-configurazione.md).

Per macOS e Linux vedi [CLI portabile e avvio](../STRATEGIA.md).

```powershell
codex plugin list --marketplace orchestrator-local --json   # installed, enabled, version
cxo status
cxo doctor
cxo setup verify
```

Apri una **nuova chat** nel progetto e segui il [Quick start](../QUICKSTART.md) per controllare i modelli, delegare la prima analisi e verificare il feedback implicito.
Per la configurazione guidata invoca `$orchestrator-setup` nella chat oppure usa `cxo setup prepare` e `cxo setup apply --fingerprint HASH --confirm`. Le guide di dettaglio sono [UX-SETUP.md](../UX-SETUP.md) e [configurazione](configurazione.md#10-servizio-di-setup-guidato-e-ripristino).

Dalla CLI, per applicare automaticamente il supervisore del profilo e il limite di worker:

```powershell
node .\start.mjs "Analizza e risolvi i test falliti" --preview   # mostra profilo e comandi
node .\start.mjs "Analizza e risolvi i test falliti"
.\start.ps1 -Task 'Analizza e risolvi i test falliti'
```

Il launcher scrive `$CODEX_HOME/codex-orchestrator.config.toml` (effort del supervisore, `[agents]`, e `model_provider = "openai"` con soli modelli OpenAI) e avvia `codex -m <modello> -p codex-orchestrator`, il meccanismo dei profili documentato da Codex. Il profilo prevale sulla configurazione utente e lascia prevalere un eventuale `.codex/config.toml` del progetto.

## 8. Aggiornare

Aggiorna i sorgenti (per esempio `git pull`), poi rilancia `node install.mjs`: la registrazione del marketplace e l'installazione si ripetono senza errori e la copia in cache viene aggiornata. L'installer segnala che il setup esistente è stato conservato. Dopo l'aggiornamento esegui `cxo setup verify` e `cxo setup current` per controllare il setup e `cxo smart status` per l'eventuale attivazione Smart. Apri una nuova chat per caricare la versione nuova e controlla lo stato dell'hook. Gli override globali e di progetto, lo storico, le preferenze, fiducia, revoche e consensi non vengono toccati. Se l'aggiornamento interrompe una scrittura del servizio di setup, usa `cxo setup recover --scope global|project`.

### Ripristino e rollback

- **Configurazione del servizio setup.** Backup, journal e lock stanno in `$CODEX_HOME/orchestrator/ux-setup/v1/`. `cxo setup backups --scope project` elenca i backup con i relativi metadati e l'hash verificato del contenuto. `cxo setup restore --scope project --target latest` produce un'anteprima con diff, simulazioni e impronta. Ripeti con `--confirm --fingerprint HASH` per applicare. `--target inherited` riporta il progetto all'eredità globale e richiede la scelta di un backup o di chiavi singole se il setup è personalizzato.
- **Cosa sopravvive al ripristino.** Policy, fiducia, decisioni, revoche, approvazioni dei provider e consenso al supervisore restano nelle rispettive fonti. Un backup della configurazione non li contiene. Una revoca successiva al backup continua a impedire gli accessi.
- **Installazione del plugin.** Un errore durante installazione o aggiornamento ripristina configurazione e cache precedenti. Se il ripristino non riesce, l'installer conserva il backup e ne indica il percorso. Per ritornare a una versione precedente reinstalla i sorgenti scelti con `node install.mjs`.
- **Dati analytics.** `analytics.db` e `ux-analytics.db` restano separati e non vengono retrocessi da `setup restore` o da una disinstallazione. Prima di una migrazione reale prepara un backup consistente.

## 9. Rimuovere

```powershell
codex plugin remove codex-orchestrator@orchestrator-local
codex plugin marketplace remove orchestrator-local
```

Il primo comando disinstalla il plugin e la sua cache, il secondo deregistra il marketplace. Restano sul disco, e si possono cancellare a mano se non servono più:

| Percorso | Contenuto |
| --- | --- |
| `$CODEX_HOME/orchestrator/` | `config.json` (e `.bak`), `history/`, `preferences.json` |
| `$CODEX_HOME/codex-orchestrator.config.toml` | Profilo scritto dal launcher |
| `<progetto>/.orchestrator/` | Override, registri dei cicli, preferenze di progetto |

Restano inoltre sotto `$CODEX_HOME/orchestrator/` gli archivi della versione 3.0.x. Non servono al funzionamento del plugin e si possono eliminare se non interessano più:

| Percorso | Contenuto |
| --- | --- |
| `ux-setup/v1/` | Backup, journal e lock del servizio di setup. |
| `ux-policy/v1/` | Policy globale e di progetto, decisioni e revoche. |
| `ux-identity/v1/` | Ultima osservazione e chiave di avviso per chat. |
| `ux-continuity/v1/state.json` | Snapshot, codici di ripresa, preferenze e segmenti. |
| `ux-assistance/v1/events.jsonl` | Eventi tipizzati del protocollo assistenza. |
| `analytics/ux-v1/ux-analytics.db` | Proiezione analytics di assistenza, continuità e policy. |

## 10. Dove stanno i file

| Cosa | Percorso |
| --- | --- |
| Plugin installato (copia in cache) | `$CODEX_HOME/plugins/cache/orchestrator-local/codex-orchestrator/<versione>/` |
| Sorgente del marketplace | La cartella del pacchetto (il percorso comparso in `codex plugin marketplace list`) |
| Override globale | `$CODEX_HOME/orchestrator/config.json` |
| Storico globale | `$CODEX_HOME/orchestrator/history/` |
| Preferenze globali | `$CODEX_HOME/orchestrator/preferences.json` |
| Override, registri e preferenze di progetto | `<radice Git>/.orchestrator/` |
| Stato del servizio setup, policy, identità, continuità, assistenza | `$CODEX_HOME/orchestrator/ux-*/v1/` e `state.json` |

`CODEX_HOME` predefinito è `~/.codex`.

## 11. App desktop e CLI

Nell'app e nelle chat aperte normalmente il supervisore è il modello della chat: apri una chat con il modello che vuoi come supervisore e richiama `$orchestrate`. Il launcher CLI serve quando si vuole impostare automaticamente supervisore e limiti del profilo. In entrambi i casi i limiti dell'host prevalgono su `parallel`, i subagenti ereditano la sandbox e la policy di approvazione della chat, e ogni worker consuma token propri.

L'identità effettiva resta un dato dell'host. Il plugin la confronta quando l'host la espone oppure riceve `--chat-provider`, `--chat-model`, `--chat-effort` e `--chat-ref` espliciti. Il launcher non cambia il selettore della chat aperta e non può osservare da sé il modello di una nuova chat. Senza prova completa risponde `IDENTITY_REQUIRED` e non deduce l'identità dal catalogo. Vedi [identità](../UX-IDENTITY.md) e [continuità](../UX-CONTINUITY.md). La CLI dell'assistenza registra il canale pianificato e le evidenze, senza inviare messaggi o riavviare worker.
