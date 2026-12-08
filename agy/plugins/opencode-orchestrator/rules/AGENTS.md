# Orchestrazione con OpenCode CLI (`opencode-orchestrator`)

Quando questo plugin è attivo, Antigravity può operare come **orchestratore** delegando task tecnici a OpenCode CLI tramite il server MCP `opencode-orchestrator` e la skill `opencode-orchestrator`:

- **Rispetta provider, modello e effort**: se l'utente indica `provider` (es. `openai`, `github-copilot`, `ollama`), `model`, `reasoning_effort`/`variant` (es. `xhigh`), `preset` o `free=true`, passali esplicitamente ai tool MCP (`opencode_run`, `opencode_start`, `opencode_resume`, `opencode_command`, `opencode_review`).
- **Comandi, skill e plugin headless**: per invocare slash command (`/review`, `/init`, ecc.) o `skills` in modalità headless usa `opencode_command`, `opencode_review(mode="command")` o i parametri `command`/`skills` sui tool MCP (richiede servizio condiviso `standalone=False` o `server_url`).
- **Modelli free**: quando l'utente chiede di usare un modello gratuito, usa `free=true` (o `preset="free"`) e verifica con `opencode_models(free_only=true)` se necessario.
- **Isola il parallelismo**: se lanci più `opencode_start` in scrittura sullo stesso repository Git, imposta `worktree=true` (o un nome dedicato) su ogni worker.
- **Verifica finale**: controlla sempre diff, test e `ok: true` prima di dichiarare completato un task delegato a OpenCode.
