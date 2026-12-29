# 03 — Graph Engineering: concetti e implementazione pratica

Il **Graph Engineering** rappresenta la naturale evoluzione rispetto alla scrittura di prompt o ai semplici loop autonomi: invece di lasciare che sia il modello a «ricordarsi» il passo successivo leggendo una lunga conversazione, il flusso di controllo viene **dichiarato esplicitamente come un grafo** (nodi, archi, stato condiviso e routing condizionale).

---

## 1. La scala evolutiva in 5 livelli

Lo sviluppo di sistemi agentici affidabili si stratifica in cinque livelli progressivi (trattati in dettaglio in [`00-fondamenti-5-livelli-ingegneria-agentica.md`](./00-fondamenti-5-livelli-ingegneria-agentica.md)):

1. **Prompt Engineering**: progettare istruzioni, ruolo, formato ed esempi del singolo input.
2. **Context Engineering**: curare cosa entra, cosa resta e cosa viene potato o compresso nella context window (evitando *context rot* e *Lost in the Middle*).
3. **Harness Engineering**: costruire il contenitore programmatico attorno al modello (tool, sandbox, filesystem, test, validatori).
4. **Loop Engineering**: far iterare il modello in modo continuo (*osserva → ragiona → agisci → verifica → ripeti*) finché non è soddisfatta una condizione di arresto.
5. **Graph Engineering**: superare il singolo loop strutturando sistemi multi-agente come **topologie esplicite** con nodi specializzati, ramificazioni condizionali, fan-out/fan-in parallelo e stato persistente.

Il principio di fondo del quinto livello — spostare le regole di transizione dal prompt implicito al codice/grafo esplicito — è consolidato sia nella ricerca accademica sia nell'ingegneria di produzione:

