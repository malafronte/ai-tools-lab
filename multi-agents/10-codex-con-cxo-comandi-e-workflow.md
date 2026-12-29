# 10 — OpenAI Codex + `cxo` (`codex-orchestrator` 4.0.0): comandi, preset e workflow

Questo documento completa [`09-codex-nativo-comandi-plugin-e-cloud.md`](./09-codex-nativo-comandi-plugin-e-cloud.md) mostrando **come si lavora quando aggiungi `codex-orchestrator` (`cxo` 4.0.0)** sopra Codex CLI: hook automatico e skill, i 3 preset, `cxo route` in sola lettura, DAG `plan-run`, Git worktree sicuri, review indipendente e dashboard del risparmio.

Per installazione, esempi pronti e riferimento esaustivo vedi i documenti ufficiali in [`../codex/codex-orchestrator/QUICKSTART.md`](../codex/codex-orchestrator/QUICKSTART.md), [`../codex/codex-orchestrator/docs/cli.md`](../codex/codex-orchestrator/docs/cli.md) e [`../codex/codex-orchestrator/docs/esempi-e-faq.md`](../codex/codex-orchestrator/docs/esempi-e-faq.md).

---

## 1. Doppia natura: uso naturale in chat oppure da terminale (`cxo`)

In `cxo` 4.0.0, una volta approvato l'hook `UserPromptSubmit` in **Settings → Hooks** (o `/hooks` in CLI), **non serve richiamare il plugin a ogni messaggio**: Root (il modello della chat) riceve il promemoria in sola lettura e decide quando delegare secondo il preset attivo. Le **3 skill** (`$orchestrate`, `$setup`, `$analytics`) servono solo per comandi mirati o per forzare un flusso.

| Azione | In chat | Da terminale (`cxo`) |
| --- | --- | --- |
| Stato preset e fasce attive | «`$setup` mostra il preset attivo e le fasce» | `cxo status` |
| Attivazione / disattivazione | «`$setup` disattiva `cxo` per questo progetto» | `cxo on [--project]` · `cxo off [--project]` |
| Cambio preset globale o di progetto | «`$setup` passa al preset `hybrid` per questo progetto» | `cxo preset list` · `cxo preset use hybrid [--project]` |
| Personalizzazione di una fascia | «`$setup` imposta `fast` su `openrouter/deepseek-flash-latest` `low`» | `cxo preset set fast openrouter/deepseek-flash-latest low [--project]` |
| Alias compatibilità 3.x | — | `cxo setup verify` · `cxo setup current` · `cxo setup list` · `cxo setup apply [global\|project] <nome> [--dry-run]` |
| Routing rapido in sola lettura | *(automatico via hook + `$orchestrate`)* | `cxo route <ruolo> [low\|medium\|high] [--chat-model=...] [--available=...] [--fresh] [--parallel] [--escalate] [--compact]` |
| DAG multi-ticket | «Esegui il piano `.orchestrator/plans/taskboard-v1.json`» | `cxo plan-run import/validate/next/advance --compact` |
| Git worktree paralleli | «Isola `T-02` e `T-03` su worktree separati» | `cxo worktree preflight/create/list/inspect/merge-check/merge/cleanup/recover` |
| Avanzamento live | «`$analytics` a che punto è il lavoro?» | `cxo live --compact` · `cxo analytics live` |
| Risparmio e listini | «`$analytics` quanto ho risparmiato?» | `cxo analytics savings --compact` · `cxo analytics pricing sync-openrouter` |
| Dashboard locale | «`$analytics` apri la dashboard» | `cxo dashboard` *(in sola lettura su `127.0.0.1`)* · `cxo dashboard stop` |

---

## 2. I 3 preset v4, ruoli e `codex-router`

In `cxo` 4.0.0 esiste un solo concetto di configurazione: il **preset**. Il preset scelto dall'utente è già l'autorizzazione esplicita: non ci sono più blocchi, consensi stratificati o controlli interni di rischio/privacy.

| Preset | Quando usarlo | `fast` | `standard` | `strong` | `escalation` |
| --- | --- | --- | --- | --- | --- |
| **`openai`** *(default)* | Solo OpenAI, zero dipendenze esterne | `gpt-6-luna` (`low`) | `gpt-6.2-sol` (`medium`) | `gpt-6.2-sol` (`xhigh`) | `gpt-6.3-astra` (`high`) |
| **`hybrid`** | Chat OpenAI + worker economici via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `gpt-6.3-astra` (`high`) |
| **`external`** | Tutto su modelli esterni via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `deepseek/deepseek-v4-pro` (`high`) |

Modificando una singola fascia con `cxo preset set`, il campo `preset` passa automaticamente a `"custom"` senza alterare le altre fasce.

- **7 ruoli:** `explore` (`fast`), `docs` (`fast`), `test` (`standard`), `develop` (`standard`), `debug` (`strong`), `review` (`strong`), `coordinator` (`standard`).
- **3 complessità:** `low` (scende di una fascia), `medium` (fascia base del ruolo), `high` (sale di una fascia).
- **Provider su `codex-router`:** è il prefisso prima dello slash (`/`) a indicare il provider reale (`deepseek/...` = DeepSeek API diretta, `opencode-go/...` = OpenCode Go, `opencode-free/...` = OpenCode Free, `openrouter/...` = OpenRouter).
- **Sola lettura:** `cxo route` e l'hook `UserPromptSubmit` non scrivono su disco, non aprono SQLite e non chiamano `codex app-server`.

---

## 3. Esempi didattici concreti e riusabili sui 3 scenari operativi

### Scenario A — Prompt diretti (Chat naturale e CLI)

**1. Esplorazione delegata automaticamente in chat (con preset `hybrid`):**

