# Google Colab e agenti AI — findings, strumenti, limiti e workaround Windows

Come può un **agente AI** (Claude Code, OpenCode, Codex…) operare su **Google
Colab per conto dell'utente**: CLI, skill e server MCP trovati su GitHub,
i vincoli di autenticazione, le limitazioni su **Windows** e i workaround
(incluso **WSL**). Documento in stile "findings": fonti verificate, verdetti
onesti, e la raccomandazione finale per il caso del corso.

> **Premessa sui due scopi**: per i **corsisti** la strada a minor frizione è il
> notebook self-contained aperto da GitHub (un click, nessun tool per agenti —
> vedi [`guida-colab.md`](guida-colab.md)). Un agente serve al **docente** per
> automatizzare/validare su Colab. Le due esigenze portano a scelte diverse.

---

## 1. Il problema

Un agente AI vuole "fare tutto su Colab": allocare un runtime, eseguire il
notebook (o script), leggere output/errori, correggere, scaricare i risultati.
Colab di per sé è un servizio **browser-centric**: senza un ponte, l'agente non
può pilotare la VM. I ponti esistenti si dividono in due famiglie:

| Famiglia | Approccio | Esempi |
| --- | --- | --- |
| **CLI headless** | l'agente invoca un comando locale che parla con le API di Colab | `google-colab-cli` (ufficiale), `colabctl` |
| **MCP server** | l'agente espone i tool di Colab come server MCP | `googlecolab/colab-mcp` (ufficiale) |
| **Zero-tool** | nessun ponte: notebook aperto da GitHub ed eseguito a mano |  |

---

## 2. Findings: i progetti

### 2.1 `googlecolab/google-colab-cli` — CLI ufficiale (+ skill inclusa)

- Repo: <https://github.com/googlecolab/google-colab-cli>
- Descrizione: "command-line interface for Google Colab… designed for AI agent
  integrations". Provisioning CPU/GPU/TPU, esecuzione di script/notebook/codice
  da stdin, gestione file (`upload`/`download`/`ls`/`rm`/`edit`), job effimeri
  (`colab run`), keep-alive automatico, mount Drive, install pacchetti via `uv`,
  export log (`.ipynb`/`.md`/`.jsonl`), console TTY/SSH.
- **Include una skill per agenti**: il pacchetto distribuisce
  `skills/colab-operator/SKILL.md` (frontmatter `name: colab-operator`), cioè la
  "skill" ufficiale per operare Colab via CLI.
- **Limitazioni rilevanti**:
  - supporto **solo Linux e macOS** — **Windows non supportato** (nessun
    workaround lato puro Windows, vedi §4);
  - l'autenticazione è il punto critico per gli agenti (vedi §3);
  - comandi interattivi (`repl`, `console`, `auth`, `drivemount`) **non sono
    eseguibili da un agente** senza TTY — vanno pilotati con stdin o da umano.

### 2.2 `googlecolab/colab-mcp` — server MCP ufficiale

- Repo: <https://github.com/googlecolab/colab-mcp>
- Descrizione: "An MCP server for bridging your local agent to a Colab session
  in the browser". È il ponte consigliato da Google per il lavoro
  "in-notebook, interactive agent-assisted coding".
- **Client dichiarati**: Gemini CLI, Claude Code, Windsurf. Requisito: supporto
  di `notifications/tools/list_changed` e client eseguito **in locale**.
- **Vantaggi**: riusa la sessione Colab già autenticata nel browser → **niente
  progetto OAuth**, niente gcloud → la via a minor frizione per un agente
  locale su Windows (è solo un processo Python locale, OS-agnostico).
- Setup tipico (`mcpServers`):

  ```json
  "colab-mcp": {
    "command": "uvx",
    "args": ["git+https://github.com/googlecolab/colab-mcp"],
    "timeout": 30000
  }
  ```

### 2.3 `ogamircs/google-colab-cli` — CLI community pensata per agenti

- Repo: <https://github.com/ogamircs/google-colab-cli>
- CLI per eseguire script/notebook su runtime Colab dal terminale, dichiarata
  "for both human use and AI agent consumption (Claude Code, Codex)".
- Autenticazione: **OAuth client** su Google Cloud (progetto + consenso,
  scope `colaboratory`, "test users") → frizione alta per i corsisti; fattibile
  per un singolo utente.

### 2.4 `mandipadk/colabctl` — controllo da Python/terminale/agente

- Repo: <https://github.com/mandipadk/colabctl>
- Libreria/CLI Python per allocare runtime, eseguire script/notebook, streamare
  output e sincronizzare file; usa `google-colab-cli` come trasporto Colab
  predefinito; copre anche altri provider GPU (Kaggle, RunPod, Vast.ai, Modal).

### 2.5 Zero-tool (per i corsisti)

Aprire il notebook da GitHub e premere esegui: nessun pacchetto, nessun OAuth,
nessun agente. È la strada **più sicura e a minor frizione** per chi fruisce il
materiale (dettagli in [`guida-colab.md`](guida-colab.md) §3.2).

