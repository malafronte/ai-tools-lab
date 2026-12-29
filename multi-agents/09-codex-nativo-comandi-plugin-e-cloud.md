# 09 — OpenAI Codex (nativo): comandi, subagenti, plugin e Cloud vs Locale

Questa guida approfondisce le capacità **native** di **OpenAI Codex CLI** (senza `cxo`), seguendo lo stesso taglio pratico e didattico di [`07-antigravity-comandi-nativi-e-workflow.md`](./07-antigravity-comandi-nativi-e-workflow.md) e [`08-antigravity-cloud-vs-locale-e-costi.md`](./08-antigravity-cloud-vs-locale-e-costi.md). Per le estensioni aggiunte da `codex-orchestrator` (`cxo`), vedi il file separato [`10-codex-con-cxo-comandi-e-workflow.md`](./10-codex-con-cxo-comandi-e-workflow.md).

> **Nota sulle versioni**: Codex CLI evolve rapidamente; per l'elenco esatto disponibile nella tua build digita `/` dentro la TUI interattiva oppure esegui `codex --help` nel terminale.

---

## 1. Mappa dei comandi nativi di OpenAI Codex CLI

### Slash commands interattivi (TUI)

| Comando | Cosa fa | Quando usarlo |
| --- | --- | --- |
| **`/init`** | Inizializza la configurazione del repository o genera un file `AGENTS.md` di base | Primo avvio in un progetto nuovo o esistente |
| **`/plan`** | Chiede a Codex di redigere un piano passo-passo **prima** di modificare file | Modifiche multi-file o refactoring in cui vuoi approvare l'approccio in anticipo |
| **`/review`** | Esegue una code review delle modifiche locali o non committate cercando bug, edge case e regressioni | Prima di ogni commit o merge |
| **`/diff`** | Mostra il diff Git corrente inclusi i file non ancora tracciati | Controllo rapido di ciò che l'agente ha modificato |
| **`/compact`** | Riassume la cronologia della conversazione e libera token nella context window | Sessioni lunghe per evitare *context rot* e costi inutili |
| **`/model`** | Cambia modello a sessione aperta senza riavviare la CLI | Passare da un modello leggero a uno di ragionamento (o viceversa) |
| **`/permissions`** | Ispeziona o modifica regole di sandbox e policy di approvazione | Controllare cosa Codex può eseguire o modificare |
| **`/subagents`** | Elenca, ispeziona e permette di gestire i thread dei subagenti attivi | Durante l'esecuzione di task paralleli |
| **`/worktree`** | Gestisce Git worktree isolati direttamente dalla sessione | Lavorare su branch/esperimenti paralleli senza sporcare `main` |
| **`/plugins`** | Scopre, installa, attiva o disattiva plugin (bundle di skill + MCP + connettori) | Estendere Codex con flussi riutilizzabili |
| **`/mcp`** | Gestisce i server Model Context Protocol collegati alla sessione | Collegare tool o fonti esterne |
| **`/status`** | Mostra uso token, modello attivo e permessi correnti | Verificare lo stato prima o dopo un task pesante |

### Comandi CLI headless (automazione e script)

| Comando | Cosa fa | Caso d'uso tipico |
| --- | --- | --- |
| **`codex exec "<prompt>"`** | Esegue un singolo task in modo non interattivo ed esce al termine | Script shell, CI/CD, automazioni batch |
| **`codex exec --worktree "<prompt>"`** | Isola l'esecuzione headless in un Git worktree dedicato | Eseguire più worker in parallelo sullo stesso repository |
| **`codex exec --cloud "<prompt>"`** | Invia il task a un container isolato su **Codex Cloud** | Task lunghi che vuoi staccare dalla macchina locale |
| **`codex review`** | Avvia una revisione del diff rispetto alle regole del progetto (`AGENTS.md`) | Controlli qualità automatici pre-merge |

### Perché Codex non ha comandi come `/goal`, `/swarm`, `/teamwork`, `/boost` o `/run-workflow`

È una **scelta architetturale deliberata**, non una dimenticanza:

