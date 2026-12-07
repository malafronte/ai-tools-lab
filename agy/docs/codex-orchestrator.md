# `codex-orchestrator` — Guida Completa

Plugin Antigravity per delegare task a **OpenAI Codex CLI** (`codex exec`, `codex exec resume`, `codex exec review`) tramite un server MCP locale Python (`uv` + `mcp`).

---

## 1. Configurazione (`plugins/codex-orchestrator/config.json`)

Il file `config.json` viene riletto a ogni chiamata MCP (puoi modificarlo senza riavviare Antigravity):

```json
{
  "default_sandbox": "workspace-write",
  "default_timeout_seconds": 600,
  "presets": {
    "fast": {
      "description": "Task rapidi, modifiche mirate, boilerplate, test semplici",
      "reasoning_effort": "low"
    },
    "standard": {
      "description": "Implementazione ordinaria, feature, refactoring moderato",
      "reasoning_effort": "medium"
    },
    "deep": {
      "description": "Bug complessi, architettura, refactoring critico, code review approfondita",
      "reasoning_effort": "high"
    },
    "local-ollama": {
      "description": "Esecuzione con modello locale tramite Ollama",
      "oss": true,
      "local_provider": "ollama"
    },
    "local-lmstudio": {
      "description": "Esecuzione con modello locale tramite LM Studio",
      "oss": true,
      "local_provider": "lmstudio"
    }
  }
}
```

### Precedenza dei parametri
**Parametri espliciti della chiamata MCP > `preset` > default in `config.json` > default di `~/.codex/config.toml`**.

- **`model`**: qualsiasi modello accettato da `codex exec -m <MODEL>`.
- **`reasoning_effort`**: `minimal`, `low`, `medium`, `high`, `xhigh`.
- **`profile`**: carica `$CODEX_HOME/<name>.config.toml` (solo su `codex_run` / `codex_start`).
- **Modelli locali**: `oss=true` + `local_provider="ollama"` oppure `"lmstudio"` (solo su `codex_run` / `codex_start`).

---

## 2. I 9 Tool MCP

| Tool | Descrizione |
| :--- | :--- |
| `codex_health` | Verifica eseguibile Codex, versione, preset in `config.json` e profili in `~/.codex/*.config.toml`. |
| `codex_run` | Esecuzione sincrona (`codex exec`) con `thread_id`, `final_message` e `usage`. |
| `codex_resume` | Ripresa multi-turno (`thread_id` oppure `last=true`). |
| `codex_review` | Code review non interattiva (`uncommitted=true`, `base="<branch>"` o `commit="<sha>"`). |
| `codex_start` | Avvio asincrono in background; restituisce `job_id`. |
| `codex_status` | Stato live di un job (`running`, `completed`, `failed`, `timed_out`, `cancelled`). |
| `codex_result` | Recupera il risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `codex_cancel` | Interrompe un job in esecuzione. |
| `codex_list_jobs` | Elenca tutti i job della sessione corrente del server MCP. |

---

## 3. Casi d'uso principali

- **Analisi in sola lettura**: *"Usa `codex-orchestrator` con preset `fast` in `read-only` per analizzare questo modulo."*
- **Implementazione + verifica**: *"Delega a Codex (preset `standard`) l'implementazione della feature e dei test `pytest`, poi verifica i risultati."*
- **Iterazione multi-turno**: *"Riprendi la sessione Codex precedente (`thread_id`) e fagli correggere il caso limite."*
- **Lavoro parallelo isolato**: *"Lancia due `codex_start` in parallelo con `worktree=true` su due moduli indipendenti."*
- **Code review indipendente**: *"Chiedi a Codex (`preset="deep"`) una `codex_review` delle modifiche non committate."*
- **Deleghe isolate**: *"Affida il task al subagente `codex-worker` così le iterazioni restano fuori dal contesto principale."*
