# g-brain-recipes — ricette testate per gbrain (Windows)

Ricette pronte e **testate sul tuo ambiente** (gbrain v0.42.56.0, backend Postgres su Docker, container `gbrain-pg` porta 5433). Tutte usano **variabili semantiche** (`$env:USERPROFILE`) — nessun path hardcodato.

> Guide di riferimento: [`../guida-gbrain-postgres-e-dreamcycle.md`](../guida-gbrain-postgres-e-dreamcycle.md) (install/setup) · [`../guida-gbrain.md`](../guida-gbrain.md) (uso, ingestion, query, Obsidian, use case).

## Ricette

| Cartella | Cosa fa | Stato |
|---|---|---|
| [`backup-restore/`](backup-restore/) | Backup + restore del brain Postgres (`pg_dump` logico + volume fisico + `config.json`) + automazione Task Scheduler | ✅ testato |
| [`minions-hourly-didattica-sync/`](minions-hourly-didattica-sync/) | Sincronizzazione **oraria automatica** della cartella didattica via **Minions** (`gbrain jobs`) | ✅ testato |
| [`minions-sync-git-course/`](minions-sync-git-course/) | Sync **incrementale git-aware** di un corso sotto version control (`gbrain sync --source`) via Task Scheduler | ✅ testato |
| [`obsidian-vault-export/`](obsidian-vault-export/) | Esporta il brain in un **vault Obsidian** (`.md` + `[[wikilinks]]` → graph view) | ✅ testato |
| [`llm-wiki-index/`](llm-wiki-index/) | Genera un **LLM Wiki Index** (pagina indice sintetizzata) e lo esporta nel vault | ✅ testato |
| [`schema-pack-didattica/`](schema-pack-didattica/) | Schema pack custom `didattica` (lesson/exercise/module/syllabus + link); crea/installa/usa/rimuovi pack | ✅ validato |
| [`backup-restore/`](backup-restore/) | Backup + restore del brain Postgres (`pg_dump` logico + volume fisico + `config.json`) + automazione | ✅ testato |

## Come si usano

1. Entra nella cartella della ricetta, leggi il suo `README.md`.
2. Ogni ricetta ha uno script PowerShell (`.ps1`): copialo dove preferisci (es. `$env:USERPROFILE\`) o lancialo in posto.
3. Per le ricette schedulate (backup, minions-sync) c'è uno script `register-*.ps1` che crea il task in Task Scheduler (no admin).

```powershell
# Esempio: lanciare un backup manuale
powershell -ExecutionPolicy Bypass -File g-brain-recipes\backup-restore\gbrain-backup.ps1
```

## Prerequisiti comuni
- Docker Desktop attivo, container `gbrain-pg` up (progetto compose `gbrain-backend-db`).
- `gbrain` su PATH (`$env:USERPROFILE\.bun\bin`).
- Ollama attivo (per le ricette che rigenerano embedding).
