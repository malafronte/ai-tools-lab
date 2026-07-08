# Schema pack `didattica` — superset di gbrain-base-v2 + tipi didattici

Schema pack **standalone** (`extends: null`) che **dichiara esplicitamente tutti i 15 tipi canonici di `gbrain-base-v2`** + **4 tipi didattici** + **3 link didattici**. È un **default drop-in**: attivandolo non perdi nessun tipo standard (concept, note, source, person, company, media, atom, …) e ci guadagni lesson/exercise/module/syllabus.

> **Validato e attivo** su gbrain 0.42.56.0: `gbrain schema validate didattica` → ✓ valid, **21 page types, 17 link verbs**. Tutti i tipi risolvono (`schema explain concept` / `lesson` / … ✓).

## ⚠️ Perché standalone e non `extends`
Su gbrain 0.42 **`extends` NON compone in modo affidabile i tipi del parent a runtime** (testato: un pack `extends: gbrain-base` → `schema explain concept` restituisce *"Type concept not in active pack"*; `schema active` conta solo i tipi dichiarati). Anche `gbrain-base-v2` stesso è **standalone** (`extends: null`) per questo motivo (vedi l'intestazione del suo `pack.yaml`). **Conseguenza:** un pack custom ha **solo i tipi che dichiara**. Per averli tutti, questo pack li dichiara tutti (copiati dal `gbrain-base-v2.yaml` bundled + le aggiunte didattiche).

## Tipi e link
- **15 tipi canonici (da v2):** person, company, media, tweet, social-digest, analysis, atom, concept, source, deal, email, slack, writing, project, note, event, diary (con alias/prefix/subtypes identici al v2).
- **4 tipi didattici aggiunti:**

| Tipo | Primitive | Path | Alias | Extract |
|---|---|---|---|---|
| `lesson` | concept | `lessons/`, `lezioni/` | lezione, lecture, topic | ✅ |
| `exercise` | concept | `exercises/`, `esercizi/` | esercizio, assignment, homework, problema | ✅ |
| `module` | concept | `modules/`, `moduli/` | modulo, unit, unita, capitolo | — |
| `syllabus` | media | `syllabus/`, `programma/` | programma, curriculum, piano-di-studio | — |

- **Link didattici aggiunti:** `prerequisite_of` (↔ enables), `part_of_module` (↔ contains), `assigned_in` (↔ assigns) — oltre ai 14 link canonici del v2.

> Primitive validi: SOLO `entity | media | temporal | annotation | concept` (`source` è un *tipo* con primitive `media`).

## Installazione / attivazione (testato)
```bash
# 1) copia in ~/.gbrain/schema-packs/didattica/
mkdir -p "$HOME/.gbrain/schema-packs/didattica"
cp pack.yaml "$HOME/.gbrain/schema-packs/didattica/pack.yaml"

# 2) valida
gbrain schema validate didattica       # ✓ valid manifest (21 page types, 17 link verbs)

# 3) attiva come default (scrive schema_pack in ~/.gbrain/config.json)
gbrain schema use didattica
gbrain schema active                   # Active pack: didattica v0.1.0, Page types: 21
```

## Rimuovere / sostituire (testato)
- **Sostituire** (attivarne un altro): `gbrain schema use <pack>`.
- **Tornare a `gbrain-base-v2`:** ⚠️ `schema downgrade` ripristina il **parent `extends`** (qui `null` → non torna a v2) e `schema use gbrain-base-v2` è rifiutato ("Unknown pack", non è nella lista installabili). **Ripristina editando `~/.gbrain/config.json`** con `"schema_pack": "gbrain-base-v2"`.
- **Rimuovere il pack custom:** `rm -rf ~/.gbrain/schema-packs/didattica` (poi ripristina `gbrain-base-v2` in config.json come sopra).
- **Verifica** dopo ogni cambio: `gbrain schema active`, `gbrain schema explain <tipo>`, `gbrain doctor`.

## Come modificarlo
Edita `pack.yaml` a mano (i tipi didattici sono in fondo alla sezione `page_types:`/`link_types:`) oppure usa la CLI dopo l'installazione:
```bash
gbrain schema add-type lab --primitive concept --prefix labs/ --extractable --pack didattica
gbrain schema add-link-type next_lab --inverse prev_lab --pack didattica
gbrain schema validate didattica && gbrain schema reload
```

## Gotcha validazione YAML
I `subtypes[].when` vanno in **block-style**:
```yaml
subtypes:
  - name: company
    when:
      path_pattern: "^companies/"     # ✅ block (oggetto)
  # when: { path_pattern: "^companies/" }   # ❌ flow -> "expected object, received string"
```

## Esempio d'uso
```markdown
---
title: Lo Scheduler
type: lesson
tags: [sistemi-operativi, scheduler]
---
Lo scheduler decide chi va in CPU. Prerequisito: [[modules/gestione-processi]].
```
`type: lesson` viene riconosciuto (extractable → estrazione entità); `[[modules/gestione-processi]]` è un arco (tipo `module`). Esporta in Obsidian per navigare il grafo. Vedi [`../../guida-gbrain.md` §6.2](../../guida-gbrain.md).
