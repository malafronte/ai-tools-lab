# multi-agents — Orchestratori, team di agenti e Graph Engineering

Lavorare con un singolo agente AI su un file isolato è oggi relativamente semplice. Le cose cambiano bruscamente appena il progetto cresce: più moduli da sviluppare in parallelo, test da far girare a ogni modifica, revisioni indipendenti, sessioni che si interrompono o esauriscono la *context window* e costi che lievitano se tutto gira sempre sul modello più costoso.

Questa sezione nasce come **guida estesa, comparativa e operativa** per orientarsi nell'orchestrazione multi-agente con gli harness principali del laboratorio — **Google Antigravity (`agy`)**, **OpenAI Codex**, **OpenCode** e **Claude Code** — prima di scegliere uno strumento, adottare un plugin o progettare nuovi workflow. L'approccio è volutamente pratico e onesto: ogni concetto viene collegato sia alle fonti teoriche autorevoli sia a esempi concreti eseguibili su uno stack reale (**ASP.NET Core Minimal API · `.NET 11`**).

---

## 1. Perché non basta più «scrivere un prompt migliore»

Quando un agente dimentica decisioni prese venti messaggi prima, modifica file che non doveva toccare, ripete lo stesso tentativo fallito all'infinito o entra in conflitto con un secondo agente parallelo, continuare ad allungare il prompt serve a poco. I sistemi di sviluppo con agenti AI si sono infatti evoluti lungo **cinque livelli distinti**, ciascuno pensato per risolvere problemi che il livello precedente non può affrontare:

1. **Prompt Engineering** — curare le parole che invii (ruolo, vincoli, formato atteso).
2. **Context Engineering** — gestire *tutto* ciò che entra nella context window (istruzioni, `AGENTS.md`, file letti, stato, output dei tool), evitando *context rot* e *Lost in the Middle*.
3. **Harness Engineering** — il software deterministico costruito attorno al modello per eseguire tool, applicare sandbox (`read-only` / `workspace-write`), tracciare lo stato, isolare Git worktree e gestire errori e timeout.
4. **Loop Engineering** — il ciclo autonomo (*osserva → ragiona → agisci → verifica → ripeti*) che porta un singolo agente verso un obiettivo oggettivo senza perdersi in loop infiniti o polling a vuoto.
5. **Graph Engineering** — lo strato di coordinamento sopra **molti loop**, che stabilisce in modo esplicito *cosa* gira, *in quale ordine* (DAG, fan-out/fan-in), con *quale stato persistente* e *chi controlla chi*.

![La scala evolutiva dei 5 livelli di ingegneria agentica](./assets/01-scala-5-livelli.svg)

L'analisi completa dei 5 livelli, con esempi `.NET 11`, diagrammi Excalidraw modificabili e tabella diagnostica, è in [`00-fondamenti-5-livelli-ingegneria-agentica.md`](./00-fondamenti-5-livelli-ingegneria-agentica.md).

---

## 2. Tre livelli architetturali e due filosofie opposte

Per confrontare correttamente gli harness senza fare confusione, conviene sempre distinguere **da dove proviene** una certa funzionalità:

- **Harness nativo**: ciò che il tool offre di serie per subagenti, isolamento del contesto, gestione workspace/worktree, notifiche e comandi.
- **Estensione intra-harness**: plugin e runtime costruiti *dentro* un singolo harness per aggiungere DAG persistenti, policy di fiducia, coordinatori di fase, review loop automatici o analytics sui costi (per esempio [`codex-orchestrator` (`cxo`)](../codex/codex-orchestrator/README.md) su Codex, oppure `oh-my-opencode` e `opencode-swarm` su OpenCode).
- **Ponte cross-harness**: plugin che permettono a un harness di agire da *meta-orchestratore* delegando task ad altre CLI locali tramite interfacce ufficiali come MCP `stdio` (come i plugin [`agy/plugins`](../agy/README.md) di Antigravity verso Codex CLI e OpenCode CLI).

```mermaid
flowchart TD
    subgraph L1["Livello 1 — Harness nativo"]
        OC["OpenCode (primary/subagent, child session push, multi-provider)"]
        CX["OpenAI Codex (spawn_agent, wait_agent / v2, --worktree)"]
        AG["Antigravity / agy (subagenti, /goal, /boost, /swarm, /teamwork, run_workflow)"]
    end

    subgraph L2["Livello 2 — Estensioni intra-harness"]
        CXO["cxo 3.1.1 (DAG, worktree lock, Adaptive, Review Loop, Analytics)"]
        OCP["Ecosistema OpenCode (oh-my-opencode, opencode-swarm, OAK)"]
    end

    subgraph L3["Livello 3 — Ponti cross-harness (MCP)"]
        AGP["agy/plugins (codex-orchestrator MCP, opencode-orchestrator MCP)"]
    end

    CX --> CXO
    OC --> OCP
    AG --> AGP
    AGP -->|"codex exec --json"| CX
    AGP -->|"opencode run --format json"| OC
```

