# 12 — Claude Code: comandi nativi, Subagents, Agent Teams ed esempi didattici

Questa guida approfondisce gli **strumenti nativi** di **Claude Code** (`claude` CLI, estensioni IDE e sessioni web/cloud) basandosi sulla documentazione ufficiale (`code.claude.com/docs`): **slash commands**, **flag CLI**, **Subagents** vs **Agent Teams**, **Hooks**, **Skills**, **Plugins** e **ricette concrete** per eseguire task singoli, dossier strutturati e grafi espliciti di *Graph Engineering* sullo stack **ASP.NET Core Minimal API · `.NET 11`**.

> **File di istruzioni di progetto (`CLAUDE.md`)**: in Claude Code il contesto persistente del repository risiede in **`CLAUDE.md`** (equivalente concettuale di `AGENTS.md` negli altri harness). Viene caricato automaticamente all'avvio della sessione per fissare convenzioni, comandi di build/test (`dotnet build`, `dotnet test`), vincoli di architettura e regole di sicurezza.

---

## 1. Mappa completa dei comandi nativi (`slash commands`) e dei flag CLI

### Slash commands in sessione interattiva (TUI)

| Comando | Cosa fa | Quando usarlo |
| --- | --- | --- |
| **`/clear`** | Azzeramento completo della cronologia della conversazione corrente | Quando cambi task o argomento per non trascinare contesto irrilevante |
| **`/compact`** | Riassume la cronologia in un checkpoint compatto, liberando *context window* | Nelle sessioni lunghe, tra una macro-fase e l'altra, per evitare *context rot* e ridurre la spesa token |
| **`/cost`** | Mostra il consumo live di token e la **stima del costo** della sessione corrente | Prima e dopo deleghe pesanti (subagenti o Agent Teams) per tenere sotto controllo il budget |
| **`/agents`** | Apre la vista di ispezione e gestione dei subagenti definiti e di quelli in esecuzione in background | Per verificare lo stato dei worker delegati o creare/controllare profili agente |
| **`/mcp`** | Elenca i server MCP configurati, lo stato di connessione e i tool esposti | Per diagnosticare integrazioni MCP `stdio` locali o remote |
| **`/<nome>`** *(Custom Commands)* | Esegue un comando personalizzato definito come file Markdown in **`.claude/commands/<nome>.md`** | Per trasformare prompt ricorrenti (audit `.NET`, checklist PR, collaudo) in scorciatoie ripetibili |

### Flag CLI chiave per automazione, isolamento e parallelismo

| Flag / Comando CLI | Cosa fa | Nota pratica |
| --- | --- | --- |
| **`claude -p "<prompt>"`** | Modalità **headless / print** non interattiva: esegue il prompt, stampa il risultato e termina con exit code | Fondamentale in script Bash/PowerShell, pipeline CI/CD e grafi deterministici esterni |
| **`--worktree <nome>`** | Avvia Claude Code in un **Git worktree isolato** (branch e directory dedicati) | Evita collisioni di file quando lanci più sessioni `claude` in parallelo sullo stesso repository |
| **`--bare`** | Salta l'*auto-discovery* automatica di configurazioni e contesto non essenziali | Riduce latenza e overhead quando invochi `claude -p` in script rapidi e deterministici |
| **`--bg` / `--background`** | Avvia il task/sessione in background | Utile per non bloccare il terminale durante operazioni lunghe |
| **`--append-system-prompt "<testo>"`** | Aggiunge istruzioni di sistema alla sessione principale senza sovrascrivere quelle di base | Utile per iniettare vincoli temporanei di una singola esecuzione scriptata |
| **`--append-subagent-system-prompt "<testo>"`** | Aggiunge istruzioni di sistema ai **subagenti** invocati nella sessione | Comodo per imporre regole comuni (es. lingua italiana, vincoli di sicurezza) a tutti i worker |

---

## 2. Confronto diretto delle modalità di orchestrazione in Claude Code

In Claude Code non esiste una sola modalità multi-agente: si sceglie tra **cinque livelli distinti** in base a quanti agenti servono, a come devono parlarsi e al grado di determinismo richiesto.

