# Excalidraw vs draw.io — confronto per la scelta

Confronto formale tra i due stack per diagrammi AI, calibrato sul **tuo contesto**: didattica, Obsidian, output Office (PowerPoint), agent OpenCode + VS Code, materiali persistenti.

> **TL;DR** — Sono **complementari**, non alternativi. **Excalidraw** per look *hand-drawn*, whiteboard, materiali Obsidian, bozze informali. **draw.io** per diagrammi tecnici, architettura/UML/ERD, icone cloud ufficiali, e soprattutto **destinazioni Office** (export PowerPoint nativo). Per l'output PowerPoint il vincitore è netto: draw.io.

---

## Indice

1. [Tabella di confronto](#tabella-di-confronto)
2. [Quando usare Excalidraw](#quando-usare-excalidraw)
3. [Quando usare draw.io](#quando-usare-drawio)
4. [Punto critico: destinazione PowerPoint](#punto-critico-destinazione-powerpoint)
5. [MCP server: excalidraw-mcp vs drawio-mcp](#mcp-server-excalidraw-mcp-vs-drawio-mcp)
6. [Compatibilità con i tuoi agent](#compatibilità-con-i-tuoi-agent)
7. [Workflow ibrido consigliato](#workflow-ibrido-consigliato)
8. [Sintesi](#sintesi)

---

## Tabella di confronto

| Dimensione | **Excalidraw** | **draw.io** |
|---|---|---|
| Stile estetico | Hand-drawn / sketchy / whiteboard | Corporate / preciso / tecnico |
| File sorgente | `.excalidraw` (JSON) | `.drawio` (XML mxGraph) |
| Export nativi | PNG, SVG, PDF, `.excalidraw` | PNG, SVG, PDF, JPG |
| **Export PowerPoint** | ❌ nessuno (via SVG → *Converti in forma*, con limiti) | ✅ **nativo** (`drawio2pptx.py`, una pagina = una slide) |
| Self-check visivo | ✅ loop Playwright → PNG | ✅ legge PNG, auto-fix 2 round |
| Shape vocabulary | limitata, generica | **10.000+ ufficiali** (AWS/Azure/GCP/Cisco/K8s/UML/BPMN/ER) |
| Logo AI/LLM | ❌ | ✅ 321 logo + 18 data-store |
| Temi / accessibilità | ✅ 4 temi WCAG verificati (light/dark/catppuccin/nord) | 5 preset built-in (default/corporate/handdrawn/colorblind-safe/dark) |
| Import da codice | ❌ | ✅ Py/JS-TS/Go/Rust + classi Python |
| Import da IaC | ❌ | ✅ Terraform / K8s / docker-compose (icone cloud) |
| Import da SQL/OpenAPI | ❌ | ✅ SQL→ERD, OpenAPI→API diagram |
| Diagram type preset | generici | 11 strutturati (ERD, UML, Seq, C4, ML/DL, SysML, BPMN, network, swimlane…) |
| Dove brilla | didattica informale, brainstorming, Obsidian | architettura, deck tecnici, documentazione, Office |

---

## Quando usare Excalidraw

- **Materiale didattico "caldo"**: whiteboard, spiegazioni a mano, bozze con studenti
- **Contenuto in Obsidian**: il plugin Excalidraw integra i `.excalidraw` direttamente nelle note
- **Look hand-drawn intenzionale**: quando l'estetica sketched è parte del messaggio
- **Brainstorming veloce**, mockup informali
- **Temi accessibilità**: se ti serve il controllo WCAG sui colori (4 temi verificati)

## Quando usare draw.io

- **Output destinato a PowerPoint/Office** ← il motivo principale per te
- **Diagrammi tecnici rigorosi**: architettura cloud, UML, ERD, network, BPMN, SysML
- **Icone vendor ufficiali** (AWS/Azure/GCP/Cisco/K8s) o **logo AI/LLM**
- **Diagrammi generati da codice/infra**: visualizzare un progetto Python, Terraform, K8s, SQL DDL
- **C4 model multi-pagina** con drill-down
- **CI/CD**: bot che renderizza diff di diagrammi nelle PR (`prdiff.py`)

---

## Punto critico: destinazione PowerPoint

Qui la differenza è decisiva per i tuoi flussi didattici/Office.

| Via | Risultato | Esperienza |
|---|---|---|
| **Excalidraw → SVG → PPT *Converti in forma*** | forme modificabili, **testo con font/dimensione diversi** | workaround manuale, sistemare il font (test reale: fedele ma font da ridimensionare) |
| **draw.io → `drawio2pptx.py`** | **deck nativo**, una pagina = una slide | export diretto, pagine modificabili, niente workaround |

**Conclusione**: per qualsiasi diagramma destinato a una presentazione PowerPoint, usa **draw.io**. Risparmia il passo manuale di sistemare il font e ottieni un deck strutturato (specialmente con modelli C4 multi-pagina).

Vedi anche [`excalidraw_import_export.md`](excalidraw_import_export.md) per i dettagli della via Excalidraw e il tuo test pratico.

---

## MCP server: excalidraw-mcp vs drawio-mcp

| | **excalidraw-mcp** | **drawio-mcp (tool server)** |
|---|---|---|
| Tipo | MCP **App** (UI embedded) | MCP **tool stdio** (classico) |
| Esperienza | diagramma streamato nella chat con camera animata | URL → editor draw.io nel browser |
| Funziona in VS Code | ✅ (MCP Apps) | ✅ |
| Funziona in Claude Desktop / ChatGPT | ✅ | ✅ |
| **Funziona in OpenCode** | ❌ (serve renderer MCP Apps) | ✅ (MCP base, supportato) |
| Output | app live embedded (effimero) | URL modificabile nel browser |

**Per OpenCode**: solo il **tool server draw.io** è utilizzabile oggi. excalidraw-mcp non renderizza (niente MCP Apps in OpenCode, nemmeno desktop).

---

## Compatibilità con i tuoi agent

| Agent | Skill Excalidraw | Skill draw.io | MCP Excalidraw | MCP draw.io (tool server) |
|---|:---:|:---:|:---:|:---:|
| **OpenCode** (CLI) | ✅ via skill | ✅ via skill | ❌ | ✅ |
| **VS Code** (Copilot) | — (skill non nativa) | — (skill non nativa) | ✅ | ✅ |
| Claude Code | ✅ | ✅ | ❌ | ✅ |

Le skill funzionano in OpenCode tramite symlink `~/.config/opencode/skills/`. I server MCP sono configurati in entrambi i config (`mcp.json` VS Code, `opencode.json` OpenCode).

---

## Workflow ibrido consigliato

Per coprire tutto lo spettro con il minimo attrito:

1. **Bozza / whiteboard / spiegazione a mano** → Excalidraw (Obsidian, look sketched)
2. **Diagramma tecnico finale / architettura / ERD** → draw.io (icone ufficiali, stile corporate)
3. **Presentazione PowerPoint** → draw.io + `drawio2pptx.py` (export nativo)
4. **Modifica interattiva al volo nel browser** → MCP draw.io tool server (`npx @drawio/mcp`), funziona ovunque inclusi OpenCode e VS Code

Regola pratica: **se finisce in PowerPoint o serve un'icona cloud/UML, è draw.io. Se vive in Obsidian ed è una spiegazione a mano, è Excalidraw.**

---

## Sintesi

- I due stack coprono **usi non sovrapposti**: hand-drawn (Excalidraw) vs tecnico/Office (draw.io)
- **draw.io risolve il tuo problema PowerPoint** che Excalidraw ha solo parzialmente (via SVG + *Converti in forma*)
- **draw.io ha l'MCP che funziona in OpenCode**; excalidraw-mcp no (MCP Apps non supportato)
- **Excalidraw resta insostituibile** per Obsidian, didattica informale, look hand-drawn e temi WCAG
- Entrambi installati e configurati in questo ambiente — vedi [`drawio/README.md`](drawio/README.md) e [`themed_excalidraw_diagram_skill/README.md`](themed_excalidraw_diagram_skill/README.md)
