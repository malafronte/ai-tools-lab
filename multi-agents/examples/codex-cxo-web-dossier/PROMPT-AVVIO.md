# Mandato operativo per `@Codex Orchestrator` (`cxo`) · .NET 11

Copia e incolla il blocco seguente in una nuova chat di **Codex**:

```text
@Codex Orchestrator implementa integralmente TaskBoard Mini (ASP.NET Core
Minimal API, .NET 11 / net11.0, C#) seguendo il dossier presente nella
cartella corrente.

Ordine di lettura obbligatorio:
1. README.md
2. 01-SPEC.md
3. 02-TICKET.md
4. 03-COLLAUDO.md
5. AVANZAMENTO.md

Modalità esecutiva (dossier leggero + cxo):
- Usa `supervisor: "follow-chat"` e delega Adaptive / Smart Delegation per
  scegliere modello ed effort adeguati a ogni ticket.
- Esegui T-01 (solution .NET 11, TaskItem, TaskStore, TaskStoreTests) in
  sequenza. Per l'ondata parallela (T-02 TaskEndpoints Minimal API e T-03 UI in
  wwwroot/) usa `cxo worktree` (`preflight`, `create`, `inspect`,
  `merge-check`, `merge --confirm` sotto lock esclusivo, `cleanup`)
  nell'ordine T-02 -> T-03.
- Rispetta il protocollo anti-polling e usa `--compact` per ridurre i byte
  nel contesto del supervisore. Aggiorna AVANZAMENTO.md a fine fase (unico
  writer: Root), inclusi i contatori di efficienza.
- Dopo T-04 (Program.cs + TaskBoardE2ETests) e `dotnet test` verde, esegui
  la review indipendente finale (T-05, contesto pulito read-only, max 2 round
  di fix) e scrivi REVIEW-REPORT.md.

Confini di sicurezza:
- Usa esclusivamente .NET 11 (TargetFramework: net11.0), Minimal API e xUnit.
- Non eseguire `git commit` né `git push` senza ordine esplicito.
- Non dichiarare completato il progetto se un criterio in 03-COLLAUDO.md fallisce.
```
