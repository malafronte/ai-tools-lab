# ai_diagrams/excalidraw — cosa contiene questa cartella

Raccolta di strumenti per generare diagrammi **Excalidraw** con agenti AI, organizzata in tre blocchi:

1. **`skills/themed_excalidraw_diagram_skill/`** — la **skill** (il pezzo centrale): un pacchetto installabile che insegna all'agente a produrre file `.excalidraw` che **argomentano visivamente**, con 4 temi verificati WCAG.
2. **`mcp/`** — le **guide complete dei due server MCP** della scena Excalidraw: quello **ufficiale** (`excalidraw/excalidraw-mcp`) e quello **community** (`yctimlin/mcp_excalidraw`), con installazione, confronti e limiti.
3. **`tests/`** — i **risultati reali**: diagrammi di test generati con la skill (i 4 temi, un caso didattico, la fusione di librerie community), con i relativi PNG renderizzati.

Completa il quadro [`excalidraw_import_export.md`](excalidraw_import_export.md), la guida ai formati di **export/import** e alle conversioni verso PowerPoint, Word, Obsidian e PDF.

> **TL;DR** — Vuoi un diagramma `.excalidraw` persistente, temato e verificato visivamente? **La skill.** Vuoi disegnare *live dentro la chat* (Claude Desktop, ChatGPT, VS Code)? **MCP ufficiale** (`mcp.excalidraw.com`). Vuoi una **tela iterativa** per-elemento che funzioni anche in OpenCode? **MCP di yctimlin.** Per output Office/PowerPoint con parti modificabili, leggi [`excalidraw_import_export.md`](excalidraw_import_export.md) (o passa a draw.io).

---

## Struttura della cartella

```
ai_diagrams/excalidraw/
├── README.md                                  ← questo file
├── excalidraw_import_export.md                ← formati di export/import e conversioni Office
│
├── mcp/                                       ← guide dei due server MCP
│   ├── excalidraw_mcp/README.md               ← MCP ufficiale (MCP Apps, embedded nella chat)
│   └── yctimlin_mcp_excalidraw/README.md      ← MCP community (canvas locale, 26 tool)
│
├── skills/
│   └── themed_excalidraw_diagram_skill/       ← la skill (vedi sotto)
│       ├── SKILL.md                           ← metodologia completa dell'agente
│       ├── README.md                          ← guida alla skill e alle modifiche locali
│       ├── PATCHES-LOCAL.md                   ← tutte le patch applicate localmente
│       ├── .gitignore
│       └── references/                        ← materiale di supporto
│           ├── color-palette.md               ← 4 temi WCAG (unica fonte dei colori)
│           ├── element-templates.md           ← template JSON degli elementi
│           ├── json-schema.md                 ← riferimento formato Excalidraw
│           ├── render_excalidraw.py           ← renderer PNG (Playwright)
│           ├── render_template.html           ← template browser del renderer
│           ├── retheme_excalidraw.py          ← re-theming programmatico
│           ├── library.py                     ← ricerca/fusione librerie community
│           ├── libraries/                     ← cache librerie scaricate
│           └── pyproject.toml                 ← dipendenze Python (uv)
│
└── tests/                                     ← risultati dei test
    ├── themed_excalidraw_diagram_skill_test_diagrams/
    │   ├── generate_tests.py                  ← script che genera i 4 temi
    │   └── skill_overview_{light,dark,catppuccin,nord}.{excalidraw,png}
    ├── ciclo_acqua_test/
    │   └── ciclo_acqua_{light,catppuccin}.{excalidraw,png}
    └── library_demo/
        ├── net_topology_base.excalidraw       ← prima della fusione icone
        ├── net_topology_demo.excalidraw       ← dopo la fusione
        └── net_topology_demo.png
```

---

## 1. La skill `themed_excalidraw_diagram_skill` — il cuore

### Cos'è

