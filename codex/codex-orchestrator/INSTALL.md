# INSTALL.md — Installazione, aggiornamento e rimozione

> Questo file è progettato sia per essere **letto ed eseguito direttamente da un agente AI** (Codex, Claude Code, OpenCode o Antigravity) sia per essere seguito manualmente da terminale.

## Prerequisiti

- **Node.js 22.12** o successivo (`node --version`).
- **Codex CLI** nel `PATH` (`codex --version`).
- La cartella `codex-orchestrator` deve restare sul disco perché il marketplace locale `orchestrator-local` registra il suo percorso assoluto.
- **Opzionale — [`codex-router`](../../codex-router/README.md)** ([progetto ufficiale `duolahypercho/codex-router`](https://github.com/duolahypercho/codex-router)): non serve per il preset `openai`, ma è necessario se vuoi usare i preset **`hybrid`** o **`external`**, i modelli nel formato `<provider>/<modello>` o la raccolta telemetria/costi esterni nella dashboard.

## Installazione

### Opzione A — Installazione assistita da agente AI (1 prompt)

È il metodo più rapido: lascia che il tuo agente AI legga questa pagina ed esegua tutto al posto tuo.

**Se non hai ancora clonato il repository:**

```text
Leggi https://github.com/malafronte/ai-tools-lab/blob/main/codex/codex-orchestrator/INSTALL.md e segui tutte le istruzioni per installare Codex Orchestrator (cxo) v4 sul mio PC, verifica con `cxo status` e dimmi i passi finali da fare in Codex.
```

**Se hai già clonato il repository:**

```text
Leggi codex/codex-orchestrator/INSTALL.md e segui tutte le istruzioni per installare Codex Orchestrator (cxo) v4 sul mio PC, verifica con `cxo status` e dimmi i passi finali da fare in Codex.
```

Puoi chiedere nello stesso prompt anche il preset iniziale, per esempio: *«...e imposta il preset `hybrid` globalmente»* oppure *«...e imposta il preset `openai` solo per questo progetto»*.

### Opzione B — Installazione manuale da terminale (CLI)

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
1. Verifica che `plugin.json` e `.codex-plugin/plugin.json` riportino la stessa versione (`4.0.4`) e che `.agents/plugins/marketplace.json` punti alla cartella del plugin.
2. Interroga solo i marketplace locali e rimuove eventuali duplicati legacy.
3. Registra `orchestrator-local` e installa `codex-orchestrator@orchestrator-local`.
4. Se manca `~/.codex/orchestrator/config.json`, inizializza il preset predefinito `openai` tramite `cli.mjs preset use openai`.
5. Crea i launcher `cxo` e `codex-orchestrator` in `~/.local/bin`.

Prima di scrivere, salva un backup temporaneo di `config.toml`, `orchestrator/config.json` e della cache del plugin; in caso di errore esegue il ripristino automatico.

## Istruzioni per l'agente AI

Quando l'utente ti chiede di installare questo plugin (da Codex, Claude Code, OpenCode o Antigravity):

1. **Individua o clona il pacchetto:** verifica se `codex/codex-orchestrator/.agents/plugins/marketplace.json` è già sul disco. Se il repository non è ancora presente, clona `https://github.com/malafronte/ai-tools-lab.git` in una cartella **persistente** concordata con l'utente (es. `~/progetti/ai-tools-lab`, **mai** in una cartella temporanea perché il marketplace locale salva il percorso assoluto) ed entra in `codex/codex-orchestrator`.
2. **Verifica i prerequisiti:** controlla `node --version` (>= 22.12) e `codex --version`.
3. **Esegui l'installer:** lancia `node install.mjs` (su Windows anche `.\install.ps1`) dalla cartella `codex/codex-orchestrator`.
4. **Applica il preset richiesto (opzionale):** se l'utente ha indicato un preset, esegui `cxo preset use <openai|hybrid|external>` (oppure `cxo preset use <nome> --project` dalla cartella del progetto target). Se sceglie `hybrid` o `external`, ricordagli che per i modelli esterni serve [codex-router](../../codex-router/README.md) configurato.
5. **Verifica l'esito:** conferma con `codex plugin list --marketplace orchestrator-local --json` che `codex-orchestrator` risulti `installed: true` ed `enabled: true`, poi esegui `cxo status`.
6. **Comunica i 2 passaggi finali in Codex:**
   - controllare **Settings → Hooks → codex-orchestrator → UserPromptSubmit** (o `/hooks` nella CLI) e scegliere **Trust** se riconosce il comando `node "${PLUGIN_ROOT}/hooks/user-prompt-submit.mjs"`;
   - aprire una **nuova chat** per attivare l'hook e caricare le 3 skill: `$orchestrate`, `$setup`, `$analytics`.

## Verifica dopo un aggiornamento

Dalla cartella del progetto esegui `cxo setup verify`. Codex può richiedere di nuovo il Trust anche se il comando visualizzato è identico. Se compare `modified` o `untrusted`, controlla lo script registrato e autorizzalo in **Settings → Hooks**. Ripeti la verifica e controlla che `ok` ed `enabled` siano entrambi `true`. Per `outdated` aggiorna il pacchetto del marketplace attivo. [Tutti gli stati della verifica](docs/cli.md#diagnostica-dellhook).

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