> Esplora la cartella `src/TaskBoard.Api` e fammi una mappa sintetica dei moduli principali e delle loro responsabilità, senza modificare alcun file.

**2. Review indipendente a contesto pulito in chat:**

> Fai una review indipendente in sola lettura di `src/TaskBoard.Api/Services/TaskStore.cs` e `Endpoints/TaskEndpoints.cs`: segnala eventuali edge case, errori di validazione o bug di concorrenza.

**3. Routing esplicito e verifica risparmio da terminale:**

```sh
cxo route explore low --chat-model=gpt-6.3-astra --compact
cxo route review high --fresh --compact
cxo analytics savings --compact
```

### Scenario B — Esecuzione di un dossier con `cxo`

Demo completa: [`examples/codex-cxo-web-dossier/`](./examples/codex-cxo-web-dossier/README.md).

**1. Setup rapido del progetto (da terminale):**

```sh
cxo status
cxo preset use hybrid --project
```

*(Gli alias storici `cxo setup verify` e `cxo setup apply project daily` restano comunque compatibili e mappati sul preset `hybrid`.)*

**2. Prompt pronto da incollare in chat Codex:**

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 /
net11.0) seguendo il dossier nella cartella corrente (ordine: README.md,
01-SPEC.md, 02-TICKET.md, 03-COLLAUDO.md, AVANZAMENTO.md).

Modalità operativa:
- Root (modello della chat) interroga `cxo route` in sola lettura prima di
  ogni delega con `spawn_agent`.
- Esegui T-01 in sequenza; isola l'ondata parallela T-02 e T-03 con
  `cxo worktree` (preflight, create, inspect, merge-check --into=main,
  merge --into=main --confirm sotto lock, cleanup).
- Usa anti-polling e `--compact`. Aggiorna AVANZAMENTO.md a fine fase (unico
  writer: Root).
- Chiudi con review indipendente finale (T-05, `role: "review"`,
  `fork_turns="none"`, max 2 round di fix, REVIEW-REPORT.md) e `dotnet test` verde.
- Output sobrio in chat: indica solo task delegati, modello/effort e gerarchia.
- Non eseguire `git commit` né `git push`.
```

### Scenario C — Graph Engineering completo (`plan-run` + `worktree` + review indipendente)

Demo completa: [`examples/codex-web-graph/`](./examples/codex-web-graph/TUTORIAL.md) (`.NET 11`).

**1. Esempio riusabile di `phase-2-report.json` compatto (passato a `plan-run advance`):**

```json
{
  "schemaVersion": 1,
  "phaseId": "phase-2",
  "status": "completed",
  "delegationMode": "flat-fallback",
  "tickets": [
    { "ticketId": "T-02", "status": "verified" },
    { "ticketId": "T-03", "status": "verified" }
  ],
  "batchCommands": [],
  "openBlocks": [],
  "estimatedReportTokens": 180,
  "coordinator": {
    "ref": "root-main",
    "role": "root",
    "depth": 0,
    "wroteGlobalRegister": false
  }
}
```

**2. Sequenza CLI completa (import → validate → ondate → worktree → avanzamento → ripresa):**

```sh
# 1. Importa o valida il DAG (controllo cicli e file ownership)
cxo plan-run import --format=markdown --file=04-TICKET.md --plan-id=taskboard-v1 --worktrees=auto --write --compact
cxo plan-run validate taskboard-v1 --compact

# 2. Calcola l'ondata 1 -> ["T-01"] (con recommendedRoute per ogni ticket pronto)
cxo plan-run next taskboard-v1 --compact

# 3. Sull'ondata 2 (["T-02", "T-03"], createWorktrees: true), isola e integra sotto lock esclusivo
cxo worktree preflight --compact
cxo worktree create T-02 --base=main --plan=taskboard-v1 --compact
cxo worktree create T-03 --base=main --plan=taskboard-v1 --compact
cxo worktree merge-check T-02 --into=main --compact
cxo worktree merge T-02 --into=main --confirm --compact
cxo worktree cleanup T-02 --compact

# 4. Avanza lo stato cross-session dopo la validazione del rapporto
cxo plan-run advance taskboard-v1 --report-file=phase-2-report.json --write-state --compact

# 5. Ripresa in una nuova chat senza cronologia precedente
cxo plan-run next taskboard-v1 --state-file=.orchestrator/plans/taskboard-v1.state.json --compact
```

**3. Prompt pronto per un'autoreview indipendente sul piano o sul codice:**

> Fai un ciclo di autoreview indipendente (massimo 2–3 round) delegando un revisore a contesto pulito (`role: "review"`, `fork_turns="none"`): correggi solo i problemi reali o bloccanti e fermati appena non ci sono più rilievi critici.

---

## 4. Osservabilità e risparmio nelle 3 modalità

1. **Risparmio misurato (`cxo analytics savings --compact`)**: confronta la spesa equivalente API nelle viste `openai-only`, `hybrid`, `external-only` e `all`, separando i consumi per singolo provider (inclusi gli import di `codex-router`) ed escludendo automaticamente `codex-auto-review`.
2. **Listini aggiornabili (`cxo analytics pricing sync-openrouter`)**: recupera e aggiorna localmente i prezzi equivalenti API.
3. **Vista live (`cxo live --compact` / `cxo dashboard`)**: mostra stato della raccolta, overview, modelli, risparmi e attività corrente su `127.0.0.1` usando lo stesso database SQLite v5 (`~/.codex/orchestrator/analytics/analytics.db`).
4. **Output sobrio in chat**: nessuna stima token né banner di valutazione durante la conversazione; vengono indicati soltanto i task delegati, il modello/effort scelto e la gerarchia (`Root → Coordinatore di fase → Worker`, profondità massima `2` con `flat-fallback` automatico a `1`).
