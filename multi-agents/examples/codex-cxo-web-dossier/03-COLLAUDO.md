# 03 · Matrice di collaudo (`AC-01`..`AC-06`)

| ID | Criterio di accettazione | Come verificarlo | Stato |
| --- | --- | --- | --- |
| `AC-01` | `TaskStore` gestisce persistenza JSON, validazione input e CRUD in modo thread-safe | `dotnet test --filter TaskStoreTests` | `[ ]` |
| `AC-02` | `TaskEndpoints.MapTaskEndpoints(...)` espone Minimal API `/api/tasks`, filtri e `400`/`404` | `dotnet test --filter TaskApiTests` | `[ ]` |
| `AC-03` | UI 3 colonne in `wwwroot/` con creazione, cambio stato, filtro priorità, eliminazione e rendering anti-XSS (`textContent`) | Ispezione `wwwroot/app.js` + test browser su `dotnet run --project src/TaskBoard.Api` | `[ ]` |
| `AC-04` | `Program.cs` registra `TaskStore`, `UseDefaultFiles()`, `UseStaticFiles()` e `MapTaskEndpoints()` | `dotnet test --filter TaskBoardE2ETests` | `[ ]` |
| `AC-05` | Suite xUnit completa verde con zero errori su `net11.0` | `dotnet test` | `[ ]` |
| `AC-06` | Review indipendente *read-only* approva o documenta i rilievi residui in `REVIEW-REPORT.md` | Lettura `REVIEW-REPORT.md` | `[ ]` |

## Verifiche `cxo` al termine

```sh
cxo analytics savings --compact
cxo live --compact
cxo dashboard
```
