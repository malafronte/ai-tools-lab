# INSTALL.md — Guida di installazione per Codex

> Questo file è progettato per essere letto direttamente dall'agente **Codex** quando l'utente chiede di installare `codex-orchestrator`.

---

## Prima configurazione in chat

Dopo l’installazione apri una nuova chat e chiedi «@Codex Orchestrator guidami nella configurazione». La [guida in chat](GUIDA-IN-CHAT.md) spiega quando cambiare il profilo, quando applicare un preset e come autorizzare Smart Delegation.

## Istruzioni per l'agente (Codex)

Quando l'utente ti chiede di installare questo plugin:

1. **Verifica i prerequisiti**:
   - Node.js 22.12 o successivo (`node --version`);
   - `codex` nel `PATH` (`codex --version`), con supporto a plugin e subagenti nativi;
   - la cartella `codex-orchestrator` deve restare sul disco: il marketplace locale registra il suo percorso assoluto.
2. **Esegui l'installer** dalla cartella che contiene questo file e `.agents/plugins/marketplace.json`:
   ```bash
   node install.mjs
   ```
*(Su Windows anche `.\install.ps1`. Opzioni: `--dry-run` (`-n`), `--with-tests`, `--skip-tests`, `--skip-init`, `--skip-shell`, `--remove-shell`, `--bin-dir DIR`, `--help`. L'installer interroga solo i marketplace locali — evitando blocchi sui marketplace remoti — con timeout esplicito e `stdin` chiuso, rimuove eventuali installazioni duplicate da altri marketplace, registra il marketplace `orchestrator-local`, installa il plugin, crea l'override globale se manca e verifica che sia attivo. Per impostazione predefinita esegue una verifica rapida; usa `--with-tests` per includere `orchestrator.test.mjs` (`--skip-tests` resta accettato per compatibilità). Non avvia chat, hook, automazioni o chiamate remote. Prima di modificare configurazione e cache coinvolte ne salva una copia sotto `CODEX_HOME` — con retry automatico su `EPERM`/`EBUSY` su Windows — e in caso di errore la ripristina. Se il ripristino fallisce conserva il backup e ne mostra il percorso.)*
3. **Verifica post-installazione**:
   - l'installer termina con codice `0` e stampa `Installato codex-orchestrator@orchestrator-local <versione>`, `Verifica: codex-orchestrator status` e «Avvia $orchestrator-setup per configurare il plugin o rivedere le tue scelte.»;
   - in un aggiornamento segnala che il setup esistente è stato conservato;
   - in `--dry-run` mostra solo righe `[ANTEPRIMA]` e `[SIMULAZIONE]`, dichiara che nessuna modifica è stata eseguita e non stampa il messaggio di installazione riuscita;
   - `codex plugin list --marketplace orchestrator-local --json` mostra `codex-orchestrator` con `installed` ed `enabled` a `true`;
   - verifica i comandi `codex-orchestrator` e `cxo` in `~/.local/bin`. Se necessario consulta [PATH, conflitti e rimozione](STRATEGIA.md). Dalla cartella del progetto controlla che `codex-orchestrator status` o `cxo status` risponda con JSON valido e che `cxo setup verify` mostri il setup attivo senza scrivere.
