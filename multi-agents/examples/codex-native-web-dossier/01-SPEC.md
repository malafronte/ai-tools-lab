# 01 · SPEC — TaskBoard Mini (ASP.NET Core Minimal API · .NET 11)

Piccola applicazione web Kanban locale costruita con **ASP.NET Core Minimal API (.NET 11 / `net11.0`, C#)**, `System.Text.Json`, file statici HTML/CSS/JS vanilla in `src/TaskBoard.Api/wwwroot/` e test **xUnit** (`dotnet test`) + `Microsoft.AspNetCore.Mvc.Testing`.

## 1. Modello dati (`TaskItem`)

```json
{
  "id": "uuid-v4",
  "title": "Scrivere i test di integrazione",
  "status": "todo",
  "priority": "medium",
  "createdAt": "2026-12-24T10:00:00.000Z"
}
```

- `Id`: `Guid` (`Guid.NewGuid()`).
- `Title`: `string` non vuota dopo `Trim()`, lunghezza `1..120`.
- `Status`: `"todo"` | `"doing"` | `"done"` (default `"todo"`).
- `Priority`: `"low"` | `"medium"` | `"high"` (default `"medium"`).
- `CreatedAt`: `DateTime` UTC.

## 2. Endpoint Minimal API (`/api/tasks`)

| Metodo | Endpoint | Comportamento | Codici HTTP |
| --- | --- | --- | --- |
| `GET` | `/api/tasks` | Elenco task; query opzionali `?status=...` e `?priority=...` | `200 OK`, `400 Bad Request` se filtro non valido |
| `POST` | `/api/tasks` | Crea un nuovo task validando i campi | `201 Created`, `400 Bad Request` |
| `PATCH` | `/api/tasks/{id:guid}` | Aggiornamento parziale di `title`, `status`, `priority` | `200 OK`, `400 Bad Request`, `404 Not Found` |
| `DELETE` | `/api/tasks/{id:guid}` | Elimina il task indicato | `204 No Content`, `404 Not Found` |

- File statici serviti da `src/TaskBoard.Api/wwwroot/` con `UseDefaultFiles()` e `UseStaticFiles()`.
- Percorso file dati configurabile via `DATA_FILE` (default `data/tasks.json`).
- `Program.cs` espone `public partial class Program { }` per `WebApplicationFactory<Program>`.

## 3. Interfaccia Web Kanban (`src/TaskBoard.Api/wwwroot/`)

- Tre colonne: **Da fare** (`todo`), **In corso** (`doing`), **Completate** (`done`).
- Form di creazione rapida (titolo + priorità) e filtro per priorità (`Tutte`, `Alta`, `Media`, `Bassa`).
- Spostamento colonna (`PATCH`) ed eliminazione (`DELETE`).
- Rendering sicuro anti-XSS (`textContent` / escape HTML), layout responsive.
