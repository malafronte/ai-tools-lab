# Quickstart — Primi 5 minuti con `cxo` v4.0

## 1. Installa e verifica

### Da agente AI (1 prompt)

Fai leggere la pagina di installazione al tuo agente AI (**Codex**, **Claude Code**, **OpenCode** o **Antigravity**) e lascia che esegua tutto lui:

```text
Leggi https://github.com/malafronte/ai-tools-lab/blob/main/codex/codex-orchestrator/INSTALL.md e segui tutte le istruzioni per installare Codex Orchestrator (cxo) v4 sul mio PC, verifica con `cxo status` e dimmi i passi finali da fare in Codex.
```

Se hai già clonato il repository, indica il percorso locale `codex/codex-orchestrator/INSTALL.md`.

### Da terminale (CLI)

Dalla cartella del pacchetto `codex-orchestrator`:

```powershell
node install.mjs
cxo status
```

Dopo l'installazione (o un aggiornamento) controlla **Settings → Hooks → codex-orchestrator → UserPromptSubmit** (oppure `/hooks` nella CLI) e scegli **Trust** se riconosci il comando `node "${PLUGIN_ROOT}/hooks/user-prompt-submit.mjs"`.

Esegui `cxo setup verify --compact` nella cartella del progetto. Cerca `"ok":true` per il trust e `"enabled":true` per l’orchestrazione. Se il progetto è disattivato, usa `cxo on --project` per riattivarlo. Per gli avvisi consulta la [diagnostica](docs/cli.md#diagnostica-dellhook).

## 2. Scegli il preset (globale o per progetto)

> **Dipendenza opzionale:** `openai` non richiede servizi esterni. Per usare `hybrid`, `external` o modelli nel formato `<provider>/<modello>` serve **[codex-router](../../codex-router/README.md)** ([progetto ufficiale](https://github.com/duolahypercho/codex-router)).

### Da agente AI (`$setup`)

```text
$setup passa al preset hybrid globalmente e verifica con cxo status
$setup imposta il preset openai solo per questo progetto
$setup rimuovi l'override di progetto e torna al preset globale
```

### Da terminale (CLI)

```powershell
cxo preset use openai             # solo OpenAI (default)
cxo preset use hybrid             # chat OpenAI + worker economici via codex-router
cxo preset use external           # solo modelli esterni via codex-router
cxo preset use openai --project   # solo per il progetto corrente (.orchestrator/config.json)
```

## 3. Personalizza una fascia o crea un profilo su misura (opzionale)

**Da agente AI (`$setup`):**

```text
$setup configura un profilo personalizzato globale con questi modelli:
- `fast`: `openrouter/deepseek-v4.1-flash` (`low`)
- `standard`: `openrouter/deepseek-v4.1-flash` (`high`)
- `strong`: `opencode-go/deepseek-v4-pro` (`max`)
- `escalation`: `gpt-6.3-astra` (`high`)
Applica le modifiche con `cxo preset set` e mostrami `cxo status`.
```

Oppure per una sola fascia:

```text
$setup imposta la fascia fast su openrouter/deepseek-flash-latest con effort low solo in questo progetto
```

**Da terminale (CLI):**

```powershell
cxo preset set fast openrouter/deepseek-flash-latest low
cxo preset set escalation gpt-6.3-astra xhigh
```

La configurazione passa automaticamente a `preset: "custom"` lasciando intatte le altre fasce.

## 4. Prima delega in chat o piano articolato

Con l'hook `UserPromptSubmit` approvato non serve richiamare esplicitamente il plugin: apri una nuova chat in Codex e scrivi normalmente, ad esempio:

```text
Esplora la struttura del repository e segnala i moduli principali senza modificare alcun file.
```

Per provare la delega parziale, scegli un progetto con una CLI e un README e invia questa richiesta.

```text
Confronta le opzioni della CLI con gli esempi nel README. In parallelo,
verifica quali opzioni sono coperte dai test. Riassumi le differenze
e indica i file interessati, senza modificarli.
```

Il modello può affidare la verifica dei test a un worker mentre esamina il README. Apri **Conversazioni** in `cxo dashboard` per vedere quali subagenti sono stati avviati. Su un progetto piccolo può convenire una risposta diretta. Il campo `hookStatus` di `cxo setup verify` indica lo stato dell’hook, mentre la scelta di delegare dipende dal lavoro richiesto.

Per chiedere esplicitamente una delega o avviare un piano multi-ticket, usa `$orchestrate`.

```text
$orchestrate esplora la struttura del repository e segnala i moduli principali
```

Per esempi completi di **chat diretta**, **verifiche in parallelo**, **review indipendente (autoreview)** e un **piano multi-ticket DAG con worktree paralleli**, vedi [README.md](README.md) e [docs/esempi-e-faq.md](docs/esempi-e-faq.md).

Per interrogare il motore di routing in sola lettura o avviare Codex CLI con il profilo generato per il preset attivo:

```powershell
cxo route explore low --chat-model=gpt-6.3-astra --compact
node start.mjs "Aggiungi i test mancanti per il modulo auth" --preview
node start.mjs "Aggiungi i test mancanti per il modulo auth"
```

## 5. Apri la dashboard dei risparmi

```powershell
cxo dashboard
```

Per controllare i risparmi senza aprire il browser:

```powershell
cxo analytics savings --mode all --compact
```

Passa a [docs/preset-e-modelli.md](docs/preset-e-modelli.md) o [docs/piani-e-worktree.md](docs/piani-e-worktree.md) per approfondire.
