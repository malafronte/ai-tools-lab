# Workflow dinamico di Graph Engineering per TaskBoard Mini (.NET 11 Minimal API)
#
# Concetti dimostrati:
# 1. Nodi tipizzati: ogni agent(...) restituisce uno JSON validato tramite schema.
# 2. Fan-out / fan-in parallelo: T-02 (Minimal API) e T-03 (UI wwwroot) girano insieme con parallel(...).
# 3. Gestione workspace effimeri: in run_workflow i workspace "share"/"branch" vengono
#    eliminati al termine dell'agent. Per non perdere modifiche, i worker paralleli
#    restituiscono il contenuto dei file nel payload JSON (`files`) e un integratore
#    li scrive in modo deterministico nel workspace principale.
# 4. Routing condizionale con guardia anti-loop: loop `for` limitato a max 2 round di
#    review/fix con revisore indipendente (agent riutilizzabile tra turni).
# 5. Budget globale: with_budget(...) impone tetti su token, numero agenti e secondi.

FILES_SCHEMA = {
    "type": "object",
    "required": ["ticket_id", "files", "summary"],
    "properties": {
        "ticket_id": {"type": "string"},
        "summary": {"type": "string"},
        "files": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["path", "content"],
                "properties": {
                    "path": {"type": "string"},
                    "content": {"type": "string"},
                },
            },
        },
        "tests": {"type": "array", "items": {"type": "string"}},
    },
}

VERIFY_SCHEMA = {
    "type": "object",
    "required": ["passed", "command", "summary"],
    "properties": {
        "passed": {"type": "boolean"},
        "command": {"type": "string"},
        "summary": {"type": "string"},
        "failing_tests": {"type": "array", "items": {"type": "string"}},
    },
}

REVIEW_SCHEMA = {
    "type": "object",
    "required": ["approved", "blocking_issues", "report_markdown"],
    "properties": {
        "approved": {"type": "boolean"},
        "blocking_issues": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["id", "file", "detail"],
                "properties": {
                    "id": {"type": "string"},
                    "file": {"type": "string"},
                    "detail": {"type": "string"},
                },
            },
        },
        "report_markdown": {"type": "string"},
    },
}


