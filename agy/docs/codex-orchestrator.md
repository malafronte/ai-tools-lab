# `codex-orchestrator` — Guida Completa

Plugin Antigravity per delegare task a **OpenAI Codex CLI** (`codex exec`, `codex exec resume`, `codex exec review`) tramite un server MCP locale Python (`uv` + `mcp`).

---

## 1. Perché un MCP Wrapper locale

1. **Interfaccia MCP su `codex exec`**: le versioni recenti di `@openai/codex` espongono `codex exec`, `codex exec resume` e `codex exec review` con output strutturato `--json` (JSONL) e `-o <file>` anziché un server MCP integrato.
2. **Superamento dei limiti del sandbox terminale**: i comandi lanciati nel sandbox terminale dell'agente non hanno accesso alla rete né a `~/.codex`. Un server MCP locale viene eseguito dal runtime host di Antigravity, permettendo a Codex di usare regolarmente rete e credenziali configurate.
3. **Esecuzione diretta e `stdin` UTF-8**: il server risolve direttamente `node` + `@openai/codex/bin/codex.js` (quando disponibile) senza passare da wrapper shell e invia il `prompt` via `stdin` UTF-8, evitando troncamenti e problemi di escaping.
4. **Orchestrazione avanzata**: gestisce `thread_id` per sessioni multi-turno (`codex_resume`), preset configurabili in `config.json`, code review dedicate (`codex_review`) e job asincroni paralleli (`codex_start` + `--worktree`).

---

## 2. Configurazione (`plugins/codex-orchestrator/config.json`)

