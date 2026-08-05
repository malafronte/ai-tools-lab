# Esempi di diagrammi draw.io — prompt e utilizzo di skill / MCP

Quattro diagrammi d'esempio generati con la **skill `drawio-skill`** ed esportati via **draw.io desktop CLI**. Per ciascuno: il **prompt** (cosa dire all'agente), il **processo** (come la skill lo produce) e i **file prodotti**.

> Questi esempi usano la **modalità hand-written XML** della skill (workflow step 3, opzione b), perché hanno styling, colori didattici e layout personalizzati. Per tipi standard senza styling (flowchart semplice, gantt, mindmap) si può usare anche la via **Mermaid → CLI** (opzione a, richiede draw.io ≥ v30).

---

## Indice

1. [Panoramica degli esempi](#panoramica-degli-esempi)
2. [Es. 1 — Ciclo dell'acqua (didattico)](#es-1--ciclo-dellacqua-didattico)
3. [Es. 2 — Piramide trofica (didattico)](#es-2--piramide-trofica-didattico)
4. [Es. 3 — Architettura 3-tier (software)](#es-3--architettura-3-tier-software)
5. [Es. 4 — Pipeline CI/CD (software)](#es-4--pipeline-cicd-software)
6. [Come riprodurre con la skill](#come-riprodurre-con-la-skill)
7. [Alternativa: aprire nel browser via MCP](#alternativa-aprire-nel-browser-via-mcp)
8. [Note tecniche sugli export](#note-tecniche-sugli-export)

---

## Panoramica degli esempi

| # | Diagramma | Ambito | File sorgente | Export |
|---|---|---|---|---|
| 1 | Ciclo dell'acqua | didattico | `01_ciclo_acqua.drawio` | `.drawio.png` + `.svg` |
| 2 | Piramide trofica | didattico | `02_piramide_trofica.drawio` | `.drawio.png` + `.svg` |
| 3 | Architettura 3-tier | software | `03_architettura_3tier.drawio` | `.drawio.png` + `.svg` |
| 4 | Pipeline CI/CD | software | `04_cicd_pipeline.drawio` | `.drawio.png` + `.svg` |

Tutti i `.drawio.png` hanno il **diagramma XML embeddato** (`-e`): aprendoli in draw.io si recupera l'intero diagramma modificabile.

---

## Es. 1 — Ciclo dell'acqua (didattico)

**Prompt dato all'agente** (skill `drawio-skill` attiva):

> Crea un diagramma del **ciclo dell'acqua** per una lezione di scienze. Mostra le 4 fasi — evaporazione, condensazione, precipitazione, deflusso/raccolta — disposte in **cerchio** tra Oceano, Nuvola, Pioggia e Fiume. Metti il **Sole al centro** come fonte di energia, con una freccia tratteggiata verso l'oceano. Colori: blu per l'acqua, grigio per la nuvola, giallo per il sole. Esporta in PNG e SVG.

**Come la skill lo produce** (modalità hand-written XML):

1. **Plan** — 4 nodi ai punti cardinali + 1 sole centrale; 4 archi del ciclo + 1 arco energia; palette blu/grigio/giallo; layout circolare
2. **Generate** — scrive il `.drawio` con 5 `mxCell` vertex (ellipse) e 5 `mxCell` edge con `edgeStyle=orthogonalEdgeStyle`
3. **Export** — CLI → PNG (`-e -s 2`) + SVG
4. **Repair** — `repair_png.py` sul PNG (fix chunk IEND troncato)

**Comandi di export eseguiti:**

```powershell
$drawio = "C:\Program Files\draw.io\draw.io.exe"
$skill  = "$env:USERPROFILE\.claude\skills\drawio-skill"
& $drawio -x -f png -e -s 2 -o "01_ciclo_acqua.drawio.png" "01_ciclo_acqua.drawio"
& py "$skill\scripts\repair_png.py" "01_ciclo_acqua.drawio.png"
& $drawio -x -f svg -e -o "01_ciclo_acqua.svg" "01_ciclo_acqua.drawio"
```

**File:** `01_ciclo_acqua.drawio` · `01_ciclo_acqua.drawio.png` (173 KB) · `01_ciclo_acqua.svg` (153 KB)

---

## Es. 2 — Piramide trofica (didattico)

**Prompt:**

> Disegna una **piramide trofica** didattica con 4 livelli: Produttori (piante) alla base, Consumatori primari (erbivori), Consumatori secondari (carnivori), Apex (superpredatori) in cima. Usa una **gradazione di colore** dal verde (base) al rosso (cima). Aggiungi i **decompositori** in un box viola laterale, con una freccia tratteggiata di riciclo. Mostra con una freccia che l'**energia diminuisce verso la cima**. Esporta in PNG e SVG.

**Come la skill lo produce:**

1. **Plan** — 4 rettangoli impilati a larghezza decrescente verso l'alto (effetto piramide); 1 box decompositori a destra; 1 freccia verticale "energia" a sinistra; 2 etichette testuali "PIÙ/MENO energia"
2. **Generate** — `mxCell` rectangle con palette graduata (#d5e8d4 → #fff2cc → #ffe6cc → #f8cecc), edge bidirezionale tratteggiato per il riciclo nutrienti
3. **Export + repair**

**Comandi:** come l'es. 1, sostituendo `02_piramide_trofica`.

**File:** `02_piramide_trofica.drawio` · `02_piramide_trofica.drawio.png` (121 KB) · `02_piramide_trofica.svg` (160 KB)

---

## Es. 3 — Architettura 3-tier (software)

**Prompt:**

> Genera un diagramma di **architettura a 3 tier**. Tier 1 — Client: browser web, app mobile, client desktop. Tier 2 — Application: un load balancer che distribuisce a due app server, con una cache Redis condivisa. Tier 3 — Data: database PostgreSQL e object storage (S3/Blob). Usa **swimlane orizzontali** per separare i 3 tier e la forma **cilindro** per i data store. Esporta in PNG e SVG.

**Come la skill lo produce:**

1. **Plan** — 3 container swimlane; 3 client nel tier 1; load balancer + 2 app server + cache nel tier 2; 2 cilindri data nel tier 3; archi client→LB, LB→server (routing), server↔cache (dashed bidirezionale), server→DB (SQL/assets)
2. **Generate** — `mxCell` con `style=swimlane` per i tier (i componenti sono `parent=` del container, così ereditano le coordinate relative); `shape=cylinder3` per i data store; `edgeStyle=orthogonalEdgeStyle` per il routing
3. **Export + repair**

**Nota tecnica:** i vertici dentro uno swimlane usano `parent="<id_swimlane>"` e coordinate relative al container (es. `x=100 y=50` dentro il tier). Gli edge tra tier usano `parent="1"` (root) con `source`/`target` dei cell.

**Comandi:** come l'es. 1, sostituendo `03_architettura_3tier`.

**File:** `03_architettura_3tier.drawio` · `03_architettura_3tier.drawio.png` (176 KB) · `03_architettura_3tier.svg` (172 KB)

---

## Es. 4 — Pipeline CI/CD (software)

**Prompt:**

> Disegna una **pipeline CI/CD** lineare: Commit → Build → Test (come **rombo di decisione**) → Stage → Deploy → Monitor. Aggiungi un **branch di fallimento** dal Test verso un nodo "Notifica errore" (Slack/email) che poi loopa indietro al Commit per la correzione. Colora di **verde** il path di successo e **rosso tratteggiato** quello di fallimento. Esporta in PNG e SVG.

**Come la skill lo produce:**

1. **Plan** — 6 nodi in fila (Commit, Build, Test, Stage, Deploy, Monitor) + 1 nodo "Notifica errore" sopra il Test; il Test è un **rombo** (`rhombus`); archi orizzontali per il flusso principale + 2 archi verticali per il branch fail
2. **Generate** — `mxCell` con `style=rhombus` per il gate, palette semantica (grigio commit, blu build, giallo test, viola stage, verde deploy, arancio monitor, rosso notifica); edge `pass ✓` verde, `fail ✗` rosso dashed, `correggi e ripeti` con `exitX/entryX` forzati per il loop all'indietro
3. **Export + repair**

**Alternativa Mermaid:** essendo un flowchart standard, questo diagramma si presta anche alla via Mermaid → CLI (`references/mermaid-authoring.md`): si scrive un `.mmd` `flowchart LR` e si converte con `drawio -x -f xml -o pipeline.drawio pipeline.mmd` (richiede CLI ≥ v30). Qui si è scelta la via hand-written per avere il rombo di decisione e i colori semantici personalizzati.

**Comandi:** come l'es. 1, sostituendo `04_cicd_pipeline`.

**File:** `04_cicd_pipeline.drawio` · `04_cicd_pipeline.drawio.png` (153 KB) · `04_cicd_pipeline.svg` (159 KB)

---

## Come riprodurre con la skill

1. **Attiva la skill** nell'agente (OpenCode: è già disponibile via symlink in `~/.config/opencode/skills/drawio-skill`; Claude Code: in `~/.claude/skills/drawio-skill`)
2. **Scrivi il prompt** (vedi gli esempi sopra) — l'agente segue il workflow a 7 step: check deps → plan → generate `.drawio` → export draft PNG → self-check → review → final export
3. **Itera** — chiedi ritocchi ("cambia il colore del sole", "sposta il box decompositori più a destra"); la skill applica edit mirati all'XML e ri-esporta, fino a 5 round
4. **Output** — `.drawio` (sorgente modificabile) + `.drawio.png` (embeddato, editabile in draw.io) + `.svg`

**Autorità semantica:** i prompt non devono specificare coordinate o XML — basta descrivere **cosa** serve (nodi, relazioni, colori, layout). La skill decide stile e geometria.

---

## Alternativa: aprire nel browser via MCP

Con il **MCP tool server** (`npx @drawio/mcp`, configurato in VS Code e OpenCode) si può aprire qualsiasi di questi diagrammi **nell'editor draw.io nel browser** per modificarlo interattivamente, senza esportare file:

- **`open_drawio_xml`** — passare il contenuto XML del `.drawio` (es. leggi `01_ciclo_acqua.drawio` e passalo al tool) → l'editor si apre con il diagramma pronto
- **`search_shapes`** — cercare icone ufficiali per arricchire i diagrammi (es. `search_shapes "aws lambda"`)
- **`open_drawio_mermaid`** — per tipi standard, scrivere Mermaid e farlo convertire

Prompt di esempio per l'MCP (in OpenCode/VS Code):

> Apri il diagramma del ciclo dell'acqua nell'editor draw.io usando il tool `open_drawio_xml` con il contenuto di `01_ciclo_acqua.drawio`.

Il server genera un URL `app.diagrams.net/...#create=…` che apre il diagramma nel browser (il fragment non viene inviato al server → niente upload).

**Differenza chiave**: la **skill** produce artefatti su disco (`.drawio` + PNG/SVG) per documentazione/Obsidian/Office; l'**MCP** apre nel browser per modifica live. Sono complementari.

---

## Note tecniche sugli export

- **PNG con `-e`** (embed): il file `.drawio.png` contiene l'XML completo → aprendolo in draw.io si recupera il diagramma modificabile. La doppia estensione `.drawio.png` è la segnatura convenzionale.
- **`repair_png.py`**: la CLI draw.io tronca il chunk IEND nei PNG con `-e` (8 byte mancanti), corrompendo il file per le vision API e i decoder strict. Lo script ripara il chunk ed è **no-op** se draw.io corregge il bug upstream → sicuro da eseguire sempre dopo ogni export PNG `-e`.
- **SVG**: formato testo, non ha il bug IEND, resta nitido a qualsiasi zoom, editabile come XML.
- **Versione CLI**: draw.io desktop qui è installata in `C:\Program Files\draw.io\draw.io.exe`; la skill la rileva automaticamente (nessuna modifica al PATH necessaria).
- **Vision self-check**: in questo ambiente l'export è stato verificato solo a livello di file (presenza + dimensioni). La validazione visiva degli artefatti finali spetta all'utente, che può aprire i `.drawio` / `.svg` per controllo.

---

### Riferimenti

- Skill: [`../README.md`](../README.md) · repo [Agents365-ai/drawio-skill](https://github.com/Agents365-ai/drawio-skill)
- MCP ufficiale: [jgraph/drawio-mcp](https://github.com/jgraph/drawio-mcp) · docs [drawio.com/docs/.../drawio-mcp-server](https://www.drawio.com/docs/manual/generate/drawio-mcp-server/)
- draw.io desktop: [github.com/jgraph/drawio-desktop/releases](https://github.com/jgraph/drawio-desktop/releases)
