# INSTALL.md — Guida di installazione per Antigravity (Gemini)

> Questo file è progettato per essere letto direttamente dall'agente **Antigravity (Gemini)** quando l'utente chiede di installare `codex-orchestrator`, `opencode-orchestrator` o entrambi.

---

## Istruzioni per l'agente (Antigravity)

Quando l'utente ti chiede di installare questo pacchetto (o uno dei due plugin):

1. **Determina cosa installare**:
   - Se l'utente non specifica quale plugin o skill vuole, chiediglielo oppure installa tutto (`--plugin all --skill all`) se lo ha richiesto esplicitamente.
   - Valori supportati per `--plugin`: `all`, `none`, `codex-orchestrator`, `opencode-orchestrator`.
   - Valori supportati per `--skill`: `all`, `none`, `review`.
2. **Verifica i prerequisiti**:
   - `uv` (obbligatorio per l'ambiente Python isolato dei server MCP);
   - `codex` CLI (se installa `codex-orchestrator`);
   - `opencode` CLI (se installa `opencode-orchestrator`);
   - `agy` CLI (consigliato per `agy plugin validate --strict`).
3. **Esegui l'installer cross-platform** dalla root di questo repository:
   ```bash
   uv run install.py --plugin all --skill all
   ```
   *(Oppure `--plugin codex-orchestrator` / `--plugin opencode-orchestrator` / `--plugin none` e `--skill review` / `--skill none`. Se `uv sync` richiede accesso alla rete e sei in sandbox, esegui il comando con approvazione fuori sandbox).*
4. **Verifica post-installazione**:
   - Conferma che `uv sync`, `pytest` e `agy plugin validate --strict` siano terminati con codice `0`.
   - Verifica con `agy plugin list --json` che il/i plugin compaiano attivi e controlla che `~/.gemini/config/skills/review/SKILL.md` sia presente se hai installato la skill `/review`.
5. **Comunica all'utente nella risposta finale**:
   - Il percorso dove i plugin sono stati installati (`~/.gemini/config/plugins/<nome>/`) e l'eventuale skill (`~/.gemini/config/skills/review/SKILL.md`, invocabile con `/review`).
   - I link alla pagina Customizations:
     - `[Codex Orchestrator](customization://codex-orchestrator)`
     - `[OpenCode Orchestrator](customization://opencode-orchestrator)`
   - La regola consigliata da aggiungere in **Settings > General > Global Permissions > MCP Tools**:
     - `codex-orchestrator_codex-orchestrator/*`
     - `opencode-orchestrator_opencode-orchestrator/*`
   - Ricordagli che i plugin e i relativi server MCP saranno attivi dalla sessione successiva (o dopo un reload).

---

## Installazione manuale alternativa (senza `install.py`)

```bash
# 1. Installa il plugin in ~/.gemini/config/plugins/
agy plugin install ./plugins/codex-orchestrator
agy plugin install ./plugins/opencode-orchestrator

# 2. Crea i rispettivi ambienti Python isolati
uv sync --project ~/.gemini/config/plugins/codex-orchestrator/server
uv sync --project ~/.gemini/config/plugins/opencode-orchestrator/server

# 3. Valida
agy plugin validate --strict ~/.gemini/config/plugins/codex-orchestrator
agy plugin validate --strict ~/.gemini/config/plugins/opencode-orchestrator
```

---

## Quick English Note for Agents

If the user asks you to install this repository in Antigravity:
1. Run `uv run install.py --plugin all` (or `codex-orchestrator` / `opencode-orchestrator`).
2. Confirm `pytest` and `agy plugin validate --strict` pass.
3. Share `[Codex Orchestrator](customization://codex-orchestrator)` / `[OpenCode Orchestrator](customization://opencode-orchestrator)` and the UI MCP permission patterns `codex-orchestrator_codex-orchestrator/*` and `opencode-orchestrator_opencode-orchestrator/*`.
