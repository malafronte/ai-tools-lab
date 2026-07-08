# Minions + `gbrain sync --source` — corso didattico sotto git

Sincronizza un **corso didattico sotto version control** (repo git di `.md`) nel brain, in modo **git-aware e incrementale** (solo i file cambiati via `git diff`), automaticamente.

> **Prerequisito:** la cartella del corso è un **repo git** con almeno un commit, e la source è registrata:
> ```bash
> cd "$HOME/gbrain-md/corso-so" && git init && git add -A && git commit -m "iniziale"
> gbrain sources add corso-so --path "$HOME/gbrain-md/corso-so"
> ```

## Cosa funziona su Windows (testato)

| Approccio | Funziona? | Note |
|---|---|---|
| **CLI `gbrain sync --source <id> --repo <path>`** | ✅ **sì** (testato) | git-aware incrementale + `embed --stale`. **Path raccomandato su Windows.** |
| **Job Minion `import`** (`jobs submit import --params '{"dir":"..."}'`) | ✅ sì (testato) | idempotente via `content_hash`, **git-agnostic** (non usa git diff; ri-scan tutti i `.md`, salta gli unchanged). Va bene per piccoli corsi. |
| **Job Minion built-in `sync`** (`jobs submit sync`) | ❌ no (testato) | su Windows targetta il repo **di default** del brain; ignora il repo per-source → "No repo path specified". |
| **Job Minion `shell`** | ❌ no su Windows | bun è un processo Windows e non vede `/bin/sh` di MSYS → `uv_spawn '/bin/sh'`. (Funziona su Linux/macOS.) |

> Il task utente chiedeva "Minions che usano `gbrain sync --source`". Su Windows il modo **testato e funzionante** per il sync git-aware è la **CLI lanciata da Task Scheduler** (che è il "cron daemon" di Windows). I job Minions `sync`/`shell` hanno il limite Windows sopra; l'alternativa Minions-nativa è il job `import` (idempotente).

## Setup (CLI git-aware, raccomandato)
```powershell
# 1) registra il task orario (copia il runner in ~\, crea 'gbrain-git-sync-corso-so')
powershell -ExecutionPolicy Bypass -File register-gbrain-git-sync.ps1
# oppure con la tua source: -SourceId sistemi -IntervalMinutes 30

# 2) verifica
Start-ScheduledTask gbrain-git-sync-corso-so
Get-ScheduledTaskInfo gbrain-git-sync-corso-so | fl LastRunTime,LastTaskResult
Get-Content ~\.gbrain\git-sync-*.log -Tail 20
gbrain search "scheduler" --source corso-so
```
Il runner (`run-gbrain-git-sync.ps1`) fa `gbrain sync --source <id> --repo <path>` + `gbrain embed --stale`, con log. Se la cartella **non** è git, ricade automaticamente sul job `import` (fallback idempotente).

## Alternativa: job Minion `import` (idempotente)
Se preferisci il job Minions nativo (e non ti serve il git-diff):
```bash
gbrain jobs submit import --params '{"dir":"C:/Users/tuo-utente/gbrain-md/corso-so"}' --follow
```
È la stessa ricetta di [`../minions-hourly-didattica-sync/`](../minions-hourly-didattica-sync/) (funziona su qualsiasi cartella, git o meno).

## Catena canonica del sync (CLI)
```bash
gbrain sync --source <id> --repo <path> && gbrain embed --stale
```
`sync` importa i cambiati (embed inline per changeset piccoli); `embed --stale` è il safety-net per i chunk senza embedding. Senza `embed --stale`, i nuovi chunk esistono nel DB ma sono **invisibili** alla vector search.

## Flusso tipico del corso
```bash
# modifichi/aggiungi lezioni nel repo...
cd ~/gbrain-md/corso-so
$EDITOR lessons/scheduler.md
git add -A && git commit -m "aggiorna scheduler"
# ...al prossimo tick orario del task, il sync incrementale aggiorna il brain.
# Oppure forzalo ora:
Start-ScheduledTask gbrain-git-sync-corso-so
```

## Disattivare
```powershell
Unregister-ScheduledTask gbrain-git-sync-corso-so -Confirm:$false
```