async def run_graph(scope):
    # ------------------------------------------------------------------
    # FASE 1 — Prerequisito sequenziale (T-01: solution .NET 11 + TaskStore)
    # ------------------------------------------------------------------
    phase("Fase 1 - Solution .NET 11, TaskItem e TaskStore (T-01)")
    t1 = await agent(
        role="T-01 Store Developer",
        model="flash",
        workspace="inherit",
        schema=FILES_SCHEMA,
        prompt=(
            "Leggi SPEC.md nel workspace corrente.\n"
            "Implementa esclusivamente il ticket T-01 usando .NET 11 (TargetFramework: net11.0):\n"
            "- TaskBoardMini.sln\n"
            "- src/TaskBoard.Api/TaskBoard.Api.csproj (Microsoft.NET.Sdk.Web, net11.0)\n"
            "- src/TaskBoard.Api/Models/TaskItem.cs (record/class TaskItem + DTO Create/Update)\n"
            "- src/TaskBoard.Api/Services/TaskStore.cs (persistenza JSON atomica, validazione e CRUD thread-safe)\n"
            "- tests/TaskBoard.Tests/TaskBoard.Tests.csproj (xUnit + Microsoft.AspNetCore.Mvc.Testing, net11.0)\n"
            "- tests/TaskBoard.Tests/TaskStoreTests.cs (unit test CRUD, filtri e validazione errori)\n"
            "Scrivi i file nel workspace corrente, verifica `dotnet test --filter TaskStoreTests` "
            "e restituisci anche la lista `files` in finish."
        ),
    )
    log(f"T-01 completato: {t1['summary']}")

    # ------------------------------------------------------------------
    # FASE 2 — Fan-out parallelo su file disgiunti (T-02 API + T-03 UI)
    # ------------------------------------------------------------------
    phase("Fase 2 - Fan-out parallelo (T-02 Minimal API + T-03 UI wwwroot)")
    parallel_tasks = [
        {
            "id": "T-02",
            "role": "T-02 Minimal API Developer",
            "prompt": (
                "Leggi SPEC.md, src/TaskBoard.Api/Models/TaskItem.cs e src/TaskBoard.Api/Services/TaskStore.cs.\n"
                "Implementa esclusivamente il ticket T-02 nei tuoi file di proprietà (.NET 11):\n"
                "- src/TaskBoard.Api/Endpoints/TaskEndpoints.cs: extension method MapTaskEndpoints(this IEndpointRouteBuilder app) "
                "con GET/POST /api/tasks, PATCH/DELETE /api/tasks/{id:guid}, validazione e codici 200/201/204/400/404.\n"
                "- tests/TaskBoard.Tests/TaskApiTests.cs: test degli endpoint HTTP con xUnit.\n"
                "IMPORTANTE: il tuo workspace è effimero; restituisci in finish il contenuto "
                "completo di ogni file in `files` (path relativo e content)."
            ),
        },
        {
            "id": "T-03",
            "role": "T-03 UI Developer",
            "prompt": (
                "Leggi SPEC.md.\n"
                "Implementa esclusivamente il ticket T-03 nei tuoi file di proprietà:\n"
                "- src/TaskBoard.Api/wwwroot/index.html: bacheca Kanban 3 colonne, form creazione rapida, filtro priorità.\n"
                "- src/TaskBoard.Api/wwwroot/styles.css: layout responsive pulito.\n"
                "- src/TaskBoard.Api/wwwroot/app.js: chiamate fetch verso /api/tasks, cambio colonna (PATCH), "
                "eliminazione (DELETE) e rendering sicuro anti-XSS (solo textContent).\n"
                "IMPORTANTE: il tuo workspace è effimero; restituisci in finish il contenuto "
                "completo di ogni file in `files` (path relativo e content)."
            ),
        },
    ]

    wave2_results = await parallel(
        parallel_tasks,
        lambda t: agent(
            role=t["role"],
            model="flash",
            workspace="share",
            schema=FILES_SCHEMA,
            prompt=t["prompt"],
        ),
    )

    for res in wave2_results:
        log(f"{res['ticket_id']} pronto: {[f['path'] for f in res['files']]}")

    # Fan-in deterministico: applica i file prodotti nei workspace effimeri `share`
    integrator = await agent(
        role="Wave 2 Integrator",
        model="flash",
        workspace="inherit",
        schema=VERIFY_SCHEMA,
        prompt=(
            "Scrivi esattamente nel workspace principale i file ricevuti dai worker paralleli "
            "T-02 e T-03, senza alterarne la logica. Poi verifica che i file esistano e siano "
            f"coerenti con SPEC.md.\n\nPayload T-02 e T-03:\n{wave2_results}"
        ),
    )
    log(f"Integrazione ondata 2: {integrator['summary']}")

    # ------------------------------------------------------------------
    # FASE 3 — Integrazione Program.cs e test E2E (T-04)
    # ------------------------------------------------------------------
    phase("Fase 3 - Program.cs e test E2E xUnit (T-04)")
    t4 = await agent(
        role="T-04 Integrator",
        model="flash",
        workspace="inherit",
        schema=FILES_SCHEMA,
        prompt=(
            "Leggi SPEC.md, TaskStore.cs, TaskEndpoints.cs e wwwroot/index.html.\n"
            "Implementa esclusivamente il ticket T-04 (.NET 11):\n"
            "- src/TaskBoard.Api/Program.cs: registra TaskStore (DATA_FILE o data/tasks.json), "
            "abilita UseDefaultFiles(), UseStaticFiles(), chiama app.MapTaskEndpoints() e "
            "dichiara `public partial class Program { }`.\n"
            "- tests/TaskBoard.Tests/TaskBoardE2ETests.cs: test end-to-end con WebApplicationFactory<Program> "
            "che verificano HTML statico, CRUD completo e filtri.\n"
            "Scrivi i file nel workspace corrente e restituisci `files` in finish."
        ),
    )
    log(f"T-04 completato: {t4['summary']}")

    # ------------------------------------------------------------------
    # FASE 4 — Nodo deterministico + ciclo condizionale di review (T-05)
    # ------------------------------------------------------------------
    phase("Fase 4 - Verifica test e Review Loop (T-05)")
    reviewer = agent(
        role="T-05 Independent Reviewer",
        model="inherit",
        workspace="inherit",
        schema=REVIEW_SCHEMA,
        prompt=(
            "Sei un revisore indipendente in sola lettura. NON modificare file.\n"
            "Verifica l'intera codebase .NET 11 rispetto ai criteri AC-01..AC-06 di SPEC.md "
            "(validazione input, thread-safety TaskStore, codici HTTP Minimal API, escape XSS in wwwroot/app.js, test xUnit)."
        ),
    )

    max_rounds = 2
    final_review = None
    last_verify = None

    for round_num in range(1, max_rounds + 1):
        last_verify = await agent(
            role=f"Test Runner (round {round_num})",
            model="flash_lite",
            workspace="inherit",
            schema=VERIFY_SCHEMA,
            prompt="Esegui `dotnet test` nel workspace e riporta esito reale e test falliti.",
        )
        log(f"Round {round_num} dotnet test passed={last_verify['passed']}")

        if not last_verify["passed"] and round_num < max_rounds:
            await agent(
                role=f"Bugfix Developer (round {round_num})",
                model="flash",
                workspace="inherit",
                schema=FILES_SCHEMA,
                prompt=(
                    f"Correggi i seguenti errori emersi da `dotnet test`:\n{last_verify}\n"
                    "Mantieni le modifiche minime e mirate."
                ),
            )
            continue

        final_review = await reviewer(
            f"Round {round_num}. Esito test: {last_verify}. "
            "Restituisci approved=true solo se non ci sono difetti bloccanti, "
            "altrimenti elenca i blocking_issues e fornisci report_markdown per REVIEW-REPORT.md.",
            REVIEW_SCHEMA,
        )
        log(f"Round {round_num} review approved={final_review['approved']}")

        if final_review["approved"] or round_num == max_rounds:
            break

        # Arco condizionale di ritorno: fix mirato solo sui difetti bloccanti
        await agent(
            role=f"Review Fixer (round {round_num})",
            model="flash",
            workspace="inherit",
            schema=FILES_SCHEMA,
            prompt=(
                "Risolvi esclusivamente i seguenti blocking_issues segnalati dal revisore:\n"
                f"{final_review['blocking_issues']}\n"
                "Non toccare altri file non coinvolti."
            ),
        )

    del reviewer

    # Scrittura del report finale di review (T-05)
    if final_review is not None:
        await agent(
            role="T-05 Report Writer",
            model="flash_lite",
            workspace="inherit",
            schema=VERIFY_SCHEMA,
            prompt=(
                "Scrivi REVIEW-REPORT.md nel workspace con questo esatto contenuto markdown:\n\n"
                f"{final_review['report_markdown']}"
            ),
        )

    usage = tokens_used(scope)
    log(f"Token totali workflow: {usage['total_tokens']}")
    return {
        "tests_passed": bool(last_verify and last_verify["passed"]),
        "review_approved": bool(final_review and final_review["approved"]),
        "tokens": usage,
    }


result = await with_budget(
    run_graph,
    max_tokens=250000,
    max_agents=10,
    max_seconds=1200,
)
print(result)
