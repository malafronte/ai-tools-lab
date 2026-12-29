# 04 — Cosa aggiungono `cxo` a Codex e i plugin `agy/plugins` ad Antigravity

Questo documento completa il quadro chiarendo il ruolo esatto di due estensioni reali già presenti nel repository:

- [`codex/codex-orchestrator` (`cxo` 4.0.0)](../codex/codex-orchestrator/README.md) — **estensione intra-harness** costruita *per* Codex.
- [`agy/plugins`](../agy/README.md) (`codex-orchestrator` e `opencode-orchestrator`) — **ponti cross-harness MCP** costruiti *per* Antigravity.

---

## Parte 1 — Cosa aggiunge `cxo` (v4.0.0) a Codex

Codex CLI offre di serie subagenti in-session (`spawn_agent`), delega annidata (`multi_agent_v2`) e supporto a `--worktree`. `cxo` trasforma queste primitive in un **sistema di orchestrazione snello, prevedibile e misurato**, senza blocchi né cerimonie in chat.

### Confronto rapido: Codex nativo vs Codex + `cxo` 4.0.0

| Area | Codex CLI nativo | Con `codex-orchestrator` (`cxo`) 4.0.0 |
| --- | --- | --- |
| **Scelta modello ed effort** | Manuale o configurazione statica in TOML | **3 preset** (`openai`, `hybrid`, `external`) + fasce personalizzabili (`fast`, `standard`, `strong`, `escalation`) e `cxo route` in sola lettura |
| **Provider esterni** | Configurazione manuale su `codex-router` | Supporto diretto `<provider>/<modello>` nei preset `hybrid`/`external`, con fallback automatici e zero consensi stratificati interni |
| **Piani multi-ticket** | Gestiti conversazionalmente nella chat | **DAG persistente** (`cxo plan-run validate/import/next/advance`) con `recommendedRoute`, coordinatori di fase (`maxDepth: 2`, `fork_turns="none"`) e `flat-fallback` automatico a `1` |
| **Coordinamento in chat** | Promemoria manuali | Hook `UserPromptSubmit` in **sola lettura** (zero scritture su disco, zero SQLite), **3 skill** (`orchestrate`, `setup`, `analytics`), anti-polling e output sobrio + `--compact` |
| **Git worktree paralleli** | `--worktree` manuale per singola run | **`cxo worktree`** con `preflight`, `merge-check --into=BRANCH`, `merge --into=BRANCH --confirm` sotto lock esclusivo, `merge_conflict` non distruttivo e zero operazioni remote |
| **Qualità e review** | Review manuale o prompt ad hoc | Ruolo **`review`** dedicato che forza sempre la delega con contesto pulito (`fork_turns="none"`), scalabile su `strong` (`medium`) o `escalation` (`high`/`--escalate`) |
| **Osservabilità e costi** | Nessuna dashboard di risparmio integrata | **Dashboard locale `127.0.0.1`** su SQLite v5, listini sincronizzabili da OpenRouter, suddivisione per provider ed esclusione automatica di `codex-auto-review` |

### I 6 pilastri aggiunti da `cxo` v4.0.0

1. **Un solo concetto di configurazione (Preset):** scegli `openai`, `hybrid` o `external` (oppure personalizza singole fasce con `cxo preset set`, che passa automaticamente a `preset: "custom"`). Il preset è già l'autorizzazione esplicita dell'utente (vedi [`../codex/codex-orchestrator/docs/preset-e-modelli.md`](../codex/codex-orchestrator/docs/preset-e-modelli.md)).
2. **Routing unificato e hook in sola lettura:** il modulo puro `routing.mjs` decide tra `direct` e `delegate` sia nella chat diretta (`cxo route`) sia nei piani (`plan-run.mjs`). L'hook `UserPromptSubmit` non scrive su disco, non apre SQLite e non chiama `codex app-server`.
3. **Orchestrazione multi-ticket a DAG (`plan-run`):** automatizza il calcolo delle ondate parallele, espone `recommendedRoute` per ogni ticket pronto e supporta gerarchia a profondità massima `2` (`Root → Coordinatore di fase → Worker`) con `flat-fallback` automatico a `1` (vedi [`../codex/codex-orchestrator/docs/piani-e-worktree.md`](../codex/codex-orchestrator/docs/piani-e-worktree.md)).
4. **Worktree manager con lock dell'integratore:** protegge il working tree locale, serializza i merge sotto lock esclusivo (`--into=main --confirm`) e preserva integralmente i branch in caso di conflitto, senza mai eseguire `git push`.
5. **Review indipendente a contesto pulito:** sostituisce il vecchio motore rigido `review-loop` della 3.x con il ruolo `review` (`fork_turns="none"`), usabile sia come singola verifica sia come ciclo iterativo leggero guidato da prompt (vedi [`../codex/codex-orchestrator/docs/esempi-e-faq.md`](../codex/codex-orchestrator/docs/esempi-e-faq.md)).
6. **Dashboard locale disaccoppiata:** preserva lo storico SQLite v5 esistente, misura i risparmi per provider (`openai`, `deepseek`, `opencode-go`, `openrouter`, `codex-router`, ecc.) ed esclude automaticamente `codex-auto-review` (vedi [`../codex/codex-orchestrator/docs/dashboard.md`](../codex/codex-orchestrator/docs/dashboard.md)).