| Modalità | Quanti agenti in parallelo? | Struttura di coordinamento | Isolamento | Orizzonte tipico |
| --- | --- | --- | --- | --- |
| **Agente singolo + `CLAUDE.md`** | **1 agente** | Loop diretto nella sessione principale | Nessuno (working tree corrente) | Secondi – minuti |
| **Subagents nativi** (`.claude/agents/*.md`) | **1 parent + `N` subagenti gerarchici** *(built-in, attivi di default)* | Delega gerarchica: ogni subagente restituisce **solo un riepilogo** al parent (nessuna chat peer-to-peer) | **Context window isolata** + opzione `isolation: worktree` + tool ristretti | Minuti – ore |
| **Agent Teams** *(sperimentale, opt-in)* | **1 team lead + `N` teammate nominati** *(sessioni parallele)* | **Task list condivisa + messaggistica peer-to-peer** tra teammate | Sessioni separate su ruoli/aree assegnate *(moltiplica rapidamente i token)* | Decine di minuti – ore |
| **Hooks + Skills + Plugins** | Non crea parallelismo da solo *(si combina con subagenti/team)* | **Hooks** deterministici su eventi di ciclo di vita + **Skills** riusabili (`context: fork`) + **Plugins** distribuibili | Esecuzione esterna deterministica per gli Hook; contesto isolato opzionale per le Skill | Trasversale a tutti i task |
| **Orchestrazione esterna headless** (`claude -p` + `--worktree`) | **Esattamente `N` processi** controllati dallo script | **DAG esplicito** in PowerShell/Bash/Python con controllo exit code e merge manuale/scriptato | **Processi OS + Git worktree** completamente separati | Minuti – ore (anche CI/CD) |

### Use case specifici per ciascuna modalità

#### Agente singolo + `CLAUDE.md` — velocità e minimo overhead
- Correggere un bug localizzato o aggiungere una validazione su uno o due file `.cs`.
- Rispondere a domande mirate sull'architettura di `TaskBoard Mini`.
- Scrivere o aggiornare test unitari xUnit puntuali con `dotnet test`.
- *Quando NON usarla:* quando il task coinvolge molti file indipendenti, letture massive che inquinano il contesto o richiede una review indipendente non influenzata dall'autore del codice.

#### Subagents nativi — delega gerarchica con riepilogo pulito
I **Subagents** sono il meccanismo predefinito e più efficiente di Claude Code per il lavoro multi-agente. Ogni subagente gira nella propria *context window*, può avere **tool limitati** (es. sola lettura) e **torna al parent soltanto il riepilogo finale**, proteggendo la conversazione principale dal rumore dei log di build, test o esplorazione.

- Esplorare il repository senza riempire la context window del parent con decine di file letti.
- Lanciare una **review indipendente in sola lettura** (`.claude/agents/reviewer.md`) sul diff prodotto da un altro agente.
- Implementare due ticket paralleli su file disgiunti usando **`isolation: worktree`**.
- Eseguire suite di verifica ripetitive (`dotnet build`, `dotnet test`) e riportare solo i fallimenti rilevanti.
- *Quando NON usarla:* quando i worker devono **discutere e negoziare scelte architetturali tra loro** durante l'esecuzione (in quel caso servono gli Agent Teams).

#### Agent Teams *(sperimentale — `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`)*
Gli **Agent Teams** abilitano un'architettura multi-sessione vera e propria: un **team lead** coordina più **teammate nominati** che lavorano in parallelo con una **task list condivisa** e la possibilità di **inviarsi messaggi peer-to-peer** direttamente.

- Grandi feature multi-strato (backend Minimal API + frontend + contratti condivisi + suite test) in cui i teammate devono coordinarsi mentre avanzano.
- Analisi comparative/avversariali in cui più teammate esplorano ipotesi concorrenti sullo stesso bug e si scambiano prove.
- *Quando NON usarla:* per task piccoli o puramente meccanici. Ogni teammate è una sessione completa e la messaggistica peer-to-peer **moltiplica molto rapidamente il consumo di token** rispetto ai Subagents con riepilogo.

