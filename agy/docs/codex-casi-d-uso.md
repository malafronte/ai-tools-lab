# Casi d'Uso Dettagliati per `codex-orchestrator`

Guida operativa con scenari reali, prompt pronti all'uso per Antigravity, chiamate MCP sottostanti e controlli di verifica per sfruttare **OpenAI Codex CLI** come subagente orchestrato.

---

## 1. Matrice rapida di scelta

| Esigenza | Tool MCP principale | Preset / Modello consigliato | Sandbox | `worktree` | Note chiave |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Controllo salute, preset e profili | `codex_health` | — | — | — | Costo zero, nessuna chiamata LLM |
| Analisi codebase o audit senza modifiche | `codex_run` | `fast` o `standard` | `read-only` | `false` | Ideale per esplorazione e proposte |
| Implementazione feature o refactoring mirato | `codex_run` | `standard` (o `model` esplicito) | `workspace-write` | `false` | Verifica sempre diff e test dopo |
| Bug complesso + correzioni successive | `codex_run` → `codex_resume` | `deep` (`reasoning_effort="high"`) | `workspace-write` | `false` | Usa il `thread_id` per il follow-up |
| Più task indipendenti in parallelo su Git | `codex_start` → `codex_status` → `codex_result` | `standard` / `fast` | `workspace-write` | **`true`** | `worktree=true` obbligatorio per evitare conflitti |
| Code review indipendente (Second Opinion) | `codex_review` oppure `codex_run` (`read-only`) | `deep` | `read-only` / review | `false` | 3 modalità CLI: nativo, skill *Review Agent*, prompt custom (integrato con `/review`) |
| Task con skill o plugin di Codex | `codex_run` / `codex_start` | `standard` / `profile` | `workspace-write` | opzionale | Richiama `$<nome-skill>` nel prompt |
| Esecuzione offline / locale (Ollama, LM Studio) | `codex_run` / `codex_start` | `local-ollama` / `local-lmstudio` | `workspace-write` o `read-only` | opzionale | Specifica il `model` locale esatto |
| Deleghe lunghe da isolare dal contesto | `codex-worker` *(subagente)* | qualsiasi | `workspace-write` | opzionale | Mantiene pulita la chat principale |
| Audit o inventari in JSON validato | `codex_run` | `fast` / `standard` | `read-only` | `false` | Usa `output_schema="<path.json>"` |
| Implementazione da mockup + docs live | `codex_run` | `standard` / `deep` | `workspace-write` | `false` | Usa `images=[...]` e `search=true` |

---

## 2. I 10 Casi d'Uso

### Caso 1 — Verifica ambiente e analisi in sola lettura

- **Quando usarlo**: prima delega in un nuovo progetto, controllo di un repository sconosciuto, o stima tecnica senza rischiare modifiche ai file.
- **Prompt di esempio da dare ad Antigravity**:
  > *"Fai un `codex_health`, poi delega a Codex (preset `fast`, `read-only`) l'analisi della struttura di `/path/to/project` e fatti restituire i 5 punti critici dell'architettura."*
- **Flusso / chiamata MCP eseguita**:
  1. `codex_health()` per confermare eseguibile, preset e profili.
  2. `codex_run(cwd="/path/to/project", preset="fast", sandbox="read-only", prompt="...")`.
- **Cosa verificare**: `ok: true`, presenza di `thread_id` (utile per follow-up con `codex_resume`), nessun file modificato (`git status` pulito).

---

### Caso 2 — Implementazione di una feature end-to-end

- **Quando usarlo**: requisiti chiari (nuovo endpoint, modulo, suite di test) delegando la scrittura del codice a Codex e mantenendo la verifica finale in Antigravity.
- **Prompt di esempio da dare ad Antigravity**:
  > *"Delega a Codex con preset `standard` l'implementazione del parser CSV in `src/parser.py` con relativi test `pytest` in `tests/test_parser.py`. Poi verifica tu i test."*
