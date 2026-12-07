# `opencode-orchestrator` — Guida Completa

Plugin Antigravity per delegare task a **OpenCode CLI** (`opencode run`) tramite un server MCP locale Python (`uv` + `mcp`), con supporto completo a **provider multipli**, **varianti di reasoning (`#xhigh`)** e **modelli gratuiti (`free`)**.

---

## 1. Configurazione (`plugins/opencode-orchestrator/config.json`)

Il file `config.json` viene riletto a ogni chiamata MCP (puoi modificarlo a caldo):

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
    "gh-copilot": "github-copilot"
  },
  "provider_defaults": {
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
    "local-ollama": { "provider": "ollama", "model": "qwen3.5:9b" }
  }
}
```

### Come funzionano Provider, Modello, Variant e Free
- **Formato composito**: `provider/model#variant` (es. `openai/gpt-6.2-sol#xhigh`, `github-copilot/gpt-6.2-sol#xhigh`).
- **Parametri separati**: puoi passare `provider="copilot"`, `model="gpt-6.2-sol"`, `reasoning_effort="xhigh"` (gli alias normalizzano `copilot` → `github-copilot`).
- **Default configurabili**: imposta `default_provider`, `default_model` e `default_reasoning_effort` in `config.json` oppure usa `provider_defaults` per associare un modello predefinito a ciascun provider.
- **Modalità `free=true` / `preset="free"`**: interroga live `opencode models`, sceglie il miglior modello gratuito in base all'ordine di `free_models` in `config.json` (con fallback sicuro su `free_models` se la discovery live non è raggiungibile).

---

## 2. I 12 Tool MCP

| Tool | Descrizione |
| :--- | :--- |
| `opencode_health` | Verifica versione OpenCode, default configurati, alias, `free_models` e preset. |
| `opencode_models` | Discovery live dei modelli (`opencode models`), filtrabili per `provider`, `free_only=true` o `search`. |
| `opencode_agents` | Elenca gli agent configurati in OpenCode (`build`, `plan`, ecc.). |
| `opencode_sessions` | Elenca le sessioni OpenCode recenti nella directory `cwd`. |
| `opencode_run` | Esecuzione sincrona (`opencode run --format json`) con `session_id`, `final_message` e `usage`. |
| `opencode_resume` | Riprende (`session_id` o `continue_last=true`) o esegue `fork=true` di una sessione esistente. |
| `opencode_review` | Code review non distruttiva (`agent="plan"` di default) su `uncommitted=true`, `base` o `commit`. |
| `opencode_start` | Avvio asincrono in background; restituisce `job_id`. |
| `opencode_status` | Stato live di un job (`running`, `completed`, `failed`, `timed_out`, `cancelled`). |
| `opencode_result` | Recupera il risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `opencode_cancel` | Interrompe un job in esecuzione. |
| `opencode_list_jobs` | Elenca tutti i job della sessione corrente del server MCP. |

---

## 3. Casi d'uso principali

- **Stesso modello su provider diverso**: *"Delega a OpenCode su provider `github-copilot` con modello `gpt-6.2-sol` e effort `xhigh` il refactoring di questo modulo."*
- **Modello gratuito**: *"Fai scrivere i test unitari a OpenCode usando un modello `free`."*
- **Discovery modelli live**: *"Controlla con `opencode_models(free_only=true)` quali modelli gratuiti sono disponibili oggi."*
- **Multi-turno + Fork**: *"Riprendi la sessione precedente facendo il `fork` e provando un approccio asincrono."*
- **Parallelismo su worktree**: *"Avvia due `opencode_start` con `worktree=true` su due moduli indipendenti."*
- **Deleghe isolate**: *"Affida il task al subagente `opencode-worker` per mantenere pulito il contesto principale."*
