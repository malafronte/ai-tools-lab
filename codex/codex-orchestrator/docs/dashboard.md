# Dashboard locale dei risparmi (`analytics/`)

La dashboard funziona interamente in locale su `127.0.0.1` e non invia dati verso l'esterno. Il database SQLite vive in `~/.codex/orchestrator/analytics/analytics.db` (schema v5).

## Avvio e arresto

```powershell
cxo dashboard                  # avvia su porta libera e apre il browser
cxo dashboard --no-open        # avvia senza aprire il browser
cxo dashboard --port 4310      # porta fissa
cxo dashboard stop             # arresta il server attivo
```

## Comandi `cxo analytics`

```powershell
cxo analytics status
cxo analytics sync
cxo analytics summary [--project] [--days N|today]
cxo analytics models [--category CAT] [--days N]
cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline CHIAVE] [--days N|today] [--compact]
cxo analytics live [--project-root DIR] [--compact]
cxo analytics pricing show
cxo analytics pricing sync-openrouter [--dry-run]
cxo analytics export csv|models.csv|json [--project] [--days N] [--out FILE]
cxo analytics doctor
cxo analytics enable | disable
```

## Le 3 modalità di risparmio

`cxo analytics savings` confronta il consumo effettivo rispetto al modello di riferimento (`--baseline`) nelle tre modalità:
- `openai-only`
- `hybrid`
- `external-only`
- oppure `all` per ottenere il confronto completo.

## Esclusione di `codex-auto-review`

Le approvazioni automatiche interne di Codex (`codex-auto-review`) sono escluse dal costo confrontato, dal riferimento e dalle percentuali di risparmio in dashboard, CLI, API ed esportazioni. Le review svolte dai worker continuano a essere conteggiate.

## Listini e fonti opt-in

- **Nessun prezzo inventato:** un modello privo di listino in `pricing.json` resta `N/D`.
- **Aggiornamento da OpenRouter:** usa `cxo analytics pricing sync-openrouter --dry-run` per vedere quali modelli vengono aggiornati, poi rimuovi `--dry-run` per salvare.
- **Fonti locali:** le importazioni da sessioni Codex native (`sources.codexNative`) e da `codex-router` (`sources.codexRouter`) sono attivabili dalla scheda **Impostazioni** della dashboard.
- **Isolamento:** il modulo `analytics/` non viene mai caricato dall'hook `UserPromptSubmit` né da `cxo route`.
