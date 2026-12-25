# 02 · Piano esecutivo e ticket (`T-01`..`T-05`)

## Riepilogo delle fasi

| Fase | Obiettivo | Ticket | Esecuzione consigliata |
| --- | --- | --- | --- |
| **Fase 1** | Solution `.NET 11`, `TaskItem` e `TaskStore` | `T-01` | Sequenziale |
| **Fase 2** | Minimal API e frontend Kanban in `wwwroot/` | `T-02`, `T-03` | Parallela (`spawn_agent` distinti; opzionale `git worktree` manuale) |
| **Fase 3** | `Program.cs` e test E2E xUnit | `T-04` | Sequenziale |
| **Fase 4** | Review indipendente e chiusura | `T-05` | Read-only (`fork_turns="none"`, max 2 round di fix) |

## Tabella dei ticket

| ID | Fase | Dipende da | Gruppo parallelo | File di proprietà esclusiva | Prove di uscita |
| --- | --- | --- | --- | --- | --- |
| `T-01` | F1 | — | — | `TaskBoardMini.sln`, `src/TaskBoard.Api/TaskBoard.Api.csproj`, `Models/TaskItem.cs`, `Services/TaskStore.cs`, `tests/TaskBoard.Tests/TaskBoard.Tests.csproj`, `TaskStoreTests.cs` | `dotnet test --filter TaskStoreTests` verde |
| `T-02` | F2 | `T-01` | `wave-2` | `src/TaskBoard.Api/Endpoints/TaskEndpoints.cs`, `tests/TaskBoard.Tests/TaskApiTests.cs` | `dotnet test --filter TaskApiTests` verde |
| `T-03` | F2 | `T-01` | `wave-2` | `src/TaskBoard.Api/wwwroot/index.html`, `src/TaskBoard.Api/wwwroot/styles.css`, `src/TaskBoard.Api/wwwroot/app.js` | UI responsive con escaping anti-XSS |
| `T-04` | F3 | `T-02`, `T-03` | — | `src/TaskBoard.Api/Program.cs`, `tests/TaskBoard.Tests/TaskBoardE2ETests.cs` | `dotnet test` verde su tutta la suite |
| `T-05` | F4 | `T-04` | — | `REVIEW-REPORT.md` | Esito `AC-01..AC-06` senza difetti bloccanti |

## Regole di integrazione

1. **Un solo writer di `AVANZAMENTO.md`**: solo la sessione Root aggiorna lo stato a fine fase.
2. **File ownership esclusiva**: in assenza di `cxo worktree`, è fondamentale che `T-02` e `T-03` non tocchino mai gli stessi file (oppure usare manualmente `git worktree add`).
3. **Anti-polling**: una sola attesa `wait_agent` per ondata con timeout congruo (vedi `.codex/config.example.toml`).