- **Flusso / chiamata MCP eseguita**:
  ```json
  codex_run(
    cwd="/path/to/repo",
    preset="standard",
    sandbox="workspace-write",
    prompt="Implementa il parser CSV in src/parser.py e aggiungi test unitari in tests/test_parser.py. Esegui pytest al termine e riepiloga i file modificati."
  )
  ```
- **Cosa verificare**: `ok: true`, `final_message`, `git diff` ed esecuzione locale dei test.

---

### Caso 3 — Debugging complesso e iterazione multi-turno (`codex_resume`)

- **Quando usarlo**: bug difficili (race condition, regressioni, errori di build) dove il primo tentativo produce una patch parziale da rifinire sullo stesso contesto.
- **Prompt di esempio da dare ad Antigravity**:
  > *"Affida a Codex con preset `deep` l'analisi e il fix del bug di timeout in `worker.py`. Se i test falliscono ancora, riprendi la stessa sessione Codex per fargli correggere il caso limite."*
- **Flusso / chiamata MCP eseguita**:
  1. `codex_run(cwd="...", preset="deep", sandbox="workspace-write", prompt="...")` → restituisce `thread_id`.
  2. `codex_resume(cwd="...", thread_id="<thread_id>", prompt="Il test test_retry_backoff fallisce con TimeoutError: correggi la gestione del backoff mantenendo la firma pubblica.")`.
- **Varianti**: su `codex_resume` puoi cambiare `model` o `reasoning_effort`, ma **non** `oss`, `local_provider`, `profile` o `sandbox`.

---

### Caso 4 — Lavoro parallelo isolato su repository Git (`codex_start` + `worktree`)

- **Quando usarlo**: due o più sotto-task indipendenti sullo stesso repository Git (es. moduli distinti o implementazione + test).
- **Prompt di esempio da dare ad Antigravity**:
  > *"Dividi il lavoro su due worker Codex in parallelo con `worktree=true`: il primo implementa l'export JSON in `exporters/json.py`, il secondo l'export Markdown in `exporters/md.py`. Attendi entrambi, controlla i risultati e integra."*

```mermaid
sequenceDiagram
    participant U as Utente
    participant A as Antigravity (Orchestratore)
    participant MCP as codex-orchestrator MCP
    participant W1 as Codex Worker 1 (worktree A)
    participant W2 as Codex Worker 2 (worktree B)

    U->>A: Lancia due task in parallelo
    A->>MCP: codex_start(worktree=true, task 1)
    MCP-->>A: job_id = "aaa111"
    A->>MCP: codex_start(worktree=true, task 2)
    MCP-->>A: job_id = "bbb222"
    MCP->>W1: codex exec --worktree ...
    MCP->>W2: codex exec --worktree ...
    A->>MCP: codex_result("aaa111", wait_seconds=60)
    MCP-->>A: done: true, result W1
    A->>MCP: codex_result("bbb222", wait_seconds=60)
    MCP-->>A: done: true, result W2
    A->>A: Verifica diff, test e integra nella working tree
    A-->>U: Riepilogo verificato
```

- **Cosa verificare**: `worktree=true` su tutti i worker concorrenti in scrittura; il repo deve avere almeno un commit iniziale.

---

### Caso 5 — Code review indipendente (Second Opinion: 3 modalità Codex CLI)

- **Quando usarlo**: vuoi una revisione critica indipendente da Codex su modifiche locali, commit, branch o PR (anche direttamente tramite la skill [`/review`](./review-skill.md)).
- **Nota sull'app desktop**: il plugin GUI *«Codex App Tool: Desktop Review»* dell'app desktop di ChatGPT non è esposto da Codex CLI. Da CLI si procede in **3 modalità**:
  1. **Modalità 1 — Reviewer nativo Codex CLI (`codex_review`)**:
     - Modifiche locali: `codex_review(cwd="...", uncommitted=true, preset="deep")` *(ricorda che `uncommitted` parte da `false`)*.
     - Branch base: `codex_review(cwd="...", base="main", preset="deep")`.
     - Commit specifico: `codex_review(cwd="...", commit="a1b2c3d", preset="deep")`.
  2. **Modalità 2 — Skill «Review Agent» di Codex CLI (`codex_run` read-only)**:
     - `codex_run(cwd="...", sandbox="read-only", preset="deep", prompt="Usa la skill Review Agent per revisionare <target: PR #42 | ultime 8 commit | uncommitted>...")` — supporta anche PR, intervalli di commit, `profile`, modelli locali e `output_schema`.
  3. **Modalità 3 — Prompt custom in stile Codex (`codex_run` read-only)**:
     - `codex_run(cwd="...", sandbox="read-only", prompt=<prompt strutturato della skill /review>)` — massima flessibilità su formato e criteri.
