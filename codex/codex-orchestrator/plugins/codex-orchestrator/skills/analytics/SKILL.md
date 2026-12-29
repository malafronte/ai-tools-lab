---
name: analytics
description: "Avvia la dashboard locale di Codex Orchestrator (`cxo`) e legge risparmi, modelli, pricing, esportazioni e vista live."
---

# Codex Orchestrator · `analytics`

Dashboard e metriche funzionano interamente in locale su `127.0.0.1` usando il database SQLite `~/.codex/orchestrator/analytics/analytics.db` (schema v5).

## Comandi principali

```text
cxo dashboard [--no-open] [--port N]
cxo dashboard stop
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

## Come leggere i dati

- **Risparmio nelle 3 modalità:** `openai-only`, `hybrid`, `external-only` (oppure `all` per il confronto completo).
- **`codex-auto-review` escluso:** le approvazioni automatiche interne di Codex sono escluse dal costo confrontato, dal riferimento e dalle percentuali di risparmio; le review svolte dai worker continuano a contare.
- **Listini reali, niente prezzi inventati:** se un modello non ha un listino in `pricing.json`, il costo resta `N/D`. Usa `cxo analytics pricing sync-openrouter --dry-run` per controllare l'aggiornamento prima di salvarlo.
- **Fonti opt-in:** le importazioni da sessioni Codex native e `codex-router` si attivano dalle **Impostazioni** della dashboard (`sources.codexNative`, `sources.codexRouter`).
- **Isolamento:** `analytics/` non viene mai caricata dall'hook `UserPromptSubmit` né da `cxo route`.
