# Opzione 2 · Root leggero e coordinatori di fase

Questa risorsa completa `orchestrate` per i piani multi-ticket. Completano il quadro [worktrees.md](worktrees.md), [smart-delegation.md](smart-delegation.md) e il protocollo di [review-loop.md](review-loop.md). Gli esempi usano dati sintetici: nessun percorso personale, segreto o trascrizione.

## 1. Architettura a tre livelli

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

## 2. `fork_turns="none"` non è `multi_agent_version: "v2"`

Sono due concetti distinti e non vanno confusi:

- **`fork_turns="none"`** è un parametro di `spawn_agent` indipendente da `v1`/`v2`: decide soltanto che il Coordinatore di fase parte con **contesto pulito**, senza ereditare la cronologia del Root. È la difesa principale contro l'accumulo di contesto e vale anche a un solo livello di profondità.
- **`multi_agent_version: "v2"`** è la modalità principale che governa la **delega annidata** (`Root → Coordinatore → Worker`). Su Codex `0.179.0` la delega annidata è governata da `multi_agent_v2`, mentre `max_depth` è un parametro `v1`-only ignorato da `v2`.

Con `deepseek/deepseek-v4.1-flash` già configurato in `v2` su `codex-router` si opera sempre in modalità piena `v2`, senza scendere a `v1`.

## 3. Abilitare `v2` in `codex-router`

Prima di avviare un Coordinatore di fase verifica che l'host esponga `multi_agent_v2` e che il modello assegnato possa invocare `spawn_agent`. Per abilitare la delega annidata sull'host:

```text
node src/control.mjs subagents set <provider/modello> on
```

Il suggerimento è letterale e coincide con `PLAN_DELEGATION_HINT`. Non cambiare la configurazione dell'host per aggirare un diniego di policy.

## 4. Fallback automatico `flat-fallback`

Se `v2` è assente o non verificabile, o il modello del coordinatore non può invocare `spawn_agent`, il sistema applica il degrado controllato a profondità 1 (`Root → Worker`), continua a valere l'anti-polling con `submit-batch`, `event-batch` e `--compact`, dichiara `delegationMode: "flat-fallback"` e mostra come abilitare `v2`. Il fallback non blocca il lavoro.

`detectDelegationMode` restituisce `phase-coordinator` (maxDepth 2, `forkTurns: "none"`) oppure `flat-fallback` (maxDepth 1) con un `reason` e l'`hint`. `DELEGATION_MAX_DEPTH` fissa `{'phase-coordinator': 2, 'flat-fallback': 1}`.

## 5. Responsabilità

- **Root:** valida il piano, verifica le capacità dell'host, avvia un Coordinatore per macro-fase o gruppo parallelo con `fork_turns="none"` passando solo criteri, file/branch di base, budget della fase e formato di risposta atteso; riceve **un solo `phase-report.json`** compatto; è l'**unico writer** del registro globale, aggiornato in blocco con `submit-batch` o `event-batch`; interviene direttamente solo su blocco reale, conflitto non risolvibile o decisione architetturale.
- **Coordinatore di fase:** non legge né modifica il registro globale; assegna i ticket del lotto ai worker foglia rispettando l'ownership esclusiva dei file e il budget della fase; gestisce i `HELP H1/H2` locali entro i propri poteri; chiude i worker terminati e restituisce un unico `phase-report.json`.
- **Worker foglia:** esegue un singolo ticket senza delegare; lavora nella directory con ownership esclusiva oppure nel Git worktree dedicato; consegna diff sintetico, test mirati e al massimo cinque evidenze.

## 6. Contratto di `phase-report.json`

```json
{
  "schemaVersion": 1,
  "phaseId": "F1",
  "status": "completed",
  "delegationMode": "phase-coordinator",
  "tickets": [
    {
      "ticketId": "V3-02",
      "status": "verified",
      "worktreeId": "wt-v3-02",
      "branch": "cxo/v3/v3-02",
      "changedFiles": ["plugins/codex-orchestrator/engine.mjs"],
      "tests": { "passed": 18, "failed": 0, "proofRef": "test-v3-02" },
      "usage": { "kind": "unknown" }
    }
  ],
  "batchCommands": [],
  "openBlocks": [],
  "estimatedReportTokens": 320
}
```

Il validatore `validatePhaseReport` controlla schema, campi ammessi, coerenza degli esiti (`status`, `openBlocks`, `coordinator`) e limite di token. Solo il Root applica il rapporto al registro tramite `plan-run advance`.

## 7. `maxReportTokens` e `report_too_long`

Un rapporto oltre `maxReportTokens` (default 600, intervallo 100–4000) produce `report_too_long`: non genera risparmi retroattivi, non avvia un riassuntore LLM esterno e conserva evidenze, errori e rischi. Si chiede solo il riferimento mancante con il prossimo `HELP Hn`, non una rilettura completa.

## 8. Chiusura opzionale con Flash

Dopo l'esito `accepted` della review indipendente la fase di chiusura (copia controllata, SHA-256, test finali, privacy check, `REPORT-FINALE.md`) può essere affidata a un modello economico autorizzato, in due forme equivalenti:

1. **Coordinatore di chiusura `fork_turns="none"`** con modello economico (es. `deepseek/deepseek-v4.1-flash`, effort `high`/`max`) e perimetro bloccato a sole operazioni di chiusura e verifica.
2. **Hand-off verso chat temporanea Flash** con:

```text
node "<CLI>" continuity handoff --phase closure
```

L'hand-off prepara uno snapshot `phaseScope: "closure-only"` che non autorizza modifiche al codice sorgente, nuove campagne di review o ampliamenti di budget, registra le prove già superate e la `fingerprint` del candidato congelato, e apre un segmento di supervisione separato in analytics così i costi di chiusura sono attribuiti correttamente al modello Flash. Se il modello economico manca o non ha il consenso al contesto, segnala il blocco senza sostituirlo silenziosamente.