---

## Parte 2 — Cosa aggiungono i plugin `agy/plugins` ad Antigravity

I plugin in [`../agy/plugins/`](../agy/README.md) **non** sostituiscono i subagenti, lo `/swarm` o i workflow Python nativi di Antigravity: svolgono un ruolo diverso e complementare. Sono **ponti MCP cross-harness** che permettono ad Antigravity di agire da **meta-orchestratore** delegando singoli task alle CLI locali di **OpenAI Codex** e **OpenCode**.

Entrambi i plugin rispettano le interfacce ufficiali di Antigravity (`plugin.json`, server MCP `stdio` lanciati con `uv run --quiet`, Skill, subagente proxy dedicato e Rule `AGENTS.md`), senza modificare il runtime né accedere a credenziali di Antigravity.

### Confronto dei due plugin

| Caratteristica | `agy/plugins/codex-orchestrator` | `agy/plugins/opencode-orchestrator` |
| --- | --- | --- |
| **CLI orchestrata** | OpenAI Codex CLI (`codex exec --json`) | OpenCode CLI (`opencode run --format json`) |
| **Tool MCP esposti** | **9** (`health`, `run`, `resume`, `review`, `start`, `status`, `result`, `cancel`, `list_jobs`) | **17** (`health`, `models`, `agents`, `sessions`, `commands`, `skills`, `plugins`, `plugin_rpc`, `command`, `run`, `resume`, `review`, `start`, `status`, `result`, `cancel`, `list_jobs`) |
| **Controllo modello/effort** | `model`, `reasoning_effort`, `profile`, `--oss` (`ollama`/`lmstudio`) | `provider`, `model`, `reasoning_effort`/`variant` (`provider/model#variant`), `provider_aliases` |
| **Modelli gratuiti** | — | Supporto nativo `free=true` / `preset="free"` con discovery live (`opencode_models`) e fallback in `config.json` |
| **Comandi slash, skill e plugin headless** | — | Sì: invocazione di `/review`, `/init`, `/goal`, skill e RPC plugin via `opencode_command` / `opencode_review(mode="command")` |
| **Subagente proxy** | `codex-worker` (isola iterazioni multi-turno dal contesto principale) | `opencode-worker` (isola iterazioni multi-turno dal contesto principale) |
| **Parallelismo Git** | `worktree=true` su `codex_start` | `worktree=true` o `worktree="<nome>"` su `opencode_start` |
| **Sicurezza** | Sandbox `workspace-write` o `read-only` (mai `danger-full-access` senza ordine esplicito) | Autenticazione delegata alla CLI OpenCode locale; esecuzione solo locale `stdio` |

### Architettura combinata con Antigravity

```mermaid
flowchart TD
    U["Utente"] --> AGY["Antigravity (Meta-orchestratore)"]
    AGY --> NAT["Orchestrazione nativa agy (subagenti, /swarm, run_workflow)"]
    AGY --> P1["MCP: codex-orchestrator (9 tool)"]
    AGY --> P2["MCP: opencode-orchestrator (17 tool)"]
    P1 -->|"codex exec --json (--worktree)"| CX["Codex CLI"]
    P2 -->|"opencode run --format json (--worktree)"| OC["OpenCode CLI"]
    CX --> RES["Diff, session_id/thread_id e test verificati dal parent"]
    OC --> RES
```

---

## Parte 3 — Matrice decisionale: cosa usare e dove resta spazio per nuovi plugin

Prima di progettare un nuovo plugin (ad esempio per OpenCode), conviene verificare quale livello copre già il problema:

| Esigenza | Soluzione già esistente | Spazio reale per un nuovo plugin? |
| --- | --- | --- |
| Subagenti asincroni isolati e routing multi-provider | **OpenCode nativo** | No, sarebbe ridondante |
| Team multi-modello *batteries-included* in OpenCode | **`oh-my-opencode`** / **`opencode-swarm`** | Basso, salvo esigenze specifiche |
| Orchestrazione programmatica in Python con schema JSON e budget | **Antigravity `run_workflow`** | No, già nativo |
| Delega da Antigravity a Codex CLI / OpenCode CLI | **`agy/plugins`** (`codex-orchestrator`, `opencode-orchestrator`) | No, già coperto via MCP |
| Preset multi-provider + `cxo route` read-only + DAG `plan-run` + worktree lock + dashboard in Codex | **`cxo` 4.0.0** | No, già implementato |
| **DAG persistente + Git worktree lock + dashboard costi/risparmio in OpenCode** | Non presente in forma integrata nel core di OpenCode né come adattatore di `cxo` | **Sì — adattatore sottile TS che riusa i subagenti nativi di OpenCode e il core agnostico (DAG, worktree, pricing/analytics) di `cxo`** |
