# agy — plugin orchestratori per Antigravity (Codex CLI e OpenCode CLI)

## Introduzione: cos'è questo pacchetto e perché nasce ora

Questa cartella raccoglie due plugin portatili e pubblicabili per **Google Antigravity** (`codex-orchestrator` e `opencode-orchestrator`), un catalogo [`marketplace.json`](marketplace.json), un installer cross-platform (`install.py`) e la guida `INSTALL.md` pensata per l'installazione assistita direttamente da Gemini dentro Antigravity.

Il progetto nasce anche alla luce dei recenti chiarimenti nei [Termini di servizio aggiuntivi di Google Antigravity](https://antigravity.google/terms/) (**Sezione 6**): purché si utilizzi il runtime ufficiale di Antigravity senza modificarlo né estrarre credenziali o token per usi esterni, **l'interoperabilità bidirezionale è esplicitamente consentita** attraverso le interfacce supportate:

- **Antigravity → harness di terze parti**: configurando `agy` tramite i meccanismi ufficiali di personalizzazione ed estensione (plugin, server MCP, subagent custom, skill, rule e hook), Antigravity può agire da **orchestratore** e richiamare automaticamente harness esterni come **OpenAI Codex CLI** e **OpenCode CLI**.
- **Harness di terze parti → Antigravity**: altri agenti o interfacce possono richiamare il runtime non modificato di Antigravity come tool o subagente, utilizzarne la CLI in modalità headless oppure integrarlo tramite *Agent Client Protocol*.

Entrambi i plugin rispettano integralmente queste condizioni: non modificano il runtime di Antigravity, non accedono né espongono credenziali di Antigravity e si appoggiano esclusivamente alle interfacce ufficiali (`plugin.json` + server MCP locali `stdio` + Skill + Subagent + Rule).

- **Autore**: Gennaro Malafronte ([@malafronte](https://github.com/malafronte))
- **Licenza**: [MIT](LICENSE)

---

## Perché interessa questo setup

| Esigenza | Cosa offrono i due plugin |
| --- | --- |
| Delegare senza uscire da Antigravity | Gemini resta l'orchestratore (pianifica, verifica diff e test) e delega implementazione, analisi o review a Codex CLI / OpenCode CLI |
| Controllo su modello, provider e reasoning | Selezione per singola chiamata di `model`, `reasoning_effort`/`variant` (es. `#xhigh`), `provider` (es. `openai` vs `github-copilot` in OpenCode), profili e modelli locali (`ollama` / `lmstudio`) |
| Contenere i costi con modelli gratuiti | `opencode-orchestrator` supporta `free=true` e `preset="free"` con discovery live su `opencode models` e fallback su `free_models` in `config.json` |
| Parallelismo sicuro su repository Git | `codex_start` e `opencode_start` isolano i worker concorrenti su Git worktree separati (`worktree=true`) |
| Portabilità Windows / macOS / Linux | `mcp_config.json` usa `${PLUGIN_ROOT}` e `uv run --quiet` senza shim o percorsi locali hardcoded |
| Installazione assistita da agente | Un utente che scarica il pacchetto può aprire la cartella in Antigravity e chiedere a Gemini di eseguire `INSTALL.md` |

---

## Confronto rapido tra i due plugin

| Caratteristica | `codex-orchestrator` | `opencode-orchestrator` |
| --- | --- | --- |
| **CLI orchestrata** | OpenAI Codex CLI (`codex exec`) | OpenCode CLI (`opencode run`) |
| **Selezione modello** | `model`, `reasoning_effort`, `profile`, `--oss` (`ollama` / `lmstudio`) | `provider`, `model`, `reasoning_effort` / `variant` (`provider/model#variant`) |
| **Modelli gratuiti** | — | `free=true` / `preset="free"` + discovery live (`opencode_models`) |
| **Default configurabili** | `default_sandbox`, `default_model`, `default_reasoning_effort`, `presets` | `default_provider`, `default_model`, `default_reasoning_effort`, `provider_aliases`, `provider_defaults`, `free_models`, `presets` |
| **Tool MCP esposti** | **9** (`health`, `run`, `resume`, `review`, `start`, `status`, `result`, `cancel`, `list_jobs`) | **17** (`health`, `models`, `agents`, `sessions`, `commands`, `skills`, `plugins`, `plugin_rpc`, `command`, `run`, `resume`, `review`, `start`, `status`, `result`, `cancel`, `list_jobs`) |
| **Subagente proxy** | `codex-worker` | `opencode-worker` |
| **Parallelismo Git** | `worktree=true` | `worktree=true` o `worktree="<nome>"` |

---

## Architettura

```mermaid
flowchart TD
    U["Utente"] -->|"Prompt, modello, provider, effort o free"| AGY["Antigravity (Orchestratore)"]
    AGY -->|"Skill / Rule / Worker proxy"| MCP["Client MCP Antigravity"]
    MCP -->|"uv run --quiet (stdio)"| SRV["Server MCP locale (Python + mcp SDK)"]

    subgraph PLUGIN["Plugin portatile (${PLUGIN_ROOT})"]
        direction TD
        CFG["config.json (default, preset, alias, free)"] --> SRV
    end

    SRV -->|"codex exec --json"| CODEX["Codex CLI"]
    SRV -->|"opencode run --format json"| OC["OpenCode CLI"]
    CODEX --> OUT["thread_id / session_id + diff + verifiche"]
    OC --> OUT
```

---

## Documentazione e file in questa cartella

| Percorso | Contenuto |
| --- | --- |
| [`INSTALL.md`](INSTALL.md) | Runbook deterministico per l'installazione assistita da Gemini in Antigravity + procedura manuale |
| [`install.py`](install.py) | Installer cross-platform (`--plugin all\|codex-orchestrator\|opencode-orchestrator`, `--dry-run`, `--overwrite-config`) |
| [`marketplace.json`](marketplace.json) | Catalogo dei due plugin (`codex-orchestrator`, `opencode-orchestrator`) |
| [`docs/codex-orchestrator.md`](docs/codex-orchestrator.md) | Guida completa a `codex-orchestrator`: `config.json`, precedenza opzioni, 9 tool MCP e workflow |
| [`docs/codex-casi-d-uso.md`](docs/codex-casi-d-uso.md) | 10 casi d'uso pratici, diagrammi e anti-pattern per `codex-orchestrator` |
| [`docs/opencode-orchestrator.md`](docs/opencode-orchestrator.md) | Guida completa a `opencode-orchestrator`: `provider/model#variant`, default, modelli `free`, 17 tool MCP (inclusi comandi/skill/plugin headless) |
| [`docs/opencode-casi-d-uso.md`](docs/opencode-casi-d-uso.md) | 10 casi d'uso pratici, diagrammi e anti-pattern per `opencode-orchestrator` |
| [`docs/review-skill.md`](docs/review-skill.md) | Guida ed esempi d'uso della skill `/review` con Antigravity nativo, `codex-orchestrator` e `opencode-orchestrator` |
| [`plugins/codex-orchestrator/`](plugins/codex-orchestrator/) | Sorgenti completi del plugin `codex-orchestrator` (`plugin.json`, `mcp_config.json`, server Python, test, skill, subagent, rule) |
| [`plugins/opencode-orchestrator/`](plugins/opencode-orchestrator/) | Sorgenti completi del plugin `opencode-orchestrator` (`plugin.json`, `mcp_config.json`, server Python, test, skill, subagent, rule) |
| [`skills/review/SKILL.md`](skills/review/SKILL.md) | Skill `/review` standalone per Antigravity: code review actionable in stile Codex/OpenCode con delega opzionale a OpenCode o Codex |
| [`LICENSE`](LICENSE) | Licenza MIT (`Copyright (c) 2026 Gennaro Malafronte`) |

---

## Quick start

### Con Antigravity (1 prompt)
Clona o scarica la cartella, aprila in **Antigravity** e chiedi a Gemini:

> **«Leggi `INSTALL.md` in questo repository e installa `codex-orchestrator` e `opencode-orchestrator` nel mio Antigravity, poi verifica che tutto funzioni.»**

### Da terminale (`uv`)

Prerequisiti: [`uv`](https://docs.astral.sh/uv/) e almeno una tra `codex` CLI (`@openai/codex`) o `opencode` CLI (`@opencode/cli`).

```powershell
# Installa plugin e skill /review in ~/.gemini/config/ + venv uv + pytest + agy validate
uv run install.py --plugin all --skill all

# Oppure installane uno solo (o solo la skill /review)
uv run install.py --plugin codex-orchestrator --skill none
uv run install.py --plugin opencode-orchestrator --skill review
uv run install.py --plugin none --skill review
```

### Permessi consigliati in Antigravity UI

In **Settings > General > Global Permissions > MCP Tools** puoi aggiungere i server installati (senza inserire il prefisso `mcp(...)` nella casella di testo):

```text
codex-orchestrator_codex-orchestrator/*
opencode-orchestrator_opencode-orchestrator/*
```

---

## Verdetto onesto e limiti noti

**I due plugin svolgono in modo affidabile il ruolo di ponte MCP tra Antigravity e le CLI locali di Codex e OpenCode.** Su questo setup sono stati verificati:

- **`agy plugin validate --strict`**: superato con `0` errori e `0` warning per entrambi i plugin (`skills 1 · agents 1 · rules 1 · hooks 0 · mcpServers 1 · sidecars 0`).
- **Suite unit test (`pytest`)**: **7/7** passati per `codex-orchestrator` e **11/11** passati per `opencode-orchestrator`.
- **Handshake MCP `stdio` via `uv run --quiet --directory`**: verificato (`TOOLS_COUNT: 9` su `codex-orchestrator`, `TOOLS_COUNT: 17` su `opencode-orchestrator`, `HEALTH_OK: True`), confermando che il lancio cross-platform non inquina `stdout`.
- **Esecuzione headless `/review` via OpenCode v2 API**: verificati `opencode_commands`, `opencode_skills`, `opencode_plugins` e `opencode_review(mode="command")` su commit `HEAD`.
- **`install.py --dry-run`**: verificato con uscita `0`.

Le cautele da dichiarare:

- **Credenziali e CLI esterne**: ogni plugin delega l'autenticazione alla rispettiva CLI già configurata sulla macchina (`~/.codex` per Codex, `~/.config/opencode` / `opencode auth` per OpenCode); i server MCP girano solo in locale (`stdio`) e non sono compatibili con *Remote Agents* cloud.
- **Validazione di `marketplace.json` con `agy 1.5.18`**: il validatore `agy plugin validate` si aspetta per ogni voce in `marketplace.json` un `source.url` + `source.sha256` di un archivio `.zip` scaricabile (es. da una GitHub Release). Finché il catalogo non punta a release `.zip` pubblicate, l'installazione diretta va fatta con `uv run install.py` oppure `agy plugin install ./plugins/<nome>`.
- **Prerequisito per `--worktree`**: sia `codex exec --worktree` sia `opencode run --worktree` richiedono che la directory target sia un repository Git con almeno un commit iniziale.
