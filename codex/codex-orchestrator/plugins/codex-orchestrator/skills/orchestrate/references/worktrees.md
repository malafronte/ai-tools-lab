# Worktree Git paralleli

Questa risorsa completa `orchestrate` per l'esecuzione parallela di ticket disgiunti. Completano il quadro [phase-coordinators.md](phase-coordinators.md). Tutti gli esempi usano dati sintetici e percorsi relativi al progetto: nessun percorso personale, segreto o trascrizione.

## 1. Comandi `cxo worktree`

```text
cxo worktree preflight [--compact]
cxo worktree create <ticketId> [--base=<ref>] [--plan=<id>] [--compact]
cxo worktree list [--compact]
cxo worktree inspect <id> [--compact]
cxo worktree merge-check <id> --into=<branch> [--compact]
cxo worktree merge <id> --into=<branch> --confirm [--compact]
cxo worktree cleanup <id> [--force] [--compact]
cxo worktree recover [--compact]
```

| Comando | Effetto |
| --- | --- |
| `preflight` | Verifica `git`, radice del repository, stato del working tree, supporto a `git worktree` e assenza di collisioni. Non crea artefatti. |
| `create` | Crea il worktree in `.orchestrator/worktrees/<id>` sul branch `cxo/<plan>/<ticket>` e registra i metadati. |
| `list` | Elenca i worktree con stato (`active`, `ready`, `merged`, `merge_conflict`, `orphaned`, `cleaned`). |
| `inspect` | Diff sintetico, file modificati e stato pulito/sporco rispetto alla base. |
| `merge-check` | In sola lettura verifica se il merge produrrebbe conflitti, senza muovere il branch di destinazione. |
| `merge` | Unisce solo senza conflitti e solo sotto lock, richiede `--confirm`. |
| `cleanup` | Rimuove worktree e metadati dopo il merge o con `--force`; il branch resta sempre. |
| `recover` | Rileva worktree orfani o metadati incoerenti e propone il ripristino sicuro. |

`--compact` e `CXO_COMPACT=1` riducono l'output a un riepilogo essenziale; senza flag l'output resta invariato.

## 2. Lock dell'unico integratore

`merge` e `cleanup` girano sotto un lock esclusivo: un solo integratore alla volta. Un lock orfano di un processo non più attivo produce `WORKTREE_LOCKED`; senza `recover` il lock resta e il comando non procede. Il Root risolve i conflitti prima di sbloccare la fase successiva e applica i merge in ordine deterministico.

## 3. `merge_conflict` non distruttivo

Se il merge incontra conflitti, lo stato diventa `merge_conflict`: non si forza nulla, il branch di destinazione e il worktree non cambiano, il worktree e il branch del ticket restano integralmente preservati e nessun dato viene perso. `cleanup` rifiuta la rimozione silenziosa senza `--force`. Gli esiti sono riportati in `phase-report.json` come blocchi reali.

## 4. Protezione del lavoro dell'utente

La preservazione del working tree sporco dell'utente è una garanzia invariante. Se il working tree principale contiene modifiche non committate, `create` parte sempre dal commit base (`HEAD` o `--base`) **senza** toccare, accodare, stasare o sovrascrivere i file sporchi dell'utente. Merge-check e merge non modificano il working tree quando il branch di destinazione non è quello estratto. Zero `git push`.

## 5. Zero operazioni remote

Nessun comando di `cxo worktree` interagisce con repository remoti. L'allowlist dei sottocomandi Git non include `push`, `fetch`, `pull`, `clone`, `ls-remote`, `send-pack` o `request-pull`, e i test verificano la superficie, i sorgenti e il tracciato di esecuzione.

## 6. Fallback automatico non Git

Se `preflight` rileva che la cartella non è un repository Git (o `git` non è disponibile), il coordinamento passa automaticamente al fallback non distruttivo `logical-file-locks`: `mode` e `fallback` diventano `logical-file-locks`, eventuali sovrapposizioni su `fileIds` vengono serializzate e il motivo è dichiarato. Il fallback non crea artefatti e `create` risponde `WORKTREE_UNAVAILABLE` finché non si torna su Git. Percorsi con traversal (`..`, `../`, `..\\`), symlink o junction vengono rifiutati con `WORKTREE_INVALID_NAME` o `WORKTREE_LINKED_PATH`.
