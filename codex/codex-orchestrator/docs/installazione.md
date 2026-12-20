# Installazione, aggiornamento, rimozione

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
| `plugins/codex-orchestrator/` | Il plugin: `plugin.json`, `hooks/hooks.json`, quattro skill, `cli.mjs`, `engine.mjs`, `learning.mjs`, `preferences.mjs`, `defaults.json`. |
| `install.mjs`, `install.ps1` | Installer cross-platform e wrapper Windows. |
| `start.mjs`, `start.ps1` | Launcher CLI. |
| `orchestrator.test.mjs` | Suite di test (`node --test`). |
| `INSTALL.md` | Runbook per l'installazione assistita da Codex. |
| `docs/` | Questa documentazione. |

## 3. Installazione assistita da Codex

Apri la cartella in Codex (app o CLI) e chiedi:

> Leggi `INSTALL.md` in questa cartella e installa `codex-orchestrator` nel mio Codex, poi verifica che tutto funzioni.

Il runbook indica all'agente di eseguire l'installer, controllare il codice di uscita, verificare il plugin con `codex plugin list` e ricordarti l'autorizzazione dell'hook.

## 4. Installazione da terminale

Dalla cartella `codex-orchestrator`:

```powershell
node .\install.mjs            # Windows, macOS, Linux
.\install.ps1                 # solo wrapper di comodo su Windows
```

| Opzione | Effetto |
| --- | --- |
| `--dry-run` (`-n`) | Legge versione e inventario e simula test, rimozioni, registrazione e verifica. |
| `--skip-tests` | Salta la suite di test. |
| `--skip-init` | Non crea il file di override globale. |
| `--help` (`-h`) | Sintesi delle opzioni. |

Cosa fa l'installer, in ordine:

1. controlla la versione di Node.js e rileva la versione e controlla i manifest e l’inventario;
2. esegue la suite di test e si ferma se fallisce;
3. rimuove eventuali copie di `codex-orchestrator` installate da altri marketplace e ripulisce esplicitamente le voci legacy del vecchio marketplace pubblico `codex-orchestrator-marketplace`; eventuali altri marketplace vengono deregistrati solo se il loro manifest offre esclusivamente questo plugin;
4. registra il marketplace con `codex plugin marketplace add <cartella> --json` (e lo ripunta a questa cartella se `orchestrator-local` era già registrato altrove);
5. installa il plugin con `codex plugin add codex-orchestrator@orchestrator-local --json`;
6. crea `$CODEX_HOME/orchestrator/config.json` solo se manca (`init global`);
7. verifica che il plugin risulti installato e attivo.

Su Windows la ricerca nel PATH considera codex.exe e il programma Node di @openai/codex senza passare per cmd.exe. Prima di apportare modifiche il programma salva configurazione e cache interessate. Se una fase fallisce ripristina i file precedenti. Evita modifiche concorrenti durante la migrazione. Vedi la [guida operativa](../README.md) per i dettagli e il recupero manuale.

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

## 6. Autorizzare l'hook (feedback implicito)

Codex richiede una fiducia esplicita per gli hook dei plugin. Senza autorizzazione manca il promemoria automatico. La skill può ancora registrare giudizi se feedback.implicit è attivo.

1. Apri **Settings → Hooks** nell'app desktop, oppure **Review hooks** nella barra del messaggio; nella CLI digita `/hooks`.
2. Seleziona `codex-orchestrator → UserPromptSubmit`.
3. Verifica che il comando sia `node "${PLUGIN_ROOT}/cli.mjs" hook` (timeout 5 secondi).
4. Scegli **Trust**. Se la voce non compare, apri una nuova chat e riprova.

Dopo un aggiornamento che modifica lo script dell'hook la fiducia può essere richiesta di nuovo. In automazione già verificata esiste `--dangerously-bypass-hook-trust`, da usare solo in ambienti controllati.

## 7. Verifica

L’installer crea `codex-orchestrator` e `cxo` in `~/.local/bin`. [Gestisci il PATH, cambia cartella con --bin-dir o escludi i comandi con --skip-shell](../STRATEGIA.md). Apri il terminale nella radice del progetto e controlla `paths.project` con `cxo status`. Per vedere gli esempi disponibili esegui `cxo setup list`.

Per macOS e Linux vedi [CLI portabile e avvio](../STRATEGIA.md).

```powershell
codex plugin list --marketplace orchestrator-local --json   # installed, enabled, version
cxo status
cxo doctor
```

Apri una **nuova chat** nel progetto e segui il [Quick start](../QUICKSTART.md) per controllare i modelli, delegare la prima analisi e verificare il feedback implicito.

Dalla CLI, per applicare automaticamente il supervisore del profilo e il limite di worker:

```powershell
node .\start.mjs "Analizza e risolvi i test falliti" --preview   # mostra profilo e comandi
node .\start.mjs "Analizza e risolvi i test falliti"
.\start.ps1 -Task 'Analizza e risolvi i test falliti'
```

Il launcher scrive `$CODEX_HOME/codex-orchestrator.config.toml` (effort del supervisore, `[agents]`, e `model_provider = "openai"` con soli modelli OpenAI) e avvia `codex -m <modello> -p codex-orchestrator`, il meccanismo dei profili documentato da Codex. Il profilo prevale sulla configurazione utente e lascia prevalere un eventuale `.codex/config.toml` del progetto.

## 8. Aggiornare

Aggiorna i sorgenti (per esempio `git pull`), poi rilancia `node install.mjs`: la registrazione del marketplace e l'installazione si ripetono senza errori e la copia in cache viene aggiornata. Apri una nuova chat per caricare la versione nuova e controlla lo stato dell'hook. Gli override globali e di progetto, lo storico e le preferenze non vengono toccati.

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

## 10. Dove stanno i file

| Cosa | Percorso |
| --- | --- |
| Plugin installato (copia in cache) | `$CODEX_HOME/plugins/cache/orchestrator-local/codex-orchestrator/<versione>/` |
| Sorgente del marketplace | La cartella del pacchetto (il percorso comparso in `codex plugin marketplace list`) |
| Override globale | `$CODEX_HOME/orchestrator/config.json` |
| Storico globale | `$CODEX_HOME/orchestrator/history/` |
| Preferenze globali | `$CODEX_HOME/orchestrator/preferences.json` |
| Override, registri e preferenze di progetto | `<radice Git>/.orchestrator/` |

`CODEX_HOME` predefinito è `~/.codex`.

## 11. App desktop e CLI

Nell'app e nelle chat aperte normalmente il supervisore è il modello della chat: apri una chat con il modello che vuoi come supervisore e richiama `$orchestrate`. Il launcher CLI serve quando si vuole impostare automaticamente supervisore e limiti del profilo. In entrambi i casi i limiti dell'host prevalgono su `parallel`, i subagenti ereditano la sandbox e la policy di approvazione della chat, e ogni worker consuma token propri.