---

## 3. Autenticazione (il punto che blocca gli agenti)

La CLI ufficiale supporta due strategie (flag globale `--auth`, **prima** del
sottocomando):

| Strategia | Prerequisiti | Note |
| --- | --- | --- |
| `adc` (default) | **gcloud SDK** installato | `gcloud auth application-default login` con i 4 scope (`openid`, `cloud-platform`, `userinfo.email`, `colaboratory`). Login web col proprio account, **nessun progetto OAuth**. È la via consigliata per gli agenti. |
| `oauth2` | **OAuth client** in Google Cloud Console | file config in `~/.colab-cli-oauth-config.json`; primo uso con consenso nel browser → serve un umano. |

Dettagli importanti (dalla skill ufficiale `colab-operator`):

- **scope non negoziabili**: senza `colaboratory` il keep-alive dà 403; senza
  `userinfo.email` il backend sessione dà 401. Verifica rapida: `colab sessions`
  o `colab whoami`.
- `colab auth` **non** è l'autenticazione della CLI: inietta credenziali GCP
  nella VM (per BigQuery/GCS) ed è interattivo (non eseguibile da agente).
- Con `oauth2` il token viene salvato in `~/.config/colab-cli/token.json`.

`colab-mcp` **non** richiede nessuna delle due: l'autenticazione è quella della
sessione Colab nel browser.

---

## 4. Limitazioni su Windows e workaround

### 4.1 La CLI ufficiale è Linux/macOS

`googlecolab/google-colab-cli` dichiara esplicitamente: "currently supports
**Linux and macOS** only. Windows is not supported at this time". Il motivo
non è la shell ma il **runtime**: daemon di keep-alive, console basata su
`tmux`, SSH-over-WebSocket, gestione del kernel Jupyter.

**Git Bash NON risolve il problema**: Git Bash è un emulatore di shell Bash
(MSYS2) che esegue binari Windows — non fornisce un kernel Linux né le API
POSIX che il tool richiede. Serve solo la sintassi della shell, non le
funzionalità di sistema.

### 4.2 WSL sì (ma con un livello di indirezione)

**WSL** (Windows Subsystem for Linux) è un **vero ambiente Linux** dentro
Windows, quindi la CLI ufficiale (e gcloud) ci girano:

1. `wsl --install` (una volta, riavvio);
2. dentro la distro: `uv tool install google-colab-cli` e installazione del
   **gcloud SDK**;
3. `gcloud auth application-default login --scopes=openid,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/colaboratory`;
4. `colab new / exec / run ...`.

Note:
- CLI + gcloud + token vivono **dentro WSL**; da PowerShell si invoca con
  `wsl colab ...` (oppure si lavora nel terminale WSL);
- un agente su Windows deve chiamare i comandi tramite `wsl ...` (indirezione);
- la sessione e il keep-alive dipendono da WSL attivo.

### 4.3 colab-mcp: nativo, nessun progetto OAuth

`colab-mcp` è un semplice processo Python locale (MCP server): funziona su
**Windows** senza gcloud né OAuth client, perché si aggancia alla sessione Colab
già aperta nel browser. È la raccomandazione per l'agente su Windows (vedi §5).

---

## 5. Raccomandazione (verdetto onesto)

| Scenario | Scelta |
| --- | --- |
| **Utenti senza skill informatiche** (fruizione) | notebook self-contained aperto da GitHub in Colab — zero tool, zero OAuth, massima sicurezza |
| **Docente, agente su Windows** | **`colab-mcp`** — ufficiale, riusa la sessione browser, nessun progetto OAuth, funziona su Windows. Da verificare il supporto `notifications/tools/list_changed` nel client (es. opencode) |
| **Docente, automazione headless (Linux/macOS o WSL)** | **`google-colab-cli`** (ufficiale) + skill `colab-operator` inclusa, autenticazione **ADC** via gcloud |
| **Sperimentazione CLI community** | `ogamircs/google-colab-cli` (OAuth) o `colabctl` |

> Il criterio guida: **minor frizione e sicurezza prima di tutto**. La CLI
> ufficiale è potente ma richiede gcloud (o OAuth) ed è Linux/macOS-only;
> `colab-mcp` è il compromesso migliore su Windows. Nessuna delle due va
> proposta ai corsisti.

---

## 6. Riferimenti

- `googlecolab/google-colab-cli` (CLI ufficiale + skill `colab-operator`):
  <https://github.com/googlecolab/google-colab-cli>
- `googlecolab/colab-mcp` (server MCP ufficiale): <https://github.com/googlecolab/colab-mcp>
- `ogamircs/google-colab-cli` (CLI community per agenti): <https://github.com/ogamircs/google-colab-cli>
- `mandipadk/colabctl` (controllo da Python/terminale/agente): <https://github.com/mandipadk/colabctl>
- FAQ Colab (risorse e limiti): <https://research.google.com/colaboratory/faq.html>
- Nota sul modello a compute units e sul tier gratuito: [`README.md`](README.md) di questa cartella