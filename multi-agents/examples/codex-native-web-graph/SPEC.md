# SPEC — TaskBoard Mini (ASP.NET Core Minimal API · .NET 11)

Piccola applicazione web Kanban locale costruita con **ASP.NET Core Minimal API (.NET 11 / `net11.0`, C#)**, persistenza JSON tramite `System.Text.Json`, file statici HTML/CSS/JS vanilla in `wwwroot/` e test automatici con **xUnit** (`dotnet test`) + `Microsoft.AspNetCore.Mvc.Testing`.

## 1. Modello dati (`TaskItem`)

Ogni attività salvata in JSON rispetta lo schema seguente (camelCase in JSON):

```json
{
  "id": "uuid-v4",
  "title": "Scrivere i test di integrazione",
  "status": "todo",
  "priority": "medium",
  "createdAt": "2026-12-24T10:00:00.000Z"
}
```

- `Id`: `Guid`, generato con `Guid.NewGuid()`.
- `Title`: `string` non vuota dopo `Trim()`, lunghezza `1..120`.
- `Status`: `"todo"` | `"doing"` | `"done"` (default `"todo"`).
- `Priority`: `"low"` | `"medium"` | `"high"` (default `"medium"`).
- `CreatedAt`: `DateTime` UTC (`DateTime.UtcNow`).

## 2. Endpoint Minimal API (`/api/tasks`)

| Metodo | Endpoint | Comportamento | Codici HTTP |
| --- | --- | --- | --- |
| `GET` | `/api/tasks` | Restituisce l'elenco dei task; query opzionali `?status=...` e `?priority=...` | `200 OK`, `400 Bad Request` se filtro non valido |
| `POST` | `/api/tasks` | Crea un nuovo task validando `title`, `status`, `priority` | `201 Created`, `400 Bad Request` per payload non valido |
| `PATCH` | `/api/tasks/{id:guid}` | Aggiorna parzialmente `title`, `status` o `priority` | `200 OK`, `400 Bad Request`, `404 Not Found` |
| `DELETE` | `/api/tasks/{id:guid}` | Elimina il task indicato | `204 No Content`, `404 Not Found` |

- I file statici sono serviti da `src/TaskBoard.Api/wwwroot/` tramite `UseDefaultFiles()` e `UseStaticFiles()`.
- Il percorso del file dati è configurabile tramite variabile d'ambiente `DATA_FILE` (default `data/tasks.json`, con creazione automatica della cartella se mancante).
- `Program.cs` espone `public partial class Program { }` per consentire i test di integrazione con `WebApplicationFactory<Program>`.

## 3. Interfaccia Web Kanban (`src/TaskBoard.Api/wwwroot/`)

- Tre colonne chiare: **Da fare** (`todo`), **In corso** (`doing`), **Completate** (`done`).
- Form di creazione rapida (titolo + priorità).
- Filtro per priorità (`Tutte`, `Alta`, `Media`, `Bassa`).
- Pulsanti per spostare un task alla colonna precedente/successiva (`PATCH`) ed eliminarlo (`DELETE`).
- **Sicurezza UI**: ogni testo inserito dall'utente deve essere renderizzato in modo sicuro (`textContent` / escape HTML), evitando `innerHTML` non sanificato.
- Layout responsive leggibile sia su desktop sia su schermo stretto.

## 4. Criteri di accettazione (`AC-01..AC-06`)

- **AC-01**: `TaskStore` gestisce persistenza JSON su disco, validazione input e CRUD completo in modo thread-safe.
- **AC-02**: `TaskEndpoints.MapTaskEndpoints(this IEndpointRouteBuilder app)` espone gli endpoint Minimal API `/api/tasks` con filtri, `400`/`404` e risposte JSON camelCase.
- **AC-03**: La UI in `src/TaskBoard.Api/wwwroot/` mostra 3 colonne, consente creazione, cambio stato, filtro priorità ed eliminazione con rendering immune da XSS.
- **AC-04**: `src/TaskBoard.Api/Program.cs` configura DI (`TaskStore`), `UseDefaultFiles()`, `UseStaticFiles()` e `MapTaskEndpoints()`.
- **AC-05**: `dotnet test` esegue `TaskStoreTests`, `TaskApiTests` e `TaskBoardE2ETests` con esito verde (0 errori).
- **AC-06**: Una review indipendente *read-only* verifica i criteri precedenti e segnala in `REVIEW-REPORT.md` eventuali difetti bloccanti o l'approvazione finale.

## 5. Tabella di *file ownership* esclusiva

| Ticket | Fase | Dipende da | Gruppo parallelo | File di proprietà esclusiva |
| --- | --- | --- | --- | --- |
| `T-01` | `phase-1` | — | — | `TaskBoardMini.sln`, `src/TaskBoard.Api/TaskBoard.Api.csproj`, `src/TaskBoard.Api/Models/TaskItem.cs`, `src/TaskBoard.Api/Services/TaskStore.cs`, `tests/TaskBoard.Tests/TaskBoard.Tests.csproj`, `tests/TaskBoard.Tests/TaskStoreTests.cs` |
| `T-02` | `phase-2` | `T-01` | `wave-2` | `src/TaskBoard.Api/Endpoints/TaskEndpoints.cs`, `tests/TaskBoard.Tests/TaskApiTests.cs` |
| `T-03` | `phase-2` | `T-01` | `wave-2` | `src/TaskBoard.Api/wwwroot/index.html`, `src/TaskBoard.Api/wwwroot/styles.css`, `src/TaskBoard.Api/wwwroot/app.js` |
| `T-04` | `phase-3` | `T-02`, `T-03` | — | `src/TaskBoard.Api/Program.cs`, `tests/TaskBoard.Tests/TaskBoardE2ETests.cs` |
| `T-05` | `phase-4` | `T-04` | — | `REVIEW-REPORT.md` |
