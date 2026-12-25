# 11 — OpenCode: comandi, custom commands, skill, plugin e modelli/costi

Questa guida completa la serie approfondita per harness (dopo [`07`](./07-antigravity-comandi-nativi-e-workflow.md)–[`08`](./08-antigravity-cloud-vs-locale-e-costi.md) per Antigravity e [`09`](./09-codex-nativo-comandi-plugin-e-cloud.md)–[`10`](./10-codex-con-cxo-comandi-e-workflow.md) per Codex), analizzando **comandi nativi, custom commands, skill, plugin, esecuzione remota e modello di costi multi-provider** di **OpenCode** con riferimento alla documentazione ufficiale (`opencode.ai/docs`) e alla sezione dedicata [`../opencode/README.md`](../opencode/README.md).

---

## 1. Mappa dei comandi nativi di OpenCode (TUI e CLI)

### Slash commands interattivi (TUI)

| Comando | Scorciatoia / Alias | Cosa fa |
| --- | --- | --- |
| **`/init`** | — | Scansiona il repository e crea o aggiorna `AGENTS.md` |
| **`/compact`** | `/summarize` · `ctrl+x c` | Riassume il contesto della sessione per liberare token |
| **`/review`** | — | Esegue una code review (built-in o personalizzata via `.opencode/commands/review.md`) |
| **`/models`** | `ctrl+x m` | Elenca i modelli configurati e consente di cambiare modello al volo |
| **`/sessions`** | `/resume`, `/continue` · `ctrl+x l` | Elenca, cerca e riprende conversazioni precedenti |
| **`/undo`** | `ctrl+x u` | Annulla l'ultimo messaggio dell'assistente e le relative modifiche ai file (snapshot Git) |
| **`/redo`** | `ctrl+x r` | Ripristina modifiche e messaggi precedentemente annullati |
| **`/share`** | `ctrl+x s` | Genera un URL condivisibile della sessione corrente |

Fuori dagli slash command, nella TUI hai due controlli chiave:
- **`Tab`**: cicla tra gli agenti *primary* (`Build`, `Plan` e agenti custom `mode: primary`).
- **`@nome-agente`**: invoca manualmente un subagente (es. `@explore`, `@reviewer`, `@developer`) in una **child session isolata e asincrona**.

### Sottocomandi CLI (terminale e automazione)

| Comando | Flag principali | Cosa fa |
| --- | --- | --- |
| **`opencode run "<prompt>"`** | `--model`, `--agent`, `--continue`, `--file`, `--auto`, `--standalone`, `--server <url>`, `--format json` | Esecuzione headless non interattiva (ottima per script, CI e bridge MCP) |
| **`opencode serve`** | `--port <porta>` | Avvia un server HTTP headless di backend a cui collegare client remoti o script |
| **`opencode plugin add <pkg>`** | npm o `github:org/repo` | Installa e registra un plugin OpenCode |

> **In sintesi — perché anche OpenCode non integra `/goal`, `/swarm`, `/teamwork`, `/boost` o `/run-workflow`:** come Codex CLI, anche OpenCode adotta una filosofia ***primitive-first*, local-first e provider-agnostic**. Il core mette a disposizione ottimi mattoni di base (child session asincrone *push* senza polling, routing multi-provider nativo, permessi granulari `allow`/`deny`, Custom Commands, Skills e Plugin SDK), ma lascia fuori dal core la cabina di regia di alto livello. È esattamente per questo che esistono e sono preziosi plugin come **`oh-my-opencode`**, **`opencode-swarm`**, **`OAK`** e **`@nevermore93/opencode-worktree`**: costruiscono il **livello Graph e l'automazione di dossier/worktree** sopra le primitive native di OpenCode, in modo speculare a quanto fa **`cxo`** sopra Codex CLI.

---

## 2. Estendibilità nativa: Custom Commands, Skills, Agenti e Plugin

| Meccanismo | Percorso tipico | A cosa serve |
| --- | --- | --- |
| **Custom Commands** | `.opencode/commands/*.md` *(o `~/.config/opencode/commands/`)* | Trasforma prompt ripetitivi in scorciatoie `/nome` (anche annidate: `team/review.md` → `/team/review`), con frontmatter (`description`, `agent`, `model`) e segnaposto `$ARGUMENTS` |
| **Skills** | `.opencode/skills/<id>/SKILL.md` *(o `~/.config/opencode/skills/`)* | Istruzioni modulari caricate **on-demand** insieme a script o riferimenti nella stessa cartella, evitando di appesantire ogni turno |
| **Agenti custom** | `.opencode/agents/*.md` *(o `opencode.jsonc`)* | Ruoli `primary` o `subagent` con `model` dedicato e permessi granulari (`allow`/`deny`, es. `edit: deny` per `reviewer`) |
| **Plugin TS/JS** | `.opencode/plugins/` o chiave `"plugins"` in `opencode.jsonc` | Aggiungono hook (`tool.execute.before`), custom tool, integrazioni MCP e orchestrazione avanzata |