Questa distinzione spiega anche una **differenza di filosofia progettuale** che emerge chiaramente nel confronto:

- **Google Antigravity (`agy`) è *batteries-included***: integra già nel core modalità di orchestrazione di alto livello pronte all'uso — `/goal` per esecuzione autonoma continua, `/boost` per pipeline iterative avversariali sullo stesso problema complesso, `/swarm` per fan-out parallelo su message board condivisa, `/teamwork` per campagne multi-milestone e `/run-workflow` per orchestrazione programmatica in Python. I suoi plugin (`agy/plugins`) non devono quindi reinventare l'orchestratore, ma si concentrano sul fare da **ponti cross-harness** verso Codex e OpenCode.
- **Claude Code ha un approccio ibrido (*primitive-first* evoluto)**: offre nativamente **Subagents isolati con riepilogo** e `isolation: worktree`, **Hooks deterministici**, **Skills/Plugins** e gli **Agent Teams** *(opt-in sperimentale)* per coordinamento *peer-to-peer*, ma lascia fuori dal core un motore DAG persistente e un linguaggio di workflow programmatico (vedi [`12-claude-code-comandi-subagenti-e-workflow.md`](./12-claude-code-comandi-subagenti-e-workflow.md)).
- **OpenAI Codex CLI e OpenCode sono *primitive-first***: forniscono mattoni solidi e componibili (`spawn_agent`, `wait_agent` / mailbox `v2`, `fork_turns="none"`, `--worktree` su Codex; child session asincrone *push* senza polling, routing multi-provider nativo, permessi `allow`/`deny`, Custom Commands e Skills su OpenCode), lasciando intenzionalmente fuori dal core la cabina di regia di alto livello. È esattamente questo il motivo per cui nascono e danno il massimo valore plugin intra-harness come **`cxo`**, **`oh-my-codex`**, **`codex-swarm`**, **`oh-my-opencode`** e **`opencode-swarm`**.

Un altro dettaglio operativo cruciale riguarda l'**avanzamento dei subagenti**: OpenCode e Antigravity adottano un modello **push/reattivo** (il parent chiude il turno e viene risvegliato dall'harness solo al completamento, consumando zero token nell'attesa). OpenAI Codex adotta invece un modello ibrido basato su **`wait_agent`** (sottoscritto alla mailbox del parent in `multi_agent_v2`): se i timeout sono configurati troppo brevi rispetto alla durata del task, il parent può risvegliarsi prematuramente a vuoto generando polling involontario (`waitTurns`).

---

## 3. Tre modi concreti di affrontare un progetto

Non ogni progetto richiede la stessa dose di struttura. In tutto il laboratorio vengono messi a confronto tre approcci crescenti:

1. **Singolo prompt / singolo agente.** È la scelta giusta quando il lavoro è circoscritto a uno o due file e ha requisiti chiari. Aggiungere un grafo o un team parallelo in questi casi aumenterebbe soltanto i tempi di setup e il consumo di token.
2. **Piano di lavoro a dossier leggero.** Quando un progetto è *one-shot* ma conta già 5–20 ticket, la formula più efficace con il minimo attrito umano consiste in pochi file Markdown leggibili da umani e agenti: `README.md`, `PROMPT-AVVIO.md`, `01-SPEC.md`, `02-TICKET.md`, `03-COLLAUDO.md` e `AVANZAMENTO.md`. Il coordinatore resta l'unico writer di `AVANZAMENTO.md`, delega i ticket paralleli a file disgiunti, esegue i test automatici e chiude con una review indipendente in sola lettura. Si prepara in 10–20 minuti e si modifica al volo se cambiano i requisiti.
3. **Graph Engineering esplicito.** Diventa indispensabile quando il workflow va **ripetuto più volte**, quando servono **garanzie deterministiche** (assenza di cicli nel DAG, file ownership verificata, output JSON validati da schema, lock esclusivo sui merge dei Git worktree, limiti rigidi di round e budget) oppure quando vuoi una ripresa cross-session meccanica tramite stato persistito (`.state.json`, `PLAN-STATE.json`, `.hive/` o variabili di `run_workflow`).

