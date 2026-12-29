# 06 — Graph Engineering esplicito vs Piano di lavoro a dossier leggero

Una volta chiarito come funzionano gli orchestratori, la scelta pratica più importante è: **serve davvero un grafo esplicito in codice/JSON, oppure basta un piano di lavoro strutturato in Markdown (*dossier leggero*)?**

Questa pagina mette a confronto i due approcci su **TaskBoard Mini**, considerando **effort umano**, **effort degli agenti** e **consumo di token** su tutte e **8** le demo in [`examples/README.md`](./examples/README.md).

---

## 1. Due paradigmi a confronto

| Dimensione | Piano a dossier leggero (`README`, `PROMPT-AVVIO`, `01-SPEC`, `02-TICKET`, `03-COLLAUDO`, `AVANZAMENTO`) | Graph Engineering esplicito (`workflow.py`, `plan-run` JSON, `StateGraph`) |
| --- | --- | --- |
| **Dove sta il flusso di controllo** | Nel mandato testuale (`PROMPT-AVVIO.md`) e nella disciplina dell'orchestratore | In codice o schema verificabile (`workflow.py`, `.orchestrator/plans/*.json`) |
| **Stato cross-session** | `AVANZAMENTO.md` leggibile da umani e agenti (aggiornato dal Root) | Variabili tipizzate / `.state.json` scritto in modo atomico |
| **Validazione dipendenze e cicli** | Manuale (a occhio umano) | Automatica (es. `detectCycle` e `parallelConflicts` in `plan-run.mjs`) |
| **Contratti di uscita tra nodi** | Convenzione nel prompt | Schemi JSON obbligatori (`finish` / `phase-report.json`) |
| **Flessibilità in corsa** | **Altissima**: basta modificare una riga Markdown | **Media**: richiede aggiornare lo schema/script e rivalidare |
| **Riusabilità su più progetti** | Media (copia-incolla del dossier) | **Alta**: lo stesso grafo gira identico su input diversi |

---

## 2. Effort umano (prima, durante e nel tempo)

| Fase | Piano a dossier leggero | Graph Engineering esplicito |
| --- | --- | --- |
| **Setup iniziale** | **Basso (10–20 min)**: bastano specifica, tabella ticket e criteri di collaudo | **Medio-alto (30–90 min)**: devi progettare nodi, schemi JSON, gestione workspace effimeri o `plan-run` JSON e guardie anti-loop |
| **Supervisione durante l'esecuzione** | **Bassa**, ma richiede un controllo finale più attento su `AVANZAMENTO.md` perché il rispetto delle fasi dipende dal modello | **Minima**: il grafo blocca errori strutturali, limiti di round, budget e file sovrapposti prima che si propaghino |
| **Modifiche a metà lavoro** | **Immediate**: cambi `02-TICKET.md` e avvisi il Root | **Più rigide**: adatti codice/JSON e riparti dallo stato coerente |
| **Manutenzione / riuso** | Conviene per **progetti *one-shot*** (una feature, un refactor, una migrazione singola) | Conviene per **workflow ripetibili** (pipeline di generazione, audit ricorrenti, release automatiche) |

---

## 3. Effort degli agenti e consumo di token (confronto degli 8 scenari demo)

> **Nota di trasparenza**: i moltiplicatori indicati sotto sono **ordini di grandezza indicativi** rispetto a un singolo agente sequenziale che implementa TaskBoard Mini da capo a fondo (`1×`), **non** misurazioni di fatturazione esatte. Il costo reale dipende molto dal **modello assegnato a ciascun ruolo** (non solo dal numero totale di token).

