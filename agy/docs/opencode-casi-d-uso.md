# Casi d'Uso Dettagliati per `opencode-orchestrator`

Guida pratica per pilotare **OpenCode CLI** da Antigravity sfruttando provider multipli, varianti di reasoning (`#xhigh`), modelli gratuiti (`free`), comandi slash (`/review`, `/init`, `/goal`), skill, plugin RPC, sessioni multi-turno e parallelismo su Git worktree.

---

## 1. Matrice rapida di scelta

| Esigenza | Tool MCP | Parametri chiave | Note |
| :--- | :--- | :--- | :--- |
| Verificare stato, default e preset | `opencode_health` | — | Costo zero |
| Scoprire modelli attivi o gratuiti | `opencode_models` | `provider`, `free_only=true`, `search` | Discovery live da `opencode models` |
| Scoprire comandi, skill o plugin attivi | `opencode_commands`, `opencode_skills`, `opencode_plugins` | `cwd` | Discovery via OpenCode v2 HTTP API |
| Eseguire uno slash command headless | `opencode_command` (o `command=...`) | `command="review"`, `arguments` | Richiede `standalone=False` |
| Invocare un metodo RPC di un plugin | `opencode_plugin_rpc` | `rpc_id`, `method`, `input_data` | `POST /api/rpc/{id}/{method}` |
| Stesso modello su provider diverso | `opencode_run` | `provider="openai"` o `"copilot"`, `model`, `reasoning_effort="xhigh"` | Compone `provider/model#xhigh` |
| Task a costo zero su modello free | `opencode_run` / `opencode_start` | `free=true` oppure `preset="free"` | Sceglie il migliore tra live e `free_models` |
| Debugging multi-turno o alternativa | `opencode_resume` | `session_id`, `fork=true` (opzionale) | Può cambiare modello/effort al volo |
| Task paralleli sullo stesso repo Git | `opencode_start` → `opencode_result` | `worktree=true` (o `worktree="nome"`) | Obbligatorio per evitare conflitti |
| Code review non distruttiva | `opencode_review` | `mode="command"` (default `/review`) o `mode="custom"` | Supporta `uncommitted`, `commit`, `base`, `pr`, `target` |
| Modelli MoE su Google Colab (`colab-colibri`) | `opencode_run` / `opencode_review` | `preset="colab-colibri"` oppure `provider="colibri"` | Richiede tunnel SSH locale attivo su `127.0.0.1:8000` |
| Delega lunga isolata dal contesto | `opencode-worker` *(subagente)* | qualsiasi | Mantiene pulita la chat principale |

---

## 2. Gli 11 Casi d'Uso

### Caso 1 — Stesso modello su provider diversi con reasoning `xhigh`
- **Quando usarlo**: vuoi usare `gpt-6.2-sol` tramite OpenAI diretto oppure tramite GitHub Copilot (es. per limiti di quota o policy) con effort `xhigh`.
- **Prompt di esempio ad Antigravity**:
  > *"Delega a OpenCode su provider `github-copilot` (o `copilot`) con modello `gpt-6.2-sol` e effort `xhigh` il refactoring di `/path/to/repo/src/engine.py`."*
- **Chiamata MCP**: `opencode_run(cwd="/path/to/repo", provider="github-copilot", model="gpt-6.2-sol", reasoning_effort="xhigh", prompt="...")` → esegue `--model github-copilot/gpt-6.2-sol#xhigh`.

---

### Caso 2 — Usare automaticamente un modello FREE
- **Quando usarlo**: boilerplate, test semplici, analisi rapide o prototipi senza consumare crediti a pagamento.
- **Prompt di esempio ad Antigravity**:
  > *"Fai generare a OpenCode usando un modello free i test unitari per `parser.py`, poi verificali."*
- **Chiamata MCP**: `opencode_run(cwd="...", free=true, prompt="...")` (oppure `preset="free"`).

---

### Caso 3 — Discovery live dei modelli prima di scegliere
- **Prompt di esempio ad Antigravity**:
  > *"Controlla quali modelli free e quali modelli Ollama vede OpenCode in questo momento."*
- **Chiamata MCP**: `opencode_models(free_only=true)` e `opencode_models(provider="ollama")`.

---

### Caso 4 — Usare `provider_defaults` senza ripetere il modello
- **Quando usarlo**: hai configurato `provider_defaults` in `config.json` (es. `"opencode": "deepseek-v4.1-flash-free"` oppure `"ollama": "qwen3.5:9b"`).
- **Prompt di esempio ad Antigravity**:
  > *"Affida a OpenCode su provider `ollama` la revisione delle docstring di `utils.py`."*

