# 02 — Plugin consigliati per multi-agente, orchestrazione e worktree

Questa guida presenta i **5 plugin/famiglie più importanti** per portare su OpenCode un'esperienza multi-agente strutturata (confrontabile con **Antigravity** e **Codex + `cxo`**), evitando sovrapposizioni inutili.

> **Nota sui pacchetti npm/CLI**: per installazioni rapide e isolate privilegia `opencode plugin add`, la dichiarazione in `opencode.jsonc` o runner effimeri (`bunx` / `npx`) invece di installazioni globali permanenti.

---

## 1. `oh-my-opencode` (e variante `oh-my-opencode-slim`)

- **Cosa fa**: è l'harness *batteries-included* più diffuso dell'ecosistema OpenCode. Trasforma una sessione standard in un team multi-modello preconfigurato.
- **A cosa serve**: delega automatica a ruoli specializzati (**Sisyphus** come orchestratore, **Prometheus** per pianificazione, **Atlas** per tracking, **Oracle** per ricerca/docs), tool LSP/AST nativi e modalità parallela autonoma (`ultrawork` / `ulw`). La variante **`oh-my-opencode-slim`** mantiene il routing multi-modello riducendo il consumo di token.
- **Come si installa**:
  ```sh
  # Installer interattivo consigliato (scegli bunx o npx)
  bunx oh-my-opencode install
  # oppure
  npx oh-my-opencode install
  ```
  Oppure dichiarandolo in `opencode.jsonc`:
  ```jsonc
  {
    "$schema": "https://opencode.ai/config.json",
    "plugins": ["oh-my-opencode@latest"]
  }
  ```
- **Esempio d'uso**:
  > `ulw` Implementa gli endpoint REST `/api/tasks` in `TaskEndpoints.cs`, aggiungi i test xUnit in `TaskApiTests.cs` ed esegui `dotnet test`.

---

## 2. `opencode-swarm` (con `swarm-tools`)

- **Cosa fa**: introduce un'orchestrazione *hub-and-spoke* orientata alla decomposizione di task paralleli con stato persistente locale.
- **A cosa serve**:
  - **The Hive** (`.hive/`): issue/task tracker Git locale che sopravvive tra una sessione e l'altra (il concetto più vicino allo stato cross-session di `cxo plan-run`).
  - **Swarm Mail**: messaggistica tra agenti e *file reservation* cooperativo per ridurre conflitti di scrittura simultanea.
  - **Hivemind**: memoria semantica dei pattern e delle correzioni del repository.
- **Come si installa**:
  ```sh
  bunx opencode-swarm install
  ```
  Oppure in `opencode.jsonc`:
  ```jsonc
  {
    "$schema": "https://opencode.ai/config.json",
    "plugins": ["opencode-swarm"]
  }
  ```
- **Esempio d'uso**:
  > Scomponi `SPEC.md` in ticket dentro The Hive con dipendenze esplicite, assegna `T-02` e `T-03` in parallelo con file reservation esclusiva e chiudi con una verifica `dotnet test`.

---

## 3. `opencode-agent-orchestration-kit` (OAK)

- **Cosa fa**: kit open source di workflow ingegneristici strutturati a fasi.
- **A cosa serve**: impone una pipeline rigorosa **ricerca → specifica → implementazione → review → validazione**, con stato durevole e confini local-first chiari. È ideale quando preferisci un metodo disciplinato senza la pesantezza di un harness completo.
- **Come si installa**: si installa seguendo il repository GitHub `beremaran/opencode-agent-orchestration-kit` (aggiungendo gli agenti/plugin alla cartella `.opencode/` del progetto).
- **Esempio d'uso**:
  > Avvia la fase di specifica per la bacheca Kanban `.NET 11` in `01-SPEC.md`, attendi la validazione dei criteri di accettazione e poi passa alla fase di implementazione e review.

---

## 4. Plugin per Git worktree (`@nevermore93/opencode-worktree` e `@tmegit/opencode-worktree-session`)

