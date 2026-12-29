# 00 — Fondamenti: i 5 livelli dell'ingegneria agentica

Nel giro di pochi anni il modo di lavorare con i modelli linguistici nello sviluppo software è cambiato radicalmente. All'inizio interagivamo con gli LLM come fossero **oracoli a singolo turno**: facevamo una domanda, leggevamo la risposta e copiavamo il codice a mano; tutta l'attenzione era quindi concentrata su come formulare bene la richiesta (**Prompt Engineering**).

Ben presto è emerso un limite chiaro: anche con un prompt impeccabile, il modello falliva se riceveva troppo rumore, file irrilevanti o una conversazione troppo lunga (*context rot* e *Lost in the Middle*). La disciplina si è così allargata a curare in modo intenzionale **tutto ciò che entra nella context window** (**Context Engineering**).

Il passo successivo è stato passare dalle semplici chat agli strumenti che *agiscono* sul repository: leggere e scrivere file, eseguire test, isolare branch, applicare permessi e recuperare errori. Tutto questo non lo fa il modello — che genera solo token — ma il software deterministico costruito attorno a esso (**Harness Engineering**).

Una volta collegati i tool, si è potuto lasciare che un singolo agente iterasse in autonomia (*osserva → ragiona → agisci → verifica*) fino al raggiungimento di un obiettivo misurabile (**Loop Engineering**). Infine, quando i progetti sono cresciuti fino a coinvolgere decine di file, moduli paralleli e controlli indipendenti, un unico loop non bastava più: è nata così l'esigenza di coordinare **molti loop autonomi** con dipendenze esplicite, ordini di esecuzione e ruoli separati tra chi scrive e chi verifica (**Graph Engineering**).

In sintesi, la progressione dei 5 livelli può essere letta così:

> - **Prompt engineering** — *Le parole che invii.*
> - **Context engineering** — *Tutto ciò che il modello vede, non solo le tue istruzioni.*
> - **Harness engineering** — *Il codice attorno al modello che esegue tool, traccia lo stato e gestisce gli errori.*
> - **Loop engineering** — *Il ciclo autonomo che guida un singolo agente verso un obiettivo.*
> - **Graph engineering** — *Lo strato di coordinamento tra più loop: cosa gira, in quale ordine e chi controlla chi.*

Questa guida introduttiva spiega i cinque livelli con esempi concreti sullo stack **ASP.NET Core Minimal API (`.NET 11` / `net11.0`)** delle demo in [`examples/README.md`](./examples/README.md) e rimandi diretti alla letteratura tecnica di riferimento. L'idea chiave è semplice: **ogni livello risolve un problema che il livello precedente non può risolvere**. Quando un agente sbaglia, provare sempre ad «allungare il prompt» è quasi sempre l'intervento sbagliato.

![La scala evolutiva dei 5 livelli di ingegneria agentica](./assets/01-scala-5-livelli.svg)

*Sorgente modificabile in stile Excalidraw: [`assets/01-scala-5-livelli.excalidraw`](./assets/01-scala-5-livelli.excalidraw).*

---

## 1. Prompt Engineering — *Le parole che invii*

Il **Prompt Engineering** riguarda esclusivamente il testo della richiesta: ruolo, obiettivo, vincoli, esempi (*few-shot*) e formato di uscita desiderato.

### Esempio concreto (`.NET 11`): prompt debole vs prompt efficace

- **Debole:**
  > Sistema la validazione in `TaskStore.cs`.
- **Efficace:**
  > In `src/TaskBoard.Api/Services/TaskStore.cs` (`.NET 11`), valida `Title` affinché dopo `Trim()` abbia lunghezza `1..120` lanciando `ArgumentException` se non valido. Non modificare le firme pubbliche esistenti. Aggiungi i test xUnit in `tests/TaskBoard.Tests/TaskStoreTests.cs` ed esegui `dotnet test --filter TaskStoreTests`.

### Dove si ferma questo livello

Un ottimo prompt non può far vedere al modello file che non ha ricevuto, non esegue `dotnet test` al posto suo, non impedisce loop infiniti e non coordina più worker in parallelo.

### Riferimenti autorevoli