- **Ricerca accademica**: [*GPTSwarm*](https://arxiv.org/abs/2402.16823) (Zhuge et al., 2024) formalizza gli agenti LLM come **grafi computazionali ottimizzabili** (nodi + archi); [*AFlow*](https://arxiv.org/abs/2410.10762) (Zhang et al., 2025) rappresenta i workflow agentici come **grafi in codice** raffinati tramite feedback di esecuzione.
- **Ingegneria in produzione**: Anthropic in [*Building effective agents*](https://www.anthropic.com/research/building-effective-agents) e [*How we built our multi-agent research system*](https://www.anthropic.com/engineering/built-multi-agent-research-system) codifica i pattern deterministici (*chaining*, *routing*, *parallelization*, *orchestrator-workers*, *evaluator-optimizer*) e i trade-off reali sul consumo di token; OpenAI nella guida [*Multi-agent Architecture*](https://platform.openai.com/docs/guides/responses-multi-agent) distingue tra pattern *Manager / Agents as Tools* e *Handoffs*.
- **Framework orientati ai grafi**: [LangGraph](https://langchain-ai.github.io/langgraph/), [Google ADK — Workflow Agents](https://adk.dev/agents/workflow-agents/) (`SequentialAgent`, `ParallelAgent`, `LoopAgent`) e [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) traducono questi principi in primitive eseguibili con stato tipizzato e checkpointing.

Come letture divulgative complementari per visualizzare questa progressione e i primi esempi pratici restano utili l'[articolo di Akshay Pachaar su X](https://x.com/akshay_pachaar/article/2081089131808243999) e la guida di DataCamp ([*What is Graph Engineering?*](https://www.datacamp.com/tutorial/graph-engineering-guide)). L'elenco completo delle fonti è in fondo nella [Sezione 6](#6-riferimenti-autorevoli).

---

## 2. I 4 mattoni fondamentali

| Componente | Ruolo nel grafo | Esempio concreto |
| --- | --- | --- |
| **Nodes (Nodi)** | Unità funzionali atomiche (un agente, un tool o una funzione deterministica) | `planner`, `developer`, `tester`, `reviewer` |
| **Edges (Archi)** | Collegamenti diretti che stabiliscono il flusso ammissibile tra nodi | `planner → developer → tester` |
| **Conditional Routing** | Funzioni di diramazione che scelgono il prossimo nodo in base all'esito nello stato | Se i test falliscono e `retries < max`, torna a `developer`; altrimenti vai a `escalate` |
| **Shared State** | Schema dati tipizzato (es. *blackboard*) letto e aggiornato a ogni transizione | `task`, `files`, `test_output`, `review_findings`, `iteration_count` |

```mermaid
flowchart TD
    S(("START")) --> P["Planner / Researcher"]
    P --> D["Developer"]
    D --> T["Tester (deterministico)"]
    T -->|"test ok"| R["Reviewer (read-only)"]
    T -->|"test ko & retries < 3"| D
    T -->|"retries >= 3"| H(("ESCALATE / HUMAN"))
    R -->|"approved"| E(("END"))
    R -->|"findings & retries < 3"| D
    R -->|"retries >= 3"| H
```

---

## 3. DAG vs Grafo ciclico (`StateGraph`)

Non tutti i grafi sono uguali:

- **DAG (aciclico)**: ideale per **piani multi-ticket** con dipendenze note (`T-01 → T-02, T-03 → T-04`). Nessun arco torna indietro; l'esecuzione procede per ondate parallele fino al termine.
- **Grafo ciclico (`StateGraph`)**: ideale per **cicli di qualità e convergenza** (es. *scrivi → testa → revisiona → correggi → ritesta*). I cicli sono sempre protetti da un **contatore di iterazioni / budget** esplicito per impedire loop infiniti.

Nella pratica, un sistema maturo combina entrambi: **un DAG esterno** per coordinare i ticket del piano e **piccoli grafi ciclici** (come un Review Loop) dentro il singolo ticket o alla chiusura della fase.

---

## 4. Come implementarlo in pratica: due strade

### Strada 1 — Framework dedicato (es. LangGraph in Python)

Quando costruisci un'applicazione agentica standalone (non legata a una CLI di coding), un framework come **LangGraph** espone esattamente i quattro mattoni in codice Python:

```python
from typing import Literal, TypedDict
from langgraph.graph import END, START, StateGraph


class WorkflowState(TypedDict):
    task: str
    diff: str
    tests_passed: bool
    review_ok: bool
    retries: int
    max_retries: int


def developer_node(state: WorkflowState) -> dict:
    # Chiama l'agente sviluppatore e restituisce il diff aggiornato
    return {"diff": "...", "retries": state["retries"] + 1}


def tester_node(state: WorkflowState) -> dict:
    # Nodo deterministico: esegue i test senza LLM
    return {"tests_passed": True}


def reviewer_node(state: WorkflowState) -> dict:
    # Chiama un revisore indipendente in sola lettura
    return {"review_ok": True}


def route_after_test(state: WorkflowState) -> Literal["reviewer", "developer", "end"]:
    if state["tests_passed"]:
        return "reviewer"
    if state["retries"] < state["max_retries"]:
        return "developer"
    return "end"


def route_after_review(state: WorkflowState) -> Literal["end", "developer"]:
    if state["review_ok"] or state["retries"] >= state["max_retries"]:
        return "end"
    return "developer"


graph = StateGraph(WorkflowState)
graph.add_node("developer", developer_node)
graph.add_node("tester", tester_node)
graph.add_node("reviewer", reviewer_node)

graph.add_edge(START, "developer")
graph.add_edge("developer", "tester")
graph.add_conditional_edges("tester", route_after_test, {
    "reviewer": "reviewer",
    "developer": "developer",
    "end": END,
})
graph.add_conditional_edges("reviewer", route_after_review, {
    "end": END,
    "developer": "developer",
})

# Un checkpointer (es. SQLite) abilita persistenza e ripresa cross-session
app = graph.compile()
```

### Strada 2 — Graph Engineering *dentro* i coding harness (senza framework esterni)

Non sempre serve introdurre LangGraph: puoi mappare gli stessi concetti direttamente sugli strumenti nativi (o plugin) del tuo coding harness:

| Concetto di Graph Engineering | Google Antigravity (`agy`) | OpenAI Codex (nativo) | OpenAI Codex + `cxo` | OpenCode |
| --- | --- | --- | --- | --- |
| **Nodo** | `agent(prompt, schema, role, model)` o `call_tool(...)` in `run_workflow` | Subagente `spawn_agent` (o agente TOML in `.codex/agents/`) e comandi `codex exec` | Worker foglia / Task Unit (`cxo route` + `spawn_agent`) | Child session di subagente (`.opencode/agents/*.md`) |
| **Arco e fan-out/fan-in** | `pipeline(items, fn)`, `parallel(items, fn)`, `phase(name)` in Python | Gestito conversazionalmente dal parent (più `spawn_agent` + attesa via `wait_agent` / mailbox `v2`); nessun DAG nativo | `dependsOn` nel DAG di `cxo plan-run` (`validate` / `next` / `advance`) | Orchestrazione via plugin TS in `.opencode/plugins/` |
| **Routing condizionale** | `if` / `while` in Python sullo JSON restituito da `finish` | Implicito nel ragionamento del parent sugli esiti di `wait_agent` e test (nessuna transizione codificata) | Stato ticket in `cxo plan-run` e ruolo `review` con `fork_turns="none"` | Logica nel plugin TS sugli esiti delle sessioni figlie |
| **Stato condiviso persistente** | Variabili Python del workflow + `trajectory(...)` | Solo cronologia della sessione o file manuali (nessun registro strutturato cross-session) | `.orchestrator/plans/*.json`, `.orchestrator/plans/*.state.json`, `worktrees-state.json` | File di stato su disco/Git (es. `.hive/` in `opencode-swarm`) |
| **Budget e guardia anti-loop** | `with_budget(..., max_tokens, max_agents, max_seconds)` | Limiti di thread/profondità (`agents.max_threads`, `max_depth` in `v1`) e timeout `wait_agent` in `config.toml`; nessun limite nativo di round/retry | `loop.maxCorrections`, `maxAttempts`, `maxEvents`, `maxRound` | Da implementare nel plugin o nei hook di controllo |

---

## 5. Trade-off e anti-pattern

- **Costo in token e latenza**: un grafo multi-agente offre prestazioni e affidabilità molto superiori su compiti complessi o multi-dominio, ma può consumare **10×–15× più token** rispetto a una singola sessione ben guidata.
- **Quando *non* usare un grafo**: per modifiche lineari, singoli file, bugfix circoscritti o esplorazioni rapide, una catena lineare o un singolo agente interattivo è più economico e più veloce.
- **Anti-pattern frequenti**:
  - lasciare archi ciclici senza un contatore `max_retries` / `with_budget`;
  - usare un LLM costoso come nodo di routing quando basta un controllo deterministico (es. codice di uscita dei test);
  - non validare con uno schema strutturato il payload che passa da un nodo all'altro.

---

## 6. Riferimenti autorevoli

### Paper accademici

- Zhuge et al. (2024), [*GPTSwarm: Language Agents as Optimizable Graphs*](https://arxiv.org/abs/2402.16823) — formalizza gli agenti LLM come grafi computazionali in cui i nodi eseguono operazioni e gli archi governano il flusso di informazione tra agenti.
- Zhang et al. (2025), [*AFlow: Automating Agentic Workflow Generation*](https://arxiv.org/abs/2410.10762) — rappresenta i workflow come grafi in codice e li raffina tramite ricerca su albero (MCTS) e feedback di esecuzione.

### Report di ingegneria e guide

- Anthropic (2024), [*Building effective agents*](https://www.anthropic.com/research/building-effective-agents) — pattern architetturali di base (*prompt chaining*, *routing*, *parallelization*, *orchestrator-workers*, *evaluator-optimizer*).
- Anthropic, [*How we built our multi-agent research system*](https://www.anthropic.com/engineering/built-multi-agent-research-system) — esperienza reale in produzione con architettura *orchestrator-worker* e numeri concreti sul consumo di token.
- OpenAI, [*Multi-agent Architecture*](https://platform.openai.com/docs/guides/responses-multi-agent) e [*Agents SDK — Orchestration*](https://openai.github.io/openai-agents-python/orchestration/) — confronto tra *Manager / Agents as Tools* e *Handoffs*.
- Akshay Pachaar, [*Prompt → Context → Harness → Loop → Graph Engineering*](https://x.com/akshay_pachaar/article/2081089131808243999) — scala evolutiva a 5 livelli.
- DataCamp, [*What is Graph Engineering?*](https://www.datacamp.com/tutorial/graph-engineering-guide) — guida pratica al controllo di flusso esplicito con LangGraph.

### Framework ufficiali orientati ai grafi / workflow

- [LangGraph Documentation](https://langchain-ai.github.io/langgraph/) — `StateGraph`, archi condizionali e checkpointer per persistenza e ripresa.
- [Google ADK — Workflow Agents](https://adk.dev/agents/workflow-agents/) — composizione deterministica di `SequentialAgent`, `ParallelAgent` e `LoopAgent`.
- [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) *(e il predecessore [AutoGen `GraphFlow`](https://github.com/microsoft/autogen))* — dai grafi di controllo espliciti ai workflow tipizzati orientati al flusso dati (di particolare interesse anche per **.NET / C#**).