- **Cosa fanno**: isolano automaticamente le sessioni o i task paralleli in **Git worktree separati** (ad esempio sotto `.opencode/worktrees/`), evitando che due agenti modifichino lo stesso albero di lavoro.
- **Differenza tra i due**:
  - **`@nevermore93/opencode-worktree`**: gestisce worktree per workspace e si integra bene con flussi paralleli controllati.
  - **`@tmegit/opencode-worktree-session`**: isola automaticamente *ogni* sessione su un branch dedicato, sposta la `cwd` nella sandbox e facilita commit/pulizia alla chiusura.
- **Come si installano**:
  ```sh
  opencode plugin add @nevermore93/opencode-worktree
  # oppure
  opencode plugin add @tmegit/opencode-worktree-session
  ```
  In alternativa, in `opencode.jsonc`:
  ```jsonc
  {
    "$schema": "https://opencode.ai/config.json",
    "plugins": ["@nevermore93/opencode-worktree"]
  }
  ```
- **Nota SDK nativo**: OpenCode espone anche il namespace programmatico **`opencode.worktree.create()`**, utilizzabile dentro plugin custom in `.opencode/plugins/` per creare ambienti usa-e-getta su misura.
- **Esempio d'uso**:
  > Crea due worktree isolati per `T-02` (`TaskEndpoints.cs`) e `T-03` (`wwwroot/*`), esegui le modifiche in parallelo e verifica `dotnet test` dopo il merge.

---

## 5. `opencode-subagent-tools`

- **Cosa fa**: aggiunge tool operativi per gestire il ciclo di vita dei subagenti asincroni.
- **A cosa serve**: elencare (`list`), ispezionare (`inspect`), mettere in coda (`queue`), pilotare (`steer`) o cancellare (`cancel`) subagenti lanciati in background.
- **Come si installa**: aggiungilo alla lista `"plugins"` in `opencode.jsonc` oppure tramite `opencode plugin add`.
- **Esempio d'uso**:
  > Mostra lo stato dei subagenti attivi sull'ondata 2; se `@developer` su `T-03` ha finito, ispeziona il riepilogo prima di avviare `T-04`.

---

## 6. Tre ricette pronte (senza sovrapporre orchestratori)

Non installare mai due orchestratori «totali» (ad es. `oh-my-opencode` + `opencode-swarm`) sullo stesso progetto con ruoli sovrapposti. Scegli **una** ricetta per livello:

| Ricetta | Stack consigliato | Quando usarla |
| --- | --- | --- |
| **1. Leggera nativa** | Solo `.opencode/agents/*.md` (`orchestrator`, `developer`, `reviewer`) + `@tmegit/opencode-worktree-session` | Massimo controllo, pochi token, zero dipendenze pesanti (è l'approccio usato nella demo [`opencode-web-graph`](../multi-agents/examples/opencode-web-graph/TUTORIAL.md)) |
| **2. Swarm e stato persistente** | `opencode-swarm` + `@nevermore93/opencode-worktree` | Progetti multi-ticket con tracciamento persistente in `.hive/` e file reservation |
| **3. Team multi-modello parsimonioso** | `oh-my-opencode-slim` + `@nevermore93/opencode-worktree` | Vuoi ruoli preconfigurati pronti subito e contenere il consumo di token |

---

## Cosa **non** coprono ancora questi plugin (rispetto a `cxo` 3.1.1)

Anche combinando i plugin sopra elencati, in OpenCode oggi mancano in forma integrata:

1. Una **dashboard locale di costi e risparmio** con listini OpenRouter e confronto con baseline dinamiche.
2. Una **trust policy esplicita per sensibilità dei dati** (`public` / `private` / `sensitive`) che blocchi automaticamente provider esterni non autorizzati.
3. Una **Smart Delegation deterministica** a soglia di token prima di lanciare un subagente.

Se un domani vorrai realizzarli, ha senso farlo come **adattatore sottile TypeScript** che riusa i subagenti nativi di OpenCode anziché riscrivere un altro orchestratore generico da zero.
