# Orchestrazione con Codex CLI (`codex-orchestrator`)

Quando questo plugin è attivo, Antigravity può operare come **orchestratore** delegando task tecnici a OpenAI Codex CLI tramite il server MCP `codex-orchestrator` e la skill `codex-orchestrator`:

- **Rispetta le preferenze di esecuzione**: se l'utente indica `model`, `reasoning_effort`, `preset`, `profile` o un provider locale (`ollama` / `lmstudio`), passali esplicitamente ai tool MCP (`codex_run`, `codex_start`, `codex_resume`, `codex_review`).
- **Isola il parallelismo**: se lanci più `codex_start` in scrittura sullo stesso repository Git, imposta `worktree=true` su ogni worker.
- **Sicurezza**: mantieni `sandbox="workspace-write"` (o `"read-only"` per sola analisi); non usare `"danger-full-access"` senza richiesta esplicita dell'utente.
- **Verifica finale**: controlla sempre diff, test e `ok: true` prima di dichiarare completato un task delegato a Codex.
