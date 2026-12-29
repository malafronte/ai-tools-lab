# Tutorial — Graph Engineering con OpenAI Codex + `cxo` · .NET 11

Questo progetto mostra come impostare **TaskBoard Mini (ASP.NET Core Minimal API, `net11.0`)** (specifica in [`SPEC.md`](./SPEC.md)) usando **`cxo` (`codex-orchestrator` 4.0.0)**: DAG persistente cross-session con `recommendedRoute`, coordinatori di fase (`maxDepth: 2`, `flat-fallback` automatico a `1`), Git worktree paralleli e review indipendente a contesto pulito (`fork_turns="none"`).

---

## 1. Preparazione della cartella di prova

Copia questa cartella fuori dal repository di documentazione, inizializza Git (obbligatorio per `cxo worktree`) e verifica il setup:

```sh
cp -r codex-web-graph ../taskboard-codex-demo
cd ../taskboard-codex-demo
git init
git add .
git commit -m "chore: starter taskboard mini net11"

dotnet --version
cxo status
cxo preset use hybrid --project
```

> Puoi usare anche `openai` se non vuoi abilitare worker esterni via `codex-router`, oppure `external` per delegare tutto a modelli esterni. *(Gli alias storici `cxo setup verify` e `cxo setup apply project daily` restano compatibili e mappati su `hybrid`.)*

---

## 2. Validare (o importare) il DAG

Il file canonico [`.orchestrator/plans/taskboard-v1.json`](./.orchestrator/plans/taskboard-v1.json) è già pronto. Per verificarlo:

```sh
cxo plan-run validate taskboard-v1 --compact
```

In alternativa, se vuoi rigenerarlo dalla tabella Markdown [`04-TICKET.md`](./04-TICKET.md):

```sh
cxo plan-run import --format=markdown --file=04-TICKET.md --plan-id=taskboard-v1 --worktrees=auto --write --compact
```

Entrambi controllano assenza di cicli (`detectCycle`), esistenza delle dipendenze (`dependsOn`) e sovrapposizioni di file nei gruppi paralleli (`parallelConflicts: 0`).

---

## 3. Calcolare le ondate e lanciare i worktree paralleli

```sh
# Ondata 1: deve restituire ["T-01"]
cxo plan-run next taskboard-v1 --compact
```

Dopo che `T-01` è stato completato e registrato nello stato (`--write-state`), l'ondata successiva restituisce **`["T-02", "T-03"]` con `createWorktrees: true`**. I comandi di isolamento sono:

```sh
cxo worktree preflight --compact
cxo worktree create T-02 --base=main --plan=taskboard-v1 --compact
cxo worktree create T-03 --base=main --plan=taskboard-v1 --compact
cxo worktree list --compact
```

Quando entrambi i worker hanno terminato nei rispettivi worktree, l'integratore (Root) li controlla e li unisce **uno alla volta sotto lock esclusivo**:

```sh
cxo worktree inspect T-02 --compact
cxo worktree merge-check T-02 --into=main --compact
cxo worktree merge T-02 --into=main --confirm --compact
cxo worktree cleanup T-02 --compact

cxo worktree inspect T-03 --compact
cxo worktree merge-check T-03 --into=main --compact
cxo worktree merge T-03 --into=main --confirm --compact
cxo worktree cleanup T-03 --compact
```

---

## 4. Avanzamento e ripresa cross-session

Per avanzare dopo una fase passando il `phase-report.json` compatto (`estimatedReportTokens <= 600`):

```sh
cxo plan-run advance taskboard-v1 --report-file=phase-1-report.json --write-state --compact
```

Il comando salva lo stato in **`.orchestrator/plans/taskboard-v1.state.json`**. Se chiudi la chat e ne apri una nuova il giorno dopo, ti basta rieseguire:

```sh
cxo plan-run next taskboard-v1 --state-file=.orchestrator/plans/taskboard-v1.state.json --compact
```

Il motore riparte esattamente dall'ondata successiva senza rileggere la cronologia della chat precedente.

---

## 5. Prompt pronto per eseguire tutto in chat Codex

Apri `taskboard-codex-demo` in Codex e incolla:

> Esegui il piano DAG `taskboard-v1` (`.orchestrator/plans/taskboard-v1.json`) seguendo `SPEC.md` (ASP.NET Core Minimal API `.NET 11` / `net11.0`) in modalità `full-until-blocked`. Usa `cxo plan-run next` / `advance --write-state` con `--compact` (seguendo le `recommendedRoute` del preset attivo), isola l'ondata parallela `T-02` e `T-03` su Git worktree separati con `cxo worktree`, fai merge sotto lock esclusivo (`--into=main --confirm`) e chiudi con review indipendente (`T-05`, `role: "review"`, `fork_turns="none"`, `REVIEW-REPORT.md`) e `dotnet test` verde. Output sobrio in chat. Non eseguire `git push`.

*(Con l'hook `UserPromptSubmit` approvato in **Settings → Hooks** non serve richiamare `$orchestrate`; aggiungilo solo se vuoi forzare esplicitamente la delega.)*

---

## 6. Verifica finale e osservabilità costi

```sh
# Test completi xUnit e avvio dell'app locale
dotnet test
dotnet run --project src/TaskBoard.Api

# Verifica risparmio, stato live e dashboard locale
cxo analytics savings --compact
cxo live --compact
cxo dashboard
```