- **Cosa verificare**: su `codex_review` i parametri `uncommitted`, `base` e `commit` sono mutualmente esclusivi e non vanno combinati con `prompt`, `oss`, `local_provider` o `profile`. Su `codex_run` verificare sempre `sandbox="read-only"` e i riferimenti `file:riga`.

---

### Caso 6 — Invocare skill e profili di Codex

- **Quando usarlo**: vuoi sfruttare una skill già configurata in `~/.codex/skills/` oppure un profilo dedicato (`~/.codex/<profile>.config.toml`).
- **Prompt di esempio da dare ad Antigravity**:
  > *"Delega a Codex (preset `standard`) usando la sua skill `$my-skill` per generare il report di audit in `docs/audit.md`."*
- **Modalità**:
  1. **Skill attiva in `~/.codex/skills/`**: Antigravity inserisce `$<nome-skill>` nel `prompt` di `codex_run` / `codex_start`.
  2. **Skill in directory esterna**: passa il percorso dello `SKILL.md` nel brief aggiungendo la cartella in `add_dirs=[...]`.
  3. **Profilo o override configurazione**: usa `profile="<nome>"` oppure `extra_config=[...]` su `codex_run` / `codex_start`.

---

### Caso 7 — Esecuzione su modelli locali (Ollama / LM Studio)

- **Quando usarlo**: privacy stretta, lavoro offline o task ripetitivi a costo API zero con modelli locali già scaricati.
- **Prompt di esempio da dare ad Antigravity**:
  > *"Delega a Codex in locale su Ollama (`preset="local-ollama"`, modello `qwen2.5-coder:32b`) la scrittura delle docstring mancanti in `utils.py`."*
- **Chiamata MCP**:
  ```json
  codex_run(
    cwd="/path/to/repo",
    preset="local-ollama",
    model="qwen2.5-coder:32b",
    sandbox="workspace-write",
    prompt="Aggiungi docstring concise alle funzioni pubbliche di utils.py."
  )
  ```
  *(Per LM Studio usare `preset="local-lmstudio"` con il modello caricato in LM Studio. Non supportato su `codex_resume` o `codex_review`.)*

---

### Caso 8 — Isolare deleghe lunghe con il subagente proxy `codex-worker`

- **Quando usarlo**: deleghe articolate con più cicli `codex_run` + `codex_resume` per non appesantire il contesto principale di Antigravity.
- **Prompt di esempio da dare ad Antigravity**:
  > *"Affida al subagente `codex-worker` il compito di far migrare da Codex i test da `unittest` a `pytest` in `tests/`, gestendo eventuali follow-up finché tutta la suite non passa."*

---

### Caso 9 — Output strutturato validato con JSON Schema (`output_schema`)

- **Quando usarlo**: quando l'output di Codex deve rispettare uno schema rigoroso (es. inventario endpoint, report di audit/review in JSON).
- **Chiamata MCP**:
  ```json
  codex_run(
    cwd="/path/to/repo",
    preset="fast",
    sandbox="read-only",
    output_schema="/path/to/repo/schemas/endpoints.schema.json",
    prompt="Analizza tutti i router in api/ e produci il JSON degli endpoint."
  )
  ```

---

### Caso 10 — Task multimodali con immagini e ricerca web nativa (`images` + `search`)

