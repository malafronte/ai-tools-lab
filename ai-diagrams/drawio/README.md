# draw.io per diagrammi AI — skill e MCP server

Guida a due approcci complementari per generare diagrammi draw.io con l'AI: la **skill** `drawio-skill` (file `.drawio` su disco + export locale) e l'**MCP server ufficiale** `@drawio/mcp` (apre i diagrammi nel browser). Entrambi installati e configurati in questo ambiente.

> **TL;DR** — draw.io è lo strumento giusto per diagrammi **tecnici, precisi, destinati a Office** (architettura, UML, ERD, cloud, network). Rispetto a Excalidraw ha: 10.000+ shape ufficiali, export **diretto a PowerPoint** (`drawio2pptx.py`), importatori codebase/IaC/SQL, e un **MCP tool server che funziona anche in OpenCode** (a differenza dell'excalidraw-mcp che è solo MCP Apps).

---

## Indice

1. [I due approcci a confronto](#i-due-approcci-a-confronto)
2. [drawio-skill (Agents365-ai)](#drawio-skill-agents365-ai)
3. [draw.io MCP server (ufficiale jgraph)](#drawio-mcp-server-ufficiale-jgraph)
4. [Installazione in questo ambiente](#installazione-in-questo-ambiente)
5. [Export diretto a PowerPoint](#export-diretto-a-powerpoint)
6. [Tool e script notevoli](#tool-e-script-notevoli)
7. [Prerequisiti su Windows](#prerequisiti-su-windows)
8. [Costi, API key, licenza](#costi-api-key-licenza)
9. [Riferimenti](#riferimenti)

---

## I due approcci a confronto

Si sovrappongono molto, e onestamente **per la maggior parte dei casi d'uso la skill è lo strumento più capace**. Il MCP non è "migliore" — è più sottile e mirato.

### A livello di paradigma

| | **drawio-skill** (skill) | **draw.io MCP tool server** (`npx @drawio/mcp`) |
|---|---|---|
| Paradigma | SKILL.md puro → genera `.drawio` + export locale | MCP server stdio → apre diagrammi nel browser |
| Output | File `.drawio` + PNG/SVG/PDF/JPG su disco | URL → editor draw.io nel browser (no file) |
| Self-check | Sì (legge PNG, auto-fix 2 round) | No |
| Dipendenza chiave | draw.io desktop CLI (locale) | Node/npx (apre nel browser, niente CLI) |
| Dove funziona | Claude Code, Cursor, Copilot, OpenClaw, Codex, **OpenCode** (via skill) | Qualsiasi client MCP stdio → **VS Code, OpenCode**, Claude Desktop |

### Cosa sa fare ciascuno

| Capacità | **Skill** | **MCP** |
|---|:---:|:---:|
| Genera `.drawio` su disco | ✅ | ❌ |
| Export PNG / SVG / PDF | ✅ | ❌ |
| Self-check visivo (legge PNG, corregge) | ✅ | ❌ |
| Export **PowerPoint** | ✅ `drawio2pptx` | ❌ |
| Import codebase / IaC / SQL | ✅ | ❌ |
| Aprire nel browser (editing) | ✅ `encode_drawio_url.py` | ✅ nativo |
| Cerca shape 10k | ✅ `shapesearch.py` | ✅ `search_shapes` |
| Modificare **una pagina** di un `.drawio` locale | ❌ | ✅ `list/get/set_page` |

### Vantaggi REALI del MCP (solo questi non li ha la skill)

1. **`set_page` / `get_page` / `list_pages`** — editing chirurgico di una singola pagina in un `.drawio` multi-pagina (es. modello C4 con Context/Container/Component) senza riscrivere tutto il file. È l'unica capacità davvero unica.
2. **Apertura nel browser più diretta** — un tool invece di lanciare lo script Python `encode_drawio_url.py`.

Tutto il resto — export, Office, self-check, importatori da codice/infrastruttura/SQL — **è solo nella skill**.

### Quale usare

- **Didattica + materiali da esportare** (PNG, PowerPoint, SVG per Obsidian) → **skill**. È la scelta dominante.
- **Editing rapido interattivo nel browser** o **manipolazione per-pagina** di file locali → **MCP**.

Se dovessi tenerne uno solo, terresti la **skill**: il MCP è un complemento di nicchia, non un sostituto.

---

## drawio-skill (Agents365-ai)

Repo: [github.com/Agents365-ai/drawio-skill](https://github.com/Agents365-ai/drawio-skill) — 6,9k★, MIT, v2.1.0.

Uno **SKILL.md puro** (nessun MCP server, nessun daemon) che converte descrizioni in linguaggio naturale in file `.drawio` e li esporta localmente via **draw.io desktop CLI**.

### Cosa fa

- **11 preset**: ERD, UML Class, Sequence, C4 (multi-pagina con drill-down), Architecture, ML/DL (tensor shape + layer color), Flowchart, SysML (BDD/IBD/Requirement/Parametric), BPMN, Network Topology, Cross-Functional Swimlane
- **Mermaid → .drawio** (28 tipi: mindmap, gantt, timeline, kanban, sankey…, draw.io ≥ v30)
- **Codebase → diagramma**: import graphs Python / JS-TS / Go / Rust + gerarchia classi Python
- **IaC → architettura**: Terraform / Kubernetes / docker-compose → icone cloud ufficiali (AWS/Azure/GCP/K8s), con edge derivati dai riferimenti reali (role ARN, selector, volume mount)
- **Infra live**: `terraform show -json`, `docker inspect`, `kubectl get -o json` → quello che è *realmente* in esecuzione
- **SQL DDL → ER**, **OpenAPI → API diagram** (colorato per HTTP method), **CI → DAG** (GitHub Actions / GitLab)
- **10.000+ shape ufficiali** via `shapesearch.py` (AWS/Azure/GCP/Cisco/K8s/UML/BPMN/ER/elettrico/P&ID)
- **321 logo AI/LLM** + 18 brand data-store (OpenAI, Claude, Gemini, Llama, Redis, Postgres…) via `aiicons.py` — draw.io non li ha nativi
- **Self-check + auto-fix**: legge il PNG exportato e corregge overlap, label tagliate, edge sovrapposti (fino a 2 round)
- **Review loop** fino a 5 round di ritocchi mirati
- **5 style preset** built-in (`default`, `corporate`, `handdrawn`, `colorblind-safe` Okabe-Ito, `dark`) + custom imparabili da file/immagine

### Workflow (7 step)

`Check deps → Plan → Generate .drawio XML → Export draft PNG → Self-check (vision) → Review loop → Final export (-e embed)`

Lo Step 1 **risolve dinamicamente il nome del binario** e su Windows usa direttamente `"C:\Program Files\draw.io\draw.io.exe"` (vedi [Prerequisiti su Windows](#prerequisiti-su-windows)).

---

## draw.io MCP server (ufficiale jgraph)

Repo: [github.com/jgraph/drawio-mcp](https://github.com/jgraph/drawio-mcp) — 5k★. Docs: [drawio.com/docs/.../drawio-mcp-server](https://www.drawio.com/docs/manual/generate/drawio-mcp-server/).

Quattro modalità di integrazione (noi usiamo la 2):

| # | Modalità | Come | Client |
|---|---|---|---|
| 1 | **MCP app server** | endpoint hosted `https://mcp.draw.io/mcp` | Claude.ai, VS Code, Cursor (**MCP Apps** — render inline) |
| 2 | **MCP tool server** | `npx @drawio/mcp` (stdio) | **qualsiasi client MCP base** → VS Code, **OpenCode**, Claude Desktop |
| 3 | Skill + CLI | skill per Claude Code + draw.io Desktop | Claude Code |
| 4 | Embedded URL | project instructions via Python | Claude.ai, zero install |

### Tool server (`npx @drawio/mcp`) — quello configurato qui

Tool esposti:

| Tool | Cosa fa |
|---|---|
| `open_drawio_xml` | apre l'editor con XML draw.io nativo |
| `open_drawio_csv` | converte CSV in diagramma (org chart, flowchart) |
| `open_drawio_mermaid` | trasforma sintassi Mermaid in diagramma draw.io editabile |
| `search_shapes` | cerca ~10.000 shape (AWS/Azure/GCP/Cisco/K8s/…) e restituisce lo `style` pronto |
| `list_pages` / `get_page` / `set_page` | accesso per-pagina a un `.drawio` multipagina locale |

**Come funziona**: il server riceve il contenuto (XML/CSV/Mermaid), lo comprime (pako deflateRaw + base64), genera un URL draw.io con il parametro hash `#create`, e lo restituisce al LLM che lo presenta all'utente → aprendolo si carica draw.io con il diagramma pronto. Il fragment (`#…`) **non viene mai inviato al server**.

> **Perché funziona in OpenCode**: è un server MCP **stdio classico** (tool come funzioni), non un MCP App. OpenCode supporta MCP base come provider di tool → si collega e ottiene i tool. Diversamente dall'excalidraw-mcp (solo MCP Apps), qui niente renderer UI dedicato richiesto.

### Privacy e flusso dei dati

Il tool server apre i diagrammi nell'editor pubblico `app.diagrams.net`. Sembra che i dati finiscano "in cloud", ma **non è così**:

- Il diagramma (XML/CSV/Mermaid) viene compresso e codificato nel **fragment** dell'URL (`#create=…`).
- I fragment **non vengono mai trasmessi al server** nelle richieste HTTP — restano nel browser. draw.io li decodifica e li editorizza **tutto lato client**.
- Nessun upload del contenuto del diagramma: l'editor (JS) si scarica da `app.diagrams.net`, ma processa i dati localmente nel tuo browser.

| Aspetto | **Skill** | **MCP tool server** |
|---|---|---|
| Dove gira | 100% locale (CLI `draw.io.exe`) | Browser + editor da `app.diagrams.net` |
| Dati del diagramma | Non lasciano mai il disco | Nel fragment URL → **restano nel browser** (non inviati al server) |
| Rete richiesta per il diagramma | No | No (solo per scaricare l'editor la prima volta) |

**Se vuoi zero dipendenza dall'istanza pubblica**:

- **Self-host** del tool server → imposta `DRAWIO_BASE_URL` nell'env del server MCP (punta a un'istanza tua di draw.io)
- **Oppure usa la skill**: generazione ed export sono fully local via `draw.io.exe`, niente browser e niente rete

Per materiale didattico non riservato, `app.diagrams.net` va benissimo (i dati non lasciano il browser). Per dati sensibili, punta a self-host o resta sulla skill.

### Modello di interazione (come si usa in pratica)

Per evitare un malinteso comune: **non è editing collaborativo live** tra te e l'agente sulla stessa tela. Il flusso reale:

1. **Generazione one-shot** — l'agente genera tutto l'XML e chiama `open_drawio_xml` **una volta** → il diagramma appare completo nel browser. Non c'è streaming né vista progressiva della costruzione (a differenza dell'excalidraw-mcp via MCP Apps).
2. **Modifica manuale nel browser: sì** — una volta aperto, lo editi a mano nell'editor draw.io come un diagramma qualunque.
3. **Agente che modifica via MCP: sì, ma non sincronizzato col browser**:
   - Se tu editi a mano nel browser → **l'agente non vede le tue modifiche** (l'editor di `app.diagrams.net` è isolato, non rimanda nulla all'agente).
   - Se chiedi all'agente "cambia X" → lui rigenera l'XML dal **suo** contesto e richiama `open_drawio_xml` → si apre una **nuova scheda** con la versione modificata; la vecchia resta congelata.

**Loop realistici**:

- Iterare con l'agente → ogni versione in una nuova scheda → le confronti.
- Oppure: l'agente genera una bozza → tu la finisci a mano nell'editor e tieni la tua versione.
- Per modifiche "chirurgiche" su un **file locale** (non browser): l'agente usa `set_page` su un `.drawio` sul disco → tu lo ricarichi nell'editor (anche lì niente sync live).

> **Conclusione pratica** — se il tuo flusso è "l'agente fa il diagramma, io lo vedo, itero a voce e l'agente lo aggiorna", la **skill** lo serve meglio: artefatti su disco (`.drawio` + PNG) che l'agente rigenera ad ogni iterazione, senza schede browser che si accumulano. Il MCP browser-open ha senso se vuoi **poi** editare a mano interattivamente. In nessuno dei due casi c'è sync bidirezionale live.

---

## Installazione in questo ambiente

Tutto già fatto e verificato (config JSON validati).

### 1. Skill `drawio-skill`

```powershell
# clona il repo e copia solo la sottocartella skill
git clone https://github.com/Agents365-ai/drawio-skill.git <temp>
Copy-Item <temp>\skills\drawio-skill\* ~\.claude\skills\drawio-skill\ -Recurse
# symlink per OpenCode (condivide la skill con ~/.config/opencode/skills/)
New-Item -ItemType SymbolicLink `
  -Path ~\.config\opencode\skills\drawio-skill `
  -Target ~\.claude\skills\drawio-skill
```

Struttura installata: `SKILL.md` + `data/` + `references/` + `scripts/` + `styles/`.

### 2. MCP tool server in VS Code

In `%APPDATA%\Code\User\mcp.json` (server stdio, come gli altri):

```json
"drawio": {
  "command": "npx",
  "args": ["-y", "@drawio/mcp"],
  "type": "stdio"
}
```

Dopo: **Developer: Reload Window** → conferma il trust prompt → in Copilot Chat (Agent mode) abilita i tool drawio sotto **Configure Tools** (🔧).

### 3. MCP tool server in OpenCode

In `~/.config/opencode/opencode.json` (blocco `mcp`, type `local`):

```json
"drawio": {
  "type": "local",
  "command": ["npx", "-y", "@drawio/mcp"],
  "enabled": true
}
```

> **Nota Windows (verificata su questa macchina)** — Il config `npx` standard funziona, ma `@drawio/mcp` ha uno **script di postinstall che crasha su Windows** (`npm error code 3221226505` = access violation di Node/libuv in `src/postinstall.js`). La prima volta che `npx -y @drawio/mcp` prova a installare il package, il postinstall crasha → install fallito → il server non parte (nei log di OpenCode: `server unavailable key=drawio status=failed`). **Non è un problema di npx/fnm** (npx.cmd viene risolto correttamente via PATHEXT): è il postinstall.
>
> **Fix una-tantum** — pre-installare il package globalmente saltando il postinstall; da quel momento `npx` usa la versione globale senza più re-installare:
> ```powershell
> npm install -g @drawio/mcp --ignore-scripts
> ```
> Verificato: dopo questa installazione, `npx -y @drawio/mcp` risponde correttamente via stdio (`{"serverInfo":{"name":"drawio-mcp","version":"1.5.0"}}`) e i tool drawio sono invocabili in OpenCode dopo il riavvio.

---

## Export diretto a PowerPoint

Il caso d'uso che risolve il limite di Excalidraw verso Office:

```bash
python3 <skill>/scripts/drawio2pptx.py diagram.drawio -o deck.pptx
```

- Ogni **pagina** del `.drawio` → una **slide 16:9** (nome pagina = titolo)
- Un modello **C4 multi-pagina** diventa un deck pronto da presentare
- **Dipendenze**: `python-pptx` (`pip install python-pptx`) + draw.io CLI

A differenza della via Excalidraw (SVG → PowerPoint → *Converti in forma*, con font da sistemare), qui l'export è **nativo** e le pagine restano modificabili.

---

## Tool e script notevoli

Oltre ai generatori, la skill porta ~30 utility Python:

| Script | A cosa serve |
|---|---|
| `drawio2pptx.py` | diagramma → deck PowerPoint |
| `drawiohtml.py` | viewer HTML interattivo (pan/zoom/search, drill-down) in un file |
| `drawio2mermaid.py` | `.drawio` → Mermaid `flowchart` (diagrams-as-code per Markdown) |
| `svgflow.py` | SVG animato (edge "marcingianti") che si renderizza su GitHub |
| `explain.py` | `.drawio` → Markdown strutturato (reverse, per README/PR) |
| `drawiodiff.py` | diff di due diagrammi (added/removed/changed color-coded) — drift infra |
| `timelapse.py` | time-lapse dell'evoluzione di un codebase via git history → HTML |
| `heatmap.py` | ricolora un `.drawio` da dati (costo/latenza/traffico) |
| `restyle.py` / `relabel.py` | re-theme / traduzione (i18n) di un `.drawio` esistente |
| `buildup.py` | animazione nodo-per-nodo (GIF/HTML) |
| `compress.py` | sintesi boardroom (cluster compressi + drill-down) |
| `runbook.py` | flowchart → runbook triage click-through HTML |
| `prdiff.py` | bot CI: render base/head/diff + report Markdown per ogni `.drawio` in una PR |
| `tubemap.py` | pipeline/journey come mappa metropolitana |

---

## Prerequisiti su Windows

Stato verificato in questo ambiente:

| Prerequisito | Stato | Note |
|---|:---:|---|
| draw.io desktop | ✅ | installato in `C:\Program Files\draw.io\draw.io.exe` |
| Node / npx | ✅ | via fnm |
| Python 3 | ✅ | `py` launcher (gli script usano `python3`/`py`) |
| Graphviz (`dot`) | ✅ | installato via winget (ultima versione, v15.1.0 build 20260618), in `C:\Program Files\Graphviz\bin`, aggiunto al PATH Utente — abilita `autolayout.py` per grafi >~15 nodi |

**PATH di draw.io**: **non serve configurarlo**. La skill nello Step 1 risolve il binario e su Windows usa il path completo `"C:\Program Files\draw.io\draw.io.exe"` verbatim in ogni comando di export. Comandi export esempio:

```powershell
# preview PNG (self-check, senza -e)
& "C:\Program Files\draw.io\draw.io.exe" -x -f png --width 2000 -o diagram.png input.drawio
# export finale PNG (con -e embed, doppia estensione)
& "C:\Program Files\draw.io\draw.io.exe" -x -f png -e -s 2 -o diagram.drawio.png input.drawio
```

Dopo ogni export PNG con `-e`, eseguire `python3 <skill>/scripts/repair_png.py diagram.drawio.png` (fix del chunk IEND troncato, issue #8 della CLI).

---

## Costi, API key, licenza

- **drawio-skill**: MIT, open source, **nessuna API key**, gira tutto in locale. Dipende solo dalla draw.io desktop CLI (gratis).
- **MCP tool server** (`@drawio/mcp`): npm package, gira locale via npx, **nessuna API key**. Apre diagrammi nel draw.io editor pubblico (`app.diagrams.net`) o in un'istanza self-host via `DRAWIO_BASE_URL`.
- **MCP app server** (endpoint hosted): pubblico come quello di Excalidraw, **nessuna auth** per l'uso base; self-host possibile.

---

## Riferimenti

- **drawio-skill (skill)**: [github.com/Agents365-ai/drawio-skill](https://github.com/Agents365-ai/drawio-skill) · [docs online](https://agents365-ai.github.io/drawio-skill/)
- **drawio-mcp (ufficiale)**: [github.com/jgraph/drawio-mcp](https://github.com/jgraph/drawio-mcp)
- **draw.io MCP docs**: [drawio.com/docs/manual/generate/drawio-mcp-server](https://www.drawio.com/docs/manual/generate/drawio-mcp-server/)
- **draw.io desktop**: [github.com/jgraph/drawio-desktop/releases](https://github.com/jgraph/drawio-desktop/releases)
- **draw.io (editor online)**: [app.diagrams.net](https://app.diagrams.net)

---

### Documenti correlati in `ai-diagrams/`

- [`confronto_excalidraw_vs_drawio.md`](../confronto_excalidraw_vs_drawio.md) — quando usare l'uno o l'altro
- [`excalidraw_mcp/README.md`](../excalidraw_mcp/README.md) — MCP server Excalidraw
- [`excalidraw_import_export.md`](../excalidraw_import_export.md) — export Excalidraw → PowerPoint/Office
- [`themed_excalidraw_diagram_skill/README.md`](../themed_excalidraw_diagram_skill/README.md) — skill Excalidraw con temi