#### Hooks + Skills + Plugins — garanzie deterministiche e riusabilità
- **Hooks** (livello *Harness Engineering*): script deterministici eseguiti automaticamente su eventi del ciclo di vita (pre-tool, post-edit, cambio directory, idle). Servono per **imporre** lint, formattazione, test o blocchi di sicurezza senza affidarsi alla "buona volontà" del modello.
- **Skills** (`SKILL.md` con frontmatter YAML): procedure specialistiche caricabili su richiesta, con supporto a `allowed-tools` e `context: fork` per girare in contesto isolato.
- **Plugins**: pacchetti distribuibili che raggruppano insieme skill, subagenti, hook, comandi custom e server MCP.
- *Quando NON usarla:* non sostituiscono la decomposizione del problema; vanno usati *attorno* a un agente singolo, ai subagenti o ai team.

#### Orchestrazione esterna headless (`claude -p` + `--worktree`)
- Eseguire pipeline CI/CD o DAG ripetibili in cui **ordine di esecuzione, tentativi massimi e condizioni di arresto** devono stare nel codice (Bash/PowerShell/Python) e non nel ragionamento del modello.
- Isolare in modo rigido più worker paralleli su Git worktree separati con exit code verificabile a ogni passo.
- *Quando NON usarla:* per lavoro esplorativo interattivo *una tantum* dove scrivere e mantenere uno script costa più del task stesso.

---

## 3. Estensibilità pratica: `CLAUDE.md`, Subagents, Skills e Hooks

### A. Subagente revisore in sola lettura — `.claude/agents/reviewer.md`

I subagenti si definiscono in **`.claude/agents/*.md`** (progetto) oppure **`~/.claude/agents/*.md`** (utente) con frontmatter YAML. Limitando esplicitamente `tools`, il revisore non può modificare i file neppure per errore:

```markdown
---
name: reviewer
description: Revisore indipendente in sola lettura per codice C#/.NET 11, test xUnit e sicurezza.
tools: Read, Grep, Glob
---

Sei un revisore tecnico indipendente. Non puoi modificare file.

Verifica il codice rispetto a:
1. Aderenza alla specifica e completezza dei requisiti.
2. Bug logici, gestione errori, nullability e thread-safety in Minimal API.
3. Qualità e copertura dei test xUnit.
4. Assenza di segreti, path assoluti locali o codice morto.

Restituisci al parent un riepilogo conciso con:
- Verdetto finale: APPROVATO oppure MODIFICHE RICHIESTE.
- Elenco puntato di eventuali problemi (file, riga, causa, correzione consigliata).
```

### B. Subagente implementatore isolato in worktree — `.claude/agents/developer.md`

```markdown
---
name: developer
description: Implementatore per singoli ticket isolati su file disgiunti in Git worktree dedicato.
isolation: worktree
tools: Read, Write, Edit, Bash, Grep, Glob
---

Lavora esclusivamente sui file indicati dal ticket assegnato.
Al termine:
1. Esegui `dotnet test`.
2. Restituisci al parent un riepilogo breve con i file modificati, l'esito dei test ed eventuali rischi aperti.
```

### C. Skill riutilizzabile in contesto isolato — `.claude/skills/dotnet-verify/SKILL.md`

```markdown
---
name: dotnet-verify
description: Esegue build e test .NET 11 riportando solo errori e diagnostiche utili.
allowed-tools: Bash, Read, Grep
context: fork
---

Esegui in sequenza `dotnet build --no-restore` e `dotnet test --no-build`.
Se tutti i test passano, rispondi con un riepilogo di 2 righe.
In caso di errore, estrai solo il file, la riga, il messaggio del compilatore/test e la causa più probabile.
```

### D. Hook deterministici (*Harness Engineering* puro)

A differenza di una riga nel prompt (`"ricordati di lanciare dotnet test"`), un **Hook** gira **fuori dal modello**, come codice deterministico dell'harness, su eventi del ciclo di vita (es. prima di eseguire un tool, dopo una modifica a un file `.cs` o quando l'agente passa in stato *idle*). Esempi pratici:

- **Pre-tool guard**: bloccare comandi distruttivi o `git push` non autorizzati prima ancora che vengano eseguiti.
- **Post-edit check**: eseguire automaticamente `dotnet format --verify-no-changes` o un controllo rapido sui file `.cs` appena toccati.
- **Idle / completion gate**: assicurarsi che la suite `dotnet test` sia verde prima di accettare la chiusura del turno.

