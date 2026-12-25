# CLAUDE.md — TaskBoard Mini (dossier leggero)

## Stack e comandi principali
- Stack: **ASP.NET Core Minimal API (.NET 11 / `net11.0`, C#)**, `System.Text.Json`, UI statica HTML/CSS/JS vanilla in `src/TaskBoard.Api/wwwroot/` e test **xUnit**.
- Build: `dotnet build`
- Test: `dotnet test`
- Avvio locale: `dotnet run --project src/TaskBoard.Api`

## Regole di coordinamento
- La sessione principale è **coordinatore e unico writer** di `AVANZAMENTO.md`.
- Per ticket paralleli su file disgiunti (`T-02` e `T-03`), usa subagenti isolati con `isolation: worktree` che restituiscono solo un riepilogo sintetico.
- Esegui `dotnet test` dopo ogni integrazione e prima della review finale `T-05`.
- Usa `/compact` tra una macro-fase e l'altra nelle sessioni lunghe e `/cost` per monitorare token e costi.

## Vincoli di sicurezza
- Non usare Node.js né `package.json`: il backend è esclusivamente `.NET 11`.
- Non eseguire `git commit` né `git push` senza ordine esplicito dell'utente.
