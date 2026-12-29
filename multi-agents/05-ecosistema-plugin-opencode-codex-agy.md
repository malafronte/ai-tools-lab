# 05 — Ecosistema dei plugin più importanti per OpenCode, Codex e Antigravity

Questo documento raccoglie e confronta i **plugin e gli harness di estensione più rilevanti** per gestire orchestrazione multi-agente, piani a DAG, Git worktree paralleli, review loop e integrazione cross-harness su **OpenCode**, **OpenAI Codex** e **Google Antigravity (`agy`)**.

---

## Mappa per categoria

| Categoria | OpenCode | OpenAI Codex | Google Antigravity (`agy`) |
| --- | --- | --- | --- |
| **Orchestrazione / Swarm *batteries-included*** | `oh-my-opencode` (`-slim`), `opencode-workspace` | `oh-my-codex` (OMX), `codex-swarm` | `oh-my-antigravity` (OmA), `Virtual Tech Company` |
| **DAG / Stato persistente** | `opencode-swarm` (The Hive), `OAK` | `codex-orchestrator` (`cxo` 4.0.0), `codex-swarm` | Workflow nativo `run_workflow` + `LitGravity` |
| **Git Worktree e isolamento** | `opencode-worktree`, `opencode-worktree-session` | `cxo worktree` (in `cxo` 4.0.0) | `multi-agent-ops` (`Workspace: "branch"`), nativo `share`/`branch` |
| **Metodologia e Review** | `OAK`, `opencode-subagent-tools` | `Superpowers` per Codex, `cxo` ruolo `review` (`fork_turns="none"`) | `oh-my-antigravity` (verifica 4 fasi), skill `/review` |
| **Ponti cross-harness (MCP)** | — | — | `agy/plugins/codex-orchestrator`, `agy/plugins/opencode-orchestrator` |
| **Costi e analytics** | — *(spazio per adattatore)* | `cxo` 4.0.0 (3 preset, `cxo route`, dashboard) | Dual-phase Plan/Execute nativo + budget `with_budget` |

---

## 1. Plugin per OpenCode

OpenCode dispone già di subagenti asincroni nativi e routing multi-provider: i plugin di community si concentrano soprattutto su ruoli predefiniti, stato persistente, isolamento dei worktree e controllo operativo dei subagenti.

| Plugin | Cosa fa | Punti di forza |
| --- | --- | --- |
| **`oh-my-opencode`** (e **`oh-my-opencode-slim`**) | Harness *batteries-included* che trasforma OpenCode in un team multi-modello preconfigurato | Ruoli specializzati (*Sisyphus*, *Prometheus*, *Atlas*, *Oracle*), routing multi-modello, tool LSP/AST e modalità parallela `ultrawork`/`ulw`; la variante `-slim` riduce il consumo di token |
| **`opencode-swarm`** (con **`swarm-tools`**) | Orchestrazione *hub-and-spoke* orientata a task paralleli e coordinamento tra worker | **The Hive** (issue tracker Git locale in `.hive/` persistente tra sessioni), **Swarm Mail** (messaggistica + *file reservation* cooperativo) e **Hivemind** (memoria semantica) |
| **`opencode-agent-orchestration-kit` (OAK)** | Kit strutturato per workflow di ingegneria del software a fasi | Separa ricerca, specifica, implementazione, review e validazione con stato durevole e confini di sicurezza local-first |
| **`opencode-workspace` / `kdco-workspace`** | Bundle curato di agenti, delega e MCP pronti all'uso | Unisce orchestratori `plan`/`build`/`explore`, plugin di delega, MCP integrati e permessi espliciti per evitare modifiche distruttive |
| **`opencode-worktree`** e **`opencode-worktree-session`** | Isolamento automatico delle sessioni in Git worktree dedicati (`.opencode/worktrees/`) | Previene collisioni tra agenti paralleli, gestisce branch/cleanup automatico e si integra con il namespace SDK nativo `opencode.worktree.create()` |
| **`opencode-subagent-tools`** | Utility di controllo operativo sui subagenti in esecuzione | Consente di elencare, ispezionare, mettere in coda, pilotare o cancellare task dei subagenti attivi |

Per la guida tutoriale passo-passo su come installare, configurare (`opencode.jsonc`) e combinare questi plugin in OpenCode vedi [`../opencode/02-plugin-consigliati-multi-agente.md`](../opencode/02-plugin-consigliati-multi-agente.md).

---

## 2. Plugin e framework per OpenAI Codex

Su Codex CLI, oltre a `spawn_agent`, `multi_agent_v2` e `--worktree`, si sono affermati quattro approcci principali:

