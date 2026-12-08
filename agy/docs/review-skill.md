# Skill `/review` — Guida ed Esempi d'Uso

Skill standalone per **Google Antigravity** (`skills/review/SKILL.md`) che aggiunge il comando `/review` in stile Codex/OpenCode: esegue code review tecniche in **sola lettura** su modifiche non committate (default), commit, intervalli di commit, branch o pull request, con possibilità di delegare o incrociare la review su **`codex-orchestrator`** o **`opencode-orchestrator`**.

---

## 1. Installazione

Con l'installer cross-platform dalla root del repository:

```bash
# Installa plugin + skill /review
uv run install.py --plugin all --skill review

# Oppure installa solo la skill /review
uv run install.py --plugin none --skill review
```

In alternativa, copia manualmente la cartella `skills/review/` in `~/.gemini/config/skills/review/`.
Una volta installata, digita `/review` nella chat di Antigravity (dalla sessione successiva o dopo un reload).

---

## 2. Target supportati

| Input dopo `/review` | Cosa analizza | Comandi Git/GitHub usati |
| :--- | :--- | :--- |
| *(vuoto)* | Tutte le modifiche non committate | `git diff`, `git diff --cached`, `git status --short` |
| `<sha>` (es. `a1b2c3d`) | Un singolo commit | `git show <sha>` |
| `HEAD~8..HEAD` / `"ultime 8 commit"` | Un intervallo di commit | `git log --oneline -n 8` + `git diff HEAD~8..HEAD` |
| `<branch>` (es. `main`) | Differenze del branch corrente rispetto al base | `git log <branch>..HEAD --oneline` + `git diff <branch>...HEAD` |
| `#42` oppure URL PR GitHub | Una pull request | `gh pr view <pr>` + `gh pr diff <pr>` |

La skill impone di **leggere integralmente i file modificati e i nuovi file untracked** (non solo le righe del diff), verificare le convenzioni del progetto (`AGENTS.md`, `CONVENTIONS.md`, `.editorconfig`), concentrarsi su **bug**, **struttura**, **performance** (solo se chiaramente problematica) e **cambi di comportamento**, e restituire finding fattuali ordinati per severità con riferimenti `file:riga`.

---

## 3. Esempi d'uso per motore

### A. Modelli nativi di Antigravity (default)

Quando non specifichi un backend esterno, Antigravity esegue la review direttamente con il modello attivo in chat applicando integralmente il protocollo in sola lettura.

- **Modifiche non committate**:
  > `/review`
- **Singolo commit o intervallo**:
  > `/review HEAD`
  > `/review ultime 8 commit`
- **Confronto con branch o Pull Request**:
  > `/review main`
  > `/review #42`
- **Review focalizzata su un aspetto specifico**:
  > `/review src/auth/ concentrandoti su race condition, gestione errori e auth bypass`
- **Analisi più profonda su modifiche estese**:
  > `/boost /review main`

---

### B. Delega a `codex-orchestrator` (3 modalità)

> **Nota**: il plugin GUI *«Codex App Tool: Desktop Review»* dell'app desktop di ChatGPT non è esposto da Codex CLI. Tramite `codex-orchestrator` sono disponibili **3 modalità** da CLI:

1. **Modalità 1 — Reviewer nativo Codex CLI (`codex_review`)**:
   - Ideale per review standard su `uncommitted=true`, `base="<branch>"` o `commit="<sha>"`.
   - *Esempio in chat*:
     > `/review usa codex (codex_review, preset="deep") sulle modifiche non committate`
   - *Chiamata MCP*: `codex_review(cwd="/path/to/repo", uncommitted=true, preset="deep")` *(ricorda che `uncommitted` ha default `false` e va esplicitato)*.

