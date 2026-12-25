# Mandato operativo per Antigravity (`agy`) · .NET 11

Copia e incolla il blocco seguente in una nuova chat di **Antigravity** (puoi abbinare `/goal` se desideri un'esecuzione continua fino al completamento verificato).

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 /
net11.0, C#) seguendo il dossier presente nella cartella corrente.

Ordine di lettura obbligatorio:
1. README.md
2. 01-SPEC.md
3. 02-TICKET.md
4. 03-COLLAUDO.md
5. AVANZAMENTO.md

Modalità esecutiva (Antigravity nativo, senza workflow.py):
- Tu (Root) pianifichi, integri sul workspace principale, esegui i test finali
  e resti l'unico writer di AVANZAMENTO.md.
- Esegui T-01 (solution .NET 11, TaskItem, TaskStore e test unitari), poi
  lancia in parallelo T-02 (TaskEndpoints Minimal API) e T-03 (UI in wwwroot/)
  con subagenti isolati (`invoke_subagent`, `Workspace: "share"`), facendo
  rientrare i diff verificati nel workspace principale prima di T-04.
- Usa modelli veloci/economici (`flash`) sui ticket di implementazione e
  mantieni la verifica finale (`T-05`, review indipendente read-only) con
  contesto pulito.
- Esegui `dotnet test` come verifica oggettiva prima della review. In caso di
  difetti bloccanti esegui al massimo 2 round di fix mirati e rilancia i test.
- Aggiorna AVANZAMENTO.md al termine di ogni fase con esiti e contatori.

Confini di sicurezza:
- Usa esclusivamente .NET 11 (TargetFramework: net11.0), Minimal API e xUnit.
- Non eseguire `git commit` né `git push` senza ordine esplicito.
- Non dichiarare completato il progetto se un criterio in 03-COLLAUDO.md fallisce.
```
