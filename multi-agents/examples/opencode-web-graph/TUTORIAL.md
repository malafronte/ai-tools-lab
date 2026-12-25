# Tutorial — Graph Engineering con OpenCode (`.NET 11`)

Questa cartella mostra come eseguire **TaskBoard Mini (ASP.NET Core Minimal API, `net11.0`)** usando **solo OpenCode**: agenti custom in `.opencode/agents/`, child session asincrone (modello push, zero polling), DAG esplicito in [`PLAN.json`](./PLAN.json) e stato cross-session in `PLAN-STATE.json`.

Per approfondire i plugin consigliati dell'ecosistema OpenCode leggi [`../../../opencode/02-plugin-consigliati-multi-agente.md`](../../../opencode/02-plugin-consigliati-multi-agente.md).

---

## 1. Preparazione della cartella di prova

```sh
cp -r opencode-web-graph ../taskboard-opencode-demo
cd ../taskboard-opencode-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11 (opencode)"
dotnet --version
```

*(Facoltativo)* Se vuoi assegnare modelli diversi ai ruoli (es. modello potente a `orchestrator` e modello economico a `developer`), aggiungi la chiave `model:` nel frontmatter di `.opencode/agents/developer.md` e `.opencode/agents/reviewer.md`.

---

## 2. Esecuzione con l'agente `orchestrator`

Apri `taskboard-opencode-demo` in OpenCode, seleziona l'agente primary **`orchestrator`** (tasto `Tab`) e invia:

> Esegui il DAG definito in `PLAN.json` rispettando `SPEC.md` (`.NET 11` / `net11.0`). Aggiorna `PLAN-STATE.json` alla chiusura di ogni ondata. Lancia `T-02` e `T-03` in parallelo su `@developer`, verifica `dotnet test` dopo `T-04` e chiudi con `@reviewer` in sola lettura (max 2 round di fix) scrivendo `REVIEW-REPORT.md`. Non eseguire `git push`.

Grazie al modello **push/event-driven** nativo di OpenCode, il parent non consuma turni di polling mentre `T-02` e `T-03` girano in background.

---

## 3. Opzione isolamento forte con Git worktree

Per isolare fisicamente `T-02` e `T-03` sul filesystem hai due strade:

1. **Con plugin**: decommenta `"@nevermore93/opencode-worktree"` in [`opencode.jsonc`](./opencode.jsonc) (oppure lancia `opencode plugin add @nevermore93/opencode-worktree`).
2. **Manuale con `git worktree` + `opencode run`** (dopo aver committato `T-01` su `main`):

```sh
git worktree add .opencode/worktrees/T-02 -b task/T-02 main
git worktree add .opencode/worktrees/T-03 -b task/T-03 main

opencode run -C .opencode/worktrees/T-02 "Leggi SPEC.md e implementa solo T-02 (.NET 11)."
opencode run -C .opencode/worktrees/T-03 "Leggi SPEC.md e implementa solo T-03 (wwwroot/*)."

git merge --no-ff task/T-02 -m "feat(api): implementa endpoint Minimal API T-02"
git merge --no-ff task/T-03 -m "feat(ui): implementa bacheca Kanban T-03"
git worktree remove .opencode/worktrees/T-02
git worktree remove .opencode/worktrees/T-03
```

---

## 4. Ripresa cross-session

Se chiudi la sessione e ne apri una nuova:

> Leggi `PLAN.json`, `PLAN-STATE.json` e `SPEC.md`, poi riprendi esattamente dalla prima ondata non completata seguendo le regole dell'agente `orchestrator`.

---

## 5. Verifica finale

```sh
dotnet test
dotnet run --project src/TaskBoard.Api
```

Controlla `REVIEW-REPORT.md` per verificare tutti i criteri `AC-01..AC-06`.
