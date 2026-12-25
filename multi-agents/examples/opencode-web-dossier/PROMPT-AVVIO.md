# Mandato operativo per OpenCode · .NET 11

Copia e incolla il blocco seguente in una nuova sessione di **OpenCode**:

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 /
net11.0, C#) seguendo il dossier presente nella cartella corrente.

Ordine di lettura obbligatorio:
1. README.md
2. 01-SPEC.md
3. 02-TICKET.md
4. 03-COLLAUDO.md
5. AVANZAMENTO.md

Modalità esecutiva (OpenCode nativo, dossier leggero):
- Tu (agente primary) pianifichi, integri, esegui i test finali e resti
  l'unico writer di AVANZAMENTO.md.
- Esegui T-01 (solution .NET 11, TaskItem, TaskStore, TaskStoreTests) in
  sequenza, poi lancia T-02 (TaskEndpoints Minimal API) e T-03 (UI in wwwroot/)
  in parallelo tramite child session asincrone dei subagenti rispettando la
  file ownership esclusiva. Non fare polling manuale: attendi la notifica
  push di completamento.
- Dopo T-04 (Program.cs + TaskBoardE2ETests), esegui `dotnet test` completo.
- Per T-05 (review indipendente), delega a una child session in sola lettura
  senza permessi di modifica e scrivi REVIEW-REPORT.md (max 2 round di fix).
- Aggiorna AVANZAMENTO.md al termine di ogni fase con esiti e contatori.

Confini di sicurezza:
- Usa esclusivamente .NET 11 (TargetFramework: net11.0), Minimal API e xUnit.
- Non eseguire `git commit` né `git push` senza ordine esplicito.
- Non dichiarare completato il progetto se un criterio in 03-COLLAUDO.md fallisce.
```
