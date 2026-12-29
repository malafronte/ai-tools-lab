# Riferimento CLI (`cxo` v4.0)

Tutti i comandi che supportano `--compact` accettano anche la variabile d'ambiente `CXO_COMPACT=1`.

| Comando | Scopo |
| --- | --- |
| `cxo status [--compact]` | Mostra preset attivo, fasce configurate, `enabled`, `maxDepth` e `parallel` |
| `cxo on [--project]` / `cxo off [--project]` | Attiva o disattiva l'orchestrazione globalmente o per progetto |
| `cxo preset list` | Elenca i 3 preset inclusi (`openai`, `hybrid`, `external`) |
| `cxo preset use <nome> [--project]` | Applica un preset globalmente o in `.orchestrator/config.json` |
| `cxo preset set <fascia> <modello> <effort> [--project]` | Modifica una fascia (`fast`, `standard`, `strong`, `escalation`) e imposta `preset: "custom"` |
| `cxo route <ruolo> [low\|medium\|high] [--chat-model=...] [--chat-effort=...] [--available=...] [--fresh] [--parallel] [--escalate] [--compact]` | Decisione rapida e in sola lettura: `direct` o `delegate` |
| `cxo plan-run validate\|import\|next\|advance ... [--compact]` | Piani multi-ticket DAG e coordinatori di fase |
| `cxo worktree preflight\|create\|list\|inspect\|merge-check\|merge\|cleanup\|recover ... [--compact]` | Git worktree paralleli locali (zero `git push`) |
| `cxo dashboard [--no-open] [--port N]` | Avvia la dashboard locale dei risparmi |
| `cxo dashboard stop` | Arresta la dashboard in esecuzione |
| `cxo analytics <sottocomando>` | `status`, `sync`, `summary`, `models`, `savings`, `live`, `pricing`, `export`, `doctor`, `enable`, `disable` |
| `cxo live [--compact]` | Scorciatoia per `cxo analytics live` |
| `cxo hook` | Hook `UserPromptSubmit` in sola lettura |
| `cxo help` | Elenca i comandi principali |

## Alias di compatibilità

Per mantenere funzionanti gli esempi storici `multi-agents`:

| Alias | Equivalente v4 |
| --- | --- |
| `cxo setup verify` | `cxo status` con `ok: true` |
| `cxo setup current` | `cxo status` |
| `cxo setup list` | `cxo preset list` |
| `cxo setup apply [global\|project] <nome> [--dry-run]` | `cxo preset use <nome> [--project]` (con mappatura alias 3.x) |