- **Quando usarlo**: passare uno screenshot/mockup in `images=[...]` oppure abilitare `search=true` per consultare documentazione aggiornata di librerie recenti.
- **Chiamata MCP**:
  ```json
  codex_run(
    cwd="/path/to/webapp",
    preset="standard",
    images=["/path/to/webapp/docs/mockup-card.png"],
    search=true,
    prompt="Allinea src/components/Card.tsx al mockup allegato."
  )
  ```

---

### Caso 11 — Delegare task a Google Colab tramite `codex-router` (`colab-colibri`)

- **Quando usarlo**: vuoi eseguire un modello MoE su Google Colab (es. `Qwen4-35B-A3B`, 256K context) da Codex CLI tramite `codex-router`.
- **Prerequisiti**:
  1. `colab-colibri` registrato in `codex-router` (`colab-colibri sync-codex-router -RestartCodexRouter` su Windows, oppure `./colab-colibri.sh sync-codex-router --restart-codex-router` su Linux/macOS).
  2. Tunnel SSH locale attivo (`colab-colibri -FallbackGpu T4`).
- **Esempi di lancio con i parametri corretti**:
  ```python
  # 1. Verifica che il preset 'colab-colibri' sia disponibile
  codex_health()

  # 2. Esecuzione sincrona con preset dedicato (colab-colibri/active, effort high)
  codex_run(
      cwd="/path/to/repo",
      preset="colab-colibri",
      sandbox="workspace-write",
      prompt="Implementa la classe Cache e aggiungi i test unittest.",
  )

  # 3. Override effort (su Qwen4 usare low, high oppure xhigh; evitare medium)
  codex_run(
      cwd="/path/to/repo",
      preset="colab-colibri",
      reasoning_effort="xhigh",
      sandbox="read-only",
      prompt="Analizza eventuali race condition in worker.py e proponi una patch.",
  )

  # 4. Code review su modifiche non committate (supportata perché non usa --oss)
  codex_review(
      cwd="/path/to/repo",
      uncommitted=True,
      preset="colab-colibri",
  )

  # 5. Follow-up su sessione esistente
  codex_resume(
      cwd="/path/to/repo",
      thread_id="...",
      preset="colab-colibri",
      prompt="Aggiungi i test per il caso limite timeout.",
  )
  ```
- **Nota operativa**: rispetto a Codex App desktop (che invia centinaia di tool nel prompt iniziale), Codex CLI ha un overhead di tool molto più contenuto; inoltre, su Qwen4-35B-A3B evita `reasoning_effort="medium"` (HTTP 400).

---

## 3. Anti-pattern da evitare

| Errore comune | Perché crea problemi | Soluzione corretta |
| :--- | :--- | :--- |
| Lanciare più `codex_start` su un repo con `worktree=false` | I worker scrivono sulla stessa working tree e si sovrascrivono | Impostare **sempre `worktree=true`** su ogni worker parallelo in scrittura |
| Passare `oss` / `local_provider` / `profile` a `codex_resume` o `codex_review` | `codex exec resume/review` non supportano questi flag | Usare `codex_run` o `codex_start` per modelli locali o profili |
| Usare `sandbox="danger-full-access"` di default | Disabilita il sandboxing senza necessità | Usare `workspace-write` (o `read-only` per analisi) |
| Dare brief vaghi | Codex spreca turni esplorando | Specificare file target, vincoli, stile e comando di test finale |
| Usare `reasoning_effort="medium"` con Qwen4 su `colab-colibri` | Qwen4-35B-A3B in Colibri restituisce `HTTP 400` su `medium` | Usare `preset="colab-colibri"` (`high`) oppure `low` / `xhigh` |

---

## 4. Template rapido di prompt efficace

```text
Delega a Codex [con preset fast|standard|deep | modello <X> | reasoning <Y>]:
- Directory: <percorso repo>
- Obiettivo: <cosa implementare / analizzare / correggere>
- Vincoli: <file coinvolti, skill $<nome>, read-only|workspace-write, worktree=true se parallelo>
- Verifica: <comando di test da eseguire e controllo finale richiesto ad Antigravity>
```
