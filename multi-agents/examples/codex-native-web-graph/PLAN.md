# PLAN — TaskBoard Mini .NET 11 (stato manuale cross-session)

> Senza `cxo plan-run`, questo file funge da registro persistente letto e aggiornato **solo dalla sessione parent** alla chiusura di ogni ondata.

## Stato dei ticket

| Stato | ID | Fase | Dipende da | Gruppo | File esclusivi | Prova di uscita |
| --- | --- | --- | --- | --- | --- | --- |
| `[ ]` | `T-01` | `phase-1` | — | — | `TaskBoardMini.sln`, `TaskBoard.Api.csproj`, `Models/TaskItem.cs`, `Services/TaskStore.cs`, `TaskBoard.Tests.csproj`, `TaskStoreTests.cs` | `dotnet test --filter TaskStoreTests` verde |
| `[ ]` | `T-02` | `phase-2` | `T-01` | `wave-2` | `Endpoints/TaskEndpoints.cs`, `TaskApiTests.cs` | `dotnet test --filter TaskApiTests` verde |
| `[ ]` | `T-03` | `phase-2` | `T-01` | `wave-2` | `src/TaskBoard.Api/wwwroot/index.html`, `styles.css`, `app.js` | UI responsive con escaping anti-XSS |
| `[ ]` | `T-04` | `phase-3` | `T-02`, `T-03` | — | `src/TaskBoard.Api/Program.cs`, `TaskBoardE2ETests.cs` | `dotnet test` verde su tutta la suite |
| `[ ]` | `T-05` | `phase-4` | `T-04` | — | `REVIEW-REPORT.md` | Approvazione `AC-01..AC-06` (max 2 round di fix) |

## Log delle ondate

- **Ondata 1 (`T-01`)**: in attesa.
- **Ondata 2 (`T-02`, `T-03`)**: in attesa di `T-01`.
- **Ondata 3 (`T-04`)**: in attesa di `T-02` e `T-03`.
- **Ondata 4 (`T-05`)**: in attesa di `T-04`.
