# Codex Orchestrator (`cxo`) v4.0

**Codex Orchestrator** delega automaticamente i task isolabili, le esplorazioni e le review indipendenti al modello ed effort più adatti, senza blocchi né cerimonie in chat.

- **Un solo concetto:** scegli uno dei **3 preset** (`openai`, `hybrid`, `external`). Il preset è già la tua autorizzazione esplicita.
- **Sola lettura in chat:** `cxo route` e l'hook `UserPromptSubmit` non scrivono su disco, non aprono SQLite e non chiamano `codex app-server`.
- **Gerarchia pulita (profondità massima 2):** `Root → Coordinatore di fase → Worker`, con `flat-fallback` automatico a profondità 1.
- **Pronto per lavori complessi:** include piani multi-ticket DAG (`cxo plan-run`), Git worktree paralleli (`cxo worktree`), `--compact` e dashboard dei risparmi (`cxo dashboard`).

## I 3 preset inclusi

| Preset | Quando usarlo | `fast` | `standard` | `strong` | `escalation` |
| --- | --- | --- | --- | --- | --- |
| **`openai`** *(default)* | Solo OpenAI, zero dipendenze esterne | `gpt-6-luna` (`low`) | `gpt-6.2-sol` (`medium`) | `gpt-6.2-sol` (`xhigh`) | `gpt-6.3-astra` (`high`) |
| **`hybrid`** | Chat OpenAI + worker economici via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `gpt-6.3-astra` (`high`) |
| **`external`** | Tutto su modelli esterni via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `deepseek/deepseek-v4-pro` (`high`) |

Per cambiare una singola fascia senza toccare le altre:

```powershell
cxo preset set fast openrouter/deepseek-flash-latest low
```

## Installazione rapida

```powershell
node install.mjs          # oppure .\install.ps1 su Windows
cxo status                # verifica preset e fasce attive
```

Poi apri una nuova chat in Codex e usa le **3 skill**: `$orchestrate`, `$setup`, `$analytics`. Vedi [INSTALL.md](INSTALL.md) per opzioni, aggiornamento, rimozione e rollback.

## 3 esempi d'uso

### 1. Chat diretta

```powershell
cxo route explore medium --chat-model=gpt-6.3-astra --compact
cxo route review high --fresh --compact
```

In chat l'output resta sobrio: niente stime token né banner di valutazione; mostra solo quali task vengono delegati, a quale modello/effort e con quale gerarchia.

### 2. Piano multi-ticket DAG e worktree paralleli

```powershell
cxo plan-run validate .orchestrator/plans/taskboard-v1.json
cxo plan-run next .orchestrator/plans/taskboard-v1.json --compact
cxo worktree preflight
```

### 3. Dashboard locale dei risparmi

```powershell
cxo dashboard
cxo analytics savings --mode all --compact
```

La dashboard gira in locale su `127.0.0.1` usando `~/.codex/orchestrator/analytics/analytics.db` (schema v5) ed esclude automaticamente `codex-auto-review` dai risparmi.

## Documentazione

- [QUICKSTART.md](QUICKSTART.md) — Primi 5 minuti con OpenAI e `codex-router`
- [INSTALL.md](INSTALL.md) — Installazione, aggiornamento, rimozione e rollback
- [CHANGELOG.md](CHANGELOG.md) — Cronologia versioni (inclusa la 4.0.0)
- [docs/preset-e-modelli.md](docs/preset-e-modelli.md) — I 3 preset, personalizzazione fasce e migrazione da 3.x
- [docs/piani-e-worktree.md](docs/piani-e-worktree.md) — Dossier leggero, DAG, profondità 2 e anti-polling
- [docs/dashboard.md](docs/dashboard.md) — Dashboard risparmi, `codex-auto-review` e listini
- [docs/cli.md](docs/cli.md) — Riferimento sintetico di tutti i comandi CLI
