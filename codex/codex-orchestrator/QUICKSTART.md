# Quickstart — Primi 5 minuti con `cxo` v4.0

## 1. Installa e verifica

Dalla cartella del pacchetto `codex-orchestrator`:

```powershell
node install.mjs
cxo status
```

Dopo l'installazione (o un aggiornamento) controlla **Settings → Hooks → codex-orchestrator → UserPromptSubmit** (oppure `/hooks` nella CLI) e scegli **Trust** se riconosci il comando `node "${PLUGIN_ROOT}/cli.mjs" hook`.

## 2. Scegli il preset

### Solo OpenAI (default)

```powershell
cxo preset use openai
```

### Ibrido con `codex-router`

Usa un modello OpenAI in chat (`gpt-6.3-astra`) e delega esplorazione, sviluppo e review a worker economici via `codex-router`:

```powershell
cxo preset use hybrid
```

### Solo modelli esterni

```powershell
cxo preset use external
```

Per applicare un preset soltanto al progetto corrente aggiungi `--project` (scrive `.orchestrator/config.json`).

## 3. Personalizza una fascia (opzionale)

```powershell
cxo preset set fast openrouter/deepseek-flash-latest low
cxo preset set escalation gpt-6.3-astra xhigh
```

La configurazione passa automaticamente a `preset: "custom"` lasciando intatte le altre fasce.

## 4. Prima delega in chat o da terminale

Con l'hook `UserPromptSubmit` approvato non serve richiamare esplicitamente il plugin: apri una nuova chat in Codex e scrivi normalmente, ad esempio:

```text
Esplora la struttura del repository e segnala i moduli principali senza modificare alcun file.
```

Usa `$orchestrate` solo se vuoi forzare esplicitamente la delega:

```text
$orchestrate esplora la struttura del repository e segnala i moduli principali
```

Per altri prompt pronti, review indipendente (autoreview) e un mini piano multi-ticket completo di prova, vedi [docs/esempi-e-faq.md](docs/esempi-e-faq.md).

Oppure interroga direttamente il motore di routing in sola lettura:

```powershell
cxo route explore low --chat-model=gpt-6.3-astra --compact
```

Per avviare Codex CLI direttamente con il profilo generato per il preset attivo:

```powershell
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
