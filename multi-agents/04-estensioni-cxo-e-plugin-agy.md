# 04 — Cosa aggiungono `cxo` a Codex e i plugin `agy/plugins` ad Antigravity

Questo documento completa il quadro chiarendo il ruolo esatto di due estensioni reali già presenti nel repository:

- [`codex/codex-orchestrator` (`cxo` 3.1.1)](../codex/codex-orchestrator/README.md) — **estensione intra-harness** costruita *per* Codex.
- [`agy/plugins`](../agy/README.md) (`codex-orchestrator` e `opencode-orchestrator`) — **ponti cross-harness MCP** costruiti *per* Antigravity.

---

## Parte 1 — Cosa aggiunge `cxo` (v3.1.1) a Codex

Codex CLI offre di serie subagenti in-session (`spawn_agent`), delega annidata (`multi_agent_v2`) e supporto a `--worktree`. `cxo` trasforma queste primitive in un **sistema di orchestrazione governato, misurato e sicuro**.

### Confronto rapido: Codex nativo vs Codex + `cxo` 3.1.1

| Area | Codex CLI nativo | Con `codex-orchestrator` (`cxo`) 3.1.1 |
| --- | --- | --- |
| **Scelta modello ed effort** | Manuale o configurazione statica in TOML | Profilo **Adaptive** (L0–L7 da `complessità + rischio + incertezza`) + apprendimento storico |
| **Decisione delega sì/no** | Rimessa al giudizio del prompt | **Smart Delegation** deterministica: delega solo se il beneficio netto di contesto è ≥ 1500 token |
| **Provider esterni e privacy** | Non gestisce una trust matrix integrata | Policy per sensibilità (`public`, `private`, `sensitive`, `--sensitive` forza rischio 2) e preset (`openai-only`, `daily`, `flash-first`, `external-only`) |
| **Piani multi-ticket** | Gestiti conversazionalmente nella chat | **DAG persistente** (`cxo plan-run validate/import/next/advance`) + **Opzione 2** (coordinatori di fase con `fork_turns="none"` e `flat-fallback`) |
| **Coordinamento e stato** | `wait_agent` / mailbox `v2` e notifiche asincrone (con rischio di polling a turni LLM se non disciplinato) | Protocollo **anti-polling**, telemetria `waitTurns`, lotti atomici/idempotenti (`submit-batch`, `event-batch`) e output `--compact` |
| **Git worktree paralleli** | `--worktree` manuale per singola run | **`cxo worktree`** con `preflight`, `merge-check`, `merge` sotto lock esclusivo, `merge_conflict` non distruttivo, zero operazioni remote e fallback `logical-file-locks` |
| **Qualità e convergenza** | Review manuale o prompt ad hoc | **Protocollo H1/H2** + **Automatic Review Loop** multi-round (snapshot `snapshot_sealed`, revisore indipendente, triage per ID difetto, `final_checked`) |
| **Osservabilità e costi** | Nessuna dashboard di risparmio integrata | **Dashboard locale `127.0.0.1`** su SQLite, listini sincronizzabili da OpenRouter, baseline dinamiche, vista *Lavoro in corso*, copertura costi e telemetria worker |

### I 6 pilastri aggiunti da `cxo`

1. **Motore Adaptive e Smart Delegation**: valuta ogni Task Unit sommando `complessità + rischio + incertezza` (vedi [`../codex/codex-orchestrator/PIANO.md`](../codex/codex-orchestrator/PIANO.md)), sceglie il livello L0–L7 in base ai permessi e decide in modo deterministico tra `direct`, `delegate`, `split` e `blocked`.
2. **Governance dei provider esterni e fiducia**: consente di mescolare modelli OpenAI e modelli esterni economici (es. DeepSeek Flash per i task semplici) senza mai esporre materiale sensibile a provider non autorizzati.
3. **Orchestrazione multi-ticket a DAG + Opzione 2**: automatizza il calcolo delle ondate parallele e l'uso di coordinatori di fase a contesto pulito, con degrado automatico `flat-fallback` quando `multi_agent_v2` non è disponibile (vedi [`../codex/codex-orchestrator/docs/orchestrazione-avanzata.md`](../codex/codex-orchestrator/docs/orchestrazione-avanzata.md)).
4. **Worktree manager con lock dell'integratore**: protegge il working tree sporco dell'utente, serializza i merge sotto lock esclusivo e preserva integralmente i branch in caso di conflitto (vedi [`../codex/codex-orchestrator/docs/worktree-paralleli.md`](../codex/codex-orchestrator/docs/worktree-paralleli.md)).
5. **Supervisione H1/H2 e Automatic Review Loop**: porta un lavoro fino alla convergenza verificata su snapshot congelati, con escalation mirata sul singolo difetto che fallisce una controprova (vedi [`../codex/codex-orchestrator/AUTOMATIC-REVIEW-LOOP.md`](../codex/codex-orchestrator/AUTOMATIC-REVIEW-LOOP.md)).
6. **Dashboard locale e analytics del risparmio**: rende misurabili i costi e il risparmio nelle tre modalità (*Solo OpenAI*, *Ibrida*, *Solo Esterni*) con telemetria dedicata su `waitTurns`, `coordinatorTurns`, `rootTurns` e `workerTurns`.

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
| DAG persistente + worktree lock + trust policy + Review Loop in Codex | **`cxo` 3.1.1** | No, già implementato |
| **DAG persistente + Git worktree lock + trust policy privacy + dashboard costi/risparmio in OpenCode** | Non presente in forma integrata nel core di OpenCode né come adattatore di `cxo` | **Sì — adattatore sottile TS che riusa i subagenti nativi di OpenCode e il core agnostico (DAG, worktree, pricing/analytics) di `cxo`** |