- Wei et al. (2022), [*Chain-of-Thought Prompting Elicits Reasoning in Large Language Models*](https://arxiv.org/abs/2201.11903) — base teorica del ragionamento passo-passo guidato dal prompt.

---

## 2. Context Engineering — *Tutto ciò che il modello vede*

Il **Context Engineering** amplia lo sguardo dal singolo messaggio a **tutta la context window**: istruzioni di sistema, `AGENTS.md`, file di progetto letti, risultati dei tool, cronologia dei turni precedenti e memoria richiamata.

La context window è una risorsa **finita**: più la riempi di materiale irrilevante o log giganteschi, più la qualità cala (*context rot* e fenomeno *Lost in the Middle*: le informazioni centrali vengono ignorate più facilmente di quelle all'inizio o alla fine).

### Le 4 leve pratiche del Context Engineering

1. **Write (Scrivi fuori dal contesto)**: sposta piani e stato in file su disco (`AVANZAMENTO.md`, `PLAN-STATE.json`, `.state.json`) invece di lasciarli sepolti nei messaggi di chat.
2. **Select (Seleziona on-demand)**: carica solo i file necessari al ticket corrente e usa **Skill** (`SKILL.md`) attivate solo quando servono, invece di dumpare tutta la documentazione nel prompt iniziale.
3. **Compress (Comprimi)**: usa `/compact` tra una macro-fase e l'altra e impone report compatti (es. flag `--compact` in `cxo`, che taglia il 60–97% dei byte CLI).
4. **Isolate (Isola)**: fai partire subagenti e revisori con contesto pulito (`fork_turns="none"` in Codex, child session fresche in OpenCode, `agent(...)` dedicati in Antigravity).

### Esempio concreto su `TaskBoard Mini`

Per far implementare `T-03` (la UI Kanban in `wwwroot/`), non serve caricare `TaskStore.cs`, `TaskApiTests.cs` né i log della compilazione C#: basta passare **solo** `SPEC.md` (sezione API e UI) e lo stato atteso di `wwwroot/*`.

### Riferimenti autorevoli

- Anthropic (2025), [*Effective context engineering for AI agents*](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) — testo di riferimento su budget di attenzione, *context rot* e gestione del contesto negli agenti.
- Liu et al. (2023), [*Lost in the Middle: How Language Models Use Long Contexts*](https://arxiv.org/abs/2307.03172) — evidenza sperimentale sul degrado di richiamo al centro di contesti lunghi.

---

## 3. Harness Engineering — *Il codice attorno al modello*

Un modello linguistico da solo è una funzione che riceve token e restituisce token. L'**Harness Engineering** è tutto il software deterministico che lo avvolge per renderlo utile e sicuro nel mondo reale:

- **Tool Runner**: legge/scrive file, esegue comandi shell (`dotnet test`), interroga server MCP.
- **Sandbox e permessi**: limita ciò che un agente può toccare (`read-only` per un revisore, `workspace-write` per uno sviluppatore, `edit: deny` in OpenCode).
- **State Tracker**: traccia sessioni, checkpoint, branch e **Git worktree** isolati.
- **Error & Budget Guard**: gestisce timeout, errori dei tool, limiti di retry e cancellazione pulita.

![Anatomia di un singolo agente: Context, Harness e Loop](./assets/02-contesto-harness-loop.svg)

*Sorgente modificabile in stile Excalidraw: [`assets/02-contesto-harness-loop.excalidraw`](./assets/02-contesto-harness-loop.excalidraw).*

### Esempio concreto: come cambia lo stesso vincolo nei 3 harness

Per garantire che un revisore (`T-05`) **non possa modificare il codice**:

- **Antigravity (`agy`)**: subagente o workflow read-only + separazione permessi e `workspace`.
- **OpenAI Codex**: `.codex/agents/reviewer.toml` con `sandbox_mode = "read-only"`.
- **OpenCode**: `.opencode/agents/reviewer.md` con `permissions: [{ action: "edit", resource: "*", effect: "deny" }]`.

Non è una promessa nel prompt («per favore non toccare i file»): è una **barriera applicata dall'harness**.

### Riferimenti autorevoli

- Anthropic (2024), [*Building effective agents*](https://www.anthropic.com/research/building-effective-agents) — distinzione tra workflow deterministici e agenti autonomi con tool e feedback loop.
- [Model Context Protocol (MCP)](https://modelcontextprotocol.io) — standard aperto per collegare harness e tool/dati esterni (`stdio` e `Streamable HTTP`).

---

## 4. Loop Engineering — *Il ciclo autonomo del singolo agente*

Il **Loop Engineering** trasforma una singola risposta del modello in un **ciclo autonomo** che guida un agente verso un obiettivo misurabile:

```text
Observe -> Think -> Act -> Verify (es. dotnet test) -> (fail -> ripeti | ok -> STOP)
```

### I 3 rischi principali di un loop

1. **Loop infinito**: l'agente ritenta lo stesso fix che continua a fallire bruciando token. *Rimedio*: `max_rounds`, `max_retries` e `with_budget`.
2. **Context drift**: dopo molti tentativi il contesto si riempie di errori vecchi e l'agente perde la rotta. *Rimedio*: checkpoint/compattazione o passaggio a contesto pulito.
3. **Polling a vuoto (`waitTurns`)**: in attesa di un processo lungo, un modello risvegliato da timeout brevi rilegge l'intera chat senza novità. *Rimedio*: wakeup push/event-driven (OpenCode e Antigravity) o timeout lunghi su `wait_agent` in Codex.

### Esempio concreto: loop di correzione su `TaskApiTests.cs`

1. L'agente modifica `TaskEndpoints.cs` e lancia `dotnet test --filter TaskApiTests`.
2. **Verify (deterministico)**: fallisce il test `Patch_MissingTask_Returns404` perché viene restituito `400`.
3. L'harness reinserisce solo il fallimento nel contesto dell'agente.
4. L'agente corregge il ramo `null` in `Results.NotFound()`, rilancia `dotnet test`, ottiene esito verde ed esce con `STOP`.

### Riferimenti autorevoli

- Yao et al. (2022), [*ReAct: Synergizing Reasoning and Acting in Language Models*](https://arxiv.org/abs/2210.03629) — il paradigma fondativo *Ragionamento + Azione + Osservazione*.
- Shinn et al. (2023), [*Reflexion: Language Agents with Verbal Reinforcement Learning*](https://arxiv.org/abs/2303.11366) — auto-riflessione guidata dal feedback di test per migliorare le iterazioni successive.

---

## 5. Graph Engineering — *Il livello di coordinamento tra più loop*

Quando il lavoro diventa troppo grande o rischioso per un solo loop, entra in gioco il **Graph Engineering**: lo strato esplicito che coordina **molti loop autonomi**, decidendo:

- **cosa gira** (nodi specializzati: `store`, `api`, `ui`, `integrator`, `reviewer`);
- **in quale ordine** (archi `dependsOn`, *fan-out* parallelo, *fan-in* sequenziale);
- **chi controlla chi** (un revisore *read-only* con contesto pulito distinto da chi ha scritto il codice, più verifiche deterministiche come `dotnet test`).

![Graph Engineering: coordinare più loop autonomi](./assets/03-graph-engineering-coordinamento.svg)

*Sorgente modificabile in stile Excalidraw: [`assets/03-graph-engineering-coordinamento.excalidraw`](./assets/03-graph-engineering-coordinamento.excalidraw).*

### Come si traduce nei 3 harness del laboratorio

| Harness | Come si implementa il livello Graph |
| --- | --- |
| **Google Antigravity (`agy`)** | Script Python `run_workflow` (`phase`, `parallel`, `pipeline`, `agent` con JSON `schema`, `with_budget`) o `/swarm` |
| **OpenAI Codex (nativo, senza `cxo`)** | `PLAN.md` + `AGENTS.md` + `.codex/agents/*.toml` (`developer` / `reviewer` `read-only`) + `git worktree` / `codex exec` manuali (nessun DAG validato nativamente) |
| **OpenAI Codex + `cxo`** | `cxo plan-run` (DAG validato + `.state.json`) + `cxo worktree` (lock integratore) + review indipendente (`role: "review"`, `fork_turns="none"`) |
| **OpenCode** | `PLAN.json` + `.opencode/agents/{orchestrator,developer,reviewer}.md` (o plugin come `opencode-swarm` / `OAK`) |

### Riferimenti autorevoli

- **Paper accademici:**
  - Zhuge et al. (2024), [*GPTSwarm: Language Agents as Optimizable Graphs*](https://arxiv.org/abs/2402.16823) — formalizza gli agenti LLM come grafi computazionali ottimizzabili (nodi + archi).
  - Zhang et al. (2025), [*AFlow: Automating Agentic Workflow Generation*](https://arxiv.org/abs/2410.10762) — modella i workflow agentici come grafi in codice e ottimizza le topologie con MCTS e feedback di esecuzione.
- **Report di ingegneria e guide:**
  - Anthropic, [*How we built our multi-agent research system*](https://www.anthropic.com/engineering/built-multi-agent-research-system) — architettura *orchestrator-worker* in produzione con trade-off reali sul consumo di token.
  - OpenAI, [*Multi-agent Architecture*](https://platform.openai.com/docs/guides/responses-multi-agent) e [*Agents SDK — Orchestration*](https://openai.github.io/openai-agents-python/orchestration/) — confronto tra pattern *Manager / Agents as Tools* e *Handoffs*.
  - Akshay Pachaar, [*Prompt → Context → Harness → Loop → Graph Engineering*](https://x.com/akshay_pachaar/article/2081089131808243999) — sintesi concettuale dei 5 livelli.
  - DataCamp, [*What is Graph Engineering? A Hands-On Guide to Multi-Agent Orchestration With LangGraph*](https://www.datacamp.com/tutorial/graph-engineering-guide) — guida introduttiva al controllo di flusso esplicito.
- **Framework ufficiali orientati ai grafi:**
  - [LangGraph Documentation](https://langchain-ai.github.io/langgraph/) — `StateGraph`, archi condizionali e persistenza con checkpointer.
  - [Google ADK — Workflow Agents](https://adk.dev/agents/workflow-agents/) — composizione di `SequentialAgent`, `ParallelAgent` e `LoopAgent`.
  - [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) *(e il predecessore [AutoGen `GraphFlow`](https://github.com/microsoft/autogen))* — evoluzione dai grafi di controllo espliciti ai workflow tipizzati orientati al flusso dati (rilevante anche per **.NET / C#**).

---

## 6. Tabella diagnostica: quando qualcosa va storto, dove intervenire?

| Sintomo osservato | Livello sbagliato | Rimedio corretto |
| --- | --- | --- |
| L'output ha il formato sbagliato o ignora un vincolo esplicito | **1. Prompt** | Specifica ruolo, vincolo, formato e criteri verificabili |
| L'agente dimentica decisioni prese 20 messaggi fa o confonde file | **2. Context** | Applica `/compact`, sposta lo stato in `AVANZAMENTO.md`, isola i subagenti (`fork_turns="none"`) |
| Il revisore modifica il codice invece di controllarlo | **3. Harness** | Imposta `read-only` / `edit: deny` a livello di harness, non solo nel prompt |
| L'agente ripete lo stesso tentativo fallito 10 volte | **4. Loop** | Aggiungi verifica oggettiva (`dotnet test`), `max_rounds` e `with_budget` |
| Due worker paralleli si sovrascrivono lo stesso file o manca chi verifica | **5. Graph** | Separa *file ownership*, usa Git worktree e inserisci un nodo `reviewer` indipendente |
| Un task piccolo da 1 file consuma troppi token | **5. Graph (eccessivo)** | Scendi di livello: usa un singolo agente o un prompt diretto |

---

## 7. Come proseguire nella cartella `multi-agents/`

1. Confronto nativo degli harness → [`01-harness-nativi-confronto.md`](./01-harness-nativi-confronto.md)
2. Progetti multi-ticket, DAG e Git worktree → [`02-progetto-multi-ticket-e-worktree.md`](./02-progetto-multi-ticket-e-worktree.md)
3. Approfondimento tecnico su Graph Engineering → [`03-graph-engineering.md`](./03-graph-engineering.md)
4. Confronto *Graph Engineering vs Dossier leggero* (effort e token) → [`06-confronto-graph-engineering-vs-dossier.md`](./06-confronto-graph-engineering-vs-dossier.md)
5. Guide specifiche per harness → Antigravity ([`07`](./07-antigravity-comandi-nativi-e-workflow.md), [`08`](./08-antigravity-cloud-vs-locale-e-costi.md)) · Codex ([`09`](./09-codex-nativo-comandi-plugin-e-cloud.md), [`10`](./10-codex-con-cxo-comandi-e-workflow.md)) · OpenCode ([`11`](./11-opencode-comandi-skill-plugin-e-modelli.md))
6. Laboratorio pratico `.NET 11` (8 demo pronte) → [`examples/README.md`](./examples/README.md)