Il trade-off economico tra *effort umano*, *volume di token* (spesso 3×–8× rispetto a un singolo agente, talvolta oltre nei cicli intensivi) e *costo reale* — tenendo presente che delegare i compiti semplici a modelli economici (`flash`, `flash_lite`, DeepSeek Flash) può abbassare la spesa anche a parità di token maggiori — è analizzato in dettaglio in [`06-confronto-graph-engineering-vs-dossier.md`](./06-confronto-graph-engineering-vs-dossier.md).

---

## 4. Locale vs Cloud e gestione dei costi

Anche il luogo in cui eseguono gli agenti cambia profondamente vincoli, sicurezza e costi:

- **Antigravity (`agy`)** offre sia l'esecuzione **Locale** (indispensabile per file non committati, DB locali, `.env`, BYOK personale e soprattutto server **MCP `stdio` locali** come `agy/plugins`) sia i **Remote Agents (Cloud)** per task lunghi che continuano a PC spento su repository GitHub riproducibili. Locale e Cloud attingono allo stesso piano di quote/crediti, ma con regole nette tra account Google personali (`/credits` Google One) e account Google Workspace/Team (crediti prepagati gestiti dall'admin su `gemini.admin.google.com`).
- **OpenAI Codex** affianca alla CLI/IDE locale **Codex Cloud** (`codex exec --cloud`, container isolati e review automatiche su PR), con abbonamenti ChatGPT condivisi, crediti di overage o alternativa API key a consumo puro.
- **OpenCode** segue invece un modello **local-first e provider-agnostic**: paghi direttamente i provider configurati (API, OpenRouter, piani compatibili, modelli gratuiti o **Ollama** locale a costo API zero) e, se vuoi esecuzione remota, avvii tu `opencode serve` su una workstation o VPS dedicata.
- **Claude Code** affianca alla **CLI/IDE locale** (accesso completo a file non committati, `.env`, toolchain `.NET` e MCP `stdio` locali) le **sessioni Web/Cloud** (`claude.ai`). Non è incluso nel piano Free: richiede un abbonamento (**Pro**, **Max**, **Ultra**, **Team** / **Enterprise**) oppure una **API key pay-as-you-go** con *prompt caching*.

---

## 5. Il laboratorio pratico: `TaskBoard Mini` (`.NET 11` Minimal API)