La cartella `skills/themed_excalidraw_diagram_skill/` **è la skill**: un pacchetto pronto da installare in `.claude/skills/` (Claude Code, OpenCode e qualsiasi agente che legga quelle cartelle). È una variante del noto **[excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill)** di `coleam00` (video originale: [Build BEAUTIFUL Diagrams with Claude Code](https://youtu.be/m3fqyXZ4k4I?si=Zolfd7GWC99yEnuj)) con due aggiunte locali:

- **4 temi selezionabili verificati WCAG 2.1** (contrasto stroke ≥ 3:1, testo ≥ 4.5:1): `light` (default), `dark`, `catppuccin-mocha`, `nord`;
- **patch al renderer PNG** perché funzioni su Windows/rete specifiche e rispetti il colore di sfondo dichiarato dal file (i temi scuri non vengono più "rovinati" durante la validazione).

Tutte le modifiche sono documentate in [`PATCHES-LOCAL.md`](skills/themed_excalidraw_diagram_skill/PATCHES-LOCAL.md), perché un `git pull` upstream le cancellerebbe.

### Filosofia: i diagrammi ARGOMENTANO, non mostrano

La regola centrale della skill è: **un diagramma non è testo formattato, è un argomento visivo** — la forma DEVE essere il significato. Due test guida:

- **Isomorphism Test** — se togliessi tutto il testo, la struttura da sola comunicherebbe il concetto? Se no, va ridisegnato.
- **Education Test** — il diagramma insegna qualcosa di concreto (formati veri, nomi di eventi reali, esempi), o si limita a etichettare scatole?

Ogni concetto viene mappato su un **pattern visivo che ne rispecchia il comportamento**: fan-out per uno-a-molti, convergenza per aggregazioni, timeline per sequenze, albero per gerarchie, ciclo per loop, ecc. Nei diagrammi tecnici la skill **ricerca le specifiche reali** (endpoint, nomi di eventi, payload JSON) e li incorpora come **evidence artifacts** (snippet di codice, esempi di dati, mockup). I diagrammi operano su **tre livelli di zoom**: flusso riassuntivo → confini di sezione → dettaglio con evidenze.

### I 4 temi (WCAG-verificati)

| Tema | Canvas | Origine palette | Contrasto minimo |
|---|---|---|---|
| `light` (default) | `#ffffff` | Tailwind CSS | stroke 4.83:1 · testo 5.17:1 (AA) |
| `dark` | `#1e1e1e` | Tailwind 400/500 | stroke 6.03:1 · testo 6.50:1 (AA) |
| `catppuccin-mocha` | `#1e1e2e` | Catppuccin Mocha | stroke 4.44:1 · testo 7.37:1 (AAA) |
| `nord` | `#2e3440` | Nord | stroke 3.05:1 · testo 9.25:1 (AAA) |

*Catppuccin Latte è escluso: i suoi colori aurora falliscono il contrasto WCAG 7 volte su Base `#eff1f5`.*

Il tema si risolve in quest'ordine (prima corrispondenza vince): **keyword nella richiesta** → variabile d'ambiente `EXCALIDRAW_THEME` → file `~/.config/themed_excalidraw_diagram_skill/theme` → default `light`. Quando il tema non è `light`, la skill imposta `appState.viewBackgroundColor` e usa **solo** i colori del tema (fill trasparenti + stroke vividi + testo chiaro).

### Casi d'uso

| Caso | Perché la skill | Esempio reale nei tests |
|---|---|---|
| **Didattica** (scuola, formazione) | Diagrammi che insegnano: dati reali, percentuali, annotazioni — non scatole generiche | `tests/ciclo_acqua_test/` (ciclo dell'acqua per le superiori) |
| **Materiali persistenti** (vault Obsidian, documentazione) | Output file-first `.excalidraw` portabile, apribile in Obsidian/VS Code/excalidraw.com | `tests/themed_excalidraw_diagram_skill_test_diagrams/` |
| **Architetture e sistemi tecnici** | Research mandate: nomi veri di endpoint/eventi/payload come evidence artifacts | — |
| **Presentazioni / spiegazioni** | Multi-zoom: riassunto + sezioni + dettaglio | — |
| **Branding / tema coerente** | Un file `color-palette.md` per i colori; 4 temi WCAG di serie | le 4 varianti `skill_overview_*` |
| **Diagrammi con simboli riconoscibili** | Fusione di librerie community (cloud, reti, Kubernetes, loghi) | `tests/library_demo/` (topologia di rete) |
| **Riusare un diagramma con un altro tema** | Re-theming programmatico senza ridisegnare | `retheme_excalidraw.py` |

### Prompt di esempio

La skill si attiva con una richiesta in linguaggio naturale: basta che descriva il diagramma desiderato.

**Base (nessun tema specificato → `light`):**
> *"Crea un diagramma Excalidraw che mostra come il protocollo AG-UI streama gli eventi da un agente AI a una UI frontend."*

**Con scelta di tema (keyword nella richiesta):**
> *"Fammi un diagramma **catppuccin** del ciclo dell'acqua."* — oppure *"in **nord** theme"*, *"**dark mode**"*, *"**scuro**"*, *"**chiaro**"*.

**Diagramma tecnico (la skill fa research ed evidence artifacts):**
> *"Disegna l'architettura di un servizio di chat in streaming: utente → API → database. Mostra i nomi reali degli endpoint, il formato JSON delle richieste/risposte e un esempio di payload."*

**Con librerie esterne (simboli riconoscibili):**
> *"Crea una topologia di rete con le icone della libreria community di rete (client, router, firewall, server) e collega i nodi con frecce."*

**Re-theming di un diagramma esistente (senza ridisegnarlo):**
```bash
uv run python references/retheme_excalidraw.py diagramma.excalidraw --to nord
```

**Fusione di una libreria community in un diagramma:**
```bash
uv run python references/library.py search "network topology"
uv run python references/library.py fetch --source dwelle/network-topology-icons.excalidrawlib
uv run python references/library.py merge --input diagram.excalidraw \
    --library libraries/network-topology-icons.excalidrawlib \
    --items 9,8,4 --at 100,350 --theme light
```

Dopo la generazione la skill **non consegna mai** il JSON "alla cieca": esegue il loop **render → view → fix** (Playwright → PNG → l'agente guarda il proprio output e corregge overlap, frecce storte, spaziature) finché il diagramma non passa sia il controllo visivo sia quello strutturale.

### Installazione (una tantum)

```bash
# 1. copia la cartella-skill nella root skills dell'agente
cp -r skills/themed_excalidraw_diagram_skill ~/.claude/skills/themed_excalidraw_diagram_skill
# 2. setup del renderer (prima volta)
cd ~/.claude/skills/themed_excalidraw_diagram_skill/references
uv sync
uv run playwright install chromium
```

> In OpenCode la skill è già condivisa via symlink (`~/.config/opencode/skills/...` → `~/.claude/skills/...`), quindi una sola installazione copre entrambi gli agenti. Dettagli completi in [`README.md`](skills/themed_excalidraw_diagram_skill/README.md).

---

## 2. I due MCP server in `mcp/`

Le due guide servono a capire **quando la skill non basta** e conviene un server MCP. In entrambi i casi i file sono documentazione completa: cos'è, architettura, installazione, limiti, confronti.

### 2.1 L'MCP ufficiale — [`mcp/excalidraw_mcp/README.md`](mcp/excalidraw_mcp/README.md)

**[excalidraw/excalidraw-mcp](https://github.com/excalidraw/excalidraw-mcp)** — il server **ufficiale** del team Excalidraw (~5k★, MIT), endpoint pubblico gratuito `https://mcp.excalidraw.com`, nessuna API key. Non è un MCP "classico": usa **MCP Apps** (estensione del Model Context Protocol) e restituisce **interfacce HTML interattive** che il client renderizza *dentro la chat*: il diagramma si materializza live con camera animata e si può modificare fullscreen con l'editor Excalidraw completo.

- **Modello**: prompt → diagramma **streamato** nella conversazione (output effimero, niente file; export manuale da fullscreen).
- **Requisito chiave**: il client deve supportare **MCP Apps** → ✅ Claude Desktop, ChatGPT, VS Code, Goose · ❌ **OpenCode** e Claude Code CLI.
- **Limiti**: non tematizzabile, dipende dall'endpoint remoto (self-host su Vercel possibile), MCP Apps è recente (2026).
- **Uso tipico**: brainstorming visivo live, bozze veloci in chat.

### 2.2 L'MCP community — [`mcp/yctimlin_mcp_excalidraw/README.md`](mcp/yctimlin_mcp_excalidraw/README.md)

**[yctimlin/mcp_excalidraw](https://github.com/yctimlin/mcp_excalidraw)** (npm `mcp-excalidraw-server`, 2.2k★, v1.1.0, MIT) — la **terza via**, community (Tim Lin, non affiliato). MCP **stdio classico** + CLI + REST su un **canvas server locale** (`http://127.0.0.1:3000`), con **26 tool** di CRUD per-elemento, layout, snapshot, export/import, Mermaid → Excalidraw.

- **Modello**: **tela viva e persistente** in-memory su cui l'agente opera elemento per elemento, si auto-ispeziona (`describe`, `screenshot`), itera e infine esporta il `.excalidraw`.
- **Il punto decisivo**: **funziona in OpenCode** (stdio classico, niente MCP Apps) — l'ufficiale no.
- **Limiti**: state in-memory (va esportato), serve una scheda browser per screenshot/export, processo extra da tenere acceso.
- **Uso tipico**: diagrammi complessi in cui rigenerare il file intero con la skill diventerebbe laborioso e si preferisce iterare per-elemento su una tela viva.

### 2.3 Come scegliere (skill vs MCP ufficiale vs MCP yctimlin)

| | **Skill temata** | **MCP ufficiale** | **MCP yctimlin** |
|---|---|---|---|
| Autore | fork locale di `coleam00` | team Excalidraw | community (Tim Lin) |
| Output | **file** `.excalidraw` su disco | **app** embedded nella chat | **canvas** live → export |
| Paradigma | file-first, permanente, portabile | live, effimero | workbench iterativo in-memory |
| Temi | **4 temi WCAG** | no | per-elemento, no preset WCAG |
| Auto-validazione | loop Playwright → PNG | streaming live | `screenshot` → PNG |
| Funziona in OpenCode | ✅ | ❌ (serve MCP Apps) | ✅ |
| Tool esposti | — (skill, non tool) | 2 | 26 (CRUD, layout, snapshot, mermaid) |
| Setup | minimo (uv + chromium) | endpoint remoto o build | server locale + browser |
| **Caso d'uso ideale** | **didattica, materiali persistenti, Obsidian** | brainstorming live in chat | iterazione per-elemento su tela condivisa |

**In sintesi**: per il contesto tipico (didattica, Obsidian, materiali persistenti, file-first) **la skill resta la scelta più semplice e adeguata nella maggior parte dei casi**. I due MCP coprono i casi complementari: disegnare live in chat (ufficiale, solo client MCP Apps) o iterare su una tela viva in OpenCode (yctimlin).

---

## 3. La cartella `tests/` — i risultati

Tre gruppi di test dimostrano la skill su casi reali, ciascuno con il file `.excalidraw` **e** il PNG renderizzato (dal loop di validazione):

### 3.1 `themed_excalidraw_diagram_skill_test_diagrams/` — i 4 temi a confronto

Quattro varianti dello **stesso diagramma** ("Come funziona la skill": filosofia, workflow a 4 passi con loop, pattern visivi, evidence artifact), una per tema: `skill_overview_light/dark/catppuccin/nord.excalidraw` + PNG.

Lo script [`generate_tests.py`](tests/themed_excalidraw_diagram_skill_test_diagrams/generate_tests.py) definisce il diagramma **una sola volta** con ruoli di colore astratti (`title`, `primary`, `evidence_bg`, …) e risolve i ruoli per ogni tema sulle palette di `references/color-palette.md`. **Risultato**: le 4 varianti sono strutturalmente identiche e coerenti — la dimostrazione pratica che il sistema a temi funziona, con i pannelli evidence correttamente bordati anche sui temi scuri.

### 3.2 `ciclo_acqua_test/` — caso d'uso didattico

Un diagramma **"Il Ciclo dell'Acqua"** (scienze della Terra, scuola secondaria superiore) nelle versioni `light` e `catppuccin`, con PNG. È l'esempio perfetto del *Education Test*: numeri reali (97,25% delle riserve negli oceani, 0,68% falde, bilancio idrico globale in 10³ km³/anno), processi nominati (evaporazione, evapotraspirazione, condensazione, infiltrazione) e annotazioni esplicative — non scatole generiche.

### 3.3 `library_demo/` — fusione di una libreria community

Dimostra il workflow `library.py` merge: `net_topology_base.excalidraw` (topologia di rete con frecce disegnate a mano) → `net_topology_demo.excalidraw` (**dopo** la fusione delle icone community: Client, Router, Firewall, Server, VPN) + PNG di verifica. L'etichetta nel diagramma lo dichiara esplicitamente: *"Icone fuse dalla libreria community"*.

---

## 4. Documenti correlati

- **[`excalidraw_import_export.md`](excalidraw_import_export.md)** — formati di export nativi di Excalidraw (PNG/SVG/PDF/`.excalidraw`), export di selezioni, import in **PowerPoint/Word con parti modificabili** (SVG → *Converti in forma*, con esito del test reale), Obsidian, PDF e limiti noti.
- **`skills/themed_excalidraw_diagram_skill/README.md`** — guida completa alla skill: cos'è, installazione, temi in dettaglio, struttura dei file.
- **`skills/themed_excalidraw_diagram_skill/PATCHES-LOCAL.md`** — elenco e re-application delle patch locali (ambiente Windows + multi-tema).
- **`mcp/excalidraw_mcp/README.md`** e **`mcp/yctimlin_mcp_excalidraw/README.md`** — guide complete dei due MCP server.
- **Sorella in `ai_diagrams/`**: la cartella `drawio/` (stack draw.io: skill + MCP) è l'alternativa indicata quando serve output Office/PPTX nativo.
