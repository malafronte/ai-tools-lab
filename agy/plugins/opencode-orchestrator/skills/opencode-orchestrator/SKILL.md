---
name: opencode-orchestrator
description: >-
  Orchestra OpenCode CLI come subagente delegato tramite il server MCP locale
  `opencode-orchestrator`. Usa questa skill quando devi affidare a OpenCode task
  di implementazione, analisi, refactoring, esecuzione parallela su worktree,
  follow-up multi-turno, code review o compiti su specifici provider/modelli
  (es. OpenAI vs Copilot con `#xhigh`) e modelli gratuiti (`free=true`).
---

# OpenCode Orchestrator

Questa skill definisce il protocollo operativo per usare **OpenCode CLI** come subagente delegato da Antigravity tramite il server MCP `opencode-orchestrator`.

## 1. Tool MCP disponibili

| Tool | Uso principale |
| :--- | :--- |
| `opencode_health` | Verifica eseguibile OpenCode, versione, preset, default globali e `free_models` in `config.json`. |
| `opencode_models` | Discovery live dei modelli (`opencode models`), filtrabili per `provider`, `free_only=true` o testo (`search`). |
| `opencode_agents` | Elenca gli agent configurati in OpenCode (`build`, `plan`, ecc.). |
| `opencode_sessions` | Elenca le sessioni recenti nella directory `cwd`. |
| `opencode_run` | Esecuzione sincrona (`opencode run --format json`) con attesa del completamento; restituisce `session_id`, `final_message` e `usage`. |
| `opencode_resume` | Riprende (`session_id` o `continue_last=true`) o fa `fork=true` di una sessione esistente. |
| `opencode_review` | Code review non distruttiva (`agent="plan"` di default) su `uncommitted=true`, `base` branch o `commit`. |
| `opencode_start` | Avvio asincrono in background: restituisce subito `job_id` per lanciare più worker OpenCode in parallelo. |
| `opencode_status` | Stato live (`running`, `completed`, `failed`, `timed_out`, `cancelled`), `session_id` ed `events_count`. |
| `opencode_result` | Recupero risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `opencode_cancel` | Interruzione di un job attivo. |
| `opencode_list_jobs` | Elenco dei job nella sessione corrente del server MCP. |

## 2. Selezione di Provider, Modello, Variant/Reasoning e Modelli Free

OpenCode identifica i modelli nel formato **`provider/model#variant`** (es. `openai/gpt-6.2-sol#xhigh`, `github-copilot/gpt-6.2-sol#xhigh`).

- **`provider` + `model` + `reasoning_effort` / `variant`**:
  - Puoi passare parametri separati (`provider="github-copilot"`, `model="gpt-6.2-sol"`, `reasoning_effort="xhigh"`) oppure la stringa composta in `model`.
  - Alias supportati di default: `copilot` / `gh-copilot` → `github-copilot`.
  - Se `provider` è passato senza `model`, viene usato `provider_defaults[provider]` in `config.json` (se configurato).
  - Se né `provider` né `model` sono passati (e non c'è `free=true`), si usano `default_provider` / `default_model` in `config.json` oppure il default nativo di `~/.config/opencode/opencode.json`.
- **Modelli FREE (`free=true` oppure `preset="free"`)**:
  - Se l'utente chiede un modello gratuito (o di non consumare crediti a pagamento), imposta `free=true` oppure `preset="free"`.
  - Il server esegue automaticamente la discovery live tramite `opencode models` scegliendo il miglior modello gratuito in base alla lista prioritaria `free_models` in `config.json` (filtrabile anche per `provider`, es. `free=true, provider="opencode"`).
  - Per ispezionare prima i modelli disponibili o gratuiti, chiama `opencode_models(free_only=true)`.
- **Preset pronti in `config.json`**: `fast` (`low`), `standard` (`medium`), `deep` (`high`), `xhigh` (`xhigh`), `free` (`free=true`), `local-ollama` (`ollama/qwen3.5:9b`).

## 3. Sicurezza, worktree e parallelismo

- **Parallelismo su Git**: quando lanci **due o più** `opencode_start` che modificano file nello stesso repository, imposta **sempre `worktree=true`** (o `worktree="<nome>"`) su ciascuno per isolare le modifiche.
- **Permessi**: `auto_approve=true` è il default per l'esecuzione headless non interattiva (`--auto`). Per sole analisi o review usa `agent="plan"`.
- **Prompt lunghi**: oltre 20.000 caratteri, il server salva automaticamente il prompt in un file temporaneo allegato via `--file`.

## 4. Workflow operativo consigliato

1. Se devi verificare provider, modelli disponibili o modelli free, chiama `opencode_health` o `opencode_models`.
2. Prepara un brief chiaro rispettando esattamente `provider`, `model`, `reasoning_effort`/`variant` o `free=true` richiesti dall'utente.
3. Esegui con `opencode_run` (singolo task) o `opencode_start` (più task paralleli, con `worktree=true`). Per deleghe lunghe o multi-turno da isolare dal contesto principale, delega al subagente `opencode-worker`.
4. Per iterazioni sullo stesso contesto usa `opencode_resume` con `session_id` (ed eventualmente `fork=true` per esplorare alternative).
5. **Verifica sempre prima di chiudere**: controlla `ok: true`, `git diff` e i test pertinenti.