Per i principali plugin multi-agente (`oh-my-opencode` / `-slim`, `opencode-swarm`, `OAK`, `@nevermore93/opencode-worktree`, `@tmegit/opencode-worktree-session`, `opencode-subagent-tools`), con installazione e 3 ricette pronte senza sovrapporre orchestratori, vedi:

- [`../opencode/01-come-funzionano-i-plugin-opencode.md`](../opencode/01-come-funzionano-i-plugin-opencode.md)
- [`../opencode/02-plugin-consigliati-multi-agente.md`](../opencode/02-plugin-consigliati-multi-agente.md)

---

## 3. Esempi didattici concreti e riusabili sui 3 scenari operativi (`.NET 11`)

### Scenario A — Prompt diretti (TUI, CLI headless e custom command)

**1. Flusso interattivo in TUI:** premi **`Tab`** per passare a **`Plan`**, chiedi il progetto della modifica, torna a **`Build`** per applicarla e poi verifica con `/review` (usa `/undo` se vuoi tornare allo snapshot precedente e `/compact` se la sessione diventa lunga).

**2. Comandi headless da terminale:**

```sh
# Esecuzione mirata con modello e agente espliciti
opencode run --agent developer --model "<provider/modello>" "Aggiungi validazione Title (1..120) in src/TaskBoard.Api/Services/TaskStore.cs, aggiungi test xUnit in tests/TaskBoard.Tests/TaskStoreTests.cs ed esegui dotnet test."

# Continua l'ultima sessione eseguendo solo la verifica finale
opencode run --continue "Esegui dotnet test e riporta solo eventuali errori residui."
```

**3. Custom command riusabile (`.opencode/commands/dotnet-audit.md`, invocabile come `/dotnet-audit src/TaskBoard.Api/Services/TaskStore.cs`):**

```markdown
---
description: Audit rapido C# / .NET 11 in sola lettura sul percorso indicato
agent: reviewer
---
Analizza `$ARGUMENTS` rispetto a `SPEC.md` (TargetFramework: `net11.0`).
Controlla validazione input, thread-safety e gestione degli errori HTTP.
Riporta solo i rilievi reali ordinati per severità.
```

### Scenario B — Esecuzione di un dossier (con plugin `oh-my-opencode` oppure manuale)

#### Via consigliata con plugin: `oh-my-opencode` (`Prometheus` → `/start-work`)

Guida completa: [`../opencode/03-workflow-pratici-con-plugin.md`](../opencode/03-workflow-pratici-con-plugin.md).

1. Premi **`Tab`** per passare a **`Prometheus`** (read-only) e chiedi di trasformare il dossier in blueprint eseguibile:
   ```text
   Leggi 01-SPEC.md e 02-TICKET.md (TaskBoard Mini .NET 11 / net11.0).
   Intervistami solo su eventuali dubbi reali e genera .sisyphus/plans/taskboard-mini.md.
   ```
2. Controlla il piano generato e avvia l'esecuzione autonoma:
   ```text
   /start-work taskboard-mini
   ```
   Per un singolo ticket rapido senza pianificazione preliminare usa invece la parola chiave **`ulw`** (es. `ulw Implementa T-02 in TaskEndpoints.cs con test xUnit ed esegui dotnet test`).

#### Alternativa senza plugin (solo dossier Markdown)

Demo completa: [`examples/opencode-web-dossier/`](./examples/opencode-web-dossier/README.md).

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 / net11.0)
seguendo il dossier nella cartella corrente (README.md, 01-SPEC.md, 02-TICKET.md,
03-COLLAUDO.md, AVANZAMENTO.md).

