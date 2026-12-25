# 10 — OpenAI Codex + `cxo` (`codex-orchestrator` 3.1.1): comandi, preset e workflow

Questo documento completa [`09-codex-nativo-comandi-plugin-e-cloud.md`](./09-codex-nativo-comandi-plugin-e-cloud.md) mostrando **come si lavora quando aggiungi `codex-orchestrator` (`cxo` 3.1.1)** sopra Codex CLI: comandi, dualità Chat/CLI, preset, DAG `plan-run`, Git worktree sicuri, Review Loop automatico e misurazione del risparmio.

Per i dettagli di installazione e riferimento esaustivo vedi i documenti ufficiali in [`../codex/codex-orchestrator/QUICKSTART.md`](../codex/codex-orchestrator/QUICKSTART.md) e [`../codex/codex-orchestrator/docs/riferimento-cli.md`](../codex/codex-orchestrator/docs/riferimento-cli.md).

---

## 1. Doppia natura: in chat (`@Codex Orchestrator`) oppure da terminale (`cxo`)

In `cxo` 3.1.1 ogni operazione principale funziona allo stesso modo sia in linguaggio naturale in chat sia tramite CLI deterministica:

| Azione | In chat | Da terminale (`cxo`) |
| --- | --- | --- |
| Stato setup, permessi e modelli | «@Codex Orchestrator controlla setup, autorizzazioni e modelli» | `cxo status` |
| Verifica e cambio preset | «@Codex Orchestrator passa a flash-first» | `cxo setup verify` · `cxo setup apply project flash-first` |
| Anteprima/ripristino setup | «@Codex Orchestrator prepara il cambio di preset senza applicare» | `cxo setup prepare --scope project --preset daily` · `cxo setup restore --scope project` |
| Fiducia provider esterni | «@Codex Orchestrator autorizza DeepSeek fino a private» | `cxo trust status` · `cxo trust allow deepseek --up-to private` · `cxo trust deny <id>` |
| Simulazione piano e Smart Delegation | «@Codex Orchestrator valuta se conviene delegare questo task» | `cxo plan develop simple private low coding` · `cxo smart plan ...` |
| DAG multi-ticket | «@Codex Orchestrator importa ed esegui il piano in ticket paralleli» | `cxo plan-run import/validate/next/advance --compact` |
| Git worktree paralleli | «@Codex Orchestrator prepara un worktree per T-02» | `cxo worktree preflight/create/list/inspect/merge-check/merge/cleanup/recover` |
| Lotti atomici e idempotenti | *(usato dal supervisore Root)* | `cxo review-loop submit-batch` · `cxo event-batch` |
| Avanzamento live | «@Codex Orchestrator a che punto è il lavoro?» | `cxo live --compact` · `cxo analytics live --json` |
| Risparmio e listini | «Quanto ho risparmiato?» | `cxo analytics savings --compact` · `cxo analytics pricing sync-openrouter` |
| Dashboard locale | — | `cxo dashboard` *(in sola lettura su `127.0.0.1`)* |
| Chiusura economica Flash | — | `cxo continuity handoff --phase closure` |

---

## 2. I 4 preset principali ed etichette leggibili

Con `supervisor: "follow-chat"` il coordinamento resta sul modello scelto nella tua chat, mentre i preset decidono come instradare i worker:

| Preset | Modalità | Chi esegue | Quando usarlo |
| --- | --- | --- | --- |
| **`openai-only`** | Solo OpenAI | Modelli OpenAI | Vuoi restare interamente su OpenAI (non richiede `codex-router`) |
| **`daily`** | Ibrida | Modelli leggeri/Flash per il semplice, OpenAI per il difficile | Lavoro quotidiano bilanciato con delega automatica |
| **`flash-first`** | Ibrida | DeepSeek Flash via API diretta per gran parte del lavoro | Conservare la quota OpenAI per il coordinamento |
| **`external-only`** | Solo Esterni | Solo modelli esterni (con consenso separato per il supervisore) | Risparmiare al 100% la quota OpenAI |

Le etichette umane sostituiscono i vecchi codici numerici (mantenendo la retrocompatibilità):

- **Rischio / privacy**: `public` (0), `private` (1), `sensitive` (2 — richiede `--sensitive` e blocca provider non attendibili).
- **Complessità**: `trivial` (0), `simple` (1), `moderate` (2), `complex` (3).
- **Incertezza**: `low` (0), `medium` (1), `high` (2).

> **Nota sui provider non OpenAI**: `openai-only` funziona da solo; per usare modelli esterni con `cxo` occorre configurare `codex-router` e autorizzare esplicitamente la fiducia con `cxo trust allow`.

---

## 3. Esempi didattici concreti e riusabili sui 3 scenari operativi

### Scenario A — Prompt diretti (Chat e CLI)

**1. Bugfix semplice e privato in chat:**

> @Codex Orchestrator aggiungi la validazione `Title` (`1..120`) in `src/TaskBoard.Api/Services/TaskStore.cs` e i relativi test xUnit. È un lavoro semplice e privato: avvia un solo worker e riportami modello, effort, token/costo e risultato di `dotnet test`.

