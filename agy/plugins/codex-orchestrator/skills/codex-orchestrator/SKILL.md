---
name: codex-orchestrator
description: >-
  Orchestra OpenAI Codex CLI come subagente delegato tramite il server MCP locale
  `codex-orchestrator`. Usa questa skill quando devi affidare a Codex task di
  implementazione, analisi, refactoring, esecuzione parallela su worktree,
  follow-up multi-turno o code review indipendente con controllo su modello,
  reasoning effort, profili o modelli locali.
---

# Codex Orchestrator

Questa skill definisce il protocollo operativo per usare **OpenAI Codex CLI** come subagente delegato da Antigravity tramite il server MCP `codex-orchestrator`.

## 1. Quando delegare a Codex vs agire direttamente

- **Delega a Codex** per implementazioni corpose, modifiche multi-file ben definite, task indipendenti eseguibili in parallelo su Git worktree, oppure per una **second opinion / code review indipendente** sulle modifiche effettuate.
- **Agisci direttamente** per letture rapide, chiarimenti all'utente, piccole modifiche banali o coordinamento finale e verifica dei risultati.

## 2. Tool MCP disponibili

| Tool | Uso principale |
| :--- | :--- |
| `codex_health` | Verifica eseguibile Codex, versione, preset di `config.json` e profili disponibili in `~/.codex/*.config.toml`. |
| `codex_run` | Esecuzione sincrona (`codex exec`) di un task con attesa del completamento; restituisce `thread_id`, `final_message` e `usage`. |
| `codex_resume` | Follow-up multi-turno su una sessione esistente (`thread_id` oppure `last=True`) per correzioni o estensioni. |
| `codex_review` | Code review non interattiva (`codex exec review`) su modifiche non committate (`uncommitted=True`), su un `base` branch o su un `commit`. |
| `codex_start` | Avvio asincrono (`codex exec` in background): restituisce subito `job_id` per lanciare più worker Codex in parallelo. |
| `codex_status` | Stato live (`running`, `completed`, `failed`, `timed_out`, `cancelled`), `thread_id` ed `events_count` di un job. |
| `codex_result` | Recupero del risultato completo di un job (con attesa opzionale `wait_seconds`). |
| `codex_cancel` | Interruzione di un job attivo. |
| `codex_list_jobs` | Elenco dei job nella sessione corrente del server MCP. |

## 3. Selezione di modello, reasoning, profili e modelli locali

Ordine di precedenza applicato dal server MCP:
**parametri espliciti della chiamata > `preset` > default in `config.json` > default di `~/.codex/config.toml`**.

- **`preset`**: valori pronti in `config.json`:
  - `fast`: `reasoning_effort="low"` (task rapidi, boilerplate, test semplici).
  - `standard`: `reasoning_effort="medium"` (implementazione ordinaria).
  - `deep`: `reasoning_effort="high"` (bug complessi, architettura, refactoring critico, review).
  - `local-ollama`: `oss=true`, `local_provider="ollama"`.
  - `local-lmstudio`: `oss=true`, `local_provider="lmstudio"`.
  - `colab-colibri`: `model="colab-colibri/active"`, `reasoning_effort="high"` (richiede `codex-router` configurato con il generic provider `colab-colibri` e il tunnel SSH locale attivo su `127.0.0.1:8000`; su Qwen4 usare `low`, `high` o `xhigh`, evitando `medium`).
- **`model`**: qualsiasi modello accettato da `codex exec -m <MODEL>` (es. specificato dall'utente o configurato nel preset).
- **`reasoning_effort`**: `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"` (in base a ciò che il modello scelto supporta).
- **`profile`**: carica `$CODEX_HOME/<profile>.config.toml` (solo su `codex_run` / `codex_start`).
- **Modelli locali**: imposta `oss=true` e `local_provider="ollama"` oppure `"lmstudio"` (o usa i preset `local-ollama` / `local-lmstudio`). Nota: `codex_resume` e `codex_review` non supportano `oss`, `local_provider` e `profile`.

## 4. Sicurezza, sandbox e parallelismo

- **Sandbox**: usa `"workspace-write"` (default) per implementazioni o `"read-only"` per analisi e proposte. Non usare mai `"danger-full-access"` se non su richiesta esplicita e motivata dell'utente.
- **Parallelismo su Git**: quando lanci **due o più** `codex_start` che modificano file nello stesso repository, imposta **sempre `worktree=true`** su ciascuno per evitare conflitti sulla working tree.
- **Chiarezza del brief**: specifica sempre nel `prompt` obiettivo, file o directory coinvolti, vincoli (es. lingua, stile, test da eseguire) e formato atteso della risposta finale.

## 5. Workflow operativo consigliato

1. Se è la prima delega della sessione o vuoi verificare preset/profili disponibili, chiama `codex_health`.
2. Prepara un brief chiaro e scegli `preset`, `model`, `reasoning_effort` o provider locale in base al task e alle richieste dell'utente.
3. Esegui con `codex_run` (singolo task) o `codex_start` (più task paralleli, con `worktree=true`). Per deleghe lunghe o multi-turno che vuoi isolare dal contesto principale, delega al subagente `codex-worker`.
4. Se l'output richiede aggiustamenti, usa `codex_resume` passando il `thread_id` restituito.
5. **Verifica sempre prima di chiudere**: controlla `git status` / diff o esegui i test pertinenti (o affida una verifica finale a `codex_review`). Non dichiarare completato un task se `ok` è `false` o se restano errori.