Regole operative:
- Resti l'unico writer di AVANZAMENTO.md (aggiornalo a fine fase).
- Esegui T-01 in sequenza, poi lancia T-02 (TaskEndpoints.cs) e T-03 (wwwroot/*)
  in parallelo tramite child session asincrone (zero polling: attendi la notifica push).
- Dopo T-04 e `dotnet test` verde, delega T-05 a una child session in sola lettura
  senza permessi di modifica e scrivi REVIEW-REPORT.md (max 2 round di fix).
- Non eseguire `git commit` né `git push`.
```

- **Ripresa sessione:** usa `/sessions` (o `ctrl+x l`) per riaprire esattamente il punto in cui ti eri fermato.

### Scenario C — Graph Engineering (con plugin `opencode-swarm` oppure agenti custom)

#### Via consigliata con plugin: `opencode-swarm` + `@nevermore93/opencode-worktree`

Elimina la gestione manuale di `PLAN-STATE.json`, prenotazione file e `git worktree` (dettagli in [`../opencode/03-workflow-pratici-con-plugin.md`](../opencode/03-workflow-pratici-con-plugin.md)):

```sh
bunx opencode-swarm install
opencode plugin add @nevermore93/opencode-worktree
swarm setup
```

Poi nella sessione OpenCode:

```text
/swarm "Costruisci TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 / net11.0) seguendo SPEC.md. Esegui T-01, poi T-02 e T-03 in parallelo con file reservation, integra T-04, verifica dotnet test verde e chiudi con review indipendente T-05."
```

- Controlla le celle persistenti in `.hive/` (anche dopo chiusura/riapertura chat) con **`/hive`**.
- Chiudi in modo pulito salvando lo stato su Git con **`/handoff`**.

#### Alternativa senza plugin (agenti custom `.opencode/agents/` + `PLAN.json`)

Demo completa: [`examples/opencode-web-graph/`](./examples/opencode-web-graph/TUTORIAL.md).

**1. Configurazione riusabile `opencode.jsonc` (ruoli + permesso `edit: deny` al revisore + plugin worktree opzionale):**

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  // Facoltativo: isola automaticamente le sessioni parallele in Git worktree
  // "plugins": ["@nevermore93/opencode-worktree"],
  "agents": {
    "orchestrator": {
      "mode": "primary",
      "permissions": [
        { "action": "subagent", "resource": "developer", "effect": "allow" },
        { "action": "subagent", "resource": "reviewer", "effect": "allow" }
      ]
    },
    "developer": { "mode": "subagent" },
    "reviewer": {
      "mode": "subagent",
      "permissions": [{ "action": "edit", "resource": "*", "effect": "deny" }]
    }
  }
}
```

**2. Prompt pronto per l'agente `orchestrator` (selezionato con `Tab`):**

```text
Esegui il DAG definito in PLAN.json rispettando SPEC.md (.NET 11 / net11.0).
Aggiorna PLAN-STATE.json alla chiusura di ogni ondata (sei l'unico writer).
Lancia T-02 e T-03 in parallelo su @developer, integra T-04, verifica dotnet test
e chiudi con @reviewer in sola lettura (max 2 round di fix) scrivendo REVIEW-REPORT.md.
```

**3. Flusso *fan-out / fan-in* con `git worktree` e `opencode run --format json` (dopo il commit di `T-01` su `main`):**

```sh
git worktree add .opencode/worktrees/T-02 -b task/T-02 main
git worktree add .opencode/worktrees/T-03 -b task/T-03 main

opencode run --format json -C .opencode/worktrees/T-02 "Leggi SPEC.md e implementa solo T-02 (.NET 11)."
opencode run --format json -C .opencode/worktrees/T-03 "Leggi SPEC.md e implementa solo T-03 (wwwroot/*)."

git merge --no-ff task/T-02 -m "feat(api): implementa endpoint Minimal API T-02"
git merge --no-ff task/T-03 -m "feat(ui): implementa bacheca Kanban T-03"
dotnet test
git worktree remove .opencode/worktrees/T-02
git worktree remove .opencode/worktrees/T-03
```

- Per uno swarm con issue tracker persistente Git (`.hive/`), abbina **`opencode-swarm`** come descritto in [`../opencode/02-plugin-consigliati-multi-agente.md`](../opencode/02-plugin-consigliati-multi-agente.md).

---

## 4. Locale vs Server Remoto (`opencode serve`) e modello di costi

A differenza di Antigravity (*Remote Agents* gestiti da Google) e Codex (*Codex Cloud* gestito da OpenAI), **OpenCode è local-first e provider-agnostic**:

- **Locale**: gira sulla tua macchina con accesso diretto a file non committati, DB locali e `.NET 11` SDK.
- **Remoto self-hosted (`opencode serve`)**: se vuoi spostare build o esecuzioni lunghe su una macchina più potente o sempre accesa (VPS Linux o workstation dedicata), avvii `opencode serve --port 8080` su quell'host e ti colleghi via `--server <url>`, SSH port-forwarding o `opencode pair --remote`. Non esiste un container cloud gestito da OpenCode con listino a parte.

### Modello di costi multi-provider

OpenCode non vincola a un singolo abbonamento: paghi (o usi gratuitamente) direttamente i provider configurati:

- **API diretta / gateway (es. OpenRouter)**: puro pay-as-you-go per token.
- **Piani OpenAI-compatible** o **modelli gratuiti** (quando disponibili e compatibili con la privacy dei dati).
- **Modelli locali (es. Ollama)**: costo API zero su hardware locale.
- **Routing per ruolo**: imposta `model:` nei file `.opencode/agents/*.md` per riservare modelli capaci a `orchestrator` e modelli veloci/economici a `developer` o exploration.

```mermaid
flowchart TD
    Q1{"Hai già una VPS o workstation sempre accesa per task lunghi?"}
    Q1 -->|"Sì"| SRV["opencode serve + --server / SSH / pair --remote"]
    Q1 -->|"No"| LOC["OpenCode locale (TUI o opencode run)"]
    LOC --> M{"Sensibilità dei dati / budget?"}
    M -->|"Massima privacy o costo API zero"| OLL["Modello locale (Ollama)"]
    M -->|"Progetto ordinario"| MIX["Routing multi-provider per ruolo (.opencode/agents/*.md)"]
```