**2. Cambio preset e verifica fiducia in chat:**

> @Codex Orchestrator controlla setup, modelli disponibili e autorizzazioni per questo progetto; poi prepara il passaggio a `flash-first` senza applicarlo ancora.

**3. Simulazione deterministica e verifica risparmio da terminale:**

```sh
cxo plan develop simple private low coding
cxo smart plan explore simple public low analysis --context=12000 --already=0 --report=500 --overhead=800 --verify=700
cxo analytics savings --compact
```

### Scenario B — Esecuzione di un dossier con `cxo`

Demo completa: [`examples/codex-cxo-web-dossier/`](./examples/codex-cxo-web-dossier/README.md).

**1. Setup rapido del progetto (da terminale):**

```sh
cxo setup verify
cxo setup apply project daily
cxo trust allow deepseek --up-to private
```

**2. Prompt pronto da incollare in chat Codex:**

```text
@Codex Orchestrator implementa integralmente TaskBoard Mini (ASP.NET Core
Minimal API, .NET 11 / net11.0) seguendo il dossier nella cartella corrente
(ordine: README.md, 01-SPEC.md, 02-TICKET.md, 03-COLLAUDO.md, AVANZAMENTO.md).

Modalità operativa:
- Usa supervisor: "follow-chat" e delega Adaptive / Smart Delegation.
- Esegui T-01 in sequenza; isola l'ondata parallela T-02 e T-03 con `cxo worktree`
  (preflight, create, inspect, merge-check, merge --confirm sotto lock, cleanup).
- Usa anti-polling e `--compact`. Aggiorna AVANZAMENTO.md a fine fase (unico writer).
- Chiudi con review indipendente finale (T-05, REVIEW-REPORT.md) e `dotnet test` verde.
- Non eseguire `git commit` né `git push`.
```

### Scenario C — Graph Engineering completo (`plan-run` + `worktree` + Review Loop)

Demo completa: [`examples/codex-web-graph/`](./examples/codex-web-graph/TUTORIAL.md) (`.NET 11`).

**1. Esempio riusabile di `phase-2-report.json` compatto (passato a `plan-run advance`):**

```json
{
  "schemaVersion": 1,
  "phaseId": "phase-2",
  "status": "completed",
  "delegationMode": "flat-fallback",
  "tickets": [
    { "ticketId": "T-02", "status": "verified" },
    { "ticketId": "T-03", "status": "verified" }
  ],
  "batchCommands": [],
  "openBlocks": [],
  "estimatedReportTokens": 180,
  "coordinator": {
    "ref": "root-main",
    "role": "root",
    "depth": 0,
    "wroteGlobalRegister": false
  }
}
```

**2. Sequenza CLI completa (import → validate → ondate → worktree → avanzamento → ripresa):**

```sh
# 1. Importa o valida il DAG (controllo cicli e file ownership)
cxo plan-run import --format=markdown --file=04-TICKET.md --plan-id=taskboard-v1 --worktrees=auto --write --compact
cxo plan-run validate taskboard-v1 --compact

# 2. Calcola l'ondata 1 -> ["T-01"]
cxo plan-run next taskboard-v1 --compact

# 3. Sull'ondata 2 (["T-02", "T-03"], createWorktrees: true), isola e integra sotto lock esclusivo
cxo worktree preflight --compact
cxo worktree create T-02 --base=main --plan=taskboard-v1 --compact
cxo worktree create T-03 --base=main --plan=taskboard-v1 --compact
cxo worktree merge-check T-02 --into=main --compact
cxo worktree merge T-02 --into=main --confirm --compact
cxo worktree cleanup T-02 --compact

# 4. Avanza lo stato cross-session dopo la validazione del rapporto
cxo plan-run advance taskboard-v1 --report-file=phase-2-report.json --write-state --compact

# 5. Ripresa in una nuova chat senza cronologia precedente
cxo plan-run next taskboard-v1 --state-file=.orchestrator/plans/taskboard-v1.state.json --compact
```

**3. Prompt pronto per attivare l'Automatic Review Loop in chat:**

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

---

## 4. Osservabilità, risparmio nelle 3 modalità e chiusura Flash

1. **Risparmio misurato (`cxo analytics savings`)**: confronta la spesa effettiva con una baseline di riferimento in tutte e tre le viste (`openai-only`, `hybrid`, `external-only`). Con `cxo analytics pricing sync-openrouter` aggiorni i listini equivalenti API in `pricing.json`.
2. **Vista live «Lavoro in corso» (`cxo live --compact` / `cxo dashboard`)**: mostra in tempo reale fase, ticket, subagenti invocati (modello/effort/stato), worktree attivi ed eventuali richieste `HELP Hn`.
3. **Telemetria anti-polling**: registra separatamente `rootTurns`, `coordinatorTurns`, `workerTurns` e `waitTurns`, rendendo subito visibile l'overhead di coordinamento.
4. **Chiusura opzionale con modello economico (`cxo continuity handoff --phase closure`)**: dopo l'esito `accepted` della review indipendente, permette di affidare controlli finali, hash e report a un modello Flash con perimetro `closure-only` e costi tracciati separatamente.
