# 03 — Workflow pratici con i plugin: dossier e Graph Engineering senza macchinosità

Usare OpenCode «nudo» per orchestrare un dossier o un grafo multi-ticket richiede scrivere a mano `PLAN.json`, ruoli in `.opencode/agents/*.md` e comandi `git worktree`. Questa guida mostra come **i plugin principali eliminano quasi tutto questo lavoro manuale**, applicati allo stesso esempio **TaskBoard Mini (ASP.NET Core Minimal API · `.NET 11` / `net11.0`)**.

---

## 1. Cosa automatizzano i plugin rispetto a OpenCode manuale

| Attività | OpenCode manuale | OpenCode + plugin (`oh-my-opencode` / `opencode-swarm` / `worktree`) |
| --- | --- | --- |
| **Pianificazione del dossier** | Scrivi e mantieni a mano `PLAN.json` o `02-TICKET.md` | **`Prometheus`** intervista in sola lettura e genera `.sisyphus/plans/*.md`; **`/swarm`** scompone automaticamente in task |
| **Stato cross-session** | File manuale `AVANZAMENTO.md` o `PLAN-STATE.json` | **The Hive** (`.hive/` Git-backed in `opencode-swarm`) oppure blueprint persistito in `.sisyphus/plans/` |
| **Esecuzione parallela** | Invochi tu i subagenti e gestisci la *file ownership* a prompt | **`Sisyphus` + `/start-work`** (o `ulw`) oppure **`/swarm`** + **`swarmmail_reserve`** per prenotare i file |
| **Isolamento Git worktree** | Comandi manuali `git worktree add/merge/remove` | **`@nevermore93/opencode-worktree`** / **`@tmegit/opencode-worktree-session`** |
| **Ripresa tra chat** | Prompt esplicito che rilegge tutti i file | **`/hive`** + **`/handoff`** (`opencode-swarm`) oppure **`/start-work <piano>`** (`oh-my-opencode`) |

---

## 2. Workflow 1 — Eseguire un dossier con `oh-my-opencode`

### Setup rapido

```jsonc
// opencode.jsonc (nella radice del progetto)
{
  "$schema": "https://opencode.ai/config.json",
  // Usa "oh-my-opencode-slim" se preferisci meno consumo di token
  "plugins": ["oh-my-opencode@latest"]
}
```

