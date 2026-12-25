# Mandato operativo per Claude Code · .NET 11

Copia e incolla il blocco seguente in una nuova sessione **`claude`** (TUI) aperta nella cartella di lavoro.

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 /
net11.0, C#) seguendo il dossier presente nella cartella corrente.

Ordine di lettura obbligatorio:
1. CLAUDE.md
2. README.md
3. 01-SPEC.md
4. 02-TICKET.md
5. 03-COLLAUDO.md
6. AVANZAMENTO.md

Modalità esecutiva (Claude Code nativo, senza PLAN.json):
- Tu (sessione principale) pianifichi, integri sul branch principale, esegui
  i test finali e resti l'unico writer di AVANZAMENTO.md.
- Esegui T-01 (solution .NET 11, TaskItem, TaskStore e test unitari).
- Dopo T-01, lancia in parallelo T-02 (TaskEndpoints Minimal API) e T-03
  (UI in wwwroot/) tramite subagenti isolati con `isolation: worktree`,
  facendo restituire a ciascuno soltanto un riepilogo sintetico dei file
  modificati e dei test eseguiti.
- Integra i due rami, completa T-04 (Program.cs + test E2E xUnit) ed esegui
  `dotnet test` come verifica oggettiva.
- Esegui T-05 lanciando un subagente revisore in sola lettura (solo tool di
  lettura/ricerca) con contesto pulito che scriva il verdetto in
  REVIEW-REPORT.md. In caso di difetti bloccanti applica al massimo 2 round
  di fix mirati e rilancia `dotnet test`.
- Aggiorna AVANZAMENTO.md al termine di ogni fase con esiti e contatori e
  concludi riportando l'utilizzo stimato mostrato da `/cost`.

Confini di sicurezza:
- Usa esclusivamente .NET 11 (TargetFramework: net11.0), Minimal API e xUnit.
- Non eseguire `git commit` né `git push` senza ordine esplicito.
- Non dichiarare completato il progetto se un criterio in 03-COLLAUDO.md fallisce.
```