Questo incarna esattamente il passaggio dal livello **Prompt Engineering** (sperare che il modello ricordi) al livello **Harness Engineering** (garantire la regola tramite codice).

---

## 4. Come applicare Claude Code sui 3 scenari operativi (esempi pronti `.NET 11`)

Gli esempi seguenti usano **TaskBoard Mini**, una bacheca Kanban didattica con backend **ASP.NET Core Minimal API (`net11.0`)**, test **xUnit (`dotnet test`)** e frontend statico in `wwwroot/`.

### Scenario A — Singolo prompt (TUI, comando custom o `claude -p`)

#### 1. Sessione interattiva TUI
Avvia `claude` nella root del progetto (dove è presente `CLAUDE.md`) e invia un prompt mirato:

```text
In TaskBoard Mini (.NET 11 Minimal API), aggiungi la validazione sul campo Title
negli endpoint POST /api/tasks e PUT /api/tasks/{id} (non vuoto, max 120 caratteri),
restituendo HTTP 400 ProblemDetails in caso di errore.
Aggiungi i relativi test xUnit e verifica con dotnet test.
```

Al termine, controlla la spesa con **`/cost`**. Se devi proseguire con un altro task sullo stesso repo, esegui **`/compact`** (se vuoi tenere un riassunto) oppure **`/clear`** (se il nuovo task è indipendente).

#### 2. Comando custom — `.claude/commands/dotnet-audit.md`
Una volta salvato, puoi invocarlo in TUI semplicemente scrivendo **`/dotnet-audit`**:

```markdown
Analizza il progetto .NET 11 corrente senza modificare alcun file:
1. Controlla endpoint Minimal API, codici HTTP restituiti e validazione input.
2. Verifica eventuale codice duplicato o problemi di thread-safety nello store in memoria.
3. Esegui `dotnet test` e segnala test mancanti sui casi limite.
Restituisci una tabella sintetica ordinata per priorità.
```

#### 3. Esecuzione one-shot headless da terminale

```bash
claude -p --bare "Esegui dotnet test nel repository corrente e riassumi eventuali fallimenti in massimo 10 righe."
```

---

### Scenario B — Piano di lavoro a dossier leggero

Struttura minima del dossier nella root del progetto:

- `README.md` — obiettivi e comandi rapidi (`dotnet run`, `dotnet test`).
- `01-SPEC.md` — contratto API (`/api/tasks`), modello dati e regole UI.
- `02-TICKET.md` — elenco dei 5 ticket (`T-01..T-05`) con **file ownership disgiunta**.
- `03-COLLAUDO.md` — criteri oggettivi di accettazione e smoke test finali.
- `AVANZAMENTO.md` — log unico di stato (aggiornato **solo** dal parent).

Prompt operativo da lanciare in Claude Code:

```text
Leggi README.md, 01-SPEC.md, 02-TICKET.md, 03-COLLAUDO.md e AVANZAMENTO.md.
Agisci come coordinatore unico e unico writer di AVANZAMENTO.md:

1. Esegui sequenzialmente T-01 (solution .NET 11, modello e TaskStore).
2. Quando T-01 passa dotnet build, lancia in parallelo due subagenti `developer`
   con isolation: worktree:
   - T-02: solo endpoint Minimal API (file backend assegnati in 02-TICKET.md).
   - T-03: solo UI statica in wwwroot/.
3. Integra entrambi i rami, esegui T-04 (Program.cs + test E2E) e verifica dotnet test.
4. Lancia il subagente `reviewer` (sola lettura) per T-05: se non restituisce APPROVATO,
   applica al massimo 2 round di fix e riesegui dotnet test.
5. Aggiorna AVANZAMENTO.md con lo stato finale di ogni ticket e poi usa /cost per riportare
   il riepilogo di utilizzo della sessione.
```

Qui i subagenti con `isolation: worktree` impediscono collisioni tra `T-02` e `T-03`, mentre il parent resta pulito perché riceve soltanto i riepiloghi e non i log completi dei singoli tentativi.

---

