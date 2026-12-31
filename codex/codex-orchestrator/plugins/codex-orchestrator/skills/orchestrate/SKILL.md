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

Valuta esecuzione diretta, delega parziale e delega completa nel contesto della conversazione.

Quando CXO è attivo, se una parte del lavoro ha un risultato verificabile, può procedere in parallelo o beneficia di una verifica indipendente, e la sua rotta prevede la delega, avvia un agente prima di svolgere quella parte. Gestisci direttamente i chiarimenti rapidi, le attività inseparabili e le parti con rotta `direct`. Mantieni in carico l’integrazione e la verifica finale.

- **Diretta** — Per un chiarimento o un controllo rapido rispondi tu.
- **Parziale** — Se lo sviluppo resta in chat e una verifica delle guide è delegabile, avvia il worker indicando i file da controllare e il risultato atteso. Nel frattempo implementa e testa il codice. Integra i riscontri e verifica gli esempi.
- **Completa** — Per una review autonoma puoi affidare l’intera analisi a un revisore con contesto pulito. Verifica i riscontri prima di rispondere.

Scegli ruolo e complessità per ciascuna parte. Una rotta `direct` vale per quella parte. Mantieni in chat il coordinamento, le decisioni trasversali e la verifica finale.

## Rotte disponibili

L’hook trasmette la regola di delega per ogni preset. Consulta `cxo route` dalla cartella del progetto per la singola parte candidata, usando modello ed effort della chat se disponibili. Se il launcher manca, puoi invocare con `node` il `cli.mjs` del plugin, due livelli sopra questa skill.

```text
cxo route <ruolo> [low|medium|high] [--chat-model=<modello>] [--chat-effort=<effort>] [--available=<lista>] [--fresh] [--parallel] [--escalate] [--compact]
```

Ruoli: `explore`, `docs`, `test`, `develop`, `debug`, `review`, `coordinator`.

- **`action: "direct"`** → svolgi in chat la parte interessata.
- **`action: "delegate"`** → quando la parte soddisfa la regola di delega, avvia l’agente prima di svolgerla. Passa a `spawn_agent` il `model` e l’`effort` restituiti dalla rotta. Aggiungi `fork_turns="none"` quando `forkTurns === "none"` (review indipendenti, esplorazioni corpose o contesto pulito). Rispetta `maxDepth` e comunica al coordinatore la profondità residua.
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