4. **Non modificare manualmente** `config.toml`, `AGENTS.md`, il modello predefinito dell'utente, le credenziali né gli hook: l'installer usa la CLI Codex per marketplace e plugin e crea solo `$CODEX_HOME/orchestrator/config.json` se manca.
5. **Comunica all'utente nella risposta finale**:
   - il percorso del marketplace registrato e la versione installata;
   - l'invito ad avviare `$orchestrator-setup` per configurare o rivedere le scelte, con verifica e diff prima di qualsiasi scrittura. Il percorso breve usa al massimo cinque schermate decisionali e ogni applicazione richiede la conferma esplicita dell'impronta. Le guide di dettaglio sono [UX-SETUP.md](UX-SETUP.md) e [docs/installazione.md](docs/installazione.md);
   - dopo ogni installazione o aggiornamento, ricorda esplicitamente come verificare e autorizzare l'hook: **Settings → Hooks** (oppure **Review hooks** nella barra del messaggio) nell'app, `/hooks` nella CLI, selezionando `codex-orchestrator → UserPromptSubmit` e scegliendo **Trust**; senza autorizzazione manca il promemoria automatico. Per disattivare anche la raccolta implicita imposta feedback.implicit a false;
   - di aprire una **nuova chat** e richiamare `$orchestrate …` (le skill dei plugin si caricano all'avvio della chat);
   - per la CLI, `node start.mjs "Testo del task"` oppure `.\start.ps1 -Task 'Testo del task'`, con `--preview` / `-Preview` per ispezionare parametri e profilo scritto in `$CODEX_HOME/codex-orchestrator.config.toml`. Per riprendere in una nuova chat servono `--resume CODE` e l'identità osservata `--chat-provider`, `--chat-model`, `--chat-effort` e `--chat-ref`;
   - il link a [README.md](README.md) e a [docs/installazione.md](docs/installazione.md).

Se esiste già `codex-orchestrator@<altro marketplace>` o è registrato il vecchio marketplace pubblico `codex-orchestrator-marketplace`, l'installer rimuove la copia duplicata e migra la registrazione verso `orchestrator-local`. Gli override in `$CODEX_HOME/orchestrator/` non vengono toccati.

---

## Installazione manuale alternativa (senza `install.mjs`)

Questa procedura non crea `cxo`. Usa la [risoluzione manuale della CLI](STRATEGIA.md#risolvere-la-cli-senza-un-percorso-personale).

Se sulla macchina è già stata installata una versione precedente dal vecchio marketplace pubblico, rimuovi prima le voci legacy per evitare duplicati:

```bash
codex plugin remove codex-orchestrator@codex-orchestrator-marketplace
codex plugin marketplace remove codex-orchestrator-marketplace
```

Se presente, rimuovi anche l'eventuale copia da `orchestrator-local` prima di ripuntare il marketplace alla nuova cartella.

```bash
# 1. Dalla cartella codex-orchestrator (contiene .agents/plugins/marketplace.json)
node --test orchestrator.test.mjs

# 2. Registra il marketplace locale e installa il plugin
codex plugin marketplace add . --json
codex plugin add codex-orchestrator@orchestrator-local --json

# 3. Crea l'override globale (solo se manca)
node plugins/codex-orchestrator/cli.mjs init global

# 4. Verifica
codex plugin list --marketplace orchestrator-local --json
node plugins/codex-orchestrator/cli.mjs status
node plugins/codex-orchestrator/cli.mjs setup verify
```

## Aggiornamento e rimozione

```bash
# Aggiornamento: aggiorna i sorgenti, poi
node install.mjs

# Controllo del setup conservato e delle modifiche
cxo setup verify
cxo setup current

# Rimozione
codex plugin remove codex-orchestrator@orchestrator-local
codex plugin marketplace remove orchestrator-local
```

Gli override in `$CODEX_HOME/orchestrator/`, lo storico, le preferenze e le cartelle `.orchestrator/` dei progetti restano disponibili per una reinstallazione.

## Ripristino e rollback

- **Errore durante installazione o aggiornamento.** L'installer ripristina configurazione e cache precedenti (con retry su `EPERM`/`EBUSY` su Windows) e rimuove il backup temporaneo quando il ripristino riesce. Se il ripristino fallisce, conserva la cartella `.orchestrator-backup-*` sotto `CODEX_HOME` e ne stampa il percorso. Il lock `.orchestrator-install.lock` registra `pid` e orario: un lock stantio lasciato da un processo terminato viene recuperato automaticamente al successivo avvio.
- **Ripristino di una configurazione Orchestrator.** Il servizio `cxo setup` conserva backup privati, journal e lock in `$CODEX_HOME/orchestrator/ux-setup/v1/`. Usa `cxo setup backups --scope project` per elencarli, `cxo setup restore --scope project --target latest` per l'anteprima e ripeti con `--confirm --fingerprint HASH` per applicare. Un ripristino non cancella fiducia, revoche, decisioni policy, approvazioni o consensi del supervisore.
- **Interruzione durante una scrittura di setup.** Esegui `cxo setup recover --scope global|project` nello stesso ambito. Non copiare manualmente backup o journal. Un journal incoerente restituisce `SETUP_JOURNAL_INVALID`.
- **Ritorno a una versione precedente del plugin.** Reinstalla i sorgenti della versione desiderata con `node install.mjs`. Configurazione, storico e preferenze restano nei percorsi indicati sotto. Per riallineare il setup a un backup o al valore ereditato usa `cxo setup restore`. Le revoche restano efficaci anche se ripristini una configurazione precedente.

---

## Quick English Note for Agents

If the user asks you to install this plugin in Codex:
1. Run `node install.mjs` from the folder that contains `.agents/plugins/marketplace.json` (options: `--dry-run`, `--with-tests`, `--skip-tests`, `--skip-init`, `--skip-shell`, `--remove-shell`, `--bin-dir DIR`). The installer only queries local marketplaces (with an explicit timeout and closed stdin), auto-recovers stale `.orchestrator-install.lock` files, retries transient Windows `EPERM`/`EBUSY` file locks, and runs fast by default (pass `--with-tests` to include `orchestrator.test.mjs`). On success it prints `Installato codex-orchestrator@orchestrator-local <version>`, `Verifica: codex-orchestrator status` and invites the user to run `$orchestrator-setup`. A `--dry-run` is only a preview.
2. Confirm `codex plugin list --marketplace orchestrator-local --json` shows the plugin as installed and enabled.
3. Run `cxo setup verify` and report `hookTrust`. If unavailable, explain how to check manually. After every install or update, remind the user to review and, if prompted, trust the `UserPromptSubmit` hook under **Settings → Hooks** (or `/hooks`), to start a new chat, and to invoke `$orchestrate`. Point them to `$orchestrator-setup` for guided configuration, or to `cxo setup verify` and `cxo setup prepare ...` for a preview with explicit fingerprint confirmation.
4. For the CLI, `node start.mjs "<task>"` (add `--preview` to inspect). To resume in a new chat add `--resume CODE` and the observed `--chat-provider`, `--chat-model`, `--chat-effort` and `--chat-ref`.
