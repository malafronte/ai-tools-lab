# opencode — Guida ai plugin multi-agente, orchestrazione e worktree

Questa cartella spiega **come funziona il sistema di plugin e agenti custom di OpenCode** e quali estensioni installare per ottenere capacità di orchestrazione comparabili a **Google Antigravity (`agy`)** e **OpenAI Codex (+ `cxo`)**, dichiarando con trasparenza ciò che è coperto e ciò che oggi resta scoperto.

---

## Mappa dei documenti

| Documento | Contenuto |
| --- | --- |
| [`01-come-funzionano-i-plugin-opencode.md`](./01-come-funzionano-i-plugin-opencode.md) | I 3 modi di installare e caricare plugin (`opencode plugin add`, `opencode.jsonc`, `.opencode/plugins/`), hook TypeScript con `@opencode/plugin` e agenti custom Markdown in `.opencode/agents/*.md` |
| [`02-plugin-consigliati-multi-agente.md`](./02-plugin-consigliati-multi-agente.md) | Schede tutoriali dei 5 plugin/famiglie più utili (`oh-my-opencode`, `opencode-swarm`, `OAK`, plugin worktree, `opencode-subagent-tools`), esempi d'uso e 3 ricette pronte senza sovrapposizioni |
| [`03-workflow-pratici-con-plugin.md`](./03-workflow-pratici-con-plugin.md) | Esempi operativi completi di **dossier e Graph Engineering tramite plugin**: `oh-my-opencode` (`Prometheus` → `/start-work` e `ulw`), `opencode-swarm` (`/swarm`, `/hive`, `swarmmail`, `/handoff`) e plugin Git worktree |

---

## Tabella di parità trasparente: OpenCode + plugin vs Antigravity vs Codex + `cxo`

| Funzionalità | OpenCode (nativo + plugin consigliati) | Google Antigravity (`agy`) | OpenAI Codex + `cxo` 3.1.1 |
| --- | --- | --- | --- |
| **Subagenti asincroni isolati** | **Nativo** (child session in background, push/event-driven) | **Nativo** (`invoke_subagent` con wakeup reattivo) | `spawn_agent` + `wait_agent` / mailbox `v2` |
| **Routing multi-provider / multi-modello** | **Nativo** (qualsiasi provider configurato per singolo agente) | Tier `Model` (`flash_lite`/`flash`/`pro`) + Plan/Execute dual-phase | Preset `cxo` + provider esterni autorizzati |
| **Swarm / ruoli predefiniti** | Plugin: **`oh-my-opencode`** (`-slim`), **`opencode-swarm`** | **Nativo** (`/swarm` su message board) | `cxo` + coordinatori di fase (Opzione 2) |
| **Stato persistente / DAG cross-session** | Plugin: **`opencode-swarm`** (`.hive/`), **`OAK`**, oppure `PLAN.json` + agenti custom | Workflow Python **`run_workflow`** + variabili/stato | **`cxo plan-run`** (DAG validato, `.state.json`) |
| **Git worktree paralleli** | Plugin: **`@nevermore93/opencode-worktree`**, **`@tmegit/opencode-worktree-session`** (più SDK nativo `opencode.worktree.create()`) | **`workspace: "share" | "branch"`** nativo | **`cxo worktree`** (lock unico integratore, `merge-check`, fallback non Git) |
| **Review read-only a contesto pulito** | **Nativo** (`.opencode/agents/reviewer.md` con `edit: deny`) | Subagente / `agent(..., role="Reviewer")` | **Automatic Review Loop** su snapshot sigillati |
| **Smart Delegation a soglia token** | **Assente** *(manuale nel prompt o in plugin custom)* | Dual-phase Plan/Execute + `with_budget` | **Presente** (soglia netta ≥ 1500 token) |
| **Policy trust privacy per provider** | **Assente** *(configurazione manuale dei provider)* | Selezione tier e permessi harness | **Presente** (`public`/`private`/`sensitive`, `--sensitive`) |
| **Dashboard locale costi e risparmio** | **Assente** *(nessun equivalente integrato di serie)* | `tokens_used()` nei workflow Python | **Presente** (SQLite locale, listini OpenRouter, baseline dinamiche) |

---

## Collegamenti alla sezione `multi-agents`

- [`../multi-agents/README.md`](../multi-agents/README.md) — indice generale di orchestrazione e Graph Engineering.
- [`../multi-agents/01-harness-nativi-confronto.md`](../multi-agents/01-harness-nativi-confronto.md) — confronto nativo tra OpenCode, Codex e Antigravity.
- [`../multi-agents/11-opencode-comandi-skill-plugin-e-modelli.md`](../multi-agents/11-opencode-comandi-skill-plugin-e-modelli.md) — guida approfondita a slash commands TUI, `opencode run`/`serve`, Custom Commands, Skills e costi multi-provider.
- [`../multi-agents/examples/README.md`](../multi-agents/examples/README.md) — laboratorio **TaskBoard Mini (.NET 11 Minimal API)**, con le due demo dedicate a OpenCode: [`opencode-web-graph/`](../multi-agents/examples/opencode-web-graph/TUTORIAL.md) e [`opencode-web-dossier/`](../multi-agents/examples/opencode-web-dossier/README.md).
