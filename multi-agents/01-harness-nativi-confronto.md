# 01 — Harness nativi a confronto: OpenCode, Codex e Antigravity

Prima di valutare plugin o architetture personalizzate, conviene distinguere esattamente ciò che ogni harness mette a disposizione **nativamente** (senza estensioni di terze parti).

---

## Tabella comparativa sintetica

| Dimensione | OpenCode (nativo) | OpenAI Codex (nativo) | Google Antigravity / `agy` (nativo) |
| --- | --- | --- | --- |
| **Modello primary / subagent** | `mode: "primary"` (`Build`, `Plan`, custom) vs `mode: "subagent"` (`General`, `Explore`, custom in `.opencode/agents/*.md` o `opencode.jsonc`) | Sessione principale + subagenti in-session (`spawn_agent`) + agenti custom TOML in `.codex/agents/` | Doppio livello: subagenti (`define_subagent`/`invoke_subagent`), `/swarm` (coordinator + worker), `run_workflow` (Python) |
| **Isolamento del contesto** | Child session isolate di default | `fork_turns="none"` avvia il subagente con contesto pulito (indipendente da v1/v2) | Subagenti e worker swarm partono freschi (con `fork` opzionale nello swarm) |
| **Esecuzione asincrona e parallela** | Asincrona di default: il parent riceve il `session_id` e ottiene report quando la child session torna idle o completa il giro | Thread concorrenti limitati da `agents.max_threads` (default 6); delega annidata governata da `multi_agent_v2` | Wakeup reattivo senza polling; `parallel(items, fn)` e `pipeline(items, fn)` nei workflow Python; `/swarm` concorrente su message board |
| **Avanzamento subagenti (Push vs Polling)** | **Push / event-driven**: nessun polling manuale; il parent riceve report automatici quando la child session completa o torna idle | **Ibrido (`wait_agent` + notifiche)**: si appoggia a `wait_agent` e a eventi asincroni (`<subagent_notification>`). Con `v1` o timeout brevi può degenerare in **polling a turni LLM**; in `multi_agent_v2` ascolta la **mailbox del parent** (risveglio immediato su evento) con timeout configurabili in `config.toml` | **Wakeup reattivo (push)** senza polling sui subagenti e nello `/swarm`; `await` nativo su `parallel`/`pipeline` in `run_workflow` |
| **Gestione workspace e Git worktree** | Non integra un manager di worktree nativo completo per DAG multi-ticket (spesso delegato a plugin o CLI con `--worktree`) | Supporto nativo a `--worktree` in `codex exec` e comando `/worktree` per isolare sessioni concorrenti | Campo `workspace` nativo (`inherit`, `share`, `branch`) sia su `invoke_subagent` sia su `swarm` e `run_workflow` |
| **Routing multi-modello / provider** | **Nativo e agnostico**: ogni subagente può usare un modello di qualunque provider configurato | Principalmente modelli OpenAI (con `--oss` verso `ollama`/`lmstudio` o configurazioni gateway esterne) | Selezione tier `Model` (`inherit`, `flash_lite`, `flash`, `pro`) + modalità dual-phase **planning model / execution model** |
| **Orchestrazione programmatica / swarm** | Solo invocazione tool di subagent e `todowrite` a livello conversazionale | `/subagents` per ispezione; nessun linguaggio di workflow programmatico integrato | **Nativa**: `run_workflow` (script Python async con `schema` JSON obbligatorio, `with_budget`, `tokens_used`) e `/swarm` nativo |
| **Estendibilità nativa** | Plugin TS/JS (`.opencode/plugins/`), agent Markdown, MCP, permessi granulari (`allow`/`deny`) | Plugin Codex, hook, skill, MCP, configurazione TOML (`.codex/config.toml`) | Plugin (`plugin.json`), MCP `stdio`, custom subagent Markdown, Skill (`SKILL.md`), Rule (`AGENTS.md`), hook |
| **Limiti nativi principali** | Niente DAG persistente cross-session, niente worktree manager multi-ticket, niente trust policy privacy per provider, niente dashboard risparmio | Niente DAG persistente cross-session, niente coordinamento a fasi automatico con batch atomici, niente Review Loop strutturato, niente dashboard costi/risparmio | I workspace `branch`/`share` nei workflow sono effimeri se non integrati prima dell'uscita; nessuna governance integrata di listini OpenRouter o trust policy multi-provider |

