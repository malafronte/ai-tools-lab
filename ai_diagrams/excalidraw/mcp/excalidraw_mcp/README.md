# Excalidraw MCP — guida completa

Guida dettagliata a **excalidraw-mcp**, il server MCP ufficiale di Excalidraw che fa disegnare diagrammi all'AI **direttamente dentro la chat**, come applicazione interattiva.

> **TL;DR** — È un MCP server (non una skill) dell'**open-source Excalidraw** (5k★, team ufficiale). Endpoint remoto pubblico `https://mcp.excalidraw.com`, **gratis, nessuna API key**. Si basa su **MCP Apps** (un'estensione del Model Context Protocol) per streamare il diagramma nella chat con camera animata ed editing fullscreen. Funziona solo nei client che supportano MCP Apps: **Claude Desktop, ChatGPT, VS Code, Goose**. Non funziona in OpenCode (nemmeno desktop) né in Claude Code CLI.

---

## Indice

1. [Cos'è](#cosè)
2. [Come funziona](#come-funziona)
3. [Requisito chiave: MCP Apps](#requisito-chiave-mcp-apps)
4. [App supportate](#app-supportate)
5. [Costi, sottoscrizione, API key](#costi-sottoscrizione-api-key)
6. [Installazione](#installazione)
7. [Utilizzo](#utilizzo)
8. [Differenza con la skill excalidraw-diagram](#differenza-con-la-skill-excalidraw-diagram)
9. [Limiti e considerazioni](#limiti-e-considerazioni)
10. [Riferimenti](#riferimenti)

---

## Cos'è

**[excalidraw/excalidraw-mcp](https://github.com/excalidraw/excalidraw-mcp)** è un MCP server ufficiale (namespace `excalidraw/`, ~5k★, 76 commit, licenza MIT) descritto come:

> *MCP server that streams hand-drawn Excalidraw diagrams with smooth viewport camera control and interactive fullscreen editing.*

Endpoint pubblico: **`https://mcp.excalidraw.com`**

A differenza della [skill excalidraw-diagram](../themed_excalidraw_diagram_skill/) (che produce un **file** `.excalidraw` sul disco), questo MCP produce un'**applicazione interattiva embedded** nella conversazione: il diagramma si materializza live dentro la chat e l'utente può espanderlo e modificarlo a schermo intero.

---

## Come funziona

### Il cuore tecnico: MCP Apps

Non è un MCP server "classico" (quelli che espongono **tool** che restituiscono testo/JSON). Usa **MCP Apps** — un'estensione ufficiale del Model Context Protocol che permette a un server MCP di restituire vere **interfacce HTML interattive** (form, visualizzazioni, dashboard) che il client renderizza **direttamente nel flusso della chat**.

Per Excalidraw questo si traduce in un'esperienza live:

1. L'utente scrive un prompt ("*draw an architecture diagram...*")
2. Il modello genera gli elementi Excalidraw (forme, frecce, testo)
3. L'MCP server **streama** il diagramma dentro la chat
4. **Viewport camera control**: la "camera" si muove per seguire il disegno mentre si costruisce (effetto animato, il diagramma "cresce" sotto i tuoi occhi)
5. **Interactive fullscreen editing**: dall'app embedded si passa in fullscreen e si modifica con l'editor Excalidraw completo (mano, forme, frecce, testo, export)

L'output **non è un file** sul disco: è un componente UI vivo nella conversazione. Per conservarlo serve l'export manuale da fullscreen (PNG/SVG/`.excalidraw`).

### Flusso di dati

```
prompt → LLM genera elementi Excalidraw → MCP server (mcp.excalidraw.com)
      → restituisce MCP App (HTML/JS) → il client la renderizza nella chat
      → streaming + camera + editor fullscreen
```

---

## Requisito chiave: MCP Apps

Il punto decisivo non è "desktop vs CLI" ma **se il client implementa il renderer MCP Apps**. MCP Apps è un'estensione recente del protocollo (il [blog VS Code](https://code.visualstudio.com/blogs/2026/01/26/mcp-apps-support) è del 26/01/2026) che richiede un'implementazione specifica lato client: parsing del content-type speciale, iframe sandboxed con la UI HTML, gestione degli eventi.

Avere una GUI generica **non basta**. Un client che supporta solo MCP base (tool come funzioni) vedrebbe al massimo dati grezzi, non il diagramma.

---

## App supportate

Dal README ufficiale, funziona con i client che supportano MCP Apps:

| Client | MCP Apps | Note |
|---|:---:|---|
| **Claude Desktop** | ✅ | installazione via `.mcpb` o build da sorgente |
| **ChatGPT** | ✅ | web/desktop |
| **VS Code** | ✅ | tramite GitHub Copilot Chat (config `mcp.json`); [supporto MCP Apps dal 26/01/2026](https://code.visualstudio.com/blogs/2026/01/26/mcp-apps-support) |
| **Goose** | ✅ | |
| **OpenCode** (CLI e desktop) | ❌ | supporta solo MCP base come provider di tool — nessun renderer MCP Apps (verificato nei [docs ufficiali MCP](https://opencode.ai/docs/mcp-servers/)) |
| **Claude Code** (CLI) | ❌ | TUI senza superficie per app HTML |

> Se un client non è in questa lista, quasi certamente **non renderizzerà** il diagramma: il server si collegherebbe, ma non vedresti nulla di utile.

---

## Costi, sottoscrizione, API key

In base alla documentazione ufficiale del repo (README + sezione Install/Deploy):

- **Nessuna API key richiesta** per l'uso base dell'endpoint pubblico.
- **Nessuna sottoscrizione** menzionata. Il server è **gratuito** e gestito dal team Excalidraw.
- **Licenza MIT** (open source).
- **Self-host possibile**: puoi fare il fork del repo e deployare la tua istanza su Vercel in pochi click (`https://your-project.vercel.app/mcp`), senza variabili d'ambiente. Utile per controllo totale, privacy o bypass di eventuali limiti futuri.

Onestamente: il README non documenta esplicitamente policy di rate-limit o SLA sull'endpoint pubblico. Lo stato attuale è "endpoint pubblico gratuito, nessuna auth", ma per uso intensivo o production il self-host è l'opzione raccomandata dal progetto stesso.

---

## Installazione

### Opzione 1 — Remoto (consigliata)

Aggiungi l'endpoint `https://mcp.excalidraw.com` come connettore / custom MCP nel client.

**VS Code** — nel file `mcp.json` del profilo utente (`%APPDATA%\Code\User\mcp.json` su Windows) o workspace (`.vscode/mcp.json`):

```json
{
  "servers": {
    "excalidraw": {
      "type": "http",
      "url": "https://mcp.excalidraw.com"
    }
  }
}
```

Poi ricarica la finestra (`Ctrl+Shift+P` → **Developer: Reload Window**) e conferma il trust prompt al primo avvio. Richiede GitHub Copilot attivo in VS Code. Dettagli sul supporto MCP Apps in VS Code nel [blog ufficiale](https://code.visualstudio.com/blogs/2026/01/26/mcp-apps-support).

**Claude Desktop / altri** — aggiungi un custom MCP / connector con URL `https://mcp.excalidraw.com` (la voce di menu varia tra le app).

### Opzione 2 — Locale (build da sorgente)

```bash
git clone https://github.com/excalidraw/excalidraw-mcp.git
cd excalidraw-mcp
pnpm install && pnpm run build
```

Poi registra il server in `claude_desktop_config.json` (per Claude Desktop):

```json
{
  "mcpServers": {
    "excalidraw": {
      "command": "node",
      "args": ["/path/to/excalidraw-mcp/dist/index.js", "--stdio"]
    }
  }
}
```

### Opzione 3 — Pacchetto `.mcpb` (Claude Desktop)

Scarica `excalidraw-mcp-app.mcpb` dalla pagina [Releases](https://github.com/excalidraw/excalidraw-mcp/releases) e fai double-click per installarlo in Claude Desktop.

### Opzione 4 — Self-host su Vercel

1. Fork del repo
2. Importa il fork su [vercel.com/new](https://vercel.com/new)
3. Nessuna variabile d'ambiente — solo deploy
4. Il tuo server sarà su `https://<tuo-progetto>.vercel.app/mcp`

---

## Utilizzo

Una volta configurato, apri la chat del client e usa un prompt che chieda un disegno:

```
Draw a cute cat using excalidraw
```

```
Draw an architecture diagram showing a user connecting to an API server which talks to a database
```

Cosa aspettarti:
- Il diagramma si **materializza nella chat** (streaming con camera che segue il disegno)
- Espandi in **fullscreen** per modificarlo con l'editor Excalidraw completo
- Da fullscreen puoi **exportare** in PNG / SVG / `.excalidraw` se vuoi conservarlo

---

## Differenza con la skill excalidraw-diagram

I due approcci sono **complementari**, non alternativi:

| | **Skill excalidraw-diagram** | **excalidraw-mcp** |
|---|---|---|
| Output | File `.excalidraw` sul disco (JSON) | App interattiva embedded nella chat |
| Paradigma | File-first, permanente, portabile | Live, embedded, effimero |
| Dove si vede | Obsidian / VS Code / excalidraw.com | Dentro la chat del client (GUI) |
| Validazione | Loop Playwright → PNG (l'agente si auto-corregge) | Streaming live, l'utente vede in tempo reale |
| Funziona in OpenCode / Claude Code | ✅ Sì | ❌ No (serve client con MCP Apps) |
| Temi / accessibilità | 4 temi verificati WCAG | Non tematizzabile (Excalidraw default) |
| Caso d'uso ideale | Didattica, materiale persistente, vault Obsidian | Brainstorming visivo live, bozze veloci |

---

## Limiti e considerazioni

- **Output non è un file**: per conservare il diagramma serve export manuale da fullscreen. Per workflow didattici/riusabili, la skill è più adatta.
- **Supporto client limitato**: richiede esplicitamente MCP Apps. Non funziona nei CLI/TUI (OpenCode, Claude Code) anche se hanno una GUI — serve l'implementazione MCP Apps specifica.
- **Non tematizzabile**: usa i colori default di Excalidraw. Niente supporto per i temi light/dark/Catppuccin/Nord della skill.
- **Dipendenza dall'endpoint remoto** (o self-host): se `mcp.excalidraw.com` è down o cambia API, smette di funzionare finché non aggiorni o passi al self-host.
- **MCP Apps è recente** (2026): il supporto dei client è in espansione; verifica sempre la lista aggiornata sul [README del repo](https://github.com/excalidraw/excalidraw-mcp).

---

## Riferimenti

- **Repository ufficiale**: [github.com/excalidraw/excalidraw-mcp](https://github.com/excalidraw/excalidraw-mcp)
- **Endpoint pubblico**: [mcp.excalidraw.com](https://mcp.excalidraw.com)
- **MCP Apps (docs ufficiali)**: [modelcontextprotocol.io/docs/extensions/apps](https://modelcontextprotocol.io/docs/extensions/apps)
- **MCP Apps in VS Code (blog)**: [code.visualstudio.com/blogs/2026/01/26/mcp-apps-support](https://code.visualstudio.com/blogs/2026/01/26/mcp-apps-support)
- **Model Context Protocol**: [modelcontextprotocol.io](https://modelcontextprotocol.io/)
- **Excalidraw (l'editor sottostante)**: [github.com/excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)
- **Video demo (YouTube)**: [youtu.be/dbT5wN4XRGc](https://youtu.be/dbT5wN4XRGc) — *non analizzato in questa guida; il README e i docs ufficiali restano la fonte primaria*
