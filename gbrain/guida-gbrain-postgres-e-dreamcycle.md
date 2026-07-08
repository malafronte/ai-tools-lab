# gbrain — Guida installazione da zero: backend Postgres + dream cycle

Documento **definitivo e riproducibile** per installare gbrain da zero su un PC Windows, con backend **Postgres su Docker** (Opzione B) + client MCP **stdio per-client** + **dream cycle** schedulato. Companion di [`guida-gbrain.md`](guida-gbrain.md) (uso quotidiano, ingestion, query, Obsidian, use case) e della cartella [`g-brain-recipes/`](g-brain-recipes/) (ricette testate).

> **✅ Configurazione attiva.** gbrain su **Postgres** (Docker, container `gbrain-pg`, `pgvector/pgvector:pg17`, porta host **5433**). Claude Code + opencode in **stdio per-client** scrivono in concorrenza (multi-writer, niente "lock dance"). Dream cycle schedulato **senza** kill/restart. Didattica via `gbrain import`.
>
> **Perché Postgres e non PGLite:** PGLite è single-writer → ogni scrittura concorrente (2 client MCP, dream notturno, sync) richiede di fermare/riavviare processi. Postgres elimina il lock a livello di riga + advisory lock. La coda job **Minions** (`gbrain jobs work`) è **solo Postgres**.
>
> **Cartella infra:** `gbrain-scripts/` (docker-compose + `.env` + script PowerShell). Il compose ha il campo top-level `name: gbrain-backend-db`, quindi il **progetto compose** si chiama `gbrain-backend-db` a prescindere dal nome della cartella.
>
> **Convenzione percorsi (IMPORTANTE):** in questa guida usiamo **variabili semantiche** — `$env:USERPROFILE` (PowerShell) o `~` / `$HOME` (Git Bash) — mai percorsi hardcodati. Le uniche eccezioni sono gli esempi "come vedi il path sul terminale". Sostituisci mentalmente `$env:USERPROFILE` con la tua home (`C:\Users\<tuo-utente>`).
>
> Verificato su binario `gbrain 0.42.56.0`.

---

