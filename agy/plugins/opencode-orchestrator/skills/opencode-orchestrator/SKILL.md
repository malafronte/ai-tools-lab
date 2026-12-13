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
| `opencode_commands` | Elenca i comandi slash registrati per `cwd` (built-in come `review`, `init`, `goal` e custom). |
| `opencode_skills` | Elenca le skill OpenCode disponibili per `cwd` (con filtro `search` e `include_content` opzionale). |
| `opencode_plugins` | Elenca i plugin OpenCode attivi per `cwd`. |
| `opencode_plugin_rpc` | Invoca un metodo RPC esposto da un plugin OpenCode (`POST /api/rpc/{rpc_id}/{method}`). |
| `opencode_command` | Esegue in modalità headless uno slash command OpenCode (es. `review`, `init`, `goal`) via API v2. |
| `opencode_run` | Esecuzione sincrona (`opencode run --format json` oppure API v2 se impostati `command` o `skills`). |
| `opencode_resume` | Riprende (`session_id` o `continue_last=true`) o fa `fork=true` di una sessione esistente (CLI o API v2). |
| `opencode_review` | Code review non distruttiva (`agent="plan"`): `mode="command"` (default, `/review` nativo su uncommitted/commit/base/pr/target) o `mode="custom"`. |
| `opencode_start` | Avvio asincrono in background (`opencode run` o comando/skill API v2): restituisce subito `job_id`. |
| `opencode_status` | Stato live (`running`, `completed`, `failed`, `timed_out`, `cancelled`), `session_id` ed `events_count`. |
| `opencode_result` | Recupero risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `opencode_cancel` | Interruzione di un job attivo. |
| `opencode_list_jobs` | Elenco dei job nella sessione corrente del server MCP. |

## 2. Selezione di Provider, Modello, Variant/Reasoning e Modelli Free

OpenCode identifica i modelli nel formato **`provider/model#variant`** (es. `openai/gpt-6.2-sol#xhigh`, `github-copilot/gpt-6.2-sol#xhigh`).

- **`provider` + `model` + `reasoning_effort` / `variant`**:
  - Puoi passare parametri separati (`provider="github-copilot"`, `model="gpt-6.2-sol"`, `reasoning_effort="xhigh"`) oppure la stringa composta in `model`.
  - Alias supportati di default: `copilot` / `gh-copilot` → `github-copilot`, `colibri` → `colab-colibri`.
  - Se `provider` è passato senza `model`, viene usato `provider_defaults[provider]` in `config.json` (se configurato, es. `provider_defaults["colab-colibri"] = "active"`).
  - Se né `provider` né `model` sono passati (e non c'è `free=true`), si usano `default_provider` / `default_model` in `config.json` oppure il default nativo di `~/.config/opencode/opencode.json`.
- **Modelli FREE (`free=true` oppure `preset="free"`)**:
  - Se l'utente chiede un modello gratuito (o di non consumare crediti a pagamento), imposta `free=true` oppure `preset="free"`.
  - Il server esegue automaticamente la discovery live tramite `opencode models` scegliendo il miglior modello gratuito in base alla lista prioritaria `free_models` in `config.json` (filtrabile anche per `provider`, es. `free=true, provider="opencode"`).
  - Per ispezionare prima i modelli disponibili o gratuiti, chiama `opencode_models(free_only=true)`.
- **Preset pronti in `config.json`**: `fast` (`low`), `standard` (`medium`), `deep` (`high`), `xhigh` (`xhigh`), `free` (`free=true`), `local-ollama` (`ollama/qwen3.5:9b`), `colab-colibri` (`colab-colibri/active#high`).
- **Nota operativa su `colab-colibri`**: richiede il tunnel SSH locale attivo su `127.0.0.1:8000` (avviato da `colab-colibri`); su **Qwen4-35B-A3B** usare `off`, `low`, `high` o `xhigh` (evitare `medium` / `preset="standard"` che restituisce HTTP 400). Con `--kv-slots 1` di default su Colibri, più `opencode_start` paralleli sullo stesso `colab-colibri` vengono accodati in FIFO.

## 3. Comandi slash, Skill e Plugin in modalità headless (API v2)

In OpenCode v2 `opencode run` **non** espone un flag `--command` da CLI: l'esecuzione headless di comandi slash (come `/review`, `/init`, `/goal`, `/automation` o comandi custom), l'attivazione esplicita di `skills` e le chiamate ai plugin passano attraverso la **OpenCode v2 HTTP API** (`opencode api`).

- **Discovery**: usa `opencode_commands(cwd)`, `opencode_skills(cwd)` e `opencode_plugins(cwd)` per verificare cosa è disponibile nella directory target.
- **Comandi slash**: usa `opencode_command(command="review", arguments=..., cwd=...)` oppure passa `command` a `opencode_run`, `opencode_resume` o `opencode_start`.
- **Code review**:
  - `opencode_review(cwd=..., mode="command")` (default) invoca il comando nativo `/review` di OpenCode supportando `uncommitted`, `commit`, `base`, `pr` e `target` (es. `"ultime 8 commit"`), con `agent="plan"` read-only.
  - `opencode_review(cwd=..., mode="custom", prompt=...)` invia invece un prompt di review personalizzato tramite `opencode_run`.
- **Skill e Plugin RPC**:
  - Passa `skills=["<skill-id>"]` a `opencode_run`, `opencode_resume`, `opencode_start`, `opencode_command` o `opencode_review` per allegare/attivare una skill OpenCode in modalità headless.
  - Usa `opencode_plugin_rpc(rpc_id, method, cwd, input_data)` per chiamare metodi RPC esposti dai plugin OpenCode.
- **Vincolo API v2**: l'esecuzione via API v2 usa il servizio condiviso (`standalone=False`) o `server_url` esplicito e non è combinabile con `worktree=True` o `standalone=True`.

## 4. Sicurezza, worktree e parallelismo

- **Parallelismo su Git**: quando lanci **due o più** `opencode_start` che modificano file nello stesso repository, imposta **sempre `worktree=true`** (o `worktree="<nome>"`) su ciascuno per isolare le modifiche (senza `command`/`skills`).
- **Permessi**: `auto_approve=true` è il default per l'esecuzione headless non interattiva (`--auto` su CLI; ruleset non interattivo su API v2). Per sole analisi o review usa `agent="plan"`.
- **Prompt lunghi**: oltre 20.000 caratteri (su CLI `opencode run`), il server salva automaticamente il prompt in un file temporaneo allegato via `--file`.

## 5. Workflow operativo consigliato

1. Se devi verificare provider, modelli, comandi, skill o plugin disponibili, chiama `opencode_health`, `opencode_models`, `opencode_commands`, `opencode_skills` o `opencode_plugins`.
2. Prepara un brief chiaro rispettando esattamente `provider`, `model`, `reasoning_effort`/`variant` o `free=true` richiesti dall'utente.
3. Esegui con `opencode_run`, `opencode_command`, `opencode_review` o `opencode_start` (più task paralleli con `worktree=true`). Per deleghe lunghe o multi-turno da isolare dal contesto principale, delega al subagente `opencode-worker`.
4. Per iterazioni sullo stesso contesto usa `opencode_resume` con `session_id` (ed eventualmente `fork=true` per esplorare alternative).
5. **Verifica sempre prima di chiudere**: controlla `ok: true`, `git diff` e i test pertinenti.
