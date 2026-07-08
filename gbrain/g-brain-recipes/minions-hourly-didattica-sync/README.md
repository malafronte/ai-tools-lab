# Minions — sync orario automatico della didattica

gbrain ha una **coda job interna chiamata Minions** (`gbrain jobs`, **solo Postgres**). Qui la usiamo per **sincronizzare la cartella didattica ogni ora**, a livello di database, con retry/backoff/DLQ e visibilità unificata.

> **Testato sul tuo ambiente** (gbrain 0.42.56.0, container `gbrain-pg`):
> ```
> gbrain jobs submit import --params '{"dir":"C:/Users/genna/gbrain-md/didattica"}' --follow
> → Job #2 submitted (import). Executing inline...
>   Found 3 markdown files
>   2 pages imported, 1 pages skipped (1 unchanged), 2 chunks created
>   Job #2 completed in 8.3s   Result: {"imported":true}
> ```
> Nota: il job `import` vuole il parametro **`dir`** (la cartella), non `source`. L'import **auto-routes** alla source `didattica` (unica non-default). È idempotente.

## Prerequisiti
- Source `didattica` già registrata: `gbrain sources add didattica --path "$HOME/gbrain-md/didattica"` (vedi [`../../guida-gbrain.md`](../../guida-gbrain.md) §4.2).
- I `.md` modificabili in `~/gbrain-md/didattica` (con frontmatter `type: concept` ecc.).

## Due approcci

### (A) Inline `--follow` da Task Scheduler — RACCOMANDATO su laptop
Niente daemon da tenere in vita: ogni ora un worker breve esegue il job inline. Robusto su PC che dormono (catch-up al wake).

```powershell
# 1) registra il task orario (copia il runner in ~\ e crea 'gbrain-didattica-sync')
powershell -ExecutionPolicy Bypass -File register-gbrain-minion-sync.ps1
# (cadenza: -IntervalMinutes 30 per ogni mezz'ora)

# 2) verifica
Start-ScheduledTask gbrain-didattica-sync          # trigger ora
Get-ScheduledTaskInfo gbrain-didattica-sync | fl LastRunTime,LastTaskResult,NextRunTime
gbrain jobs list                                    # cronologia job Minions
Get-Content ~\.gbrain\minion-sync-*.log -Tail 20
```

### (B) Worker Minions persistente + submit asincrono
Per "sync a livello di DB" con un worker sempre attivo che claiming i job. Più adatto a un always-on; su un laptop che dorme, preferisci (A).

```powershell
# 1) avvia il worker supervisore (auto-restart, PID file)
powershell -ExecutionPolicy Bypass -File start-gbrain-worker.ps1 -Detach
# stato: gbrain jobs supervisor status --json    stop: gbrain jobs supervisor stop

# 2) il runner può ora sottoporre SENZA --follow (il worker lo esegue async)
#    modifica run-gbrain-didattica-sync.ps1 rimuovendo --follow, poi registrane il task.
gbrain jobs submit import --params "{\"dir\":\"$env:USERPROFILE/gbrain-md/didattica\"}"
gbrain jobs list            # vedi il job claimed dal worker
```

## Comandi Minions utili
```bash
gbrain jobs list [--status S]      # waiting/active/completed/failed/dead
gbrain jobs get <id>               # dettaglio + history
gbrain jobs retry <id>             # re-queue un job fallito
gbrain jobs cancel <id>
gbrain jobs stats                  # dashboard salute coda
gbrain jobs prune [--older-than 30d]
```
Exit code supervisore: `0` clean, `1` max-crash, `2` un altro supervisore ha il lock, `3` PID file non scrivibile.

## Perché Minions e non un cron che lancia `gbrain import`?
Retry/backoff/DLQ su fallimenti temporanei (es. DB blip), visibilità unificata in `gbrain jobs list`/`stats`, composabilità con altri job del brain (embed, autopilot-cycle). Per la didattica **senza git** si usa `import` (idempotente); per una cartella **git**, usa il job `sync` al posto di `import`.

## Disattivare
```powershell
Unregister-ScheduledTask gbrain-didattica-sync -Confirm:$false
gbrain jobs supervisor stop      # solo se usavi l'approccio (B)
```