---

### Caso 5 — Iterazione multi-turno e `fork` di sessione
- **Quando usarlo**: vuoi correggere un risultato precedente di OpenCode o provare una strada alternativa senza sporcare la sessione originale.
- **Prompt di esempio ad Antigravity**:
  > *"Riprendi la sessione OpenCode precedente facendo il fork e chiedigli di riscrivere la soluzione usando async/await, con effort `high`."*
- **Chiamata MCP**: `opencode_resume(cwd="...", session_id="ses_...", fork=true, reasoning_effort="high", prompt="...")`.

---

### Caso 6 — Esecuzione parallela isolata su Git worktree (`opencode_start`)
- **Quando usarlo**: più task indipendenti nello stesso repository (es. due moduli distinti o implementazione + test).
- **Prompt di esempio ad Antigravity**:
  > *"Lancia due worker OpenCode in parallelo su worktree separati (con modello free): il primo implementa il client HTTP, il secondo i mock dei test."*

```mermaid
sequenceDiagram
    participant U as Utente
    participant A as Antigravity (Orchestratore)
    participant MCP as opencode-orchestrator MCP
    participant W1 as OpenCode Worker 1 (worktree A)
    participant W2 as OpenCode Worker 2 (worktree B)

    U->>A: Lancia due task in parallelo
    A->>MCP: opencode_start(worktree=true, free=true, task 1)
    MCP-->>A: job_id = "111aaa"
    A->>MCP: opencode_start(worktree=true, free=true, task 2)
    MCP-->>A: job_id = "222bbb"
    MCP->>W1: opencode run --worktree ...
    MCP->>W2: opencode run --worktree ...
    A->>MCP: opencode_result("111aaa", wait_seconds=60)
    MCP-->>A: done: true, result W1
    A->>MCP: opencode_result("222bbb", wait_seconds=60)
    MCP-->>A: done: true, result W2
    A->>A: Verifica diff, test e integra
    A-->>U: Riepilogo verificato
```

---

### Caso 7 — Code review indipendente con `opencode_review` (nativo `/review` o prompt custom)
- **Quando usarlo**: vuoi una second opinion da OpenCode (su Copilot, `xhigh` o modello `free`) usando il comando nativo `/review` oppure un prompt personalizzato (anche tramite la skill [`/review`](./review-skill.md)).
- **Due modalità disponibili**:
  - **Modalità A — Comando nativo `/review` (`mode="command"`, default)**:
    `opencode_review(cwd="...", commit="HEAD", mode="command", free=true)`
    *(supporta anche `uncommitted=true`, `base="main"`, `pr="#42"`, `target="ultime 8 commit"`).*
  - **Modalità B — Prompt custom (`mode="custom"`)**:
    `opencode_review(cwd="...", base="main", mode="custom", prompt="...")` *(funziona anche con `standalone=True`)*.

---

### Caso 8 — Isolare deleghe lunghe tramite `opencode-worker`
- **Quando usarlo**: task articolati che richiedono più cicli `opencode_run` + `opencode_resume`.
- **Prompt di esempio ad Antigravity**:
  > *"Delega al subagente `opencode-worker` la migrazione dei test su OpenCode finché non passano tutti."*

---

### Caso 9 — Allegare file e invocare comandi slash, skill o plugin RPC in modalità headless
- **Quando usarlo**: vuoi passare file di riferimento (`files=[...]`), eseguire uno slash command (`/review`, `/init`, `/goal`), allegare una skill di OpenCode (`skills=[...]`) o interrogare un plugin RPC.
- **Prompt di esempio ad Antigravity**:
  > *"Elenca comandi e skill disponibili in OpenCode per `/path/to/repo`, poi esegui `opencode_run` allegando `docs/spec.md` e attivando la skill `my-skill`."*
- **Chiamate MCP**:
  - Discovery: `opencode_commands(cwd="/path/to/repo")`, `opencode_skills(cwd="/path/to/repo")`, `opencode_plugins(cwd="/path/to/repo")`.
  - Esecuzione con skill: `opencode_run(cwd="/path/to/repo", files=["/path/to/repo/docs/spec.md"], skills=["my-skill"], prompt="...")`.
  - Comando slash headless: `opencode_command(command="review", arguments="HEAD~1", cwd="/path/to/repo", free=true)`.
  - Plugin RPC: `opencode_plugin_rpc(rpc_id="my-plugin", method="ping", cwd="/path/to/repo", input_data={"x": 1})`.

---

