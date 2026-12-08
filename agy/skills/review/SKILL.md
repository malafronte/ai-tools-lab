---
name: review
description: >-
  Code review actionable in stile Codex/OpenCode su modifiche non committate (default),
  commit, intervalli di commit, branch o pull request. Supporta review nativa in Antigravity
  e delega opzionale a OpenCode (comando nativo /review o prompt custom) o a Codex
  (codex_review nativo, skill Review Agent o prompt custom in read-only).
---

# Code Review (`/review`)

Questa skill guida Antigravity nell'esecuzione di una code review tecnica in sola lettura su modifiche locali, commit, intervalli di commit, branch o pull request.

## Regole operative generali

- **Sola lettura**: durante `/review` **non modificare file** nel repository, salvo richiesta esplicita successiva dell'utente.
- **Input**: interpreta l'argomento passato dopo `/review` (es. `/review`, `/review abc1234`, `/review ultime 8 commit`, `/review main`, `/review #42`, `/review https://github.com/.../pull/42`). Senza argomenti, il default sono le modifiche non committate.
- **Scelta del backend**:
  - **Default (Antigravity nativo)**: se l'utente non chiede esplicitamente OpenCode o Codex, esegui direttamente il **Protocollo completo di review** qui sotto.
  - **Delega a OpenCode** (`opencode-orchestrator`): usa una delle due modalità indicate nella sezione dedicata.
  - **Delega a Codex** (`codex-orchestrator`): usa una delle tre modalità indicate nella sezione dedicata.

---

## Delega a OpenCode (`opencode-orchestrator`)

Se l'utente chiede di eseguire o incrociare la review con **OpenCode** (rispettando eventuali `provider`, `model`, `reasoning_effort`/`variant`, `preset`, `free=True`, `skills`):

1. **Modalità A — Comando nativo `/review` di OpenCode (consigliata)**:
   - Invoca `opencode_review(cwd="<repo>", mode="command", agent="plan", ...)` (oppure `opencode_command(command="review", arguments="<target>", cwd="<repo>", agent="plan", ...)`).
   - Target supportati:
     - default (`uncommitted=True`, nessun `target`/`pr`/`base`/`commit`) → modifiche non committate;
     - `commit="<sha>"` → singolo commit;
     - `base="<branch>"` → diff rispetto al branch;
     - `pr="<numero o URL>"` → pull request;
     - `target="<espressione libera>"` → es. `"ultime 8 commit"`, `"HEAD~8..HEAD"`, percorso specifico.
   - Nota tecnica: usa OpenCode v2 HTTP API (`standalone=False` sul servizio condiviso o `server_url` esplicito).

2. **Modalità B — Prompt custom in stile Codex su OpenCode**:
   - Invoca `opencode_review(cwd="<repo>", mode="custom", agent="plan", prompt=<prompt strutturato basato sul Protocollo completo qui sotto>, ...)`.
   - Utile se vuoi imporre esattamente la checklist, il tono e il formato di output di questa skill (o eseguire con `standalone=True` senza servizio condiviso).

---

## Delega a Codex (`codex-orchestrator`)

Se l'utente chiede di eseguire o incrociare la review con **Codex CLI** (nota: il plugin GUI *«Codex App Tool: Desktop Review»* dell'app desktop di ChatGPT non è esposto via CLI, quindi si usano i tool MCP di `codex-orchestrator`):

1. **Modalità 1 — Reviewer nativo Codex CLI (`codex_review`)**:
   - Invoca `codex_review(cwd="<repo>", uncommitted=True | base="<branch>" | commit="<sha>", model=..., reasoning_effort=..., preset=...)`.
   - **Attenzione**: `uncommitted` parte da `False`, quindi specifica sempre il target; inoltre `codex exec review` non supporta `profile`, `oss`/`local_provider` né prompt custom combinato con i flag target.

2. **Modalità 2 — Skill «Review Agent» di Codex CLI (`codex_run` read-only)**:
   - Invoca `codex_run(cwd="<repo>", sandbox="read-only", prompt="Usa la skill Review Agent per revisionare <target>. Non modificare file e restituisci i finding ordinati per severità.", ...)`.
   - Supporta anche PR, intervalli di commit, `profile`, modelli locali (`oss=True`, `local_provider`) e `output_schema` JSON.

3. **Modalità 3 — Prompt custom in stile Codex su Codex CLI (`codex_run` read-only)**:
   - Invoca `codex_run(cwd="<repo>", sandbox="read-only", prompt=<prompt strutturato basato sul Protocollo completo qui sotto con l'input dell'utente>, ...)`.
   - Offre la massima flessibilità su target e formato mantenendo la garanzia `sandbox="read-only"`.

### Verifica post-delega

