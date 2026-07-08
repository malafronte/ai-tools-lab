# gbrain — script di infrastruttura (Opzione B: Postgres)

Script e configurazione per gestire il backend Postgres di gbrain e il dream cycle.
Sono la **copia di documentazione** (portabili, `$env:USERPROFILE`); su questa macchina
gli stessi script girano con path hardcodati (`C:\Users\genna\...`) e sono già registrati.
La procedura completa e riproducibile è in [`../guida-gbrain-postgres-e-dreamcycle.md`](../guida-gbrain-postgres-e-dreamcycle.md).

## File

| File | Cosa fa |
|---|---|
| `docker-compose.yml` | Definisce il container `gbrain-pg` (pgvector/pgvector:pg17) su **porta host 5433** (5432 libera per un altro DB, es. didattica). Volume esterno `gbrain-pgdata` (riusato). Include un service `didattica-db` commentato come template. |
| `.env` | Password del DB (`GBRAIN_PG_PASSWORD`). **Secret — è in `.gitignore`, non committarlo.** |
| `gbrain-dream.ps1` | Dream cycle (PowerShell). Guard 24h + lock anti-concorrenza + `gbrain dream`/`embed --stale` via Start-Job. **Niente kill/restart** (postgres multi-writer). |
| `register-gbrain-dream.ps1` | Registra il task `gbrain-dream` in Task Scheduler (Daily 17:00 + AtLogOn, no admin). |

## Setup su un computer nuovo (riepilogo)

1. **Prerequisiti**: Docker Desktop, Ollama (+ `ollama pull embeddinggemma`), bun + gbrain (`bun install -g github:garrytan/gbrain`), opencode go (Zen key → `OPENCODE_GO_API_KEY` come var User).
2. **Backend**: copia `docker-compose.yml` + `.env` in una cartella, poi `docker compose up -d`.
   Il volume `gbrain-pgdata` verrà creato vuoto (su un PC nuovo); abilita le estensioni:
   `docker compose exec gbrain-pg psql -U gbrain -d gbrain -c "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;"`
3. **gbrain → postgres**: `gbrain migrate --to supabase --url "postgresql://gbrain:PASSWORD@localhost:5433/gbrain"` (repunta da solo `engine`/`database_url`). Poi **re-imposta** `gbrain config set models.default deepseek:deepseek-v4-flash` (migrate non lo copia).
4. **Client MCP** (stdio per-client, Opzione B2):
   - `claude mcp add gbrain -s user -- gbrain serve`
   - opencode.json: `{"mcp":{"gbrain":{"type":"local","command":["gbrain","serve"]}}}`
5. **Dream**: `Copy-Item gbrain-dream.ps1 "$env:USERPROFILE\"; powershell -ExecutionPolicy Bypass -File register-gbrain-dream.ps1`.

Vedi la guida principale per i dettagli, i workaround e la gestione della chiave DeepSeek.

## Comandi Docker (dalla cartella con docker-compose.yml)

```bash
docker compose up -d              # avvia gbrain-pg
docker compose ps                 # stato
docker compose logs -f gbrain-pg  # log
docker compose exec gbrain-pg psql -U gbrain -d gbrain   # shell SQL
docker compose down               # stop + rimuovi container (volume PRESERVATO)
docker compose down -v            # ATTENZIONE: cancella anche il volume (dati persi!)
```

## Aggiungere il DB didattica (porta 5432)

Nel `docker-compose.yml`, decommenta il service `didattica-db` + la voce `didattica-pgdata` in `volumes:`,
imposta `DIDATTICA_PG_PASSWORD` in `.env`, poi `docker compose up -d`. Parte sulla porta standard 5432,
separato da gbrain (5433), volume indipendente.

## Operazioni sul dream (su questa macchina)

```powershell
Start-ScheduledTask gbrain-dream                                       # lancia ora
Get-ScheduledTaskInfo gbrain-dream | fl LastRunTime,LastTaskResult,NextRunTime
Remove-Item "$env:USERPROFILE\.gbrain\dream-last-run"; Start-ScheduledTask gbrain-dream   # forza re-run (ignora 24h)
type "$env:USERPROFILE\.gbrain\dream-*.log"
```
