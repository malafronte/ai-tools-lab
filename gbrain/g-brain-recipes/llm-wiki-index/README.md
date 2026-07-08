# LLM Wiki Index — indice del corso generato e navigabile

Un **LLM Wiki Index** è una pagina indice **sintetizzata dall'LLM** (con citazioni e `[[wikilinks]]` alle pagine esistenti del brain), esportata nel vault Obsidian dove diventa una **mappa cliccabile** nel Graph View.

## Come funziona
1. `gbrain think --save "<prompt>"` — il synthesis layer (DeepSeek) attraversa il brain, produce un indice con `[[wikilinks]]` ai concetti trovati + una **gap analysis** (cosa manca), e **lo salva come pagina**.
2. `gbrain export --dir <vault>` — la pagina indice finisce nel vault come `.md`; i `[[wikilinks]]` diventano archi del grafo.

> `think --save` è confermato dal `--help` ("Persist a synthesis page", local-CLI only).

## Uso
```powershell
# Indice di tutto il materiale didattico
powershell -ExecutionPolicy Bypass -File generate-wiki-index.ps1

# Indice di un corso specifico
powershell -ExecutionPolicy Bypass -File generate-wiki-index.ps1 -Topic "Sistemi Operativi"

# Limita il retrieval a un ramo
powershell -ExecutionPolicy Bypass -File generate-wiki-index.ps1 -Topic "Basi di Dati" -SlugPrefix wiki/concepts
```
Poi in Obsidian (`~/gbrain-vault`): cerca la pagina con `title: Indice - <Topic>` → Graph View → mappa cliccabile.

## Alternativa: report generativo
Se vuoi un **file** indice (non una pagina brain) da versionare/condividere:
```bash
cd "$HOME/gbrain-vault"
gbrain report --type course-index \
  --content "$(gbrain think 'genera un indice del corso di Sistemi Operativi con []] alle pagine' 2>/dev/null)"
# -> scrive ./reports/course-index/<YYYY-MM-DD-HHMM>.md (frontmatter type: report)
```

## Schema pack (forma del brain)
L'indice si appoggia al **schema pack attivo** (`gbrain-base-v2`, 17 tipi). Per una wiki didattica strutturata puoi attivare `gbrain-recommended` o definire tipi custom:
```bash
gbrain schema active                 # pack attivo
gbrain schema use gbrain-recommended # tipi in più (source, concept, project, writing...)
gbrain schema graph                  # grafo ASCII dei tipi + link-verb
```
Vedi [`../../guida-gbrain.md` §6.2](../../guida-gbrain.md).
