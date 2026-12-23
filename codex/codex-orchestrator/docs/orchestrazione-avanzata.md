# Orchestrazione avanzata · Opzione 2, piani multi-ticket e anti-polling

Questa guida completa [README.md](../README.md) e [QUICKSTART.md](../QUICKSTART.md) sui temi dell'orchestrazione avanzata: **Coordinatori di fase** (Opzione 2), piani multi-ticket eseguiti in autonomia, protocollo **anti-polling**, lotti atomici `submit-batch`/`event-batch`, output compatto `--compact` e chiusura opzionale affidata a un modello economico.

Tutti gli esempi usano identificativi sintetici e percorsi relativi al progetto: nessun percorso personale, segreto o trascrizione. `cxo` è l'alias della CLI centrale.

## 1. Che cos'è l'Opzione 2 (Coordinatori di fase)

L'esecuzione di un piano con più ticket può essere organizzata su tre livelli:

```text
Root (modello della chat: leggero nel contesto, unico writer del registro)
 ├── Coordinatore di fase 1 (fork_turns="none", contesto pulito, sola fase 1)
 │    ├── Worker A (ticket disgiunto, opzionalmente su worktree A)
 │    └── Worker B (ticket disgiunto, opzionalmente su worktree B)
 ├── Coordinatore di fase 2 (fork_turns="none", contesto pulito)
 │    └── ...
 └── Coordinatore di chiusura (opzionale, es. Flash per sync, hash e report)
```

La profondità di delega è limitata a `Root → Coordinatore → Worker`; un worker foglia non delega ulteriormente.

- **Root:** valida il piano, verifica le capacità dell'host, avvia un Coordinatore per macro-fase con `fork_turns="none"` passando solo criteri, file/branch di base, budget della fase e formato di risposta atteso; riceve un solo `phase-report.json` compatto; è l'**unico writer** del registro globale.
- **Coordinatore di fase:** non legge né modifica il registro globale; assegna i ticket del lotto ai worker foglia rispettando l'ownership esclusiva dei file; gestisce i `HELP H1/H2` locali entro i propri poteri; restituisce un unico `phase-report.json`.
- **Worker foglia:** esegue un singolo ticket senza delegare; lavora nella directory con ownership esclusiva oppure nel Git worktree dedicato; consegna diff sintetico, test mirati e al massimo cinque evidenze.

## 2. `fork_turns="none"` non è `multi_agent_version: "v2"`

Sono due concetti distinti e non vanno confusi:

- **`fork_turns="none"`** è un parametro di `spawn_agent` indipendente da `v1`/`v2`: decide soltanto che il Coordinatore di fase parte con **contesto pulito**, senza ereditare la cronologia del Root. È la difesa principale contro l'accumulo di contesto e vale anche a un solo livello di profondità.
- **`multi_agent_version: "v2"`** è la modalità principale che governa la **delega annidata** (`Root → Coordinatore → Worker`). Su Codex `0.179.0` la delega annidata è governata da `multi_agent_v2`, mentre `max_depth` è un parametro `v1`-only ignorato da `v2`.

## 3. Abilitare `v2` in `codex-router`

Prima di avviare un Coordinatore di fase verifica che l'host esponga `multi_agent_v2` e che il modello assegnato possa invocare `spawn_agent`. Per abilitare la delega annidata sull'host:

```text
node src/control.mjs subagents set <provider/modello> on
```

Esempio con il modello di riferimento per qualità/prezzo:

```text
node src/control.mjs subagents set deepseek/deepseek-v4.1-flash on
```

Il suggerimento è letterale e coincide con `PLAN_DELEGATION_HINT`. Non cambiare la configurazione dell'host per aggirare un diniego di policy.

## 4. Fallback automatico `flat-fallback`

Se `v2` è assente o non verificabile, o il modello del coordinatore non può invocare `spawn_agent`, il sistema applica il degrado controllato a profondità 1 (`Root → Worker`), continua a valere l'anti-polling con `submit-batch`, `event-batch` e `--compact`, dichiara `delegationMode: "flat-fallback"` e mostra come abilitare `v2`. Il fallback non blocca il lavoro.

