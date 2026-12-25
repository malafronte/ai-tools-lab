# Tutorial — Graph Engineering con OpenAI Codex **nativo (senza `cxo`)** · .NET 11

Questa cartella mostra come realizzare **TaskBoard Mini (ASP.NET Core Minimal API, `net11.0`)** ([`SPEC.md`](./SPEC.md)) usando **solo le funzionalità native di OpenAI Codex CLI**: `AGENTS.md`, `.codex/agents/*.toml`, `spawn_agent`, `wait_agent` / mailbox `v2` e `git worktree` / `codex exec --worktree`.

---

## 1. Cosa cambia rispetto a Codex + `cxo`

| Aspetto | Codex + `cxo` ([`../codex-web-graph/`](../codex-web-graph/TUTORIAL.md)) | Codex nativo (questa cartella) |
| --- | --- | --- |
| **Definizione del DAG** | JSON canonico validato da `cxo plan-run validate` (controllo automatico cicli e file sovrapposti) | Convenzione scritta in [`PLAN.md`](./PLAN.md) + [`AGENTS.md`](./AGENTS.md) (**nessun controllo automatico dei cicli**) |
| **Stato cross-session** | `.orchestrator/plans/taskboard-v1.state.json` scritto atomicamente da `advance --write-state` | Checkbox `[ ]`/`[x]` e *Log delle ondate* in [`PLAN.md`](./PLAN.md) aggiornati dal modello parent |
| **Ruoli e permessi** | Profilo **Adaptive** (L0–L7), Smart Delegation, preset (`daily`, `flash-first`, ecc.) | Due file TOML statici in [`.codex/agents/`](./.codex/agents/developer.toml) (`developer`, `reviewer`) |
| **Anti-polling** | Regole + telemetria `waitTurns` + lotti atomici `submit-batch` | Regole in `AGENTS.md` + timeout lunghi in [`.codex/config.example.toml`](./.codex/config.example.toml) |
| **Worktree paralleli** | `cxo worktree` con lock dell'unico integratore, `merge-check`, fallback non distruttivo | Comandi manuali `git worktree add` / `codex exec --worktree` / `git merge --no-ff` |
| **Review loop** | Automatic Review Loop su snapshot sigillati con triage per ID difetto | Ciclo guidato dal prompt (max 2 round) con subagente `reviewer` (`fork_turns="none"`, `read-only`) |
| **Costi e trust privacy** | Dashboard locale SQLite, listini OpenRouter, policy `public`/`private`/`sensitive` | Non disponibili nativamente |

---

## 2. Preparazione della cartella di prova

```sh
cp -r codex-native-web-graph ../taskboard-codex-native-demo
cd ../taskboard-codex-native-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11 (codex nativo)"
dotnet --version
```

Per ridurre i risvegli a vuoto di `wait_agent`, copia le impostazioni di [`.codex/config.example.toml`](./.codex/config.example.toml) nel tuo `.codex/config.toml` (o `~/.codex/config.toml`).

---

## 3. Opzione A — Esecuzione in chat Codex (più semplice)

Apri la cartella in **Codex** (con `/subagents` puoi controllare i worker attivi) e invia questo prompt:

> Leggi `AGENTS.md`, `SPEC.md` e `PLAN.md`. Esegui il piano `.NET 11` (`net11.0`) per ondate rispettando la *file ownership* esclusiva:
> 1) `T-01` con un subagente `developer`, poi verifica `dotnet test --filter TaskStoreTests` e aggiorna `PLAN.md`.
> 2) `T-02` e `T-03` **in parallelo** con due subagenti `developer` distinti, fai una sola attesa `wait_agent` per l'ondata, verifica i file e aggiorna `PLAN.md`.
> 3) `T-04` con un subagente `developer`, verifica `dotnet test` completo e aggiorna `PLAN.md`.
> 4) `T-05` con il subagente `reviewer` avviato con `fork_turns="none"` (sola lettura); se segnala difetti bloccanti esegui al massimo 2 round di fix e rilancia `dotnet test`, poi scrivi `REVIEW-REPORT.md` e chiudi `PLAN.md`.
> Non eseguire `git push`.

---

## 4. Opzione B — Isolamento forte con `git worktree` + `codex exec`

Se vuoi vero isolamento a livello di filesystem anche **senza `cxo`**, esegui manualmente i worktree per l'ondata 2 (dopo aver committato `T-01` su `main`):

```sh
# 1. Crea due worktree isolati partendo da main (dopo il commit di T-01)
git worktree add .worktrees/T-02 -b task/T-02 main
git worktree add .worktrees/T-03 -b task/T-03 main

# 2. Lancia due istanze headless separate (in due terminali paralleli)
codex exec -C .worktrees/T-02 "Leggi SPEC.md e implementa solo T-02 (Endpoints/TaskEndpoints.cs, tests/TaskBoard.Tests/TaskApiTests.cs) in .NET 11 e committa su task/T-02."
codex exec -C .worktrees/T-03 "Leggi SPEC.md e implementa solo T-03 (src/TaskBoard.Api/wwwroot/index.html, styles.css, app.js) e committa su task/T-03."

# 3. Unisci uno alla volta su main e pulisci i worktree
git merge --no-ff task/T-02 -m "feat(api): implementa endpoint Minimal API T-02"
git merge --no-ff task/T-03 -m "feat(ui): implementa bacheca Kanban T-03"
git worktree remove .worktrees/T-02
git worktree remove .worktrees/T-03
```

---

## 5. Ripresa cross-session

Se chiudi la chat a metà lavoro e ne apri una nuova:

> Leggi `PLAN.md`, `SPEC.md` e `git status`, poi riprendi esattamente dal primo ticket non completato (`[ ]`) seguendo le regole di `AGENTS.md`.

---

## 6. Verifica finale

```sh
dotnet test
dotnet run --project src/TaskBoard.Api
```

Controlla anche `REVIEW-REPORT.md` per verificare i criteri `AC-01..AC-06`.