### Caso 10 — Usare modelli locali Ollama via OpenCode
- **Quando usarlo**: lavoro offline o privacy totale tramite i modelli `ollama/...` configurati in OpenCode.
- **Prompt di esempio ad Antigravity**:
  > *"Esegui questo audit in locale usando OpenCode con preset `local-ollama`."*
- **Chiamata MCP**: `opencode_run(cwd="...", preset="local-ollama", prompt="...")`.

---

### Caso 11 — Delegare task a Google Colab tramite `colab-colibri`
- **Quando usarlo**: vuoi eseguire modelli MoE di grandi dimensioni (es. `Qwen4-35B-A3B`, contesto 256K) su una VM GPU Google Colab tramite il tunnel SSH locale di `colab-colibri`.
- **Prerequisito**: avvia prima il tunnel locale (`colab-colibri -FallbackGpu T4` oppure `./colab-colibri.sh --fallback-gpu T4`) che espone l'endpoint su `http://127.0.0.1:8000/v1`, e assicurati che `colab-colibri/active` sia configurato in `~/.config/opencode/opencode.json`.
- **Esempi di lancio con i parametri corretti**:
  ```python
  # 1. Discovery live di colab-colibri/active e verifica preset
  opencode_health()
  opencode_models(provider="colab-colibri")

  # 2. Esecuzione sincrona con preset dedicato (colab-colibri/active#high)
  opencode_run(
      cwd="/path/to/repo",
      preset="colab-colibri",
      prompt="Implementa la funzione di caching e aggiungi i test unittest.",
  )

  # 3. Override effort tramite alias 'colibri' (low, high, xhigh; evitare medium su Qwen4)
  opencode_run(
      cwd="/path/to/repo",
      provider="colibri",
      reasoning_effort="xhigh",
      prompt="Analizza eventuali race condition in worker.py e proponi la fix.",
  )

  # 4. Sola analisi read-only con effort basso (agent="plan")
  opencode_run(
      cwd="/path/to/repo",
      provider="colibri",
      reasoning_effort="low",
      agent="plan",
      prompt="Riassumi l'architettura di src/ senza modificare file.",
  )

  # 5. Code review /review nativa su modifiche non committate
  opencode_review(
      cwd="/path/to/repo",
      mode="command",
      uncommitted=True,
      preset="colab-colibri",
  )

  # 6. Follow-up su sessione esistente
  opencode_resume(
      cwd="/path/to/repo",
      session_id="ses_...",
      preset="colab-colibri",
      prompt="Aggiungi i test mancanti per il caso limite timeout.",
  )
  ```
- **Nota operativa**: evita `preset="standard"` (che invia `medium`, rifiutato con HTTP 400 da Qwen4-35B-A3B). Inoltre, con `--kv-slots 1` di default su Colibri, più `opencode_start` paralleli su `colab-colibri` vengono eseguiti in coda FIFO.

---

## 3. Anti-pattern da evitare

| Errore | Problema | Soluzione |
| :--- | :--- | :--- |
| Specificare `model` senza `provider` né `default_provider` | OpenCode richiede il prefisso `provider/` | Passa `provider` (es. `openai`, `copilot`) o imposta `default_provider` in `config.json` |
| Più `opencode_start` in scrittura senza `worktree=true` | Conflitti sulla stessa working tree | Imposta sempre `worktree=true` (o `worktree="nome"`) su ogni job parallelo |
| Usare modelli a pagamento per task banali | Consumo inutile di quota | Usa `free=true` o `preset="free"` |
| Passare `standalone=True` o `worktree=True` con `command` / `skills` | Le API v2 richiedono il servizio condiviso e non usano `--worktree` | Usa `standalone=False` (default) o `server_url`, senza `worktree` |
| Usare `preset="standard"` / `medium` con Qwen4 su `colab-colibri` | Qwen4-35B-A3B restituisce HTTP 400 per `medium` | Usa `preset="colab-colibri"` (`high`) oppure `low` / `xhigh` |
| Lanciare molti `opencode_start` paralleli su `colab-colibri` aspettandosi parallelismo pieno | Colibri usa `--kv-slots 1` di default (coda FIFO) | Esegui un task alla volta o metti in conto l'accodamento sequenziale |

---

## 4. Template rapido di prompt

```text
Delega a OpenCode [provider <X>, modello <Y>, effort <low|medium|high|xhigh> | oppure free]:
- Directory: <percorso repo>
- Obiettivo: <cosa implementare / analizzare / correggere>
- Vincoli: <agent plan|build, command|skills, worktree=true se parallelo, file allegati>
- Verifica: <test da eseguire e controllo finale richiesto ad Antigravity>
```