| Demo | Paradigma | Overhead iniziale (bootstrap) | Rischio turni extra / polling | Moltiplicatore token indicativo | Impatto sul costo economico reale |
| --- | --- | --- | --- | --- | --- |
| [`agy-web-dossier`](./examples/agy-web-dossier/README.md) | Dossier | Medio (lettura 5 file `.md` + aggiornamento `AVANZAMENTO.md`) | Basso (wakeup reattivo push) | **~3×–6×** | **Basso-medio** se i subagenti usano `flash` e il Root resta snello |
| [`opencode-web-dossier`](./examples/opencode-web-dossier/README.md) | Dossier | Medio (lettura 5 file `.md`) | **Minimo** (child session push, zero polling) | **~3×–6×** | **Basso** con routing multi-provider (modello economico sui task semplici) |
| [`codex-native-web-dossier`](./examples/codex-native-web-dossier/README.md) | Dossier | Medio (lettura 5 file `.md`) | **Medio-alto** senza timeout lunghi su `wait_agent` | **~4×–8×** | **Medio-alto** (tutto gira sui modelli Codex configurati, senza routing economico automatico) |
| [`codex-cxo-web-dossier`](./examples/codex-cxo-web-dossier/README.md) | Dossier + `cxo` | Medio-basso (grazie a `--compact` e `AVANZAMENTO.md`) | **Basso** (anti-polling + `--compact`) | **~3×–6×** | **Basso** con `hybrid`/`external` (worker economici sul semplice, costi misurati in dashboard) |
| [`agy-web-graph`](./examples/agy-web-graph/TUTORIAL.md) | Graph (`run_workflow`) | **Basso** (il codice Python non carica il dossier nel prompt del Root) | **Minimo** (`parallel` + `with_budget` + schema `finish`) | **~4×–8×** *(payload `files` inline su `share`)* | **Basso-medio** (`flash`/`flash_lite` sui nodi meccanici, tetto rigido su token/agenti) |
| [`opencode-web-graph`](./examples/opencode-web-graph/TUTORIAL.md) | Graph (`PLAN.json` + `.opencode/agents/`) | **Basso-medio** (`PLAN.json` strutturato + agenti compatti) | **Minimo** (wakeup push nativo + `reviewer` con `edit: deny`) | **~3×–6×** | **Basso** con modelli economici per `developer` (ma senza dashboard costi integrata) |
| [`codex-native-web-graph`](./examples/codex-native-web-graph/TUTORIAL.md) | Graph leggero (convenzioni) | Medio (`AGENTS.md` + `PLAN.md` + TOML) | **Medio** (dipende da `wait_agent` e disciplina prompt) | **~4×–8×** | **Medio-alto** (nessun routing economico automatico né limiti nativi sui retry) |
| [`codex-web-graph`](./examples/codex-web-graph/TUTORIAL.md) | Graph (`cxo plan-run`) | **Basso** (`--compact` taglia 60–97% dei byte CLI) | **Minimo** (ondata deterministica + `recommendedRoute` + `--write-state`) | **~3×–6×** | **Ottimo**: unisce affidabilità strutturale del DAG, worktree isolati e delega economica misurata |

**La distinzione chiave (token vs costo):** un'orchestrazione ben progettata consuma *più token* di un singolo agente (per via dei brief e delle verifiche indipendenti), ma può **costare meno** in quota/budget quando sposta il lavoro voluminoso su modelli veloci ed economici (`flash`, `flash_lite`, DeepSeek Flash) e mantiene pulito il contesto del coordinatore.

---

## 4. Come scegliere nella pratica

```mermaid
flowchart TD
    Q1{"Quanti file o ticket ha il lavoro?"}
    Q1 -->|"1-2 file, lineare"| S["Agente singolo (nessuna orchestrazione)"]
    Q1 -->|"5-20 ticket, progetto one-shot"| D["Piano a dossier leggero (README + 01-SPEC + 02-TICKET + AVANZAMENTO)"]
    Q1 -->|"Workflow ripetibile, compliance o team grandi"| G["Graph Engineering esplicito (run_workflow / cxo plan-run / LangGraph)"]
```

- **Usa un solo agente** per bugfix, singole funzioni o esplorazioni rapide.
- **Usa un dossier leggero** per quasi tutti i progetti *one-shot* da 5–20 ticket: massimo rendimento con minimo attrito umano.
- **Passa al Graph Engineering esplicito** quando devi ripetere il flusso molte volte, imporre contratti JSON verificati dal codice, garantire zero cicli o applicare limiti rigidi di budget/retry.

---

## 5. Prova tutte e 8 le demo

Tutte le varianti condividono la stessa specifica (`TaskBoard Mini`) in [`examples/README.md`](./examples/README.md).
