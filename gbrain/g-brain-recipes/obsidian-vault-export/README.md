# Obsidian vault export — brain → grafo navigabile

Esporta **tutto il brain** (o un ramo/tipo) come `.md` in un vault Obsidian, con `[[wikilinks]]` e frontmatter → navigabile nel **Graph View**.

> **Testato** (6 pagine): `gbrain export --dir <vault>` ha creato
> ```
>   gbrain-vault/companies/acme.md
>   gbrain-vault/people/alice.md
>   gbrain-vault/meetings/2026-07-06-alice.md   → contiene [[people/alice]] e [[companies/acme]]
>   gbrain-vault/processi-e-thread.md           → frontmatter { type: concept, title: ... }
> ```
> I `[[wikilinks]]` sono preservati → Obsidian li renderizza come archi nel grafo.

## Uso
```powershell
# Tutto il brain
powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1
# Solo le lezioni (didattica)
powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1 -Type concept
# Solo un ramo
powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1 -SlugPrefix wiki
# Riallinea i .md orfani (dopo aver cancellato pagine nel brain)
powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1 -RestoreOnly
```
Il vault di default è `~/gbrain-vault` (sovrascrivable con `-Vault`).

## Workflow Obsidian
1. Obsidian → **File → Open folder as vault** → `~/gbrain-vault`.
2. `gbrain export` (lo script sopra) → i `.md` con `[[wikilinks]]` sono nodi collegati.
3. Apri **Graph View** (icona grafo, sinistra): mappa delle conoscenze, navighi cliccando i nodi.
4. **Re-export periodico** dopo aver modificato il brain; `-RestoreOnly` per rimuovere i `.md` orfani.

## Differenza source vs vault (importante)
- **Source** (`~/gbrain-md/didattica`): la cartella che **editi a mano**, caricata nel brain con `import`. È la **sorgente**.
- **Vault** (`~/gbrain-vault`): il mirror **read-only** generato da `export`, per **consumare/navigare**.
- Non editare gli export a mano: verrebbero sovrascritti al prossimo export.

## Bash equivalente
```bash
gbrain export --dir "$HOME/gbrain-vault"
gbrain export --dir "$HOME/gbrain-vault" --type concept
gbrain export --restore-only --dir "$HOME/gbrain-vault"
```