### Scenario C — Graph Engineering e multi-agente strutturato

#### Opzione C1 — Agent Teams (coordinamento peer-to-peer sperimentale)

Attiva la funzionalità prima di avviare la sessione:

```bash
# Linux / macOS
export CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1
claude

# Windows PowerShell
$env:CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = "1"
claude
```

Prompt strutturato per il **team lead**:

```text
Crea un Agent Team per completare TaskBoard Mini (.NET 11 Minimal API) secondo 01-SPEC.md e 02-TICKET.md:
- Teammate "backend": possiede solo i file C# di modello, TaskStore e endpoint Minimal API.
- Teammate "frontend": possiede solo wwwroot/ (HTML/CSS/JS vanilla) e si coordina direttamente
  con "backend" per confermare esattamente payload JSON e codici HTTP.
- Teammate "qa": scrive e mantiene i test xUnit in tests/ e segnala subito a "backend"
  o "frontend" eventuali discrepanze rispetto a 01-SPEC.md.

Vincoli:
- Nessun teammate modifica file fuori dalla propria ownership.
- Chiudi solo quando dotnet test è completamente verde e tutti i criteri di 03-COLLAUDO.md risultano verificati.
```

#### Opzione C2 — DAG deterministico esterno (`claude --worktree` + `claude -p`)