- **Antigravity (`agy`) è *batteries-included***: integra nel core modalità di orchestrazione di alto livello pronte all'uso (`/goal`, `/boost`, `/swarm`, `/teamwork`, `/run-workflow`).
- **OpenAI Codex CLI è *primitive-first* (minimalista e componibile)**: il core espone solo i mattoni fondamentali (`spawn_agent`, `wait_agent` / mailbox `v2`, `fork_turns="none"`, `.codex/agents/*.toml`, `AGENTS.md`, `codex exec`, `--worktree`, `SKILL.md` e `/plugins`), lasciando la topologia di orchestrazione al prompt o ai plugin esterni (come **`cxo`**, `oh-my-codex` o `codex-swarm`).

In pratica, ecco come si traducono i 5 comandi di Antigravity in Codex:

| Comando Antigravity | Equivalente in Codex **nativo** | Equivalente con **`cxo`** / plugin |
| --- | --- | --- |
| **`/goal`** | Prompt autonomo + `AGENTS.md` + `PLAN.md` | Modalità `full-until-blocked` + review indipendente (`fork_turns="none"`) (`cxo`) |
| **`/boost`** | Modello/effort di ragionamento più alto (`/model`) + `reviewer` con `fork_turns="none"` | `cxo route --escalate` (fascia `escalation`) + ruolo `review` (`cxo`) |
| **`/swarm`** | Più `spawn_agent` paralleli + `wait_agent` + `git worktree` manuali | `cxo worktree` paralleli + ondate `cxo plan-run` (oppure `codex-swarm` / `oh-my-codex`) |
| **`/teamwork`** | Solo composizione manuale multi-sessione | Coordinatori di fase (`delegationMode: "phase-coordinator"`, `maxDepth: 2`, `fork_turns="none"`) in `cxo` |
| **`/run-workflow`** | Script esterni in shell/Python che invocano `codex exec` | DAG JSON `cxo plan-run` (`validate`/`next`/`advance`) — oppure workflow esterni (es. LangGraph) |

Per il dettaglio completo della colonna di destra vedi [`10-codex-con-cxo-comandi-e-workflow.md`](./10-codex-con-cxo-comandi-e-workflow.md).

> **In sintesi — perché nascono plugin come `cxo`:** proprio perché Codex CLI (e in larga parte OpenCode) si ferma alle **primitive di base**, i plugin intra-harness come **`cxo`**, `oh-my-codex` o `codex-swarm` colmano il divario costruendo il **livello Graph governato** (DAG persistente cross-session, coordinatori di fase, anti-polling, lock sicuro dei worktree, routing multi-preset e dashboard dei costi). Al contrario, in **Antigravity** — che integra già il livello Graph nel core — i plugin come quelli in `agy/plugins/` svolgono soprattutto il ruolo di **ponti MCP cross-harness** per pilotare anche Codex e OpenCode da dentro Antigravity.

---

## 2. Subagenti, `AGENTS.md`, `config.toml`, Skill e Plugin nativi

### `AGENTS.md` e agenti custom `.codex/agents/*.toml`

- **`AGENTS.md`**: istruzioni persistenti lette nativamente da Codex a livello di repository (convenzioni, comandi di test come `dotnet test`, regole di *file ownership*).
- **`.codex/agents/*.toml`**: profili statici per ruoli specializzati. Due esempi essenziali:
  - `developer.toml` con `sandbox_mode = "workspace-write"` per sviluppare un singolo ticket;
  - `reviewer.toml` con `sandbox_mode = "read-only"` per audit indipendente senza rischio di scritture.

### Configurazione `multi_agent_v2` e prevenzione del polling (`wait_agent`)

In `~/.codex/config.toml` (o `.codex/config.toml`), conviene configurare `max_threads` e finestre di attesa lunghe per `wait_agent` (come spiegato in [`02-progetto-multi-ticket-e-worktree.md`](./02-progetto-multi-ticket-e-worktree.md)):

```toml
[agents]
max_threads = 4

[features.multi_agent_v2]
enabled = true
wait_agent_enabled = true
# La mailbox sveglia subito il parent appena un worker completa:
# timeout lunghi evitano risvegli a vuoto (polling) sui task lunghi.
min_wait_timeout_ms = 600000       # 10 minuti
default_wait_timeout_ms = 1500000  # 25 minuti
max_wait_timeout_ms = 3600000      # 1 ora
```

