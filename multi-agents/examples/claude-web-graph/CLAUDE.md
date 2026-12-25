# CLAUDE.md — TaskBoard Mini (Graph Engineering)

## Ruolo e contratto del grafo
- Il grafo dei ticket e le dipendenze vivono in **`PLAN.json`**; i requisiti tecnici e la *file ownership* esclusiva vivono in **`SPEC.md`**.
- La sessione principale coordina le fasi in ordine topologico ed è l'**unico writer** di **`PLAN-STATE.json`** (stato persistente cross-session).
- Stack esclusivo: **ASP.NET Core Minimal API (.NET 11 / `net11.0`, C#)** + **xUnit (`dotnet test`)** + frontend statico HTML/CSS/JS vanilla in `src/TaskBoard.Api/wwwroot/`.

## Agenti e Skill locali
- Subagente `developer` (`.claude/agents/developer.md`): implementa un singolo ticket in **`isolation: worktree`** toccando solo i file assegnati e restituendo un riepilogo conciso.
- Subagente `reviewer` (`.claude/agents/reviewer.md`): verifica indipendente **in sola lettura** (`Read`, `Grep`, `Glob`) sui criteri `AC-01..AC-06`.
- Skill `dotnet-verify` (`.claude/skills/dotnet-verify/SKILL.md`): esegue `dotnet build --no-restore` e `dotnet test --no-build` in contesto isolato (`context: fork`).

## Guardia anti-loop e sicurezza
- `T-02` e `T-03` (`parallelGroup: "wave-2"`) girano in parallelo su file disgiunti.
- `T-05` prevede al massimo **`maxReviewRounds: 2`** round di fix mirati prima di fermarsi e richiedere intervento umano.
- Non eseguire `git push` e non creare `package.json` / file Node.js.