Quando vuoi **garanzie deterministiche massime** (zero fiducia nella memoria del modello per il grafo, exit code verificati dall'OS, massimo 2 round di review), puoi orchestrare Claude Code da uno script esterno. Ecco uno schema eseguibile in Bash:

```bash
#!/usr/bin/env bash
set -euo pipefail

# Fase 1 — T-01 sequenziale (fondamenta .NET 11)
claude -p "Implementa T-01 secondo 01-SPEC.md e 02-TICKET.md. Esegui dotnet build."

# Fase 2 — Fan-out parallelo su Git worktree isolati (T-02 || T-03)
claude --worktree t02-api -p "Implementa solo T-02 (endpoint Minimal API). Esegui dotnet build." &
PID_T02=$!

claude --worktree t03-ui -p "Implementa solo T-03 (wwwroot/ HTML/CSS/JS)." &
PID_T03=$!

# Fan-in: attendi il completamento di entrambi i rami
wait "$PID_T02" "$PID_T03"

# Fase 3 — Merge, integrazione T-04 e collaudo deterministico
git merge --no-edit t02-api t03-ui
claude -p "Completa T-04 integrando Program.cs e test xUnit. Esegui dotnet test."
dotnet test

# Fase 4 — T-05 review loop in sola lettura (max 2 round)
for round in 1 2; do
  review=$(claude -p "Agisci come revisore in sola lettura su TaskBoard Mini. Rispondi esattamente APPROVATO oppure MODIFICHE RICHIESTE seguito dall'elenco dei problemi.")
  echo "=== Review round $round ==="
  echo "$review"
  if echo "$review" | grep -q "^APPROVATO"; then
    break
  fi
  if [ "$round" -eq 2 ]; then
    echo "Review non approvata dopo 2 round: intervento umano richiesto." >&2
    exit 1
  fi
  claude -p "Risolvi i problemi segnalati in questa review e riesegui dotnet test: $review"
  dotnet test
done
```

> Nota pratica: prima di lanciare lo script in parallelo, assicurati che i branch/worktree creati da `--worktree` corrispondano ai nomi usati nel `git merge` (oppure leggi dinamicamente il nome del branch del worktree creato). Esegui sempre uno dry-run su un repository di prova.

---

## 5. Matrice rapida di scelta e filosofia rispetto agli altri harness

| Scenario | Scelta consigliata in Claude Code |
| --- | --- |
| Bug puntuale o modifica su 1–2 file | **Agente singolo + `CLAUDE.md`** |
| Task ricorrente (audit, checklist, lint prompt) | **Custom Command** (`.claude/commands/*.md`) o **Skill** (`SKILL.md`) |
| Regola obbligatoria che non deve mai fallire | **Hook deterministico** |
| Dossier con 5–20 ticket e file disgiunti | **Subagents** con `isolation: worktree` + revisore read-only |
| Feature complessa con dialogo continuo tra ruoli | **Agent Teams** *(opt-in sperimentale, monitorare `/cost`)* |
| DAG ripetibile / CI-CD con exit code rigidi | **Script esterno** con `claude -p` + `--worktree` |

### Dove si colloca Claude Code rispetto ad Antigravity, Codex e OpenCode

> **Nota — *Batteries-included* o *primitive-first*?**
> Sul fronte multi-agente **Claude Code ha un approccio ibrido ("*primitive-first* evoluto")**, a metà strada tra Codex/OpenCode e Antigravity:
> - **Dove è *batteries-included*:** integra nativamente nel core i **Subagents con riepilogo isolato** e **`isolation: worktree`**, gli **Hooks deterministici** (+ **Skills** e **Plugins**) e gli **Agent Teams** *(opt-in sperimentale)* con *team lead*, task list condivisa e messaggistica *peer-to-peer*. Per la maggior parte dei dossier quotidiani e delle review indipendenti non serve installare orchestratori esterni.
> - **Dove resta *primitive-first*:** non include un **motore DAG persistente** né un linguaggio di workflow programmatico nativo (come `run_workflow` in Antigravity o `cxo plan-run` su Codex), né modalità preconfezionate distinte per tipo di campagna (`/boost` vs `/teamwork`). Quando servono grafi deterministici, budget codificati e retry meccanici ci si appoggia a `PLAN.json`/`PLAN-STATE.json`, a plugin oppure a script esterni con `claude -p` e `--worktree`.

| Harness | Posizionamento sul multi-agente | Sintesi |
| --- | --- | --- |
| **Google Antigravity (`agy`)** | **Fortemente *batteries-included*** | Modalità di orchestrazione complete nel core (`/goal`, `/boost`, `/swarm`, `/teamwork`, `/run-workflow` in Python). |
| **Claude Code** | **Ibrido (*primitive-first* evoluto)** | Core solido su **Subagents isolati + `isolation: worktree` + Hooks**, più **Agent Teams** (opt-in sperimentale); niente motore DAG/workflow integrato. |
| **OpenCode** | ***Primitive-first* modulare** | Child session asincrone *push*, agenti custom e permessi puliti nel core; l'orchestrazione avanzata vive nei plugin (`oh-my-opencode`, `opencode-swarm`, worktree). |
| **OpenAI Codex CLI (nativo)** | **Strettamente *primitive-first*** | Primitive basse (`spawn_agent`, `wait_agent`/mailbox, `--worktree`, `codex exec`); per DAG, routing a preset, review indipendente e lock serve un runtime esterno come `cxo`. |

- **Rispetto ad Antigravity (`agy`)**: Antigravity è più *batteries-included* sulle modalità di orchestrazione integrate (`/goal`, `/boost`, `/swarm`, `/teamwork`, `/run-workflow` in Python). Claude Code non ha un linguaggio di workflow Python nativo come `run_workflow`, ma compensa con una combinazione molto curata di **Subagents isolati con riepilogo**, **Hook deterministici**, **Skills/Plugins** e **Agent Teams** sperimentali.
- **Rispetto a OpenAI Codex CLI**: entrambi offrono un forte supporto a esecuzione headless (`claude -p` / `codex exec`), Git worktree e subagenti. Claude Code integra nativamente il modello di subagenti con riepilogo e `CLAUDE.md`/Hooks/Skills nel core; Codex nativo è ancora più *primitive-first* (motivo per cui nell'ecosistema Codex spicca un runtime esterno come `cxo`).
- **Rispetto a OpenCode**: OpenCode eccelle per la natura **open-source e multi-provider nativo** (modelli cloud diversi, free tier e Ollama locale), mentre Claude Code si concentra su un'esperienza verticale integrata con l'ecosistema Anthropic, con forte enfasi su qualità del loop, Hooks deterministici e gestione del contesto (`/compact`, `/cost`, Subagents con riepilogo).

Per scegliere tra esecuzione locale e sessioni web/cloud, e per capire in dettaglio piani, API key e controllo dei costi, prosegui con [`13-claude-code-cloud-vs-locale-e-costi.md`](./13-claude-code-cloud-vs-locale-e-costi.md).