`detectDelegationMode` restituisce `phase-coordinator` (maxDepth 2, `forkTurns: "none"`) oppure `flat-fallback` (maxDepth 1) con un `reason` e l'`hint`. `DELEGATION_MAX_DEPTH` fissa `{'phase-coordinator': 2, 'flat-fallback': 1}`.

## 5. Piani multi-ticket con `cxo plan-run`

Lo schema del piano vive in `.orchestrator/plans/<planId>.json` (`schemaVersion: 1`, `planId`, `autonomyMode: "full-until-blocked"`, `useWorktrees: "auto"|"always"|"never"`, `phases[]` con `tickets[]`).

```text
cxo plan-run validate PLAN_ID [--file=PATH | --input=JSON] [--compact]
cxo plan-run import --format=json|markdown (--input=... | --file=PATH) [--plan-id=ID] [--autonomy=MODALITÀ] [--worktrees=auto|always|never] [--write] [--compact]
cxo plan-run next PLAN_ID [--state=JSON | --state-file=PATH] [--capabilities=JSON] [--compact]
cxo plan-run advance PLAN_ID (--report=JSON | --report-file=PATH) [--state=JSON | --state-file=PATH] [--capabilities=JSON] [--write-state] [--compact]
```

- `validate` verifica che le dipendenze `dependsOn` formino un **DAG** (*Directed Acyclic Graph*, grafo orientato aciclico) valido e che i file siano disgiunti nello stesso `parallelGroup`.
- `import` accetta JSON canonico e tabelle Markdown strutturate (per esempio un file `04-TICKET.md`).
- `next <planId>` restituisce la prossima ondata eseguibile e `delegationMode` (`phase-coordinator` se `v2` attivo, `flat-fallback` se assente).
- `advance <planId> --input=<phase-report.json>` valida il rapporto, verifica `estimatedReportTokens <= maxReportTokens` (altrimenti `report_too_long`, senza riassuntore LLM) e sblocca l'ondata successiva. Solo il Root applica il rapporto al registro globale.

> **Che cos'è un DAG (*Directed Acyclic Graph*) e come lo usa Codex**
>
> Un **grafo orientato aciclico** rappresenta le dipendenze tra i ticket del piano:
>
> - **Orientato (*Directed*):** ogni voce in `dependsOn` stabilisce una direzione precisa (per esempio `T-01 → T-02`: `T-02` può partire solo dopo che `T-01` è terminato).
> - **Aciclico (*Acyclic*):** non sono ammesse dipendenze circolari (per esempio `T-01` che aspetta `T-02` e `T-02` che aspetta `T-01`), così il piano non può mai bloccarsi all'infinito.
>
> **Come viene usato da Codex:**
>
> 1. **Prima dell'avvio (`cxo plan-run validate`):** controlla che il grafo non contenga cicli né sovrapposizioni di file nello stesso gruppo parallelo.
> 2. **Calcolo delle ondate (`cxo plan-run next`):** individua automaticamente tutti i ticket i cui prerequisiti sono già soddisfatti e li affida **in parallelo** ai subagenti (eventualmente in Git worktree separati).
> 3. **Avanzamento automatico (`cxo plan-run advance`):** alla chiusura di un'ondata registra gli esiti e sblocca subito i ticket dipendenti pronti per l'ondata successiva, senza dover gestire a mano l'ordine di esecuzione.

```sh
cxo plan-run import --file piano.json --worktrees auto
cxo plan-run next piano-2026
```

Un rapporto oltre `maxReportTokens` (default 600, intervallo 100–4000) produce `report_too_long`: non genera risparmi retroattivi, non avvia un riassuntore LLM esterno e conserva evidenze, errori e rischi. Si chiede solo il riferimento mancante con il prossimo `HELP Hn`.

## 6. Anti-polling obbligatorio