*(In alternativa puoi lanciare l'installer guidato con `bunx oh-my-opencode install` o `npx oh-my-opencode install`.)*

### Traccia A (strategica): dossier completo `TaskBoard Mini` (`Prometheus` → `/start-work`)

1. **Pianificazione in sola lettura (`Tab` → `Prometheus`):**
   Passa all'agente `Prometheus` e invia:
   ```text
   Leggi 01-SPEC.md e 02-TICKET.md del progetto TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 / net11.0).
   Intervistami solo su eventuali ambiguità reali e genera il piano operativo completo
   in .sisyphus/plans/taskboard-mini.md rispettando la file ownership di T-01..T-05 e dotnet test.
   ```
   `Prometheus` lavora in modalità **read-only** (non modifica il codice), risolve i dubbi e salva il blueprint in `.sisyphus/plans/taskboard-mini.md`.

2. **Revisione umana rapida:** apri `.sisyphus/plans/taskboard-mini.md` e verifica che i 5 ticket, le dipendenze e i comandi `dotnet test` siano corretti.

3. **Esecuzione autonoma (`/start-work`):**
   ```text
   /start-work taskboard-mini
   ```
   **Cosa accade sotto il cofano:** `Sisyphus` prende il piano salvato, lancia in parallelo i subagenti specializzati sui ticket disgiunti (`T-02` Minimal API e `T-03` UI `wwwroot/*`), spunta i criteri di accettazione mano a mano e chiude con `dotnet test` e review finale.

### Traccia B (rapida): singolo ticket o bugfix con `ulw`

Quando il compito è ben definito e non serve passare da `Prometheus`:

```text
ulw Implementa T-02 in src/TaskBoard.Api/Endpoints/TaskEndpoints.cs (Minimal API .NET 11, GET/POST /api/tasks e PATCH/DELETE /api/tasks/{id:guid}) con test xUnit in tests/TaskBoard.Tests/TaskApiTests.cs. Esegui dotnet test.
```

---

## 3. Workflow 2 — Graph Engineering e stato persistente con `opencode-swarm`

`opencode-swarm` è la soluzione più vicina a **`cxo plan-run`**, perché trasforma il grafo dei task in **celle persistenti su Git (`.hive/`)** e coordina i worker paralleli tramite **Swarm Mail** (`swarmmail_reserve` / `swarmmail_send`).

### Setup rapido

```sh
bunx opencode-swarm install
# Dentro la cartella del progetto:
swarm setup
```

### Esecuzione completa di `TaskBoard Mini (.NET 11)`

1. **Avvia il grafo con `/swarm`:**
   ```text
   /swarm "Costruisci TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 / net11.0) seguendo SPEC.md. Crea T-01 (solution, TaskItem, TaskStore, TaskStoreTests), poi esegui in parallelo T-02 (TaskEndpoints.cs, TaskApiTests.cs) e T-03 (wwwroot/*), integra T-04 (Program.cs + TaskBoardE2ETests.cs), verifica dotnet test verde e chiudi con review indipendente T-05 in REVIEW-REPORT.md."
   ```
2. **Cosa fa il plugin automaticamente:**
   - **Decomposizione + Hive**: registra ogni ticket come cella in **`.hive/`** con le relative dipendenze (stato che sopravvive a chiusure o compattazioni di chat).
   - **Coordinamento senza collisioni (`swarmmail`)**: i worker paralleli (`T-02` e `T-03`) prenotano i propri file con **`swarmmail_reserve`** e si scambiano eventuali chiarimenti sui contratti con **`swarmmail_send`**.
   - **Gate di verifica**: il revisore verifica i test xUnit (`dotnet test`) e i criteri `AC-01..AC-06` prima di chiudere le celle.
3. **Ispeziona l'avanzamento in qualsiasi momento (anche in una nuova chat):**
   ```text
   /hive
   ```
4. **Chiudi o passa il testimone in modo pulito:**
   ```text
   /handoff
   ```

---

## 4. Workflow 3 — Eliminare i `git worktree` manuali

Se vuoi **vero isolamento a livello di filesystem** per `T-02` e `T-03` senza digitare `git worktree add/merge/remove` a mano, aggiungi il plugin worktree in `opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "opencode-swarm",
    "@nevermore93/opencode-worktree"
  ]
}
```

In alternativa, se usi **`oh-my-opencode-slim`**:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "oh-my-opencode-slim@latest",
    "@nevermore93/opencode-worktree"
  ]
}
```

*(Per isolare automaticamente **ogni** sessione OpenCode su un branch dedicato sotto `.opencode/worktrees/`, puoi usare invece `@tmegit/opencode-worktree-session`.)*

---

## 5. Quale workflow scegliere?

| Scenario | Plugin / comando consigliato |
| --- | --- |
| Singolo ticket o bugfix chiaro | `oh-my-opencode` → **`ulw <task>`** |
| Dossier completo con intervista di pianificazione | `oh-my-opencode` → **`Prometheus`** → **`.sisyphus/plans/*.md`** → **`/start-work`** |
| Grafo multi-ticket con stato Git cross-session e file locking | **`opencode-swarm`** → **`/swarm`** + **`/hive`** + **`/handoff`** |
| Isolamento parallelo su filesystem senza comandi Git manuali | Aggiungi **`@nevermore93/opencode-worktree`** (o **`@tmegit/opencode-worktree-session`**) |
| Massima semplicità didattica senza installare plugin | [`opencode-web-graph/`](../multi-agents/examples/opencode-web-graph/TUTORIAL.md) o [`opencode-web-dossier/`](../multi-agents/examples/opencode-web-dossier/README.md) |
