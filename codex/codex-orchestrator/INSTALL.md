# INSTALL.md — Guida di installazione per Codex

> Questo file è progettato per essere letto direttamente dall'agente **Codex** quando l'utente chiede di installare `codex-orchestrator`.

---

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
*(Su Windows anche `.\install.ps1`. Opzioni: `--dry-run`, `--skip-tests`, `--skip-init`. L'installer esegue i test, rimuove eventuali installazioni duplicate da altri marketplace, registra il marketplace `orchestrator-local`, installa il plugin, crea l'override globale se manca e verifica che sia attivo.)*
3. **Verifica post-installazione**:
   - l'installer termina con codice `0` e stampa «Plugin attivo nel marketplace orchestrator-local»;
   - `codex plugin list --marketplace orchestrator-local --json` mostra `codex-orchestrator` con `installed` ed `enabled` a `true`;
   - verifica i comandi `codex-orchestrator` e `cxo` in `~/.local/bin`. Se necessario consulta [PATH, conflitti e rimozione](STRATEGIA.md). Dalla cartella del progetto controlla che cxo status risponda con JSON valido.
4. **Non modificare manualmente** `config.toml`, `AGENTS.md`, il modello predefinito dell'utente, le credenziali né gli hook: l'installer usa la CLI Codex per marketplace e plugin e crea solo `$CODEX_HOME/orchestrator/config.json` se manca.
5. **Comunica all'utente nella risposta finale**:
   - il percorso del marketplace registrato e la versione installata;
   - come autorizzare l'hook: **Settings → Hooks** (oppure **Review hooks** nella barra del messaggio) nell'app, `/hooks` nella CLI, selezionando `codex-orchestrator → UserPromptSubmit` e scegliendo **Trust**; senza autorizzazione manca il promemoria automatico. Per disattivare anche la raccolta implicita imposta feedback.implicit a false;
   - di aprire una **nuova chat** e richiamare `$orchestrate …` (le skill dei plugin si caricano all'avvio della chat);
   - per la CLI, `node start.mjs "Testo del task"` oppure `.\start.ps1 -Task 'Testo del task'`, con `--preview` / `-Preview` per ispezionare parametri e profilo scritto in `$CODEX_HOME/codex-orchestrator.config.toml`;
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
```

## Aggiornamento e rimozione

```bash
# Aggiornamento: aggiorna i sorgenti, poi
node install.mjs

# Rimozione
codex plugin remove codex-orchestrator@orchestrator-local
codex plugin marketplace remove orchestrator-local
```

Gli override in `$CODEX_HOME/orchestrator/`, lo storico, le preferenze e le cartelle `.orchestrator/` dei progetti restano disponibili per una reinstallazione.

---

## Quick English Note for Agents

If the user asks you to install this plugin in Codex:
1. Run `node install.mjs` from the folder that contains `.agents/plugins/marketplace.json` (options: `--dry-run`, `--skip-tests`, `--skip-init`).
2. Confirm `codex plugin list --marketplace orchestrator-local --json` shows the plugin as installed and enabled.
3. Tell the user to trust the `UserPromptSubmit` hook under **Settings → Hooks** (or `/hooks`), to start a new chat, and to invoke `$orchestrate`. For the CLI, `node start.mjs "<task>"` (add `--preview` to inspect).
