#!/usr/bin/env bash
set -euo pipefail

# DAG deterministico esterno per TaskBoard Mini (.NET 11) con Claude Code.
# Esegui questo script SOLO su una copia esterna inizializzata con Git
# (almeno un commit iniziale su main/master).

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Errore: inizializza prima Git con un commit iniziale." >&2
  exit 1
fi

echo "=== Fase 1 — T-01 (sequenziale) ==="
claude -p "Leggi CLAUDE.md, SPEC.md e PLAN.json. Implementa solo T-01 (.NET 11, TaskItem, TaskStore e TaskStoreTests). Verifica con dotnet test --filter TaskStoreTests."

echo "=== Fase 2 — T-02 || T-03 (fan-out parallelo su worktree isolati) ==="
claude --worktree t02-api -p "Leggi SPEC.md e implementa solo T-02 (TaskEndpoints.cs e TaskApiTests.cs). Verifica con dotnet test --filter TaskApiTests." &
PID_T02=$!

claude --worktree t03-ui -p "Leggi SPEC.md e implementa solo T-03 (src/TaskBoard.Api/wwwroot/index.html, styles.css, app.js con rendering anti-XSS)." &
PID_T03=$!

wait "$PID_T02" "$PID_T03"

echo "=== Fase 3 — Merge e T-04 (integrazione + test E2E) ==="
# Nota: verifica i nomi effettivi dei branch creati da --worktree nel tuo ambiente.
git merge --no-edit t02-api t03-ui
claude -p "Leggi SPEC.md e completa solo T-04 (Program.cs e TaskBoardE2ETests.cs). Verifica con dotnet test."
dotnet test

echo "=== Fase 4 — T-05 (review indipendente read-only, max 2 round) ==="
for round in 1 2; do
  review="$(claude -p "Agisci come il subagente reviewer in sola lettura definito in .claude/agents/reviewer.md. Valuta AC-01..AC-06 rispetto a SPEC.md. Inizia con APPROVATO oppure MODIFICHE RICHIESTE.")"
  printf "# REVIEW-REPORT (round %s)\n\n%s\n" "$round" "$review" > REVIEW-REPORT.md
  echo "=== Review round $round ==="
  echo "$review"
  if echo "$review" | head -n 1 | grep -q "^APPROVATO"; then
    echo "Pipeline completata e approvata al round $round."
    exit 0
  fi
  if [ "$round" -eq 2 ]; then
    echo "Review non approvata dopo 2 round: intervento umano richiesto." >&2
    exit 1
  fi
  claude -p "Risolvi solo i difetti bloccanti indicati in REVIEW-REPORT.md e riesegui dotnet test."
  dotnet test
done