Il file `config.json` viene riletto a ogni chiamata MCP (puoi modificarlo a caldo senza riavviare Antigravity, oppure puntare a un altro file tramite `CODEX_ORCHESTRATOR_CONFIG`):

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
    },
    "colab-colibri": {
      "description": "Modello dinamico servito su Google Colab via tunnel SSH colab-colibri tramite codex-router (default Qwen4-35B-A3B, effort high)",
      "model": "colab-colibri/active",
      "reasoning_effort": "high"
    }
  }
}
```

### Campi supportati in `config.json`
- **Livello root**:
  - `default_sandbox`: `"read-only"` | `"workspace-write"` | `"danger-full-access"` (default: `"workspace-write"`).
  - `default_timeout_seconds`: intero > 0 (default: `600`).
  - `default_model` *(opzionale)*: modello di fallback se né la chiamata né il preset ne specificano uno (se omesso, Codex usa `~/.codex/config.toml`).
  - `default_reasoning_effort` *(opzionale)*: livello di reasoning di fallback.
  - `default_profile` *(opzionale)*: profilo di fallback da `$CODEX_HOME/<name>.config.toml`.
- **Singolo preset** (`presets.<nome>`): `description`, `model`, `reasoning_effort`, `profile`, `oss`, `local_provider`, `sandbox`, `timeout_seconds`.

### Precedenza e valori ammessi
**Parametri espliciti della chiamata MCP > `preset` > default in `config.json` > default di `~/.codex/config.toml`**.

| Parametro | Valori ammessi | Flag CLI generato |
| :--- | :--- | :--- |
| `model` | Qualsiasi stringa modello accettata da Codex | `-m <model>` |
| `reasoning_effort` | `minimal`, `low`, `medium`, `high`, `xhigh` | `-c model_reasoning_effort="<valore>"` |
| `profile` | Nome file `<profile>.config.toml` in `~/.codex/` *(solo `codex_run` / `codex_start`)* | `-p <profile>` |
| `oss` | `true` / `false` *(implicito `true` se `local_provider` è impostato)* | `--oss` |
| `local_provider` | `ollama`, `lmstudio` *(solo `codex_run` / `codex_start`)* | `--local-provider <provider>` |
| `sandbox` | `read-only`, `workspace-write`, `danger-full-access` | `-s <sandbox>` |
| `extra_config` | Lista di override TOML `chiave=valore` | `-c <kv>` ripetuto |

> **Limiti di `codex exec resume` e `codex exec review`**: accettano `-m` (`model`) e `-c model_reasoning_effort=...`, ma **non** accettano `--oss`, `--local-provider`, `-p` o `-s`. Il server MCP blocca preventivamente quei parametri su `codex_resume` e `codex_review` restituendo un errore esplicito.

---

## 3. I 9 Tool MCP

| Tool | Descrizione |
| :--- | :--- |
| `codex_health` | Verifica eseguibile Codex (`codex --version`), preset in `config.json` e nomi dei profili in `~/.codex/*.config.toml` (senza leggere segreti). |
| `codex_run` | Esecuzione sincrona (`codex exec --json -o <file>`) con `prompt` via `stdin` UTF-8. Parametri: `prompt`, `cwd`, `preset`, `model`, `reasoning_effort`, `profile`, `oss`, `local_provider`, `sandbox`, `worktree`, `add_dirs`, `images`, `output_schema`, `search`, `ephemeral`, `skip_git_repo_check`, `extra_config`, `timeout_seconds`. Restituisce `ok`, `exit_code`, `timed_out`, `duration_seconds`, `thread_id`, `final_message`, `usage`, `events_count`, `last_event_type`, `errors`, `stderr`, `resolved_options`, `cwd`. |
| `codex_resume` | Ripresa multi-turno (`codex exec resume`) tramite `thread_id` oppure `last=true` (mutualmente esclusivi). |
| `codex_review` | Code review non interattiva (`codex exec review`). Target *(al più uno)*: `uncommitted=true` *(default `false`, va esplicitato)*, `base="<branch>"` o `commit="<sha>"`. Nota: `prompt` custom non è combinabile con i flag target su `codex exec review`. |
| `codex_start` | Avvio asincrono in background con gli stessi parametri di `codex_run`; restituisce subito `job_id`. |
| `codex_status` | Stato live di un job (`running`, `completed`, `failed`, `timed_out`, `cancelled`), `elapsed_seconds`, `thread_id`, `events_count`, `last_event_type`. |
| `codex_result` | Recupera il risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `codex_cancel` | Interrompe un job in esecuzione e lo marca come `cancelled`. |
| `codex_list_jobs` | Elenca tutti i job della sessione corrente del server MCP. |

---

## 4. Come lavorano insieme i componenti del plugin

| Componente | Percorso nel plugin | Ruolo |
| :--- | :--- | :--- |
| **MCP Server** | `server/codex_mcp_server.py` | Sempre disponibile a plugin attivo; esegue Codex CLI via `uv run --quiet`. |
| **Skill** | `skills/codex-orchestrator/SKILL.md` | Caricata *on-demand* quando Antigravity orchestra Codex. |
| **Subagente proxy** | `agents/codex-worker.md` | Invocabile da Antigravity (`invoke_subagent`) per isolare deleghe lunghe o multi-turno fuori dal contesto principale. |
| **Rule** | `rules/AGENTS.md` | Attiva finché il plugin è abilitato: impone rispetto di modello/reasoning, `worktree=true` in parallelo e verifica finale. |

---

## 5. Workflow operativi tipici e Code Review

1. **Singolo task delegato**: Antigravity scrive il brief → chiama `codex_run` → verifica diff e test locali → consegna il risultato.
2. **Iterazione multi-turno**: Antigravity riceve `thread_id` da `codex_run` → se serve un aggiustamento richiama `codex_resume(thread_id=..., prompt=...)`.
3. **Esecuzione parallela isolata**: Antigravity lancia N chiamate `codex_start(..., worktree=true)` → monitora con `codex_result(..., wait_seconds=...)` → revisiona e integra i risultati.
4. **Code review indipendente (3 modalità CLI + `/review` Antigravity)**:
   - *Modalità 1 — Reviewer nativo Codex CLI*: `codex_review(cwd=..., uncommitted=true | base="..." | commit="...", preset="deep")`.
   - *Modalità 2 — Skill «Review Agent» di Codex CLI*: `codex_run(cwd=..., sandbox="read-only", prompt="Usa la skill Review Agent per revisionare ...")` (supporta anche PR, intervalli, `profile`, `oss` e `output_schema`).
   - *Modalità 3 — Prompt custom in stile Codex*: `codex_run(cwd=..., sandbox="read-only", prompt=...)` (usabile anche direttamente tramite la skill [`/review`](./review-skill.md)).
   - *(Nota: il plugin GUI **«Codex App Tool: Desktop Review»** dell'app desktop di ChatGPT non è esposto da Codex CLI e non è invocabile via MCP).*

---

## 6. Diagnostica e manutenzione

- **Suite di test unitari**:
  ```bash
  uv run --directory ~/.gemini/config/plugins/codex-orchestrator/server pytest -p no:cacheprovider tests/test_server.py -v
  ```
- **Validazione plugin Antigravity**:
  ```bash
  agy plugin validate --strict ~/.gemini/config/plugins/codex-orchestrator
  ```
- **Variabile `CODEX_BIN`**: se Codex CLI si trova in un percorso non standard, imposta `CODEX_BIN` in `mcp_config.json` sotto `"env"`.
- **Warning `stderr` su Windows**: eventuali warning non bloccanti di `codex` su directory temporanee `arg0` non vengono trattati come errore finché `exit_code == 0` e non compaiono eventi JSONL `error` / `turn.failed`.

---

## Approfondimenti
- [Casi d'Uso Dettagliati per `codex-orchestrator`](./codex-casi-d-uso.md)
- [Guida ed Esempi per la Skill `/review`](./review-skill.md)