1. **Attesa per ondata, mai polling a vuoto.** Dopo lo spawn di N worker indipendenti non si interroga lo stato in ciclo stretto: si attende la notifica di completamento oppure si usa una sola attesa batch con timeout congruo al compito. Il silenzio da solo non è uno stallo.
2. **Nessun turno di solo «controllo progressi».** Un'interrogazione senza un nuovo evento utile (file pronto, notifica, errore) è vietata.
3. **Aggregazione dei risultati.** Le verifiche e le registrazioni di più ticket completati nella stessa ondata si raggruppano in un solo turno e in una sola chiamata CLI batch.
4. **Telemetria dedicata.** Il sistema registra `waitTurns` (turni di attesa/polling), `coordinatorTurns`, `rootTurns` e `workerTurns`, così la dashboard mostra la riduzione dell'overhead di coordinamento e il rapporto tra turni di coordinamento e turni produttivi.

## 7. Lotti atomici e idempotenti

`cxo review-loop submit-batch <ID> --available=<JSON>` accetta su stdin (o `--file=<path>`) un payload `{ "batchCommandId", "expectedRev", "commands": [...] }`:

- **Atomicità tutto-o-niente:** se un comando fallisce validazione o transizione, non viene scritto nulla e la risposta indica `failedIndex` e `code`.
- **Idempotenza su replay:** lo stesso `batchCommandId` nello stesso stato restituisce `{ ok: true, replayed: true }` senza duplicare eventi o consumare contatori.
- **Conflitto di revisione:** `expectedRev` obsoleto produce `REV_MISMATCH`.

```text
cxo review-loop submit-batch CAMPAIGN_ID --file=batch.json
```

`cxo event-batch [--file=<path>]` registra in una sola invocazione gli eventi conclusivi o di avanzamento di più run (`RUN`, `REV`, `EVENTO`, con `Hn`, `--worker-thread`, `--turn`), applicando le stesse regole di revisione, idempotenza e atomicità.

```text
cxo event-batch --file=eventi.json
```

Il Root aggiorna il registro globale solo con questi batch: nessuna scrittura sparsa per tick di polling.

## 8. Output compatto `--compact`

`--compact` (o la variabile d'ambiente `CXO_COMPACT=1`) riduce l'output di almeno il 50% dei byte e conserva i campi essenziali (`ok`, `mode`, `profile`, `supervisor`, `blockedReason`, `campaignRev`, `state`, `nextAction`, `errors`, `fingerprint`). Vale per `status`, `doctor`, `plan`, `review-loop`, `event-batch`, `worktree`, `plan-run`, `analytics savings`, `analytics live`, `smart`, `setup` e i comandi `ux`.

```sh
cxo plan-run next piano-2026 --compact
CXO_COMPACT=1 cxo worktree list
```

Senza flag l'output JSON resta identico alla versione precedente: `--compact` è una proiezione ridotta, non un formato diverso.

## 9. Chiusura opzionale con Flash

Dopo l'esito `accepted` della review indipendente, la fase di chiusura (copia controllata, SHA-256, test finali, controllo privacy e `REPORT-FINALE.md`) può essere affidata a un modello economico autorizzato, in due forme equivalenti:

1. **Coordinatore di chiusura `fork_turns="none"`** con un modello economico (per esempio `deepseek/deepseek-v4.1-flash`, effort `high`/`max`) e perimetro bloccato a sole operazioni di chiusura e verifica.
2. **Hand-off verso una chat temporanea Flash**:

```text
cxo continuity handoff --phase closure
```

L'hand-off prepara uno snapshot `phaseScope: "closure-only"`: non autorizza modifiche al codice sorgente, nuove campagne di review o ampliamenti di budget; registra le prove già superate e la `fingerprint` del candidato congelato; apre un segmento di supervisione separato in analytics, così i costi di chiusura sono attribuiti correttamente al modello Flash. Se il modello economico manca o non ha il consenso al contesto, il comando segnala il blocco (`closure_consent_required`) senza sostituirlo silenziosamente.

## 10. Collegamenti utili

- [Worktree paralleli](worktree-paralleli.md) — esecuzione di ticket disgiunti su Git worktree.
- [README.md](../README.md) — panoramica, preset e primi passi.
- [UX-ANALYTICS.md](../UX-ANALYTICS.md) — vista live «Lavoro in corso», risparmio e metriche di efficienza.