- Ricorda la distinzione tra **`fork_turns="none"`** (avvia il subagente con **contesto pulito**, fondamentale per un `reviewer` indipendente) e **`multi_agent_v2`** (abilita la delega annidata `Root → Coordinatore → Worker`).

### Skills (`SKILL.md`) e Plugins (`/plugins`)

- **Skills**: pacchetti di istruzioni basati su `SKILL.md` (standard *Agent Skills*, posizionati in `~/.agents/skills/` o nel repository) che insegnano flussi ripetibili.
- **Plugins**: pacchetti distribuibili che raggruppano più skill, server MCP e connettori. Per i principali plugin community multi-agente (`oh-my-codex`, `codex-swarm`, `Superpowers`) vedi [`05-ecosistema-plugin-opencode-codex-agy.md`](./05-ecosistema-plugin-opencode-codex-agy.md).

---

## 3. Esempi didattici concreti e riusabili sui 3 scenari operativi

### Scenario A — Prompt diretti (TUI e headless)

**1. Flusso guidato in TUI (`Plan → esecuzione → Diff → Review → Compact`):**

```text
/plan Aggiungi validazione della lunghezza massima (120 caratteri) e test xUnit in TaskStore.cs
```

Dopo l'approvazione e l'esecuzione:

```text
/diff
/review
/compact
```

**2. Cambio modello al volo per un bug complesso:**

```text
/model
```
Seleziona un modello di ragionamento più capace, poi invia:

```text
Analizza perché TaskStore.cs può generare race condition con due POST simultanei in ASP.NET Core (.NET 11), proponi la correzione minima e aggiungi un test di concorrenza in TaskStoreTests.cs.
```

**3. Automazione headless da terminale (locale e cloud):**

```sh
# Locale non interattivo
codex exec "Aggiungi la validazione Title (1..120) in src/TaskBoard.Api/Services/TaskStore.cs, aggiungi i test xUnit in tests/TaskBoard.Tests/TaskStoreTests.cs ed esegui dotnet test."

# Code review pre-merge rispetto a AGENTS.md
codex review

# Esecuzione su Codex Cloud (senza file locali non committati)
codex exec --cloud "Aggiungi i test unitari mancanti su TaskStore.cs ed esegui dotnet test."
```

### Scenario B — Esecuzione di un dossier (senza `cxo`)

Copia e incolla in una chat Codex dentro la cartella del dossier (demo completa: [`examples/codex-native-web-dossier/`](./examples/codex-native-web-dossier/README.md)):

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 / net11.0)
seguendo il dossier presente nella cartella corrente.

Ordine di lettura obbligatorio:
1. README.md
2. 01-SPEC.md
3. 02-TICKET.md
4. 03-COLLAUDO.md
5. AVANZAMENTO.md

