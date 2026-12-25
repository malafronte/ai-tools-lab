# Istruzioni di orchestrazione — TaskBoard Mini .NET 11 (Codex nativo, senza `cxo`)

Questo file sostituisce — in forma leggera e basata su convenzioni — le garanzie automatiche di `cxo`. Rispetta sempre le regole seguenti:

## 1. Ordine delle ondate e *file ownership* esclusiva

Esegui i ticket esattamente nell'ordine definito in `PLAN.md` e `SPEC.md` (stack **ASP.NET Core Minimal API, `net11.0`**):

1. **Ondata 1**: `T-01` (`TaskBoardMini.sln`, `src/TaskBoard.Api/TaskBoard.Api.csproj`, `Models/TaskItem.cs`, `Services/TaskStore.cs`, `tests/TaskBoard.Tests/TaskBoard.Tests.csproj`, `TaskStoreTests.cs`) — sequenziale.
2. **Ondata 2**: `T-02` (`Endpoints/TaskEndpoints.cs`, `tests/TaskBoard.Tests/TaskApiTests.cs`) e `T-03` (`src/TaskBoard.Api/wwwroot/index.html`, `styles.css`, `app.js`) — **in parallelo** con due subagenti `developer` distinti (nessuna sovrapposizione di file).
3. **Ondata 3**: `T-04` (`src/TaskBoard.Api/Program.cs`, `tests/TaskBoard.Tests/TaskBoardE2ETests.cs`) — solo dopo che `T-02` e `T-03` sono completati e `dotnet test` è verde.
4. **Ondata 4**: `T-05` (`REVIEW-REPORT.md`) — avvia il subagente `reviewer` con **`fork_turns="none"`** (contesto pulito, sola lettura). Se segnala difetti bloccanti, esegui al massimo **2 round di fix** mirati e rilancia `dotnet test`.

## 2. Anti-polling (evitare `waitTurns` inutili)

- Dopo aver avviato i subagenti di un'ondata, esegui **una sola attesa `wait_agent`** con timeout congruo (es. ≥ 10 minuti).
- Non fare turni di «controllo progressi» se non è arrivato un evento utile (completamento, messaggio o errore).
- Aggiorna `PLAN.md` **una sola volta alla fine dell'ondata** (unico writer = sessione parent).

## 3. Vincoli di sicurezza

- Usa esclusivamente **.NET 11 (`net11.0`)**, Minimal API e xUnit + `Microsoft.AspNetCore.Mvc.Testing`.
- Nessuna operazione remota: **mai eseguire `git push`**, `git pull` o `git fetch`.
- Non modificare file fuori dalla *file ownership* assegnata al ticket corrente.
