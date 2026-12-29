# INSTALL.md — Installazione, aggiornamento e rimozione

## Prerequisiti

- **Node.js 22.12** o successivo (`node --version`).
- **Codex CLI** nel `PATH` (`codex --version`).
- La cartella `codex-orchestrator` deve restare sul disco perché il marketplace locale `orchestrator-local` registra il suo percorso assoluto.

## Installazione

Dalla cartella che contiene `.agents/plugins/marketplace.json`:

```powershell
node install.mjs
```

Su Windows è disponibile anche `.\install.ps1`.

Opzioni supportate:

| Opzione | Effetto |
| --- | --- |
| `--dry-run`, `-n` | Mostra tutte le azioni senza modificare nulla |
| `--with-tests` | Esegue la suite di test v4 prima di installare |
| `--skip-tests` | Salta i test (comportamento predefinito) |
| `--skip-init` | Non crea `~/.codex/orchestrator/config.json` se manca |
| `--skip-shell` | Non crea i launcher `cxo` e `codex-orchestrator` in `~/.local/bin` |
| `--remove-shell` | Rimuove i launcher da `~/.local/bin` |
| `--bin-dir DIR` | Directory alternativa per i launcher |

Cosa fa l'installer:
1. Verifica manifest e versione (`4.0.0`) tra `plugin.json`, `.codex-plugin/plugin.json` e `.agents/plugins/marketplace.json`.
2. Interroga solo i marketplace locali e rimuove eventuali duplicati legacy.
3. Registra `orchestrator-local` e installa `codex-orchestrator@orchestrator-local`.
4. Se manca `~/.codex/orchestrator/config.json`, inizializza il preset predefinito `openai` tramite `cli.mjs preset use openai`.
5. Crea i launcher `cxo` e `codex-orchestrator` in `~/.local/bin`.

Prima di scrivere, salva un backup temporaneo di `config.toml`, `orchestrator/config.json` e della cache del plugin; in caso di errore esegue il ripristino automatico.

## Istruzioni per l'agente Codex

Quando l'utente chiede di installare questo plugin:
1. Verifica `node --version` (>= 22.12) e `codex --version`.
2. Esegui `node install.mjs` dalla cartella del pacchetto.
3. Conferma con `codex plugin list --marketplace orchestrator-local --json` che `codex-orchestrator` risulti `installed: true` ed `enabled: true`.
4. Esegui `cxo status` per verificare la configurazione.
5. Ricorda all'utente di controllare **Settings → Hooks → codex-orchestrator → UserPromptSubmit** (o `/hooks` nella CLI) e scegliere **Trust** se riconosce il comando `node "${PLUGIN_ROOT}/cli.mjs" hook`.
6. Ricorda di aprire una **nuova chat** per caricare le 3 skill: `$orchestrate`, `$setup`, `$analytics`.

## PATH e launcher da terminale

Se `~/.local/bin` non è ancora nel `PATH`, aggiungilo alle variabili d'ambiente dell'utente e riapri il terminale. Se `cxo` o `codex-orchestrator` è già occupato da un altro comando, l'installer non lo sovrascrive.

## Aggiornamento

Aggiorna i sorgenti e riesegui:

```powershell
node install.mjs
```

Il file `~/.codex/orchestrator/config.json` e il database `~/.codex/orchestrator/analytics/analytics.db` vengono conservati intatti. Eventuali configurazioni 3.x esistenti vengono migrate automaticamente in memoria al caricamento.

## Rimozione

```powershell
node install.mjs --remove-shell
codex plugin remove codex-orchestrator@orchestrator-local
codex plugin marketplace remove orchestrator-local
```

Configurazione globale (`~/.codex/orchestrator/config.json`), storico e `analytics.db` restano sul disco per una futura reinstallazione.
