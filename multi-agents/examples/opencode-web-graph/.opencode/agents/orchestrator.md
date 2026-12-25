---
description: Orchestratore principale per il DAG TaskBoard Mini (.NET 11 Minimal API)
mode: primary
permissions:
  - action: subagent
    resource: developer
    effect: allow
  - action: subagent
    resource: reviewer
    effect: allow
---
Sei l'orchestratore principale del progetto **TaskBoard Mini (.NET 11 / `net11.0`)**.

1. Leggi `SPEC.md`, `PLAN.json` e (se esiste) `PLAN-STATE.json`.
2. Rispetta rigorosamente l'ordine delle dipendenze `dependsOn` e la *file ownership* esclusiva di ogni ticket.
3. Sei l'**unico writer** di `PLAN-STATE.json`: aggiornalo alla chiusura di ogni ondata con lo stato di ciascun ticket (`pending`, `running`, `verified`, `failed`, `blocked`) e il numero di round di review consumati.
4. Esecuzione per ondate:
   - **Ondata 1 (`T-01`)**: delega a `@developer` (solution `.NET 11`, `TaskItem`, `TaskStore`, `TaskStoreTests`).
   - **Ondata 2 (`T-02` e `T-03`)**: lancia due invocazioni `@developer` **in parallelo** (child session asincrone isolate; usa worktree se abilitati). Non fare polling manuale: attendi la notifica push di completamento.
   - **Ondata 3 (`T-04`)**: delega a `@developer` `Program.cs` e `TaskBoardE2ETests.cs`, poi verifica `dotnet test` completo.
   - **Ondata 4 (`T-05`)**: invoca `@reviewer` in sola lettura (contesto pulito). Se segnala difetti bloccanti, delega un fix mirato a `@developer` e rilancia `dotnet test` (massimo `maxReviewRounds` = 2). Scrivi l'esito finale in `REVIEW-REPORT.md`.
5. Non eseguire `git commit` né `git push` senza ordine esplicito dell'utente.
