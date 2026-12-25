# Mandato operativo per Codex CLI nativo (senza `cxo`) · .NET 11

Copia e incolla il blocco seguente in una nuova chat di **Codex**:

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 /
net11.0, C#) seguendo il dossier presente nella cartella corrente.

Ordine di lettura obbligatorio:
1. README.md
2. 01-SPEC.md
3. 02-TICKET.md
4. 03-COLLAUDO.md
5. AVANZAMENTO.md

Modalità esecutiva (Codex CLI nativo, senza cxo):
- Tu (Root) coordini le fasi, verifichi i diff, esegui i test finali e resti
  l'unico writer di AVANZAMENTO.md.
- Esegui T-01 (solution .NET 11, TaskItem, TaskStore, TaskStoreTests) in
  sequenza, poi lancia T-02 (TaskEndpoints Minimal API) e T-03 (UI in wwwroot/)
  in parallelo tramite `spawn_agent` rispettando la file ownership esclusiva
  (in alternativa, usa `git worktree` separati se preferisci isolamento su FS).
- Anti-polling: dopo aver lanciato i worker dell'ondata 2, esegui una sola
  attesa `wait_agent` con timeout congruo; niente turni di controllo a vuoto.
- Esegui T-04 (Program.cs + TaskBoardE2ETests) e poi `dotnet test` completo.
- Per T-05 (review indipendente), avvia un subagente in sola lettura con
  `fork_turns="none"` (contesto pulito) e scrivi REVIEW-REPORT.md. In caso di
  difetti bloccanti esegui al massimo 2 round di fix mirati e rilancia i test.
- Aggiorna AVANZAMENTO.md al termine di ogni fase (stato, note, waitTurns).

Confini di sicurezza:
- Usa esclusivamente .NET 11 (TargetFramework: net11.0), Minimal API e xUnit.
- Non eseguire `git commit` né `git push` senza ordine esplicito.
- Non dichiarare completato il progetto se un criterio in 03-COLLAUDO.md fallisce.
```