---

## 1. OpenCode (capacità native vs ecosistema)

OpenCode nasce **multi-provider** e con un sistema di subagenti pensato fin dall'origine per delegare compiti focalizzati fuori dal contesto principale.

### Meccanismi nativi

- **Separazione `primary` / `subagent`**:
  - Gli agenti `mode: "primary"` (come i built-in `Build` e `Plan`) gestiscono il dialogo principale e l'intento globale dell'utente.
  - Gli agenti `mode: "subagent"` (come `General` ed `Explore`, oppure agenti custom definiti in `.opencode/agents/*.md` con frontmatter YAML o in `opencode.jsonc`) svolgono task mirati.
- **Child session asincrone e isolate**: quando il primary invoca un subagente (o l'utente usa `@nome-agente`), OpenCode apre una sessione figlia isolata in background, restituisce subito l'ID al parent e notifica automaticamente il completamento.
- **Permessi granulari nativi**: ogni agente può dichiarare regole `allow`/`deny` (ad esempio negare `edit` a un agente `reviewer` o `explore`, rendendolo strettamente in sola lettura).
- **Routing per modello per ruolo**: essendo agnostico rispetto al provider, puoi assegnare modelli potenti al coordinatore e modelli veloci/economici ai subagenti ripetitivi.
- **Gestione task di base**: il tool `todowrite` mantiene una checklist nel contesto della sessione corrente, ma non è un motore DAG persistente multi-sessione.

### Nota sull'ecosistema di plugin (non nativi)

Per non confondere core ed estensioni, vale la pena ricordare cosa aggiungono già i plugin di community più noti in OpenCode:

- **`oh-my-opencode`** (e la variante più leggera **`oh-my-opencode-slim`**): harness *batteries-included* con ruoli predefiniti (*Sisyphus*, *Prometheus*, *Atlas*, *Oracle*), routing multi-modello, tool LSP/AST e modalità parallela `ultrawork` (`ulw`).
- **`opencode-swarm`** (con `swarm-tools`): approccio *hub-and-spoke* con **The Hive** (issue tracker Git locale in `.hive/`), **Swarm Mail** (messaggistica tra agenti + *file reservation* cooperativo per evitare sovrascritture) e **Hivemind** (memoria semantica).
- **`opencode-subagent-tools`**: estensioni operative per ispezionare, mettere in coda, pilotare o cancellare subagenti attivi.
- **OAK (`opencode-agent-orchestration-kit`)**: workflow strutturato a fasi (ricerca → specifica → implementazione → review → validazione).

Per installazione, configurazione in `opencode.jsonc`, esempi pratici e ricette pronte vedi la guida dedicata [`../opencode/README.md`](../opencode/README.md) e [`../opencode/02-plugin-consigliati-multi-agente.md`](../opencode/02-plugin-consigliati-multi-agente.md).

---

## 2. OpenAI Codex (capacità native)

OpenAI Codex offre primitivi solidi per l'esecuzione multi-agente in-session e per l'isolamento tramite Git worktree, ma lascia all'esterno (a plugin come `cxo`) la governance di piani lunghi, budget, trust e analytics.

### Meccanismi nativi

- **Subagenti in-session (`spawn_agent`)**: la sessione radice può avviare worker figli per esplorare il repository, scrivere test o implementare fette indipendenti del problema.
- **Agenti custom TOML**: è possibile definire ruoli specializzati sotto `.codex/agents/` con modello, *reasoning effort* e tool MCP dedicati.
- **Ispezione in CLI**: il comando `/subagents` elenca e permette di controllare i thread di subagenti attivi.
- **Due concetti distinti da non confondere**:
  - **`fork_turns="none"`**: parametro di `spawn_agent` che decide se il subagente parte con **contesto pulito** (senza ereditare la cronologia della chat madre). È indipendente dalla versione `v1`/`v2` del motore multi-agente ed è la difesa principale contro il *context rot*.
  - **`multi_agent_v2`**: modalità che governa la **delega annidata** (`Root → Coordinatore → Worker`). In configurazioni `v1`, la concorrenza e la profondità sono controllate in `~/.codex/config.toml` da `agents.max_threads` (es. default 6) e `agents.max_depth` (es. default 1); su versioni con `v2`, `max_depth` viene ignorato a favore del modello di delega `v2`.
- **Git worktree nativi**: Codex CLI supporta `--worktree` su `codex exec` e il comando interattivo `/worktree` per evitare che agenti concorrenti scrivano sulla stessa directory di lavoro.
- **Gestione dell'avanzamento (`wait_agent`, mailbox `v2` e rischio polling)**:
  - Nelle versioni **`v1`**, `wait_agent` si metteva in attesa direttamente sul ricevitore di stato del singolo subagente figlio.
  - Con **`multi_agent_v2`**, `wait_agent` si sottoscrive invece alla **mailbox del parent**: si risveglia immediatamente appena arriva un evento di completamento, un messaggio inter-agente o un input utente, affiancato dalle notifiche asincrone `<subagent_notification>` della CLI.
  - **Perché in pratica nasce il polling**: se i timeout di `wait_agent` sono troppo brevi o il modello rilancia controlli di stato prima che arrivi un nuovo evento, la sessione parent si risveglia ripetutamente a vuoto e consuma turni/token inutili (`waitTurns`). Per ridurlo conviene impostare finestre di attesa congrue in `~/.codex/config.toml`:

    ```toml
    [features.multi_agent_v2]
    enabled = true
    wait_agent_enabled = true
    min_wait_timeout_ms = 600000       # 10 minuti
    default_wait_timeout_ms = 1500000  # 25 minuti
    max_wait_timeout_ms = 3600000      # 1 ora
    ```

### Cosa manca nativamente

Codex di serie non include un pianificatore DAG persistente tra sessioni, un lock dell'unico integratore per il merge di più worktree, una matrice di fiducia/privacy per provider esterni, un ciclo di review automatica con snapshot sigillati né una dashboard di costi e risparmio.

---

## 3. Google Antigravity / `agy` (capacità native)

Tra i tre harness, Antigravity è quello che offre il ventaglio nativo più ricco di **primitive di orchestrazione**, con quattro meccanismi complementari:

### a) Subagenti gestiti

Attraverso `define_subagent`, `invoke_subagent`, `send_message` e `manage_subagents`:

- Ogni subagente gira in una conversazione isolata con **wakeup reattivo** (il parent viene notificato automaticamente al completamento o in caso di blocco, senza polling).
- Parametro **`Workspace`**: `inherit` (stesso workspace), `share` (workspace isolato che condivide lo storage Git del repo) o `branch` (clone/branch isolato).
- Parametro **`Model`**: `inherit`, `flash_lite`, `flash`, `pro` per instradare il carico sul tier più adatto.

### b) Swarm nativo (`/swarm`)

Il tool `swarm` coordina più agenti su una **message board condivisa**:

- Un **coordinator** assegna i compiti a worker nominati (o a gruppi *sharded* creati tramite `tasks` o `n`).
- Supporta `workspace: "share" | "branch"` per worker che modificano/compilano in parallelo e `fork` per ereditare la cronologia di un membro esistente quando utile.
- Permette il **model pinning** tra modello di pianificazione e modello di esecuzione.
- Ogni worker in stato `waiting` non consuma risorse finché non riceve un messaggio che lo riguarda.

### c) Workflow dinamici in Python (`run_workflow`)

`run_workflow` consente di scrivere **orchestrazione come codice** in uno script Python asincrono, invece di delegarla interamente al giudizio testuale del prompt:

- Primitive strutturali: `agent(...)`, `parallel(items, fn)`, `pipeline(items, fn)`, `phase(name)`.
- Governance e osservabilità: `with_budget(awaitable, max_tokens=..., max_agents=..., max_seconds=...)` e `tokens_used(...)`.
- Contratti tipizzati: ogni `agent` richiede uno **`schema` JSON** per il risultato restituito tramite tool `finish`, garantendo output validati e affidabili per il passo successivo.
- Accesso ai passi precedenti tramite `trajectory(...)` e chiamate dirette a tool tramite `call_tool(...)`.

### d) Modalità dual-phase Plan / Execute

Attraverso la separazione tra fase di pianificazione (modello di planning più capace) e fase di esecuzione (modello execution più veloce ed economico, attivata tramite `exit_plan_mode` e con ritorno al planner in caso di errore ripetuto o deviazione imprevista), Antigravity integra nativamente il routing costi/qualità a livello di singolo turno.
