---
name: orchestrate
description: "Delega task isolabili, esplorazioni, review indipendenti, piani multi-ticket e worktree paralleli con `cxo` v4 (preset openai, hybrid, external)."
---

# Codex Orchestrator · `orchestrate`

## Instradamento dell'intento

- **Scelta preset, cambio modello di una fascia, `cxo on/off`** → skill `setup`.
- **Dashboard risparmi, modelli, pricing, stato live** → skill `analytics`.
- **Esecuzione di un compito, delega, review indipendente, piano multi-ticket o worktree paralleli** → questa skill.

## Principi operativi

1. **Il preset scelto dall'utente è già l'autorizzazione.** Nessun blocco, nessun consenso extra e nessun controllo interno di rischio/privacy prima di delegare.
2. **Sola lettura per instradare.** `cxo route` e l'hook `UserPromptSubmit` non scrivono su disco, non aprono SQLite e non chiamano `codex app-server`.
3. **Gerarchia massima = 2:** `Root → Coordinatore di fase → Worker`. Se l'host non espone `multi_agent_v2`, passa automaticamente a `flat-fallback` (profondità 1).
4. Valuta ogni richiesta in silenzio. Comunica solo progressi utili, senza banner o resoconti del routing.

## Scelta per ogni richiesta

Valuta esecuzione diretta, delega parziale e delega completa nel contesto della conversazione. Cerca anche una singola parte che un worker possa completare mentre tu prosegui. Preferisci la delega se il tempo risparmiato, il minor costo o una verifica indipendente giustificano il coordinamento.

- **Diretta** — Per un chiarimento o un controllo rapido rispondi tu.
- **Parziale** — Se aggiorni codice e guide, puoi affidare la guida a un worker indicando i file di sua competenza e il comportamento atteso. Nel frattempo implementa e testa il codice. Integra la guida e verifica gli esempi.
- **Completa** — Per una review autonoma puoi affidare l’intera analisi a un revisore con contesto pulito. Verifica i riscontri prima di rispondere.

Scegli ruolo e complessità per ciascuna parte. Una rotta `direct` vale per quella parte. Mantieni in chat il coordinamento, le decisioni trasversali e la verifica finale.

## Rotte disponibili

Usa le opzioni di `cxo route` già calcolate da UserPromptSubmit. Richiama la CLI (`../../cli.mjs` o `cxo`) solo se mancano le opzioni o servono parametri aggiuntivi, ad esempio disponibilità, parallelismo o escalation.

```text
cxo route <ruolo> [low|medium|high] [--chat-model=<modello>] [--chat-effort=<effort>] [--available=<lista>] [--fresh] [--parallel] [--escalate] [--compact]
```

Ruoli: `explore`, `docs`, `test`, `develop`, `debug`, `review`, `coordinator`.

- **`action: "direct"`** → svolgi in chat la parte interessata.
- **`action: "delegate"`** → valuta il vantaggio rispetto al costo di coordinamento. Gestisci direttamente richieste rapide o inseparabili dal contesto. Per una delega utile invoca `spawn_agent` con esattamente `model` ed `effort` restituiti; aggiungi `fork_turns="none"` quando `forkTurns === "none"` (review indipendenti, esplorazioni corpose o contesto pulito).
- **Escalation reale:** usa `--escalate` solo dopo un fallimento o uno stallo effettivo del worker.

## Piani multi-ticket e worktree paralleli

Per lavori strutturati mantieni lo stato dentro `.orchestrator/` nel progetto:

```text
cxo plan-run validate|import|next|advance ... [--compact]
cxo worktree preflight|create|list|inspect|merge-check|merge|cleanup|recover ... [--compact]
```

- **Unico writer:** solo `Root` aggiorna stato del piano e `AVANZAMENTO.md`.
- **Nessun conflitto sui file:** usa `cxo worktree` per ticket paralleli che modificano codice. Mai eseguire `git push` senza ordine esplicito dell'utente.
- **Anti-polling:** lancia l'ondata di worker e attendi il completamento senza turni di controllo a vuoto.