2. **Modalità 2 — Skill «Review Agent» di Codex CLI (`codex_run` in `read-only`)**:
   - Utile per sfruttare la skill integrata di Codex anche su **PR**, **intervalli di commit**, **`profile`**, modelli locali (`local-ollama` / `local-lmstudio`) o **`output_schema`** JSON.
   - *Esempio in chat*:
     > `/review #42 delegando a codex con la skill Review Agent in read-only e preset deep`
   - *Chiamata MCP*: `codex_run(cwd="/path/to/repo", sandbox="read-only", preset="deep", prompt="Usa la skill Review Agent per revisionare la PR #42...")`.

3. **Modalità 3 — Prompt custom in stile Codex su Codex CLI (`codex_run` in `read-only`)**:
   - Impone esattamente la checklist, il tono e il formato di `/review` anche su Codex.
   - *Esempio in chat*:
     > `/review ultime 8 commit usando codex in read-only con modello o3 e il prompt completo della skill`
   - *Chiamata MCP*: `codex_run(cwd="/path/to/repo", sandbox="read-only", model="o3", reasoning_effort="high", prompt="<prompt strutturato della skill /review con input: ultime 8 commit>")`.

---

### C. Delega a `opencode-orchestrator` (2 modalità)

1. **Modalità A — Comando nativo `/review` di OpenCode (`mode="command"`, consigliata)**:
   - Invoca il comando built-in `/review` di OpenCode tramite OpenCode v2 HTTP API (`agent="plan"` read-only di default). Richiede servizio condiviso (`standalone=False`) o `server_url`.
   - *Esempio con modello gratuito*:
     > `/review HEAD usando il comando nativo /review di opencode con un modello free`
   - *Chiamata MCP*: `opencode_review(cwd="/path/to/repo", commit="HEAD", mode="command", free=true)`
   - *Esempio su branch o PR con provider specifico*:
     > `/review #42 con opencode su provider github-copilot, modello gpt-6.2-sol, effort xhigh`
   - *Chiamata MCP*: `opencode_review(cwd="/path/to/repo", pr="#42", mode="command", provider="github-copilot", model="gpt-6.2-sol", reasoning_effort="xhigh")`.

2. **Modalità B — Prompt custom in stile Codex su OpenCode (`mode="custom"`)**:
   - Invia un prompt strutturato tramite `opencode_run` (`agent="plan"`), utile per imporre la checklist della skill `/review` o per eseguire con `standalone=True`.
   - *Esempio in chat*:
     > `/review main delegando a opencode in modalità custom con preset deep`
   - *Chiamata MCP*: `opencode_review(cwd="/path/to/repo", base="main", mode="custom", preset="deep", prompt="<criteri della skill /review>")`.

---

### D. Cross-review multi-motore

Puoi chiedere ad Antigravity di combinare i motori per modifiche critiche e sintetizzare i risultati:

> `/review main: fai una review con Antigravity, una seconda opinione con codex_review (preset deep) e una con opencode_review (mode="command", free=true), poi unifica i finding verificando i file:riga`

---

## 4. Confronto rapido tra i motori

| Motore | Invocazione principale | Target supportati | Note |
| :--- | :--- | :--- | :--- |
| **Antigravity (nativo)** | Diretta in chat (`/review`) | Uncommitted, commit, intervallo, branch, PR | Zero overhead, lettura diretta file e subagente `research` |
| **Codex (`codex_review`)** | `codex_review` | Uncommitted, commit, branch | Non accetta `profile`/`oss` né `prompt` custom con flag target |
| **Codex (`Review Agent` / custom)** | `codex_run(sandbox="read-only")` | Tutti (inclusi PR e intervalli) | Supporta `profile`, modelli locali e `output_schema` JSON |
| **OpenCode (`/review` nativo)** | `opencode_review(mode="command")` | Uncommitted, commit, branch, PR, target libero | Usa OpenCode v2 HTTP API (`standalone=False`); supporta `free=true` |
| **OpenCode (custom)** | `opencode_review(mode="custom")` | Tutti | Compatibile anche con `standalone=True` |
