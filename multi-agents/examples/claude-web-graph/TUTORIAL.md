# Tutorial — Graph Engineering con Claude Code (`.NET 11`)

Questa cartella mostra come eseguire **TaskBoard Mini (ASP.NET Core Minimal API, `net11.0`)** con **Claude Code** applicando il **Graph Engineering** in tre varianti progressive: **Subagents nativi** (`PLAN.json` + `PLAN-STATE.json`), **Agent Teams** sperimentali e **DAG deterministico esterno** (`run-graph.sh` con `claude -p` e `--worktree`).

Per il quadro teorico completo leggi [`../../12-claude-code-comandi-subagenti-e-workflow.md`](../../12-claude-code-comandi-subagenti-e-workflow.md) e [`../../13-claude-code-cloud-vs-locale-e-costi.md`](../../13-claude-code-cloud-vs-locale-e-costi.md).

---

## 1. Preparazione della cartella di prova

```sh
cp -r claude-web-graph ../taskboard-claude-demo
cd ../taskboard-claude-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11 (claude code)"
dotnet --version
```

---

## 2. Modalità A — Esecuzione in TUI con Subagents nativi *(consigliata)*

Avvia **`claude`** nella cartella `taskboard-claude-demo` e invia:

> Leggi `CLAUDE.md`, `SPEC.md` e `PLAN.json`. Esegui il DAG in ordine topologico aggiornando `PLAN-STATE.json` al termine di ogni fase (unico writer: sessione principale). Esegui `T-01`, poi lancia in parallelo `T-02` e `T-03` usando il subagente `developer` (`isolation: worktree`). Integra i due rami, completa `T-04`, verifica con la skill `dotnet-verify` (`dotnet test`) e chiudi `T-05` con il subagente `reviewer` in sola lettura (massimo 2 round di fix) scrivendo `REVIEW-REPORT.md`. Non eseguire `git push`.

Perché questa modalità è efficace:
- I subagenti `developer` girano in *worktree* separati e restituiscono solo un **riepilogo compatto**, evitando di inquinare la *context window* principale.
- Il subagente `reviewer` è vincolato a **`tools: Read, Grep, Glob`** (sola lettura garantita dall'harness).
- Puoi ispezionare lo stato dei worker con **`/agents`**, alleggerire la sessione con **`/compact`** e controllare la spesa con **`/cost`**.

---

## 3. Modalità B — Variante sperimentale con Agent Teams

Se vuoi sperimentare il coordinamento **peer-to-peer** tra teammate paralleli *(consuma più token dei subagenti con riepilogo)*:

```bash
# Linux / macOS
export CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1
claude

# Windows PowerShell
$env:CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = "1"
claude
```

Poi invia al team lead:

> Crea un Agent Team per completare TaskBoard Mini secondo `SPEC.md` e `PLAN.json`:
> - `backend`: possiede solo i file C# di modello, `TaskStore` e endpoint Minimal API (`T-01`, `T-02`, `Program.cs`).
> - `frontend`: possiede solo `src/TaskBoard.Api/wwwroot/*` (`T-03`) e si coordina con `backend` sui contratti JSON.
> - `qa`: scrive i test xUnit (`TaskStoreTests`, `TaskApiTests`, `TaskBoardE2ETests`) e verifica `dotnet test`.
> Chiudi quando `dotnet test` è verde e scrivi `REVIEW-REPORT.md`.

---

## 4. Modalità C — DAG deterministico esterno (`run-graph.sh`)

Quando vuoi che il grafo viva **nel codice della shell** (processi OS separati, exit code verificati da `set -euo pipefail`, zero affidamento alla memoria del modello):

```sh
chmod +x run-graph.sh
./run-graph.sh
```

> **Nota**: verifica i nomi dei branch generati da `claude --worktree` nel tuo ambiente prima del `git merge` nella Fase 3. Esegui sempre lo script su una copia dedicata del repository.

---

## 5. Ripresa cross-session

Se chiudi la sessione e ne apri una nuova:

> Leggi `CLAUDE.md`, `PLAN.json`, `PLAN-STATE.json` e `SPEC.md`, poi riprendi esattamente dalla prima fase non completata.

---

## 6. Verifica finale

```sh
dotnet test
dotnet run --project src/TaskBoard.Api
```

Controlla `REVIEW-REPORT.md` per l'esito dei criteri `AC-01..AC-06` e lancia `/cost` nella TUI per annotare la spesa effettiva della prova.