## Indice
1. [Prerequisiti](#1-prerequisiti)
2. [Backend Postgres (docker-compose)](#2-backend-postgres)
3. [Inizializzare / migrare il brain](#3-init-migrate)
4. [Chiave DeepSeek + `models.default`](#4-deepseek-e-modelsdefault)
5. [Client MCP stdio per-client](#5-client-mcp)
6. [Dream cycle su Windows (Task Scheduler)](#6-dream-cycle)
7. [Didattica: cartelle markdown nel brain](#7-didattica)
8. [Verifica finale](#8-verifica)
9. [Operazioni Docker / troubleshooting](#9-docker-ops)
10. [Gli script PowerShell: reali vs copie](#10-script-ps1)

---

<a name="1-prerequisiti"></a>
## 1. Prerequisiti

| Componente | A cosa serve | Installazione |
|---|---|---|
| **Docker Desktop** (con WSL2) | Fa girare il container Postgres+pgvector | [docker.com](https://www.docker.com/products/docker-desktop). Abilita **Start Docker Desktop when you sign in** (Settings → General) → il container autostarta a logon. |
| **Ollama** | Embedding locale (gratis, offline) | [ollama.com](https://ollama.com). Poi `ollama pull embeddinggemma` (768d). Si avvia in background al login. |
| **bun** | Runtime di gbrain (CLI in TypeScript/Bun) | [bun.sh](https://bun.sh) |
| **gbrain** | La CLI | `bun install -g github:garrytan/gbrain` |
| **opencode go** (abbonamento $5/mese, opzionale ma consigliato) | LLM synthesis (DeepSeek V4 Flash) via proxy Zen | [opencode.ai/auth](https://opencode.ai/auth) → genera la **Zen key** → salvala come var d'ambiente User `OPENCODE_GO_API_KEY` |

Verifica rapida:
```powershell
docker --version              # Docker Desktop attivo
ollama list                   # vedi embeddinggemma
gbrain --version              # gbrain 0.42.56.0
```

---

<a name="2-backend-postgres"></a>
## 2. Backend Postgres (docker-compose)

La configurazione vive in **[`gbrain-scripts/docker-compose.yml`](gbrain-scripts/docker-compose.yml)** + **[`gbrain-scripts/.env`](gbrain-scripts/.env)**. Definisce:
- il container **`gbrain-pg`** (`pgvector/pgvector:pg17`, `restart: unless-stopped`), DB/user `gbrain`;
- **porta host 5433** → container 5432 (lascia la **5432 libera** per un secondo DB, es. didattica — vedi template commentato nel compose);
- volume **esterno** `gbrain-pgdata` (riusato, contiene il brain — non viene azzerato da compose);
- il campo top-level **`name: gbrain-backend-db`** → il progetto compose si chiama così indipendentemente dalla cartella.

### 2.1 Perché la porta 5433
Per poter esporre **un secondo Postgres sulla 5432** senza collisione. gbrain punta a `localhost:5433`; l'altro DB a `localhost:5432`. Due container, due volumi, due password, zero interferenza.

### 2.2 `.env` (secret) e `.env.example` (template, versionato)
`gbrain-scripts/.env` contiene la password reale ed è in **`.gitignore`** (mai committarlo). `gbrain-scripts/.env.example` è il template con password placeholder e **va versionato**:

```bash
# gbrain-scripts/.env.example  (template — committalo)
GBRAIN_PG_PASSWORD=cambia-questa-password-forte-per-gbrain
# Decommenta se attivi il service didattica-db nel compose:
# DIDATTICA_PG_PASSWORD=cambia-questa-password-forte
```

Setup locale:
```powershell
cd gbrain-scripts
Copy-Item .env.example .env        # crea il tuo .env dal template
# poi edita .env e metti una password forte
```

> La password del volume `gbrain-pgdata` è **fissa al primo init** del volume. Su volume non vuoto `POSTGRES_PASSWORD` viene ignorato da Postgres, ma la **URL di connessione** (`~/.gbrain/config.json`) deve combaciare. Per cambiarla: `docker compose exec gbrain-pg psql -U gbrain -d gbrain -c "ALTER USER gbrain PASSWORD 'nuova';"` + aggiorna `database_url` in `~/.gbrain/config.json`.

### 2.3 Avvio
```bash
# Dalla cartella che contiene docker-compose.yml + .env (gbrain-scripts/)
cd gbrain-scripts
docker compose up -d             # progetto gbrain-backend-db (legge il campo name:)
docker compose ps                # NAME=gbrain-pg  STATUS=Up (healthy)  PORTS 5433->5432
docker compose logs -f gbrain-pg
```
Su un PC nuovo il volume `gbrain-pgdata` è vuoto → verrà creato al primo `up`. Il progetto compose è `gbrain-backend-db` (rete `gbrain-backend-db_default`) anche se rinomini la cartella, grazie al `name:` nel compose.

### 2.4 Estensioni (una tantum, su volume nuovo)
```bash
docker compose exec gbrain-pg psql -U gbrain -d gbrain -c \
  "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;"
```
Senza `vector` → la migrazione fallisce ("vector extension required"); senza `pg_trgm` → la search trigram non funziona. Il compose non le crea da solo.

---

<a name="3-init-migrate"></a>
## 3. Inizializzare / migrare il brain su Postgres

Due casi.

### 3.A Brain NUOVO (nessun brain pglite esistente)
```bash
gbrain init --url "postgresql://gbrain:PASSWORD@localhost:5433/gbrain"
# PASSWORD = quella in .env. Repunta da solo config.json (engine: postgres, database_url).
```

### 3.B Migrare un brain PGLite esistente (lossless, bidirezionale)
```bash
gbrain migrate --to supabase --url "postgresql://gbrain:PASSWORD@localhost:5433/gbrain"
# --to supabase = "qualsiasi Postgres" (nome storico). Copia pagine, chunk, embedding,
# link, tag, timeline. Repunta DA SOLO config.json (engine: postgres, database_url).
# Brain pglite PRESERVATO come backup (~/.gbrain/brain.pglite). Rollback: migrate --to pglite.
```

### ⚠️ `migrate` NON copia `models.default`
`migrate` copia solo `embedding_model`, `embedding_dimensions`, `chunk_strategy` dal brain_config. **Re-imposta a mano dopo** (vedi [§4](#4-deepseek-e-modelsdefault)):
```bash
gbrain config set models.default deepseek:deepseek-v4-flash
```
Senza questo, le fasi LLM del dream e `think` cadono sui tier-default Anthropic (e falliscono senza chiave Anthropic).

### Verifica
```bash
gbrain doctor          # health score
gbrain stats           # page/chunk/embedded count
gbrain config show     # engine: postgres, database_url: ...localhost:5433/gbrain
```

---

<a name="4-deepseek-e-modelsdefault"></a>
## 4. Chiave DeepSeek + `models.default`

### 4.1 Da dove arriva la chiave (gestione su laptop)
- **`OPENCODE_GO_API_KEY`** è una var **User-level** (persistente nel registry HKCU, originale di opencode go / Zen). Task Scheduler la eredita.
- **`DEEPSEEK_API_KEY`** è **solo Process-level** (iniettata da opencode nelle shell interattive, ed **è identica** a `OPENCODE_GO_API_KEY`). Task Scheduler **NON** la vede.
- gbrain legge `DEEPSEEK_API_KEY` per il recipe DeepSeek → instrada su `provider_base_urls.deepseek` (config.json).

**Conseguenza:** il dream notturno (Task Scheduler) non vedrebbe `DEEPSEEK_API_KEY`. **Fix nello script dream** (§6): se manca, la mappa da `OPENCODE_GO_API_KEY`.

**Per gbrain da terminale plain** (non shell opencode): mettila User-level (una tantum):
```powershell
[Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY", $env:OPENCODE_GO_API_KEY, "User")
# riapri il terminale dopo
```

### 4.2 `chat_model` vs `models.default` — la trappola
Il resolver di gbrain per `think`/fasi LLM del dream:
```
CLI flag → models.dream.<phase> → models.default → GBRAIN_MODEL → TIER_DEFAULTS (tutti Anthropic)
```
`chat_model` **NON** è in questa catena. Quindi devi:
```bash
gbrain config set models.default deepseek:deepseek-v4-flash
```
Verifica: `gbrain think "ping"` (senza `--model`) → footer `Model: deepseek:deepseek-v4-flash`.

### 4.3 `patterns` resta Anthropic-only
`patterns.ts` ha un gate hardcoded su `process.env.ANTHROPIC_API_KEY` ed è una **fase filesystem** (richiede `brain_dir`). Sul brain DB-only salta sempre. È l'unica fase che perdi; è minore.

### 4.4 Embedding: Ollama locale (gratis, offline)
`embedding_model: ollama:embeddinggemma` (768d). Richiede `ollama pull embeddinggemma` + Ollama su `127.0.0.1:11434`. Nessuna chiave, nessun costo. Lo script dream setta `OLLAMA_HOST` esplicitamente. Dettagli sui tempi/costi in [`guida-gbrain.md` §2](guida-gbrain.md).

---

<a name="5-client-mcp"></a>
## 5. Client MCP stdio per-client

Con Postgres multi-writer **non serve** un server HTTP centrale: ogni client ha il proprio `gbrain serve` stdio e scrivono in concorrenza. Niente OAuth, niente token, niente VBS di persistenza.

### Claude Code (user scope = tutti i progetti)
```powershell
claude mcp add gbrain -s user -- "$env:USERPROFILE\.bun\bin\gbrain.exe" serve
claude mcp get gbrain    # Status: ✔ Connected (Type: stdio)
```

### opencode (`~/.config/opencode/opencode.json`)
```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "gbrain": { "type": "local", "command": ["gbrain", "serve"] }
  }
}
```

> ⚠️ **Riavvia Claude Code e opencode** dopo ogni cambio config MCP (la connessione è in memoria). Lo stdio spawnа `gbrain.exe` (launcher) → `bun.exe` (server) a ogni sessione; alla chiusura i figli muoiono. Postgres resta su indipendentemente.

---

<a name="6-dream-cycle"></a>
## 6. Dream cycle su Windows (Task Scheduler)

### 6.1 Cos'è
`gbrain dream` = `runCycle()`: ~24 fasi di manutenzione (lint/backlinks/sync/synthesize/extract/extract_facts/resolve_symbol_edges/consolidate/propose_takes/grade_takes/calibration_profile/embed/orphans/schema-suggest/purge). Acquisisce un lock (su Postgres: advisory + riga in `gbrain_cycle_locks` con TTL; busy → `status: skipped`). **Con Postgres coesiste con i `gbrain serve` attivi** (niente kill/restart).

### 6.2 Script PowerShell
Lo script del dream è **PowerShell** (affidabile nell'host `Hidden` del Task Scheduler via `Start-Job`). Vedi [§10](#10-script-ps1) per la distinzione tra **script reali** (in `$env:USERPROFILE`) e **copie documentative** (in `gbrain-scripts/`).

**`gbrain-dream.ps1`** fa:
1. **Guard 24h** su `~/.gbrain/dream-last-run` (marker scritto solo a SUCCESS → retry-on-failure).
2. **Lock file** anti-concorrenza (stale 30 min).
3. Setta `GBRAIN_HOME`, `DEEPSEEK_API_KEY` (mappata da `OPENCODE_GO_API_KEY` se manca), `OLLAMA_HOST`.
4. `gbrain dream --json` + `gbrain embed --stale` via **`Start-Job`** (timeout 10 min).
5. Marker success.

**`register-gbrain-dream.ps1`** registra il task `gbrain-dream` in Task Scheduler (Daily 17:00 + AtLogOn + StartWhenAvailable, **no admin**, utente corrente limited/interactive).

### 6.3 Setup (una tantum)
Copia lo script in `$env:USERPROFILE` (la copia "reale"), poi registra il task:
```powershell
Copy-Item gbrain-scripts\gbrain-dream.ps1 "$env:USERPROFILE\gbrain-dream.ps1"
powershell -ExecutionPolicy Bypass -File gbrain-scripts\register-gbrain-dream.ps1
```

### 6.4 Trigger — perché 17:00 + logon
- **Daily 17:00**: ottimo per un laptop (acceso e attivo, vs le 03:00 quasi sempre perse).
- **AtLogOn**: catch-up se il 17:00 era perso → parte al primo logon (con guard 24h → niente doppi same-day).
- **StartWhenAvailable**: Windows lancia ASAP appena il PC è disponibile.

Effetto: **al massimo una volta/giorno**, opportunisticamente alle 17:00 o al primo logon/wake.

### 6.5 Operazioni manuali
```powershell
Start-ScheduledTask gbrain-dream                                              # trigger ora
Get-ScheduledTaskInfo gbrain-dream | fl LastRunTime,LastTaskResult,NextRunTime
Remove-Item "$env:USERPROFILE\.gbrain\dream-last-run"; Start-ScheduledTask gbrain-dream  # forza re-run (ignora 24h)
Get-Content "$env:USERPROFILE\.gbrain\dream-*.log" -Tail 30
```
Log in `~/.gbrain/dream-yyyyMMdd.log`. `status: partial` nel JSON è **normale** (le fasi FS skippano su brain DB-only).

---

<a name="7-didattica"></a>
## 7. Didattica: cartelle markdown nel brain

Una **source** = una cartella di `.md` registrata nel brain (stesso DB Postgres). Le pagine coesistono con quelle di memoria-coding: cercabili con `gbrain search`/`think`/`query` e via MCP. L'**engine resta Postgres**; la cartella è solo un input.

```bash
# Crea la cartella (usa ~ o $HOME, mai path hardcodati)
mkdir -p ~/gbrain-md/didattica           # Git Bash
#  (PowerShell: New-Item -ItemType Directory "$env:USERPROFILE\gbrain-md\didattica")

# Registra la source (una tantum)
gbrain sources add didattica --path "$HOME/gbrain-md/didattica"
gbrain sources list                       # didattica  isolated  ~/gbrain-md/didattica

# Carica i .md (NO git, idempotente via content_hash)
gbrain import "$HOME/gbrain-md/didattica"
# Auto-routes alla source 'didattica' (unica non-default).

# Verifica
gbrain stats                              # +N pagine
gbrain search "thread"
```

> ⚠️ **`gbrain sync` richiede repo git.** Per la didattica senza git usa **`gbrain import`** (bulk loader idempotente). Per sync incrementale continuo, fai `git init` nella cartella (vedi [`guida-gbrain.md`](guida-gbrain.md) §Ingestion e [`g-brain-recipes/`](g-brain-recipes/)).

Frontmatter consigliato per le lezioni:
```markdown
---
title: Processi e Thread
type: concept
tags: [sistemi-operativi, concetti-base]
---
```
`type: concept` (lezioni), `atom` (fatti atomici), `source` (riferimenti), `analysis` (confronti). Il pack attivo `gbrain-base-v2` li supporta.

Per l'**aggiornamento**: modifica/aggiungi i `.md` → `gbrain import ...` (idempotente, salta gli unchanged). Per la **sincronizzazione automatica oraria** via Minions, vedi [`guida-gbrain.md` §Ingestion](guida-gbrain.md) e la ricetta [`g-brain-recipes/minions-hourly-didattica-sync/`](g-brain-recipes/).

---

<a name="8-verifica"></a>
## 8. Verifica finale

```bash
gbrain doctor                       # health score
gbrain stats                        # pagine/chunk/embedding
gbrain config show                  # engine: postgres, database_url localhost:5433
gbrain think "ping"                 # footer: Model: deepseek:deepseek-v4-flash
claude mcp get gbrain               # ✔ Connected
```

---

<a name="9-docker-ops"></a>
## 9. Operazioni Docker / troubleshooting

```bash
# Dalla cartella gbrain-scripts (.env accanto al compose):
cd gbrain-scripts
docker compose up -d                          # avvia gbrain-pg
docker compose ps                             # stato
docker compose logs -f gbrain-pg              # log live
docker compose exec gbrain-pg psql -U gbrain -d gbrain   # shell SQL
docker compose restart gbrain-pg              # restart (volume preservato)
docker compose down                           # stop + rimuovi container (volume PRESERVATO)
docker compose down -v                        # ATTENZIONE: cancella anche il volume (DATI PERSI!)
```

| Sintomo | Causa | Fix |
|---|---|---|
| `gbrain stats` → "connection refused" | container fermo | `docker compose up -d` (Docker Desktop deve essere avviato — autostarta a logon) |
| migrate → "vector extension required" | estensioni non create | `docker compose exec gbrain-pg psql -U gbrain -d gbrain -c "CREATE EXTENSION IF NOT EXISTS vector;"` |
| `ECONNREFUSED localhost:5433` | porta sbagliata in config | verifica `database_url` in `~/.gbrain/config.json` = `localhost:5433` |
| Porta 5433 già occupata | altro servizio | cambia `ports: - "5433:5432"` nel compose (es. 5434) + aggiorna `database_url` |

### Due DB (gbrain + didattica su porta standard)
`gbrain-scripts/docker-compose.yml` ha un service `didattica-db` **commentato** sulla porta 5432 (volume `didattica-pgdata` separato). Per attivarlo: decommenta il blocco `didattica-db` + la voce `didattica-pgdata` in `volumes:`, imposta `DIDATTICA_PG_PASSWORD` in `.env`, `docker compose up -d`. Due container, due porte (5433/5432), due volumi indipendenti.

### Backup e restore (Postgres) — testato

Il brain vive in due posti: il **volume Docker `gbrain-pgdata`** (pagine, chunk, embedding, grafo, tag, timeline, config DB) e il **file `~/.gbrain/config.json`** (config file-plane: `engine`, `database_url`, `chat_model`, `provider_base_urls`, `embedding_*`, `schema_pack`). Sono questi i due asset da salvare (oltre al materiale sorgente in `~/gbrain-md/`, da backuppare a parte).

**Strategia:**
- **Primario — dump logico `pg_dump -Fc`** (custom format, compresso, **consistente**, portabile across-version). ~266 KB per 6 pagine. ✅ testato.
- **Secondario — backup fisico del volume** (`tar` di `gbrain-pgdata`). ~8 MB. Crash-consistency solo a DB fermo; utile per disaster recovery completo o migrazione rapida.

**Backup logico (bash — testato):**
```bash
docker exec gbrain-pg pg_dump -U gbrain -Fc gbrain > "$HOME/gbrain-backup-$(date +%Y%m%d).dump"
cp "$HOME/.gbrain/config.json" "$HOME/gbrain-config-$(date +%Y%m%d).json"
# verify (TOC leggibile)
docker exec -i gbrain-pg pg_restore -l < "$HOME/gbrain-backup-YYYYMMDD.dump" | head
```

**Backup fisico del volume (bash — testato; `MSYS_NO_PATHCONV=1` obbligatorio in Git Bash):**
```bash
MSYS_NO_PATHCONV=1 docker run --rm -v gbrain-pgdata:/data:ro alpine tar czf - -C /data . \
  > "$HOME/gbrain-pgdata-$(date +%Y%m%d).tgz"
tar tzf "$HOME/gbrain-pgdata-YYYYMMDD.tgz" | grep -E 'PG_VERSION|pg_hba.conf'   # verify
```

**Restore da dump logico (in un DB fresco/vuoto):**
```bash
cd gbrain-scripts
docker compose down -v                 # ⚠ reset DISTRUTTIVO del volume (solo per restore pulito)
docker compose up -d
docker compose exec -T gbrain-pg psql -U gbrain -d gbrain -c \
  "CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;"
docker exec -i gbrain-pg pg_restore -U gbrain -d gbrain -c -1 < "$HOME/gbrain-backup-YYYYMMDD.dump"
cp "$HOME/gbrain-config-YYYYMMDD.json" "$HOME/.gbrain/config.json"
gbrain stats && gbrain doctor           # il count deve matchare il pre-backup
```

**Restore da backup fisico del volume:**
```bash
cd gbrain-scripts
docker compose down
docker volume rm gbrain-pgdata && docker volume create gbrain-pgdata
MSYS_NO_PATHCONV=1 docker run --rm -i -v gbrain-pgdata:/data alpine tar xzf - -C /data \
  < "$HOME/gbrain-pgdata-YYYYMMDD.tgz"
docker compose up -d && gbrain stats
```

**Automazione (PowerShell + Task Scheduler weekly):** ricetta pronta [`g-brain-recipes/backup-restore/`](g-brain-recipes/backup-restore) — `gbrain-backup.ps1` fa il dump via `-f`+`docker cp` (binary-safe), copia `config.json`, ruota i backup (`-KeepDays`, default 14) e verifica il TOC; `register-gbrain-backup.ps1` schedula il task `gbrain-backup` (Weekly Sunday 18:00 + StartWhenAvailable, no admin).

**Quando fare il backup:** 🔴 prima di `docker compose down -v`, 🔴 prima di `gbrain migrate`, 🟠 prima di un `gbrain upgrade` major o cambio **schema pack**, 🟢 periodicamente (settimanale, automatico col task). **Testa sempre il restore** (un backup non verificato è ipotetico): ripristina il dump in un container temporaneo su un'altra porta e confronta `gbrain stats` — vedi la ricetta `backup-restore/`.

### Il progetto compose si chiama `gbrain-backend-db`
Grazie al campo top-level `name: gbrain-backend-db`, i comandi `docker compose ...` funzionano **da qualsiasi cartella** contenga questo compose, e il progetto/network si chiamano `gbrain-backend-db` anche se rinomini `gbrain-scripts/`. `container_name: gbrain-pg` e il volume `gbrain-pgdata` (`external: true`) sono pinati → il rename della cartella è **trasparente** al container in esecuzione (nessun riavvio richiesto).

---

<a name="10-script-ps1"></a>
## 10. Gli script PowerShell: reali vs copie

Ci sono **due copie** degli script `gbrain-dream.ps1` / `register-gbrain-dream.ps1`, con ruolo diverso:

| Dove | Path usati dentro | Ruolo |
|---|---|---|
| **`$env:USERPROFILE\`** (la tua home) | **hardcodati** (`C:\Users\<tuo-utente>\...`) | È la copia **reale**: quella registrata col Task Scheduler e che gira ogni giorno. Hardcodare i path su questa macchina è voluto (robustezza nell'host `Hidden`). |
| **`gbrain-scripts\`** (questa cartella, nel repo) | **`$env:USERPROFILE`** (portabile) | È la copia **documentativa/portabile**: usa variabili semantiche, si adatta a qualsiasi PC, va versionata come riferimento. |

> Setup: copia la versione portatile da `gbrain-scripts\` in `$env:USERPROFILE\` **prima** di registrare il task (vedi [§6.3](#6-dream-cycle)). Su questa macchina la copia in `$env:USERPROFILE\` ha i path hardcodati e gira realmente; quella in `gbrain-scripts\` resta come documentazione riproducibile.

---

## Appendix: workaround (per non rifarli)

- **`GBRAIN_HOME` = directory PADRE** (`$env:USERPROFILE`), non `…\.gbrain`. gbrain aggiunge `.gbrain` da solo. Sbagliare → "No brain configured".
- **`Start-Process`+redirect scoppia nel Task Scheduler `Hidden`** → usa `Start-Job` (script dream).
- **`migrate` non copia `models.default`** → re-impostalo a mano (§3, §4).
- **`DEEPSEEK_API_KEY` solo Process-level** → il dream script la mappa da `OPENCODE_GO_API_KEY` (§4.1).
- **`sync` richiede git, `import` no** → didattica con `import` (§7).
- **Minions (`jobs work`) solo Postgres** → non disponibili su PGLite.

## Fonti primarie
Repo `garrytan/gbrain` v0.42.56.0: `docs/INSTALL.md`, `docs/guides/minions-deployment.md`, `docs/guides/minions-shell-jobs.md`, `docs/guides/cron-schedule.md`, `docs/guides/live-sync.md`, `docs/guides/multi-source-brains.md`, `docs/architecture/schema-packs.md`, `docs/architecture/serve-sync-concurrency.md`. Comandi verificati sul binario installato (engine postgres, container `gbrain-pg` su 5433).
