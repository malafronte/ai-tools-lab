# Tutorial — Graph Engineering con Google Antigravity (`agy`) · .NET 11

Questo progetto mostra come trasformare la specifica [`SPEC.md`](./SPEC.md) di **TaskBoard Mini (ASP.NET Core Minimal API, `net11.0`)** in un grafo eseguibile con **`run_workflow`** (e, in alternativa, con **`/swarm`**) dentro Google Antigravity.

---

## 1. Preparazione della cartella di prova

Copia questa cartella fuori dal repository di documentazione e crea il commit iniziale:

```sh
cp -r agy-web-graph ../taskboard-agy-demo
cd ../taskboard-agy-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11"
```

Verifica che .NET 11 SDK sia disponibile (`dotnet --version`).

---

## 2. Come leggere `workflow.py` in chiave Graph Engineering

Apri [`workflow.py`](./workflow.py): ogni blocco corrisponde direttamente a un concetto teorico della guida [`../../03-graph-engineering.md`](../../03-graph-engineering.md):

| Concetto di Graph Engineering | Dove si trova in `workflow.py` |
| --- | --- |
| **Nodi** | Ogni chiamata `agent(role=..., model=..., schema=...)` |
| **Contratto di stato** | `FILES_SCHEMA`, `VERIFY_SCHEMA`, `REVIEW_SCHEMA` validati dal tool `finish` |
| **Fan-out parallelo** | `await parallel(parallel_tasks, ...)` per eseguire `T-02` (Minimal API) e `T-03` (UI `wwwroot`) insieme |
| **Gestione workspace effimeri** | I worker paralleli usano `workspace="share"`, ma restituiscono il contenuto dei file nel payload JSON (`files`) perché i workspace effimeri di `run_workflow` vengono rimossi all'uscita; il nodo `Wave 2 Integrator` li scrive in modo pulito sul workspace principale |
| **Nodo deterministico** | Il turno `Test Runner` esegue `dotnet test` e produce un booleano oggettivo `passed` |
| **Arco condizionale con guardia** | Il ciclo `for round_num in range(1, max_rounds + 1)` torna al fixer solo se i test falliscono o il revisore segnala `blocking_issues` |
| **Revisore persistente tra turni** | `reviewer = agent(...)` definito fuori dal ciclo: mantiene il contesto dei difetti segnalati al round 1 quando verifica il fix al round 2 |
| **Budget globale** | `with_budget(run_graph, max_tokens=250000, max_agents=10, max_seconds=1200)` |

---

## 3. Esecuzione con `run_workflow`

Apri la cartella `taskboard-agy-demo` in **Antigravity** e invia questo prompt:

> Esegui il file `workflow.py` usando il tool `run_workflow` (`ScriptPath` assoluto al file nel workspace) con descrizione `"Graph Engineering: TaskBoard Mini (.NET 11)"`. Al termine mostrami i log delle fasi, l'esito di `dotnet test`, il verdetto di `REVIEW-REPORT.md` e i token totali consumati.

---

## 4. Variante alternativa con `/swarm`

Se preferisci sperimentare il modello a **message board condivisa** anziché uno script Python deterministico, lancia `/swarm` nella stessa cartella:

> `/swarm` Costruisci TaskBoard Mini (.NET 11 Minimal API) seguendo `SPEC.md`. Crea un worker `@store` per `T-01` (solution, `TaskItem.cs`, `TaskStore.cs`, `TaskStoreTests.cs`). Appena `@store` termina, lancia in parallelo `@api` (`T-02`, `TaskEndpoints.cs`, `TaskApiTests.cs`) e `@ui` (`T-03`, `src/TaskBoard.Api/wwwroot/*`) in workspace isolati. Poi integra con `@integrator` (`T-04`, `Program.cs`, `TaskBoardE2ETests.cs`) e chiudi con `@reviewer` in sola lettura (`T-05`, `REVIEW-REPORT.md`). Limite massimo: 2 round di fix se `dotnet test` fallisce o emergono difetti bloccanti.

---

## 5. Verifica finale

Dopo l'esecuzione del grafo, controlla il risultato nella cartella di prova:

```sh
# 1. Esegui tutti i test xUnit (unit + API + E2E)
dotnet test

# 2. Avvia l'app e aprila nel browser
dotnet run --project src/TaskBoard.Api
```

Apri anche `REVIEW-REPORT.md` per esaminare i criteri `AC-01..AC-06` verificati dal revisore indipendente.
