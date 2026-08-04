# yctimlin/mcp_excalidraw — guida completa

Guida dettagliata a **mcp-excalidraw-server**, il progetto **community** (non ufficiale) che dà agli agent AI una **tela Excalidraw locale e persistente**, manipolabile elemento per elemento via CLI, MCP stdio o REST.

> **TL;DR** — È la **terza via** Excalidraw, diversa sia dall'[MCP ufficiale](../excalidraw_mcp/) (`excalidraw/excalidraw-mcp`, che è una *MCP App* embedded nella chat e **non funziona in OpenCode**) sia dalla [skill file-first](../themed_excalidraw_diagram_skill/) già installata. Qui l'agente lavora su un **canvas server locale** (`http://127.0.0.1:3000`) con **26 tool**, CRUD per-elemento, snapshot e export `.excalidraw` / `.excalidraw.md` (Obsidian). **Funziona in OpenCode** perché è MCP stdio classico, non MCP Apps. Il rovescio della medaglia: è un processo in più da tenere acceso, lo state è **in-memory** (va esportato per persistere) e serve una **scheda browser** per rendering/screenshot. Per l'output Office/PowerPoint resta draw.io.

---

## Indice

- [yctimlin/mcp\_excalidraw — guida completa](#yctimlinmcp_excalidraw--guida-completa)
  - [Indice](#indice)
  - [Cos'è](#cosè)
  - [Architettura](#architettura)
    - [Variabili d'ambiente](#variabili-dambiente)
  - [Le tre interfacce (più la skill)](#le-tre-interfacce-più-la-skill)
  - [Differenza con l'MCP ufficiale](#differenza-con-lmcp-ufficiale)
  - [Differenza con la skill excalidraw-diagram](#differenza-con-la-skill-excalidraw-diagram)
  - [Il mito della "vista" — chiarimento onesto](#il-mito-della-vista--chiarimento-onesto)
  - [I 26 tool MCP](#i-26-tool-mcp)
    - [CLI equivalenti (estratto)](#cli-equivalenti-estratto)
  - [Installazione](#installazione)
    - [Opzione 1 — MCP server in OpenCode (consigliata per noi)](#opzione-1--mcp-server-in-opencode-consigliata-per-noi)
    - [Opzione 2 — skill inclusa (CLI-first)](#opzione-2--skill-inclusa-cli-first)
    - [Opzione 3 — solo CLI (zero config)](#opzione-3--solo-cli-zero-config)
    - [Opzione 4 — Docker](#opzione-4--docker)
  - [Integrazione Obsidian](#integrazione-obsidian)
  - [Limiti e considerazioni](#limiti-e-considerazioni)
  - [Verdetto: quando conviene davvero](#verdetto-quando-conviene-davvero)
  - [Riferimenti](#riferimenti)
    - [Documenti correlati](#documenti-correlati)

---

## Cos'è

**[yctimlin/mcp_excalidraw](https://github.com/yctimlin/mcp_excalidraw)** (pacchetto npm: `mcp-excalidraw-server`, **2.2k★**, 84 commit, **v1.1.0**, licenza **MIT**) è un progetto **community** di Tim Lin — **non affiliato** al team Excalidraw. Si descrive come:

> *MCP server and Claude Code skill for Excalidraw — programmatic canvas toolkit to create, edit, and export diagrams via AI agents with real-time canvas sync.*

La differenza fondamentale rispetto alle altre due opzioni Excalidraw: non produce un **file** (come la skill) né un'**app embedded** nella chat (come l'MCP ufficiale), ma una **tela viva e persistente** su cui l'agente opera con controllo elemento-per-elemento, può ispezionare il proprio lavoro (`describe` + `screenshot`), iterare, e infine esportare un file `.excalidraw` da committare nel repo.

- **Prerequisito**: Node.js ≥ 18
- **Nessuna API key**, tutto locale (l'unica chiamata in uscita è `share`, opzionale e cifrata)
- **Licenza MIT**

---

## Architettura

Due processi, un prodotto:

- **Canvas server** — Excalidraw web UI + REST API + **WebSocket real-time sync** (default `http://127.0.0.1:3000`). È la tela su cui si disegna.
- **Front-end di guida** (a scelta) — CLI, MCP stdio server, o raw HTTP. Tutti pilotano la stessa tela.

Da **v1.1** il canvas server si **auto-avvia**: i comandi CLI che disegnano (e l'MCP server al lancio) fanno spawn del server se non c'è nulla in ascolto. `status` ispeziona solo lo stato corrente. Opt-out con `EXCALIDRAW_NO_AUTOSTART=1`.

> ⚠️ Lo **state è in-memory**: riavviare il server cancella tutto. La persistenza si ottiene esportando (`.excalidraw`) o con snapshot nominati.

### Variabili d'ambiente

| Variabile | Descrizione | Default |
|---|---|---|
| `EXPRESS_SERVER_URL` | URL del canvas server | `http://127.0.0.1:3000` |
| `ENABLE_CANVAS_SYNC` | real-time sync su WebSocket | `true` |
| `EXCALIDRAW_NO_AUTOSTART` | `1` per disabilitare l'auto-start | (unset) |
| `EXCALIDRAW_EXPORT_DIR` | directory base per gli export MCP | working dir |
| `PORT` / `HOST` | bind del canvas server | `3000` / `127.0.0.1` |

---

## Le tre interfacce (più la skill)

| Interfaccia | Comando/uso | Per chi |
|---|---|---|
| **CLI** | `npx -y mcp-excalidraw-server <command>` (alias `excalidraw-canvas`) | coding agent, scripting, CI — zero config |
| **MCP stdio** | 26 tool via stdio | qualsiasi client MCP (Claude Desktop, Cursor, **OpenCode**, Codex CLI, Antigravity) |
| **REST API** | HTTP su `127.0.0.1:3000` | LangChain, app custom |
| **Skill** | `install-skill --dir <root>` installa `excalidraw-skill/` | agent che preferiscono il workflow da skill (CLI-first) |

La skill inclusa (`skills/excalidraw-skill/`) insegna all'agente il workflow completo: planning del layout, loop qualità *screenshot-verifica-fix*, routing delle frecce, anti-pattern, snapshot e file I/O. Funziona via CLI (preferita), via tool MCP (se configurati) o via REST, in quest'ordine di fallback.

---

## Differenza con l'MCP ufficiale

Confronto con [`excalidraw/excalidraw-mcp`](https://github.com/excalidraw/excalidraw-mcp) (documentato in [`../excalidraw_mcp/`](../excalidraw_mcp/)).

| | **excalidraw-mcp (ufficiale)** | **yctimlin/mcp_excalidraw** |
|---|---|---|
| Autore | team Excalidraw (~5k★, ufficiale) | community — Tim Lin (2.2k★, non affiliato) |
| Tipo | MCP **App** (UI HTML embedded nella chat) | MCP **stdio** classico + CLI + REST |
| Modello | prompt → diagramma **streamato** nella chat | canvas locale persistente, **CRUD elemento** |
| State | effimero (checkpoint lato widget) | live in-memory + export |
| Tool esposti al modello | **2** (format reference + `create_view`) | **26** |
| AI "vede" la tela | no | `describe` + `screenshot` *(se modello multimodale — vedi chiarimento sotto)* |
| Editing | dichiarativo, re-send con delete marker | create / read / update / delete **per elemento** |
| Layout tools | no | align, distribute, group, lock, duplicate |
| File I/O | nessun export model-facing | `.excalidraw` export / import |
| Mermaid | no | `mermaid` / `create_from_mermaid` |
| Snapshot | checkpoint widget-side | nominati lato server |
| Multi-agent | chat singola | più agent sulla stessa tela concorrentemente |
| **Funziona in OpenCode** | **❌** (serve renderer MCP Apps) | **✅** (stdio classico) |
| Dipendenza esterna | endpoint remoto `mcp.excalidraw.com` (o self-host) | server locale porta 3000 + browser per il rendering |

**Il punto decisivo per noi**: questo **funziona in OpenCode**, l'ufficiale no. L'MCP ufficiale è un *widget chat* ("disegnami un gatto"); questo è un *workbench* per agent che programmano ("disegna l'architettura di questo servizio, correggi le etichette troncate, esporta il file").

---

## Differenza con la skill excalidraw-diagram

Confronto con la [skill temata già installata](../themed_excalidraw_diagram_skill/) (4 temi WCAG, file-first).

| | **skill excalidraw-diagram** | **yctimlin/mcp_excalidraw** |
|---|---|---|
| Paradigma | **file-first** (JSON su disco) | **canvas workbench** (live, in-memory) |
| Output primario | file `.excalidraw` permanente | tela live → export su richiesta |
| CRUD | rigenera il file intero | update **per-elemento** |
| State | sempre persistente (file) | in-memory, va esportato |
| Temi | **4 temi WCAG verificati** (light/dark/catppuccin/nord) | colori per-elemento (nessun preset WCAG) |
| Self-check visivo | loop Playwright → PNG | `screenshot` → PNG |
| Visione dell'agente | PNG letta **se modello multimodale** | PNG letta **se modello multimodale** (stessa condizione) |
| Mermaid → Excalidraw | no | sì (richiede browser) |
| Multi-agent | no | sì (canvas condiviso) |
| Moving parts | solo Node | server locale (porta 3000) + browser per il render |
| Complessità setup | **minima** | media |

**In sintesi**: la skill è più semplice e persistente per natura; questo MCP è più potente come *tela iterativa* ma aggiunge parti in movimento. La "vista" dell'agente **non** è un differenziale (vedi sotto).

---

## Il mito della "vista" — chiarimento onesto

Entrambi gli approcci **producono un'immagine**:

- la **skill**: renderizza il `.excalidraw` via Playwright → **PNG**
- questo **MCP**: `screenshot` → **PNG**

Che l'agente "veda" o meno quell'immagine dipende **solo** da due fattori, **identici in entrambi i casi**:

1. il **modello è multimodale**
2. l'**host** passa l'immagine nel contesto del modello

La differenza tra i due è solo il **meccanismo di consegna** (file su disco che l'agente legge, vs content-block immagine via MCP), **non** una capacità visiva. Nessuno dei due "dà la vista" a un modello non multimodale: **la vista sta nel modello, non nel tool**.

**Conseguenza pratica**:

- con un modello **non multimodale** (come glm-5.2 in questa sessione), né la skill né questo MCP producono auto-validazione visiva utile — l'agente genera "alla cieca" in entrambi i casi;
- con un modello **multimodale**, **entrambi** funzionano: l'agente legge il PNG e si corregge.

Quindi la "vista" **non è un argomento** a favore di questo MCP rispetto alla skill.

---

## I 26 tool MCP

| Categoria | Tool |
|---|---|
| **Element CRUD** | `create_element`, `get_element`, `update_element`, `delete_element`, `query_elements`, `batch_create_elements`, `duplicate_elements` |
| **Layout** | `align_elements`, `distribute_elements`, `group_elements`, `ungroup_elements`, `lock_elements`, `unlock_elements` |
| **Consapevolezza scena** | `describe_scene`, `get_canvas_screenshot` |
| **File I/O** | `export_scene`, `import_scene`, `export_to_image`, `export_to_excalidraw_url`, `create_from_mermaid` |
| **State management** | `clear_canvas`, `snapshot_scene`, `restore_snapshot` |
| **Viewport** | `set_viewport` (zoom-to-fit tutti/gli selezionati, centra su un elemento, zoom manuale) |
| **Design guide** | `read_diagram_guide` |
| **Resources** | `get_resource` |

Schemi completi via `tools/list` o in `skills/excalidraw-skill/references/cheatsheet.md`.

### CLI equivalenti (estratto)

| Comando | Descrizione |
|---|---|
| `start` / `stop` / `status` | gestisce il canvas server (detachato) |
| `add [file\|-]` | crea elementi in batch (JSON array); `--one '{...}'` per uno singolo |
| `apply [file\|-]` | patch multi-op: `{"create":[...],"update":[...],"delete":[...]}` |
| `get <id>` / `delete <id...>` | legge / rimuove elementi |
| `update <id> --set '{...}'` | aggiorna un elemento |
| `query` | `--type`, `--bbox`, `--filter k=v` (tipizzato, chiavi annidate) |
| `describe` | riassunto scena leggibile dall'AI (testo plain) |
| `screenshot` | `--out f.png`, `--format png\|svg`, `--no-background` (richiede browser) |
| `export` / `import` | I/O file scena; `.md` → formato Obsidian |
| `mermaid [file\|-]` | Mermaid → canvas (richiede browser) |
| `snapshot save\|list\|restore <name>` | snapshot nominati |
| `arrange align\|distribute\|group\|...` | operazioni di layout |
| `share` | upload cifrato → URL excalidraw.com |
| `clear --yes` | svuota la tela |
| `install-skill [--dir <root>]` | installa la skill portabile |

Codici di uscita CLI: `0` ok, `1` errore, `2` usage, `3` canvas irraggiungibile, `4` serve scheda browser.

---

## Installazione

Prerequisito: **Node.js ≥ 18**. Nessuna API key, tutto locale.

### Metodo più semplice — lascia che l'agente lo installi

Incolla questo prompt nel tuo coding agent (Claude Code, Codex CLI, Cursor, OpenCode): sceglie la directory skill giusta per lo scope (project o global), installa la skill portatile, avvia il canvas e verifica il tutto con un diagramma di test.

```text
Install the Excalidraw canvas toolkit so you can draw diagrams for me:

1. Choose the right skill directory for this agent and scope (project or global).
2. Run: npx -y mcp-excalidraw-server install-skill --dir <that-skills-directory>
3. Read the installed excalidraw-skill/SKILL.md so you know the drawing workflow.
4. Start the canvas with: npx -y mcp-excalidraw-server start
   then tell me to open http://127.0.0.1:3000 in my browser (screenshots need an open tab).
5. Draw a small test diagram — two labeled boxes connected by an arrow — take a
   screenshot, and show me the result to confirm everything works.
```

### Opzione 1 — MCP server in OpenCode (consigliata per noi)

In `~/.config/opencode/opencode.json`:

```json
{
  "mcp": {
    "excalidraw-yctimlin": {
      "type": "local",
      "command": ["npx", "-y", "mcp-excalidraw-server"],
      "enabled": true
    }
  }
}
```

> Usa una chiave distinta (`excalidraw-yctimlin`) per non collidere con altri server. Il canvas si auto-avvia al primo comando di disegno.

### Opzione 2 — skill inclusa (CLI-first)

```bash
npx -y mcp-excalidraw-server install-skill --dir <skills-root>
# es. ~/.claude/skills  o  ~/.config/opencode/skills
```

Copia `excalidraw-skill/` nella root scelta. Rieseguire `install-skill` **upgrade in place** (sostituisce la directory, i file rimossi upstream non restano).

### Opzione 3 — solo CLI (zero config)

```bash
npx -y mcp-excalidraw-server start
npx -y mcp-excalidraw-server add --one '{"type":"rectangle","x":100,"y":100,"width":300,"height":200}'
npx -y mcp-excalidraw-server describe
npx -y mcp-excalidraw-server screenshot --out test.png
```

### Opzione 4 — Docker

Canvas server: `docker run -d -p 3000:3000 ghcr.io/yctimlin/mcp_excalidraw-canvas:latest`
MCP server (stdio): `ghcr.io/yctimlin/mcp_excalidraw:latest` (punta `EXPRESS_SERVER_URL` al container canvas).

---

## Integrazione Obsidian

```bash
npx -y mcp-excalidraw-server export --out ~/vault/diagrams/architecture.excalidraw.md
```

Il percorso con estensione `.excalidraw.md` produce il **formato nativo** del [plugin Obsidian Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) (zsviczian): niente warning *compatibility-mode*, block reference e sync funzionano. `import` rilegge sia il formato plain sia quello lz-string-compressed del vault.

---

## Limiti e considerazioni

- **In-memory**: restart = tela vuota. Usa `export` / `snapshot` per persistere.
- **Browser tab richiesto** per screenshot, image export, viewport e mermaid (il rendering avviene nel frontend). La CLI esce con **code 4** e lo segnala quando serve il browser.
- **Bind `127.0.0.1` di default**, nessuna auth. Se esposto su rete (`HOST=0.0.0.0`) mettere controlli di rete davanti.
- **`share`** cifra la scena localmente (AES-GCM) prima dell'upload; la chiave di decifratura sta solo nel fragment URL, che il server di excalidraw.com non vede.
- **Community, non ufficiale**: supporto e longevità dipendono dall'autore (84 commit, attivo, v1.1 —CLI-first— del 2026).
- **Estetica hand-drawn** di Excalidraw: **non adatto a diagrammi tecnici/Office**. Per PowerPoint/architettura/UML resta draw.io (vedi [`../confronto_excalidraw_vs_drawio.md`](../confronto_excalidraw_vs_drawio.md)).

---

## Verdetto: quando conviene davvero

- ❌ **Non cambia il caso Office/PowerPoint** — draw.io + `drawio2pptx.py` resta imbattuto.
- ❌ **Non ha vantaggio di "vista" sulla skill** — stessa dipendenza dalla multimodalità del modello (vedi chiarimento sopra).
- ✅ **È l'opzione Excalidraw più capace** *se* vuoi: canvas live iterativo, CRUD per-elemento, multi-agent su tela condivisa, export Obsidian nativo, Mermaid → Excalidraw — e vuoi che funzioni in OpenCode.
- ✅ **Funziona in OpenCode** dove l'MCP ufficiale no.

**Per il tuo contesto** (didattica, Obsidian, materiali persistenti, file-first): la [skill temata](../themed_excalidraw_diagram_skill/) resta **più semplice e adeguata nella maggior parte dei casi**. Prova questo MCP quando un diagramma Excalidraw è abbastanza complesso che la rigenerazione file-intera della skill diventa laboriosa e preferisci iterare **elemento-per-elemento su una tela viva**.

---

## Riferimenti

- **Repository**: [github.com/yctimlin/mcp_excalidraw](https://github.com/yctimlin/mcp_excalidraw)
- **npm**: [mcp-excalidraw-server](https://www.npmjs.com/package/mcp-excalidraw-server)
- **Demo video**: [youtu.be/ufW78Amq5qA](https://youtu.be/ufW78Amq5qA)
- **Landing**: [mcp-excalidraw-landing.vercel.app](https://mcp-excalidraw-landing.vercel.app/)
- **Docker**: `ghcr.io/yctimlin/mcp_excalidraw` (MCP stdio) · `ghcr.io/yctimlin/mcp_excalidraw-canvas` (canvas)
- **Plugin Obsidian Excalidraw** (per il formato `.excalidraw.md`): [github.com/zsviczian/obsidian-excalidraw-plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin)

### Documenti correlati

- [`../excalidraw_mcp/README.md`](../excalidraw_mcp/) — MCP ufficiale (MCP Apps, non funziona in OpenCode)
- [`../themed_excalidraw_diagram_skill/`](../themed_excalidraw_diagram_skill/) — skill file-first con 4 temi WCAG
- [`../confronto_excalidraw_vs_drawio.md`](../confronto_excalidraw_vs_drawio.md) — confronto Excalidraw vs draw.io
- [`../drawio/README.md`](../drawio/README.md) — stack draw.io (skill + MCP tool server)
