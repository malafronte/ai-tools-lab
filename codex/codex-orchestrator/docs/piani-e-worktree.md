# Piani multi-ticket, worktree paralleli e anti-polling

`cxo` v4.0 mantiene piena compatibilità con entrambi i flussi di `multi-agents`:

1. **Dossier leggero:** file Markdown (`01-SPEC.md`, `02-TICKET.md`, `03-COLLAUDO.md`, `AVANZAMENTO.md`), routing tramite `cxo route` / skill `$orchestrate`, parallelismo locale con `cxo worktree` e review finale con contesto pulito (`fork_turns="none"`).
2. **Graph Engineering (DAG):** piano strutturato in `.orchestrator/plans/<planId>.json`, stato in `.orchestrator/plans/<planId>.state.json`, validazione aciclica e avanzamento per ondate con `cxo plan-run`.

## Gerarchia a profondità massima 2

```text
Root (modello della chat, unico writer dello stato globale)
 ├── Coordinatore di fase (fork_turns="none", contesto pulito)
 │    ├── Worker A (ticket / worktree A)
 │    └── Worker B (ticket / worktree B)
 └── Worker diretto (task singoli o flat-fallback)
```

- Con `delegationMode: "phase-coordinator"`, `maxDepth` vale **`2`**.
- Se l'host non espone `multi_agent_v2`, il motore passa automaticamente a `flat-fallback` (`maxDepth: 1`).

## Comandi `cxo plan-run`

```powershell
cxo plan-run validate taskboard-v1
cxo plan-run import --format=markdown --file=04-TICKET.md --plan-id=taskboard-v1 --write
cxo plan-run next taskboard-v1 --state-file=.orchestrator/plans/taskboard-v1.state.json --compact
cxo plan-run advance taskboard-v1 --report-file=phase-report.json --write-state --compact
```

`validate` accetta `PLAN_ID` oppure `--file=PATH`; `next` e `advance` usano `PLAN_ID` con `--state-file=PATH` e `--report-file=PATH`.

Ogni ticket può dichiarare opzionalmente `role` e `complexity` (in mancanza vengono inferiti da titolo e fase). `cxo plan-run next` arricchisce ogni ticket pronto e l'eventuale `phase-coordinator` con `recommendedRoute: { tier, model, effort, forkTurns }`, usando lo stesso motore puro `routing.mjs` della chat diretta.

In modalità `--compact`, `wave` resta un array di stringhe (`ticketId`) per compatibilità con i flussi `codex-web-graph`, mentre le rotte vengono esposte in `routes` e `coordinatorRoute`.

## Comandi `cxo worktree`

Per eseguire ticket paralleli che modificano codice senza conflitti sul working tree principale:

```powershell
cxo worktree preflight
cxo worktree create T-02
cxo worktree list
cxo worktree inspect T-02
cxo worktree merge-check T-02 --into main
cxo worktree merge T-02 --into main --confirm
cxo worktree cleanup T-02
cxo worktree recover
```

Tutti i comandi lavorano esclusivamente in locale con lock esclusivo dell'integratore, gestione non distruttiva dei casi `merge_conflict` e **zero `git push`**.

## Anti-polling e output compatto

- Lancia tutti i worker dell'ondata corrente e attendi il completamento senza turni di controllo a vuoto.
- Solo `Root` aggiorna lo stato del piano e `AVANZAMENTO.md`.
- Passa `--compact` (oppure imposta `CXO_COMPACT=1`) su `status`, `route`, `plan-run`, `worktree`, `analytics savings` e `live` per ridurre i byte di output JSON.

## Review indipendente (autoreview) di un piano

In v4.0 il vecchio motore `review-loop` della 3.x è stato rimosso: la review indipendente si ottiene usando il ruolo **`review`**, che forza sempre una delega a contesto pulito (**`fork_turns="none"`**). Non va confusa con `codex-auto-review`, che è il meccanismo interno di Codex per l'auto-approvazione dei comandi (`--approve-for-me`).

- `complexity: "medium"` → fascia `strong` (in `hybrid`: `deepseek/deepseek-v4.1-flash`, `max`).
- `complexity: "high"` o `--escalate` → fascia `escalation` (in `hybrid`: `gpt-6.3-astra`, `high`).

Per prompt pronti (review singola o ciclo multi-round) e un esempio completo di piano multi-ticket (`demo-v4.json`), vedi [esempi-e-faq.md](esempi-e-faq.md).
