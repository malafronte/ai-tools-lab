# Backup & Restore del brain (Postgres)

Backup/restore **testati** per la configurazione gbrain su Postgres (container `gbrain-pg`, progetto `gbrain-backend-db`, volume `gbrain-pgdata`, porta 5433).

## Cosa backuppare

| Asset | Dove | Come | Criticità |
|---|---|---|---|
| **Il database** (pagine, chunk, embedding, grafo, tag, timeline, config DB) | volume Docker `gbrain-pgdata` | `pg_dump` (logico) o `tar` del volume (fisico) | 🔴 essenziale |
| **Config file-plane** (engine, `database_url`, `chat_model`, `provider_base_urls`, `embedding_*`, `schema_pack`) | `~/.gbrain/config.json` | copia file | 🔴 essenziale |
| **Password DB** | `gbrain-scripts/.env` (`GBRAIN_PG_PASSWORD`) | copia file (è già gitignored) | 🟠 utile |
| **Materiale sorgente** (lezioni, dispense, ADR) | `~/gbrain-md/...` (le tue source) | copia cartella | 🟠 il brain si ricostruisce da qui via `import` |
| **Chiavi API** (`DEEPSEEK_API_KEY`/`OPENCODE_GO_API_KEY`) | env var User | `[Environment]::GetEnvironmentVariable(...)` | 🟠 non in file |

> Lo script `gbrain-backup.ps1` copre i primi due (DB + config.json). Il materiale sorgente e le chiavi sono a carico tuo (cartelle/secret manager).

## Strategia

- **Primario — dump logico `pg_dump -Fc`** (custom format, compresso, **consistente**, portabile across-version di Postgres). Dimensione reale: **~266 KB** per 6 pagine + 8 chunk. È quello che raccomandiamo e che usa lo script.
- **Secondario — backup fisico del volume** (`tar` di `gbrain-pgdata`). Dimensione reale: **~8 MB**. È una copia file-level: consistente solo a DB fermo (o come snapshot). Utile per disaster recovery completo o migrazione rapida, **non** sostituisce il dump logico.

---

## 1. Backup logico (consigliato) — TESTATO

### PowerShell (script pronto)
```powershell
# Una tantum: backup manuale
powershell -ExecutionPolicy Bypass -File gbrain-backup.ps1
# Backup schedulato (Weekly Sunday 18:00, no admin):
powershell -ExecutionPolicy Bypass -File register-gbrain-backup.ps1
Start-ScheduledTask gbrain-backup
```
Lo script fa: `pg_dump -Fc` via `-f` + `docker cp` (binary-safe), copia `config.json`, ruota i backup > `-KeepDays` (default 14), verifica il dump leggendo il TOC con `pg_restore -l`. Output in `~/gbrain-backups/`.

### Bash / Git Bash (manuale)
```bash
# Dump logico (NIENTE argomenti-path: solo redirect stdout -> niente pasticci MSYS)
docker exec gbrain-pg pg_dump -U gbrain -Fc gbrain > "$HOME/gbrain-backup-$(date +%Y%m%d).dump"
cp "$HOME/.gbrain/config.json" "$HOME/gbrain-config-$(date +%Y%m%d).json"

# Verifica che il dump sia leggibile (TOC)
docker exec -i gbrain-pg pg_restore -l < "$HOME/gbrain-backup-YYYYMMDD.dump" | head
```

## 2. Backup fisico del volume — TESTATO (Git Bash)

```bash
# ⚠ MSYS_NO_PATHCONV=1 è OBBLIGATORIO in Git Bash (evita la conversione di /data in C:/Program Files/Git/data)
MSYS_NO_PATHCONV=1 docker run --rm -v gbrain-pgdata:/data:ro alpine tar czf - -C /data . > "$HOME/gbrain-pgdata-$(date +%Y%m%d).tgz"

# Verifica archivio
tar tzf "$HOME/gbrain-pgdata-YYYYMMDD.tgz" | grep -E 'PG_VERSION|pg_hba.conf|base/' | head
```
> In PowerShell il redirect `>` è testuale (corrompe i binari). Per il volume tar usa Git Bash (sopra) o rinuncia al fisico e affidati al dump logico (PowerShell-friendly).

---

## Restore

### A) Da dump logico (in un DB fresco/vuoto)
```bash
cd "$HOME/memories/gbrain-scripts"   # dove sta docker-compose.yml
# 0) reset distruttivo del volume (SOLO per restore pulito!)
docker compose down -v
docker compose up -d
# 1) crea le estensioni (necessarie prima del restore)
docker compose exec -T gbrain-pg psql -U gbrain -d gbrain -c \
  "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;"
# 2) ripristina dal dump (-c clean, -1 singola transazione)
docker exec -i gbrain-pg pg_restore -U gbrain -d gbrain -c -1 < "$HOME/gbrain-backup-YYYYMMDD.dump"
# 3) ripristina config.json
cp "$HOME/gbrain-config-YYYYMMDD.json" "$HOME/.gbrain/config.json"
# 4) verifica
gbrain stats && gbrain doctor
```
> Su un DB **non vuoto**, `-c` (clean) droppa e ricrea gli oggetti; se vuoi mergiare usa `--data-only` o rimuovi `-c`. Per un brain personale, il restore pulito (down -v + restore) è il più sicuro.

### B) Da backup fisico del volume
```bash
cd "$HOME/memories/gbrain-scripts"
docker compose down
docker volume rm gbrain-pgdata && docker volume create gbrain-pgdata
# estrai il tarball nel volume via stdin (no bind mount -> no MSYS issues)
MSYS_NO_PATHCONV=1 docker run --rm -i -v gbrain-pgdata:/data alpine tar xzf - -C /data < "$HOME/gbrain-pgdata-YYYYMMDD.tgz"
docker compose up -d
gbrain stats   # deve matchare il count pre-backup
```

---

## Quando fare il backup

- 🔴 **Prima di `docker compose down -v`** (cancella il volume).
- 🔴 **Prima di `gbrain migrate`** (cambio engine pglite↔postgres).
- 🟠 **Prima di un `gbrain upgrade`** major o cambio **schema pack** (`schema use ...`).
- 🟢 **Periodicamente** (settimanale) per un brain attivo → il task `gbrain-backup` lo fa da solo.

## Testare il restore (importante)

Un backup non testato è un backup ipotetico. Una volta: ripristina il dump in un container **temporaneo** su un'altra porta e verifica `gbrain stats` matcha:
```bash
# container temporaneo su porta 5434, volume separato, stesso dump
docker run -d --name gbrain-verify -p 5434:5432 -e POSTGRES_PASSWORD=test pgvector/pgvector:pg17
sleep 5
docker exec -i gbrain-verify psql -U postgres -c "CREATE EXTENSION vector; CREATE EXTENSION pg_trgm;"
docker exec -i gbrain-verify createdb -U postgres gbrain
docker exec -i gbrain-verify pg_restore -U postgres -d gbrain -1 < "$HOME/gbrain-backup-YYYYMMDD.dump"
# (opzionale) punta gbrain temporaneamente al 5434 per verificare, poi rimuovi:
docker rm -f gbrain-verify && docker volume prune -f   # attenzione a non cancellare gbrain-pgdata
```
