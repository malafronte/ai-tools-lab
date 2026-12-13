# `opencode-orchestrator` — Guida Completa

Plugin Antigravity per delegare task a **OpenCode CLI** (`opencode run` e API HTTP v2 `opencode api`) tramite un server MCP locale Python (`uv` + `mcp`), con supporto completo a **provider multipli**, **varianti di reasoning (`#xhigh`)**, **modelli gratuiti (`free`)**, **comandi slash (`/review`, `/init`, `/goal`)**, **skill** e **plugin RPC** in modalità headless.

---

## 1. Perché un MCP Wrapper locale

1. **Controllo preciso di Provider, Modello e Variant (`provider/model#variant`)**: permette di scegliere separatamente (o in un'unica stringa) il **provider** (es. `openai` vs `github-copilot`, `colab-colibri`, `ollama`, `opencode`), il **modello** (es. `gpt-6.2-sol`, `active`) e il **livello di reasoning/variant** (es. `#xhigh`), con alias e default configurabili in `config.json`.
2. **Selezione automatica dei modelli FREE**: espone `free=true` e `preset="free"` per selezionare automaticamente un modello gratuito incrociando `config.json` con l'elenco live di `opencode models`, evitando consumi accidentali di crediti a pagamento.
3. **Superamento dei limiti del sandbox terminale**: nel sandbox terminale dell'agente `opencode` non può accedere alla rete né alle directory di log/configurazione utente; il server MCP gira sul runtime host di Antigravity accedendo regolarmente alla configurazione, alla rete e al servizio OpenCode.
4. **Prompt lunghi, sessioni e parallelismo**: oltre 20.000 caratteri (su `opencode run`) il prompt viene allegato via `--file`; `session_id` abilita `opencode_resume` / `--fork`; `opencode_start` + `--worktree` isola i worker concorrenti.
5. **Comandi slash, Skill e Plugin headless via API v2**: in OpenCode v2 `opencode run` non espone il flag `--command`; il server MCP usa quindi la **OpenCode v2 HTTP API** (`opencode api`) per scoprire ed eseguire in modalità headless comandi slash (`/review`, `/init`, `/goal`, `/automation` e custom), allegare/attivare `skills` e invocare metodi RPC dei plugin.

---

## 2. Configurazione (`plugins/opencode-orchestrator/config.json`)

Il file `config.json` viene riletto a ogni chiamata MCP (modifica a caldo, oppure puntabile altrove tramite `OPENCODE_ORCHESTRATOR_CONFIG`). L'installer `install.py` preserva automaticamente un `config.json` già presente salvo `--overwrite-config`.

```json
{
  "default_provider": null,
  "default_model": null,
  "default_reasoning_effort": null,
  "default_agent": null,
  "default_auto_approve": true,
  "default_standalone": false,
  "default_timeout_seconds": 600,
  "provider_aliases": {
    "copilot": "github-copilot",
    "gh-copilot": "github-copilot",
    "colibri": "colab-colibri"
  },
  "provider_defaults": {
    "colab-colibri": "active",
    "opencode": "deepseek-v4.1-flash-free"
  },
  "free_default_provider": "opencode",
  "free_providers": ["opencode"],
  "free_model_patterns": ["-free", ":free", "/free"],
  "free_models": [
    "opencode/deepseek-v4.1-flash-free",
    "opencode/mimo-v2.6-flash-free",
    "opencode/nemotron-3.5-lightning-free",
    "opencode/flint-40b-free",
    "opencode/big-pickle"
  ],
  "presets": {
    "fast": { "reasoning_effort": "low" },
    "standard": { "reasoning_effort": "medium" },
    "deep": { "reasoning_effort": "high" },
    "xhigh": { "reasoning_effort": "xhigh" },
    "free": { "free": true },
    "local-ollama": { "provider": "ollama", "model": "qwen3.5:9b" },
    "colab-colibri": {
      "description": "Modello dinamico servito su Google Colab via tunnel SSH colab-colibri (default Qwen4-35B-A3B, effort high)",
      "provider": "colab-colibri",
      "model": "active",
      "reasoning_effort": "high"
    }
  }
}
```

### Ordine di precedenza (modalità standard)
1. **Argomenti espliciti della chiamata MCP** (`provider`, `model`, `variant` / `reasoning_effort`)
2. **Preset selezionato** (`preset="..."` in `config.json`)
3. **`provider_defaults[provider]`** *(se è stato specificato un `provider` senza `model`)*
4. **Default globali di `config.json`** (`default_provider`, `default_model`, `default_reasoning_effort`)
5. **Default nativo di `~/.config/opencode/opencode.json`** *(quando né provider né modello sono specificati)*

> Se indichi un `model` senza `provider` (e `default_provider` è `null`), il server rifiuta la chiamata con un messaggio esplicito invece di indovinare il provider.

### Come funziona la modalità FREE (`free=true` / `preset="free"`)
1. Se passi anche un `model` esplicito (es. `free=true, model="mimo-v2.6-flash-free"`), viene composto con `provider` oppure con `free_default_provider` (`"opencode"`).
2. Se **non** passi un `model` specifico:
   - interroga live `opencode models`;
   - sceglie il primo modello presente in `config.free_models` (in ordine di priorità) che risulti disponibile (e compatibile con l'eventuale filtro `provider`);
   - altrimenti sceglie il primo modello live riconosciuto come gratuito (`free_model_patterns` o `free_providers`);
   - se la discovery live non è raggiungibile, ripiega su `config.free_models`.

> `default_standalone: false` abilita l'uso del servizio condiviso OpenCode, necessario per eseguire in modalità headless comandi slash, `skills` e plugin RPC via API v2.

---

## 3. I 17 Tool MCP

### Discovery e diagnostica
| Tool | Descrizione |
| :--- | :--- |
| `opencode_health` | Verifica versione OpenCode, default configurati, alias, `free_models` e preset. |
| `opencode_models` | Discovery live dei modelli (`opencode models`), filtrabili per `provider`, `free_only=true` o `search`. |
| `opencode_agents` | Elenca gli agent configurati in OpenCode (`build`, `plan`, ecc.). |
| `opencode_sessions` | Elenca le sessioni OpenCode recenti nella directory `cwd`. |
| `opencode_commands` | Elenca i comandi slash registrati per `cwd` (`review`, `init`, `goal`, `automation` e custom), con warm-up automatico su location fredde. |
| `opencode_skills` | Elenca le skill OpenCode disponibili per `cwd` (con filtro `search` e `include_content` opzionale). |
| `opencode_plugins` | Elenca i plugin OpenCode attivi per `cwd`. |
| `opencode_plugin_rpc` | Invoca un metodo RPC esposto da un plugin OpenCode (`POST /api/rpc/{rpc_id}/{method}`). |

### Esecuzione sincrona, comandi, skill, multi-turno e review
| Tool | Descrizione |
| :--- | :--- |
| `opencode_command` | Esegue in modalità headless uno slash command OpenCode (es. `review`, `init`, `goal`) via API v2. |
| `opencode_run` | Esecuzione sincrona (`opencode run --format json` oppure API v2 se impostati `command` o `skills`). |
| `opencode_resume` | Riprende (`session_id` o `continue_last=true`) o esegue `fork=true` di una sessione esistente (CLI o API v2). |
| `opencode_review` | Code review non distruttiva (`agent="plan"`): `mode="command"` (default, `/review` nativo su `uncommitted`, `commit`, `base`, `pr`, `target`) o `mode="custom"`. |

### Orchestrazione asincrona parallela
| Tool | Descrizione |
| :--- | :--- |
| `opencode_start` | Avvio asincrono in background (`opencode run` o comando/skill API v2); restituisce `job_id`. |
| `opencode_status` | Stato live di un job (`running`, `completed`, `failed`, `timed_out`, `cancelled`). |
| `opencode_result` | Recupera il risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `opencode_cancel` | Interrompe un job in esecuzione. |
| `opencode_list_jobs` | Elenca tutti i job della sessione corrente del server MCP. |

---

## 4. Comandi slash, Skill e Plugin in modalità headless (API v2)

In OpenCode v2 `opencode run` non espone un flag `--command` da CLI: l'esecuzione headless di comandi slash, skill e plugin RPC avviene tramite la **OpenCode v2 HTTP API** (`opencode api`):

- **Comandi slash**: `opencode_command(command="review", arguments="HEAD~1", cwd=...)` oppure passando `command` a `opencode_run`, `opencode_resume` e `opencode_start`.
- **Code review**:
  - `mode="command"` *(default)*: invoca il comando nativo `/review` di OpenCode (`uncommitted`, `commit`, `base`, `pr`, `target`).
  - `mode="custom"`: invia un prompt di review personalizzato tramite `opencode_run` (compatibile anche con `standalone=True`).
- **Skill e Plugin**:
  - `skills=["<skill-id>"]` su `opencode_run`, `opencode_resume`, `opencode_start`, `opencode_command` o `opencode_review` allega/attiva le skill in modalità headless.
  - `opencode_plugin_rpc(rpc_id, method, cwd, input_data)` invoca metodi RPC dei plugin server attivi.
- **Comportamento di sicurezza e affidabilità**:
  - Richiede il servizio condiviso (`standalone=False`) o `server_url` esplicito e non è combinabile con `worktree=True`.
  - Le sessioni `agent="plan"` ricevono un ruleset esplicito `edit: deny` e `question: deny` per restare non distruttive e non bloccarsi su prompt interattivi.
  - Su timeout in `wait`, il server invia `POST /api/session/{id}/interrupt` per non lasciare la sessione attiva.

---

## 5. Come lavorano insieme i componenti del plugin

| Componente | Percorso nel plugin | Ruolo |
| :--- | :--- | :--- |
| **MCP Server** | `server/opencode_mcp_server.py` | Sempre disponibile a plugin attivo; esegue `opencode` via `uv run --quiet`. |
| **Skill** | `skills/opencode-orchestrator/SKILL.md` | Caricata *on-demand* quando Antigravity orchestra OpenCode. |
| **Subagente proxy** | `agents/opencode-worker.md` | Invocabile da Antigravity (`invoke_subagent`) per isolare deleghe lunghe o multi-turno fuori dal contesto principale. |
| **Rule** | `rules/AGENTS.md` | Attiva finché il plugin è abilitato: impone rispetto di provider/modello/effort/free, supporto API v2, `worktree=true` in parallelo e verifica finale. |

---

## 6. Diagnostica e manutenzione

- **Suite di test unitari**:
  ```bash
  uv run --directory ~/.gemini/config/plugins/opencode-orchestrator/server pytest -p no:cacheprovider tests/test_server.py -v
  ```
- **Validazione plugin Antigravity**:
  ```bash
  agy plugin validate --strict ~/.gemini/config/plugins/opencode-orchestrator
  ```
- **Variabile `OPENCODE_BIN`**: se `opencode` si trova in un percorso non standard, imposta `OPENCODE_BIN` in `mcp_config.json` sotto `"env"`.

---

## Approfondimenti
- [Casi d'Uso Dettagliati per `opencode-orchestrator`](./opencode-casi-d-uso.md)
- [Guida ed Esempi per la Skill `/review`](./review-skill.md)