Per non restare sulla teoria, tutta la sezione è accompagnata da un progetto web didattico condiviso — **TaskBoard Mini**, una bacheca Kanban locale con backend **ASP.NET Core Minimal API (`net11.0`, C#)**, test **xUnit (`dotnet test`)** e interfaccia HTML/CSS/JS vanilla in `wwwroot/`.

I cinque ticket (`T-01..T-05`) sono pensati per esercitare ogni pattern chiave: un prerequisito sequenziale (`T-01`: solution, modello e `TaskStore`), un **fan-out parallelo su file disgiunti** (`T-02`: endpoint Minimal API ∥ `T-03`: UI in `wwwroot/`), un **fan-in di integrazione** (`T-04`: `Program.cs` + test E2E) e un **ciclo condizionale di review indipendente** in sola lettura (`T-05`, max 2 round di fix).

In [`examples/README.md`](./examples/README.md) trovi il progetto declinato in una matrice completa **2 paradigmi × 5 harness (10 sottocartelle pronte da copiare e avviare)**:

- **Graph Engineering:** `agy-web-graph` · `opencode-web-graph` · `codex-native-web-graph` · `codex-web-graph` · `claude-web-graph`
- **Dossier leggero:** `agy-web-dossier` · `opencode-web-dossier` · `codex-native-web-dossier` · `codex-cxo-web-dossier` · `claude-web-dossier`

---

## 6. Guida ragionata ai documenti

### A. Fondamenti e architettura

- [`00-fondamenti-5-livelli-ingegneria-agentica.md`](./00-fondamenti-5-livelli-ingegneria-agentica.md) — introduzione narrativa ai 5 livelli, **3 diagrammi in stile Excalidraw** (`.svg` + `.excalidraw` in `assets/`), riferimenti teorici e tabella diagnostica.
- [`01-harness-nativi-confronto.md`](./01-harness-nativi-confronto.md) — cosa offrono *nativamente* OpenCode, Codex e Antigravity (subagenti, isolamento, *push* vs `wait_agent`, worktree, routing).
- [`02-progetto-multi-ticket-e-worktree.md`](./02-progetto-multi-ticket-e-worktree.md) — DAG persistente cross-session, coordinatori di fase, spiegazione estesa del polling vs push e ciclo di vita dei Git worktree paralleli.
- [`03-graph-engineering.md`](./03-graph-engineering.md) — nodi, archi, routing condizionale, DAG vs `StateGraph`, esempio LangGraph, mappatura sugli harness (incluso Codex nativo) e bibliografia autorevole.

### B. Estensioni, plugin e scelta del paradigma

- [`04-estensioni-cxo-e-plugin-agy.md`](./04-estensioni-cxo-e-plugin-agy.md) — analisi del valore aggiunto di `cxo` 3.1.1 su Codex e dei ponti MCP `agy/plugins` su Antigravity, con matrice decisionale.
- [`05-ecosistema-plugin-opencode-codex-agy.md`](./05-ecosistema-plugin-opencode-codex-agy.md) — mappa ragionata dei plugin più importanti per tutti e tre gli harness e regole per non sovrapporre orchestratori.
- [`06-confronto-graph-engineering-vs-dossier.md`](./06-confronto-graph-engineering-vs-dossier.md) — analisi comparativa su effort umano, effort degli agenti e consumo di token su tutti gli 8 scenari demo.

### C. Guide operative per harness, Cloud vs Locale e costi

- **Antigravity (`agy`)** → [`07-antigravity-comandi-nativi-e-workflow.md`](./07-antigravity-comandi-nativi-e-workflow.md) (tutti gli slash commands, confronto `/goal` vs `/boost` vs `/swarm` vs `/teamwork` vs `/run-workflow` e routine Python) e [`08-antigravity-cloud-vs-locale-e-costi.md`](./08-antigravity-cloud-vs-locale-e-costi.md) (Remote Agents vs Locale, piani, quote e AI Credits).
- **OpenAI Codex** → [`09-codex-nativo-comandi-plugin-e-cloud.md`](./09-codex-nativo-comandi-plugin-e-cloud.md) (comandi nativi, approccio *primitive-first*, esempi `.NET 11` e Cloud vs Locale/costi) e [`10-codex-con-cxo-comandi-e-workflow.md`](./10-codex-con-cxo-comandi-e-workflow.md) (doppia natura Chat/CLI, preset, `plan-run`, `worktree`, `phase-report.json`, Review Loop e risparmio).
- **OpenCode** → [`11-opencode-comandi-skill-plugin-e-modelli.md`](./11-opencode-comandi-skill-plugin-e-modelli.md) (slash commands TUI, `opencode run`/`serve`, Custom Commands, Skills, esempi con plugin e nativi senza plugin, costi multi-provider).
- **Claude Code** → [`12-claude-code-comandi-subagenti-e-workflow.md`](./12-claude-code-comandi-subagenti-e-workflow.md) (slash commands, flag CLI `--worktree`/`-p`, Subagents con riepilogo vs Agent Teams sperimentali, Hooks, Skills, esempi `.NET 11`) e [`13-claude-code-cloud-vs-locale-e-costi.md`](./13-claude-code-cloud-vs-locale-e-costi.md) (Locale vs Web/Cloud, piani Pro/Max/Ultra/Team/Enterprise, API key con prompt caching e checklist costi).

### D. Laboratorio e riferimenti interni al repository

- [`examples/README.md`](./examples/README.md) — le 10 sottocartelle demo eseguibili su **TaskBoard Mini (`.NET 11`)**.
- [`../codex/codex-orchestrator/README.md`](../codex/codex-orchestrator/README.md) — panoramica di `codex-orchestrator` (`cxo`) 3.1.1 (con [`orchestrazione-avanzata.md`](../codex/codex-orchestrator/docs/orchestrazione-avanzata.md), [`worktree-paralleli.md`](../codex/codex-orchestrator/docs/worktree-paralleli.md) e [`AUTOMATIC-REVIEW-LOOP.md`](../codex/codex-orchestrator/AUTOMATIC-REVIEW-LOOP.md)).
- [`../agy/README.md`](../agy/README.md) — architettura e installazione dei plugin `codex-orchestrator` e `opencode-orchestrator` per Antigravity (guide: [`codex-orchestrator.md`](../agy/docs/codex-orchestrator.md), [`opencode-orchestrator.md`](../agy/docs/opencode-orchestrator.md)).
- [`../opencode/README.md`](../opencode/README.md) — guida tutoriale ai plugin, agenti custom e workflow pratici con `oh-my-opencode`, `opencode-swarm` e plugin worktree.