Regole operative:
- Resti l'unico writer di AVANZAMENTO.md (aggiornalo a fine ondata).
- Esegui T-01 in sequenza, poi lancia T-02 (TaskEndpoints.cs) e T-03 (wwwroot/*)
  in parallelo tramite spawn_agent rispettando la file ownership esclusiva.
- Anti-polling: fai una sola attesa wait_agent per ondata con timeout congruo.
- Dopo T-04 e `dotnet test` verde, avvia il revisore su T-05 con `fork_turns="none"`
  in sola lettura e scrivi REVIEW-REPORT.md (max 2 round di fix).
- Non eseguire `git commit` né `git push`.
```

**Prompt di ripresa cross-session** (in una nuova chat, se la precedente si è interrotta):

```text
Leggi AVANZAMENTO.md, 02-TICKET.md e `git status`, poi riprendi esattamente dal
primo ticket non completato rispettando le regole anti-polling e la file ownership.
```

### Scenario C — Graph Engineering leggero (senza `cxo`)

Demo completa: [`examples/codex-native-web-graph/`](./examples/codex-native-web-graph/TUTORIAL.md).

**1. Esempio riusabile di agente revisore in sola lettura (`.codex/agents/reviewer.toml`):**

```toml
name = "reviewer"
description = "Revisore indipendente read-only per progetti ASP.NET Core (.NET 11)."
sandbox_mode = "read-only"
developer_instructions = """
Non modificare alcun file. Verifica la codebase rispetto ai criteri AC-01..AC-06
in SPEC.md controllando validazione input, thread-safety, codici HTTP Minimal API,
escape anti-XSS in wwwroot/app.js e copertura dei test xUnit.
Restituisci: esito (approved/changes_requested), difetti bloccanti e bozza REVIEW-REPORT.md.
"""
```

**2. Script di *fan-out / fan-in* con `git worktree` e `codex exec` paralleli (dopo il commit di `T-01` su `main`):**

```sh
# Fan-out: crea due worktree isolati dallo stesso commit base
git worktree add .worktrees/T-02 -b task/T-02 main
git worktree add .worktrees/T-03 -b task/T-03 main

# Esecuzione parallela (due terminali separati o job background)
codex exec -C .worktrees/T-02 "Leggi SPEC.md e implementa solo T-02 (Endpoints/TaskEndpoints.cs, tests/TaskBoard.Tests/TaskApiTests.cs) in .NET 11 e committa su task/T-02."
codex exec -C .worktrees/T-03 "Leggi SPEC.md e implementa solo T-03 (src/TaskBoard.Api/wwwroot/index.html, styles.css, app.js) e committa su task/T-03."

# Fan-in: merge ordinato, verifica deterministica, review e cleanup
git merge --no-ff task/T-02 -m "feat(api): implementa endpoint Minimal API T-02"
git merge --no-ff task/T-03 -m "feat(ui): implementa bacheca Kanban T-03"
dotnet test
codex review
git worktree remove .worktrees/T-02
git worktree remove .worktrees/T-03
```

---

## 4. Codex Cloud vs Locale e modello di costi/quote

> **Avvertenza sui prezzi:** listini, limiti e disponibilità dei piani cambiano nel tempo. Verifica sempre i dettagli aggiornati sulle pagine ufficiali OpenAI prima di dimensionare un team o un budget.

### Locale vs Codex Cloud

| Dimensione | Esecuzione **Locale** (CLI / IDE / Desktop) | **Codex Cloud** (`codex exec --cloud`, web, PR review) |
| --- | --- | --- |
| **Ambiente di esecuzione** | La tua macchina fisica | Container cloud isolati gestiti da OpenAI |
| **File non committati / DB / `.env` locali** | **Accesso diretto** | **Non visibili** (solo ciò che è nel repository remoto) |
| **Continuità a PC spento** | No | **Sì** (run asincrone in background e review automatiche su PR) |
| **Impatto sul consumo** | Più contenuto per query brevi e interattive | **Più alto per turno** (avvio container + contesto repository più ampio) |

### Piani e modalità di fatturazione

- **Abbonamenti ChatGPT (quota condivisa tra ChatGPT e Codex):**
  - **Free** (`$0/mese`): accesso minimo, **senza Codex Cloud**.
  - **Go** (`~$8/mese`): uso occasionale leggero.
  - **Plus** (`~$20/mese`): base sviluppatore con CLI, IDE, web e funzioni cloud base; finestre mobili 5 ore e settimanali.
  - **Pro** (`~$100–$500/mese`, tier 5× / 20×): capacità molto maggiore per uso quotidiano intensivo e modelli di ragionamento superiori.
  - **Business / Enterprise**: seat aziendali con pool di crediti, SSO e controlli privacy dedicati.
- **Crediti di overage**: al raggiungimento del tetto della finestra inclusa su piani idonei, è possibile attingere a **crediti** scalati in base al modello (input, cached input, output).
- **OpenAI API key (alternativa pay-as-you-go)**: autenticando Codex CLI con una API key, i limiti dell'abbonamento ChatGPT vengono aggirati e ogni token viene fatturato a consumo puro (ideale per CI/CD e automazioni condivise).

```mermaid
flowchart TD
    Q1{"Ti servono DB locali, .env, file non committati o debug interattivo?"}
    Q1 -->|"Sì"| L["Codex Locale (CLI / IDE / --worktree)"]
    Q1 -->|"No"| Q2{"Vuoi review automatiche su PR o task lunghi a PC spento?"}
    Q2 -->|"Sì"| C["Codex Cloud (codex exec --cloud)"]
    Q2 -->|"No"| L
```
