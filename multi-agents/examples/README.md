# examples — Laboratorio pratico di Graph Engineering (`TaskBoard Mini`)

Questa cartella contiene **dieci progetti gemelli** (matrice **2 paradigmi × 5 harness**), completi di specifica, pianificazione e file di orchestrazione pronti all'uso, per provare concretamente il **Graph Engineering** e il **piano a dossier leggero** su un piccolo progetto web reale: **TaskBoard Mini**.

## Perché `TaskBoard Mini` è un buon banco di prova

**TaskBoard Mini** è una bacheca Kanban locale con backend **ASP.NET Core Minimal API (.NET 11 / `net11.0`, C#)**, test automatici **xUnit (`dotnet test`)** e interfaccia web HTML/CSS/JS vanilla servita da `wwwroot/`. È abbastanza piccola da girare in pochi minuti, ma abbastanza strutturata da mettere alla prova tutti i mattoni del Graph Engineering:

- **Ondata sequenziale iniziale (`T-01`)**: crea la soluzione `.NET 11`, i modelli, il `TaskStore` JSON e i test unitari usati da tutti gli altri ticket.
- **Fan-out parallelo su file disgiunti (`T-02` + `T-03`)**: endpoint Minimal API e frontend Kanban in `wwwroot/` possono essere sviluppati in parallelo senza toccare gli stessi file.
- **Fan-in di integrazione (`T-04`)**: cabla `Program.cs` (`MapTaskEndpoints`, `UseDefaultFiles`, `UseStaticFiles`) e aggiunge i test end-to-end con `WebApplicationFactory<Program>`.
- **Nodo deterministico (`dotnet test`)**: la verifica passa dal codice di uscita dei test xUnit, non dal giudizio soggettivo di un LLM.
- **Arco condizionale di review (`T-05 → fix → test`)**: un revisore indipendente *read-only* cerca difetti bloccanti e, se ne trova, rimanda il lavoro allo sviluppatore (con tetto massimo di tentativi).

```mermaid
flowchart TD
    S(("START")) --> T1["T-01: Solution .NET 11, TaskItem e TaskStore"]
    T1 --> T2["T-02: Minimal API Endpoints (TaskEndpoints.cs)"]
    T1 --> T3["T-03: UI Kanban vanilla (wwwroot/*)"]
    T2 --> T4["T-04: Program.cs + test E2E xUnit"]
    T3 --> T4
    T4 --> V["Verifica deterministica: dotnet test"]
    V --> T5["T-05: Review indipendente read-only"]
    T5 -->|"approved"| E(("END"))
    T5 -->|"findings & retries < 2"| FIX["Fix mirato"]
    FIX --> V
    T5 -->|"retries >= 2"| H(("ESCALATE"))
```

---

## Le 10 sottocartelle demo (matrice 2 paradigmi × 5 harness)

### A. Approccio **Graph Engineering esplicito** (flusso in codice/JSON)

| Aspetto | [`agy-web-graph/`](./agy-web-graph/TUTORIAL.md) | [`opencode-web-graph/`](./opencode-web-graph/TUTORIAL.md) | [`codex-native-web-graph/`](./codex-native-web-graph/TUTORIAL.md) | [`codex-web-graph/`](./codex-web-graph/TUTORIAL.md) | [`claude-web-graph/`](./claude-web-graph/TUTORIAL.md) |
| --- | --- | --- | --- | --- | --- |
| **Harness target** | **Google Antigravity (`agy`)** | **OpenCode** | **OpenAI Codex nativo (senza `cxo`)** | **OpenAI Codex + `cxo`** | **Claude Code** |
| **Motore del grafo** | Script Python asincrono [`workflow.py`](./agy-web-graph/workflow.py) eseguito con `run_workflow` (più variante `/swarm`) | [`PLAN.json`](./opencode-web-graph/PLAN.json) + agenti custom in `.opencode/agents/` (`orchestrator`, `developer`, `reviewer`) | Convenzioni in [`AGENTS.md`](./codex-native-web-graph/AGENTS.md) + [`PLAN.md`](./codex-native-web-graph/PLAN.md) + `.codex/agents/*.toml` | DAG canonico [`.orchestrator/plans/taskboard-v1.json`](./codex-web-graph/.orchestrator/plans/taskboard-v1.json) + `cxo plan-run` (`recommendedRoute`) + review indipendente (`fork_turns="none"`) | [`PLAN.json`](./claude-web-graph/PLAN.json) + [`CLAUDE.md`](./claude-web-graph/CLAUDE.md) + `.claude/agents/` + [`.claude/skills/dotnet-verify/SKILL.md`](./claude-web-graph/.claude/skills/dotnet-verify/SKILL.md) + [`run-graph.sh`](./claude-web-graph/run-graph.sh) |
| **Definizione dei ticket** | Fasi e nodi codificati in Python (`phase`, `parallel`, `agent`) | `phases[]` e `dependsOn[]` in [`PLAN.json`](./opencode-web-graph/PLAN.json) | Tabella manuale in [`PLAN.md`](./codex-native-web-graph/PLAN.md) | Tabella Markdown [`04-TICKET.md`](./codex-web-graph/04-TICKET.md) importabile nel JSON canonico | `phases[]` e `dependsOn[]` in [`PLAN.json`](./claude-web-graph/PLAN.json) |
| **Isolamento parallelo (`T-02` / `T-03`)** | `workspace="share"` con restituzione JSON strutturata dei file (perché i workspace dei workflow sono effimeri) | Child session isolate + plugin `@nevermore93/opencode-worktree` (opzionale) o `git worktree` | `file ownership` in chat oppure `git worktree` / `codex exec` manuali | Git worktree paralleli gestiti da `cxo worktree` con lock dell'unico integratore | Subagente `developer` con `isolation: worktree` (oppure `claude --worktree` in `run-graph.sh` / Agent Teams opzionale) |
| **Contratto di output** | `schema` JSON obbligatorio verificato dal tool `finish` | `PLAN-STATE.json` + permessi `edit: deny` per `@reviewer` | Testo libero disciplinato dai file `.codex/agents/*.toml` | `phase-report.json` validato da `plan-run advance` | `PLAN-STATE.json` + `reviewer` limitato a `tools: Read, Grep, Glob` |
| **Guardia anti-loop** | `with_budget(main, max_tokens=..., max_agents=..., max_seconds=...)` + ciclo `for` limitato | `maxReviewRounds: 2` in `PLAN.json` + modello push (zero polling) | Timeout `wait_agent` in [`.codex/config.example.toml`](./codex-native-web-graph/.codex/config.example.toml) + regole in `AGENTS.md` | `maxReportTokens`, round limitati di review e blocchi reali `full-until-blocked` | `maxReviewRounds: 2` in `PLAN.json` + ciclo `for round in 1 2` in `run-graph.sh` + monitoraggio `/cost` |

### B. Approccio **Piano di lavoro a dossier leggero** (solo Markdown strutturato)

| Aspetto | [`agy-web-dossier/`](./agy-web-dossier/README.md) | [`opencode-web-dossier/`](./opencode-web-dossier/README.md) | [`codex-native-web-dossier/`](./codex-native-web-dossier/README.md) | [`codex-cxo-web-dossier/`](./codex-cxo-web-dossier/README.md) | [`claude-web-dossier/`](./claude-web-dossier/README.md) |
| --- | --- | --- | --- | --- | --- |
| **Harness target** | **Google Antigravity (`agy`)** | **OpenCode** | **OpenAI Codex nativo (senza `cxo`)** | **OpenAI Codex + `cxo`** | **Claude Code** |
| **File di controllo** | `README.md`, `PROMPT-AVVIO.md`, `01-SPEC.md`, `02-TICKET.md`, `03-COLLAUDO.md`, `AVANZAMENTO.md` | Stesso dossier Markdown (zero file di config obbligatori) | Stesso dossier + [`.codex/config.example.toml`](./codex-native-web-dossier/.codex/config.example.toml) | Stesso dossier + comandi `cxo worktree` / `--compact` / `analytics` | Stesso dossier + [`CLAUDE.md`](./claude-web-dossier/CLAUDE.md) |
| **Differenza chiave** | Nessun `workflow.py`; Gemini coordina via `invoke_subagent` (o `/goal`) | Zero setup: child session push asincrone + routing multi-provider nativo | Setup minimo assoluto: niente `cxo` e niente agenti TOML dedicati | Niente DAG JSON precompilato, ma routing a preset (`cxo route`), worktree con lock e dashboard risparmio | Subagenti nativi con riepilogo isolato (`isolation: worktree`), revisore sola lettura e `/cost` finale |

Per capire **effort umano, consumo di token e quando preferire un approccio all'altro**, leggi [`../06-confronto-graph-engineering-vs-dossier.md`](../06-confronto-graph-engineering-vs-dossier.md).

---

## Come provarli senza sporcare questo repository

Verifica che .NET 11 SDK sia installato (`dotnet --version`). Per eseguire davvero le prove (i Git worktree richiedono un repository Git con almeno un commit iniziale), copia una delle sottocartelle in una directory di test esterna, entra nella copia e inizializza Git:

```sh
# Esempio: prova Antigravity (Graph Engineering)
cp -r agy-web-graph ../taskboard-agy-demo
cd ../taskboard-agy-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11"

# Esempio: prova OpenCode (Graph Engineering)
cp -r opencode-web-graph ../taskboard-opencode-demo
cd ../taskboard-opencode-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11"

# Esempio: prova Codex nativo (senza cxo)
cp -r codex-native-web-graph ../taskboard-codex-native-demo
cd ../taskboard-codex-native-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11"

# Esempio: prova Codex + cxo
cp -r codex-web-graph ../taskboard-codex-demo
cd ../taskboard-codex-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11"

# Esempio: prova Claude Code (Graph Engineering)
cp -r claude-web-graph ../taskboard-claude-demo
cd ../taskboard-claude-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11 (claude code)"
```

Poi apri la cartella copiata nel rispettivo harness e segui la guida locale:

- Graph Engineering: [`agy-web-graph/TUTORIAL.md`](./agy-web-graph/TUTORIAL.md) · [`opencode-web-graph/TUTORIAL.md`](./opencode-web-graph/TUTORIAL.md) · [`codex-native-web-graph/TUTORIAL.md`](./codex-native-web-graph/TUTORIAL.md) · [`codex-web-graph/TUTORIAL.md`](./codex-web-graph/TUTORIAL.md) · [`claude-web-graph/TUTORIAL.md`](./claude-web-graph/TUTORIAL.md)
- Dossier leggero: [`agy-web-dossier/README.md`](./agy-web-dossier/README.md) · [`opencode-web-dossier/README.md`](./opencode-web-dossier/README.md) · [`codex-native-web-dossier/README.md`](./codex-native-web-dossier/README.md) · [`codex-cxo-web-dossier/README.md`](./codex-cxo-web-dossier/README.md) · [`claude-web-dossier/README.md`](./claude-web-dossier/README.md)