| Plugin / Framework | Cosa fa | Punti di forza |
| --- | --- | --- |
| **`codex-orchestrator` (`cxo` 4.0.0)** *([in questo repository](../codex/codex-orchestrator/README.md))* | Sistema snello di orchestrazione, routing a preset e misurazione per Codex | **3 preset** (`openai`, `hybrid`, `external`), `cxo route` e hook `UserPromptSubmit` in sola lettura, DAG `plan-run` con `recommendedRoute` (coordinatori di fase `maxDepth: 2` / `flat-fallback`), `cxo worktree` con lock esclusivo, review indipendente (`fork_turns="none"`) e dashboard locale costi/risparmio |
| **`oh-my-codex` (OMX)** | Layer di orchestrazione e workflow per Codex CLI | Ruoli specializzati, modalità `autopilot`/`ultrawork`/`swarm`/`pipeline`, stato persistente in `.omx/`, hook e HUD di avanzamento |
| **`codex-swarm`** | Orchestrazione di flotte parallele di istanze Codex CLI | Scompone specifiche in DAG o code di task eseguiti in parallelo su Git worktree o container isolati |
| **Superpowers per Codex** *(porting di `obra/superpowers` via `~/.agents/skills/`)* | Framework metodologico basato su skill per lo sviluppo disciplinato | Impone flusso strutturato: brainstorming → pianificazione → TDD → esecuzione subagent-driven → code review |

---

## 3. Plugin per Google Antigravity (`agy`)

Antigravity integra già nativamente subagenti gestiti, `/swarm` e `run_workflow` in Python; l'ecosistema di plugin punta quindi a **estenderlo verso altri harness**, aggiungere **safety gate** e confezionare **workflow/personas pronti all'uso**.

| Plugin / Risorsa | Cosa fa | Punti di forza |
| --- | --- | --- |
| **`agy/plugins/codex-orchestrator`** *([in questo repository](../agy/README.md))* | Ponte MCP `stdio` ufficiale da Antigravity verso **OpenAI Codex CLI** | **9 tool MCP**, selezione `model`/`reasoning_effort`/`profile`/`--oss` (`ollama`/`lmstudio`), sandbox `workspace-write`/`read-only`, subagente proxy `codex-worker` e `worktree=true` |
| **`agy/plugins/opencode-orchestrator`** *([in questo repository](../agy/README.md))* | Ponte MCP `stdio` ufficiale da Antigravity verso **OpenCode CLI** | **17 tool MCP** (inclusi comandi slash `/review`/`/init`/`/goal`, skill e plugin headless), routing `provider/model#variant`, supporto nativo modelli gratuiti (`free=true` / `preset="free"`), subagente proxy `opencode-worker` e `worktree=true|<nome>` |
| **`oh-my-antigravity` (OmA)** | Harness multi-agente e verifiche strutturate per Antigravity | Personas orchestratrici che coordinano senza modificare direttamente i sorgenti, skill di dominio, hook engine Python e protocollo di verifica in 4 fasi |
| **`multi-agent-ops`** | Plugin di workflow orientato a sicurezza e *loop engineering* | Isolamento parallelo su `Workspace: "branch"`, abbinamento worker/verifier e limiti rigidi di round sui loop `/swarm` per evitare sprechi di token |
| **`LitGravity`** e **`Virtual Tech Company`** | Plugin di continuità di sessione e *studio* multi-agente | Handoff automatico tra sessioni (`LitGravity`), contratti bloccati, Git worktree isolati e QA parallelo (`Virtual Tech Company`) |
| **Cataloghi community** *(es. `awesome-antigravity-plugins`)* | Raccolte curate di estensioni `agy` | Server MCP, sidecar UI, HUD desktop e statusline CLI per osservabilità e produttività |

---

## 4. Come scegliere senza sovrapporre livelli

1. **Non installare due orchestratori «totali» insieme** sullo stesso harness (ad esempio `oh-my-opencode` e `opencode-swarm` attivi con gli stessi ruoli sovrapposti, oppure due harness di planning concorrenti su Codex): creano prompt in conflitto, duplicazione dei ruoli e consumo inutile di token.
2. **Separa i tre strati**: scegli **un** livello di *esecuzione/ruoli* (es. nativo o `oh-my-*`), **un** livello di *isolamento* (Git worktree) e **un** livello di *governance/osservabilità* (budget, trust policy, costi e review loop).
3. **Usa le primitive native dove bastano**: su Antigravity `run_workflow` e `/swarm` coprono già gran parte della coordinazione senza plugin aggiuntivi; su OpenCode il routing multi-provider e le child session asincrone sono già built-in.
4. **Usa i ponti MCP (`agy/plugins`) per la sinergia cross-harness**: quando vuoi combinare i punti di forza di più strumenti (ad esempio pianificazione/orchestrazione in Antigravity, worker specializzati su Codex CLI o modelli `free` su OpenCode CLI) senza duplicare credenziali né infrangere i confini dei singoli runtime.
