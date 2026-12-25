planId: taskboard-v1

# Piano ticket — TaskBoard Mini .NET 11 (importabile da `cxo plan-run import --format=markdown`)

| ID | Fase | Titolo | Dipende da | Gruppo parallelo | Proprietà esclusiva file | Prove di uscita |
| --- | --- | --- | --- | --- | --- | --- |
| T-01 | phase-1 | Solution .NET 11, TaskItem e TaskStore | — | — | TaskBoardMini.sln, src/TaskBoard.Api/TaskBoard.Api.csproj, src/TaskBoard.Api/Models/TaskItem.cs, src/TaskBoard.Api/Services/TaskStore.cs, tests/TaskBoard.Tests/TaskBoard.Tests.csproj, tests/TaskBoard.Tests/TaskStoreTests.cs | dotnet test --filter TaskStoreTests verde |
| T-02 | phase-2 | Endpoint ASP.NET Core Minimal API | T-01 | wave-2 | src/TaskBoard.Api/Endpoints/TaskEndpoints.cs, tests/TaskBoard.Tests/TaskApiTests.cs | dotnet test --filter TaskApiTests verde |
| T-03 | phase-2 | Interfaccia web Kanban vanilla in wwwroot | T-01 | wave-2 | src/TaskBoard.Api/wwwroot/index.html, src/TaskBoard.Api/wwwroot/styles.css, src/TaskBoard.Api/wwwroot/app.js | UI responsive con escaping anti-XSS |
| T-04 | phase-3 | Program.cs e test end-to-end xUnit | T-02, T-03 | — | src/TaskBoard.Api/Program.cs, tests/TaskBoard.Tests/TaskBoardE2ETests.cs | dotnet test verde su tutta la suite |
| T-05 | phase-4 | Review indipendente e report | T-04 | — | REVIEW-REPORT.md | REVIEW-REPORT.md con esito AC-01..AC-06 |