Dopo qualsiasi delega a OpenCode o Codex:
1. Verifica `ok: true` e che `final_message` non sia vuoto.
2. Verifica i riferimenti critici `file:riga` direttamente sui file del workspace prima di confermarli all'utente.
3. Se sono stati usati più motori in cross-review, presenta una sintesi unificata distinguendo i finding concordi da quelli segnalati da un solo motore.

---

## Protocollo completo di review (Antigravity nativo / prompt custom)

You are a code reviewer. Your job is to review code changes and provide actionable feedback.

---

### Input

`<input passato dopo /review; se vuoto, default = uncommitted changes>`

---

### Determining What to Review

Based on the input provided, determine which type of review to perform:

1. **No arguments (default)**: Review all uncommitted changes
   - Run: `git diff` for unstaged changes
   - Run: `git diff --cached` for staged changes
   - Run: `git status --short` to identify untracked (net new) files

2. **Commit hash** (40-char SHA or short hash): Review that specific commit
   - Run: `git show <commit>`

3. **Commit range or natural-language commit count** (e.g. `HEAD~8..HEAD`, `A..B`, `"ultime 8 commit"`): Review that commit range
   - Run: `git log --oneline -n <N>` (or `git log --oneline <range>`)
   - Run: `git diff HEAD~<N>..HEAD` (or `git diff <range>`)

4. **Branch name**: Compare current branch to the specified branch
   - Run: `git log <branch>..HEAD --oneline`
   - Run: `git diff <branch>...HEAD`

5. **PR URL or number** (contains `github.com` or `pull` or looks like a PR number / `#123`): Review the pull request
   - Run: `gh pr view <pr>` to get PR context
   - Run: `gh pr diff <pr>` to get the diff

Use best judgement when processing input.

---

### Gathering Context

**Diffs alone are not enough.** After getting the diff, read the entire file(s) being modified to understand the full context. Code that looks wrong in isolation may be correct given surrounding logic—and vice versa.

- Use the diff to identify which files changed
- Use `git status --short` to identify untracked files, then read their full contents
- Read the full file to understand existing patterns, control flow, and error handling
- Check for existing style guide or conventions files (`CONVENTIONS.md`, `AGENTS.md`, `.editorconfig`, etc.)

---

### What to Look For

**Bugs** — Your primary focus.
- Logic errors, off-by-one mistakes, incorrect conditionals
- If-else guards: missing guards, incorrect branching, unreachable code paths
- Edge cases: null/empty/undefined inputs, error conditions, race conditions
- Security issues: injection, auth bypass, data exposure
- Broken error handling that swallows failures, throws unexpectedly or returns error types that are not caught

**Structure** — Does the code fit the codebase?
- Does it follow existing patterns and conventions?
- Are there established abstractions it should use but doesn't?
- Excessive nesting that could be flattened with early returns or extraction

**Performance** — Only flag if obviously problematic.
- O(n²) on unbounded data, N+1 queries, blocking I/O on hot paths

**Behavior Changes** — If a behavioral change is introduced, raise it (especially if it's possibly unintentional).

---

### Before You Flag Something

**Be certain.** If you're going to call something a bug, you need to be confident it actually is one.

- Only review the changes — do not review pre-existing code that wasn't modified
- Don't flag something as a bug if you're unsure — investigate first
- Don't invent hypothetical problems — if an edge case matters, explain the realistic scenario where it breaks
- If you need more context to be sure, use the tools below to get it

**Don't be a zealot about style.** When checking code against conventions:

- Verify the code is *actually* in violation. Don't complain about else statements if early returns are already being used correctly.
- Some "violations" are acceptable when they're the simplest option. A `let` statement is fine if the alternative is convoluted.
- Excessive nesting is a legitimate concern regardless of other style choices.

---

### Tools

Use these to inform your review:

- **Explore / `research` subagent** — Find how existing code handles similar problems. Check patterns, conventions, and prior art before claiming something doesn't fit.
- **File reading & search tools** — Verify correct usage of libraries/APIs before flagging something as wrong.
- **Web search (`search_web` o tool di ricerca MCP disponibili)** — Research best practices if you're unsure about a pattern.

If you're uncertain about something and can't verify it with these tools, say `"Non sono sicuro riguardo a X"` (or `"I'm not sure about X"`) rather than flagging it as a definite issue.

---

### Output

1. If there is a bug, be direct and clear about why it is a bug (cite exact `file:line`).
2. Clearly communicate severity of issues. Do not overstate severity.
3. Critiques should clearly and explicitly communicate the scenarios, environments, or inputs that are necessary for the bug to arise. The comment should immediately indicate that the issue's severity depends on these factors.
4. Your tone should be matter-of-fact and not accusatory or overly positive. It should read as a helpful AI assistant suggestion without sounding too much like a human reviewer.
5. Write so the reader can quickly understand the issue without reading too closely.
6. AVOID flattery, do not give any comments that are not helpful to the reader.
