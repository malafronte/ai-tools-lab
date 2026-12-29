# Mandato operativo per Codex + `cxo` v4.0 · .NET 11

Copia e incolla il blocco seguente in una nuova chat di **Codex** *(con l'hook `UserPromptSubmit` approvato in Settings → Hooks; aggiungi `$orchestrate` solo se vuoi forzare esplicitamente la delega)*:

```text
Implementa integralmente TaskBoard Mini (ASP.NET Core Minimal API, .NET 11 /
net11.0, C#) seguendo il dossier presente nella cartella corrente.

Ordine di lettura obbligatorio:
1. README.md
2. 01-SPEC.md
3. 02-TICKET.md
4. 03-COLLAUDO.md
5. AVANZAMENTO.md

Modalità esecutiva (dossier leggero + cxo v4):
- Root (modello della chat) interroga `cxo route` in sola lettura prima di
  delegare con `spawn_agent`, seguendo il preset attivo (`openai`, `hybrid` o
  `external`).
- Esegui T-01 (solution .NET 11, TaskItem, TaskStore, TaskStoreTests) in
  sequenza. Per l'ondata parallela (T-02 TaskEndpoints Minimal API e T-03 UI in
  wwwroot/) usa `cxo worktree` (`preflight`, `create`, `inspect`,
  `merge-check --into=main`, `merge --into=main --confirm` sotto lock esclusivo,
  `cleanup`) nell'ordine T-02 -> T-03.
- Rispetta il protocollo anti-polling e usa `--compact` per ridurre i byte
  nel contesto. Aggiorna AVANZAMENTO.md a fine fase (unico writer: Root).
- Dopo T-04 (Program.cs + TaskBoardE2ETests) e `dotnet test` verde, esegui
  la review indipendente finale (T-05, `role: "review"`, `fork_turns="none"`,
  max 2 round di fix) e scrivi REVIEW-REPORT.md.
- Tieni l'output in chat sobrio: indica solo task delegati, modello/effort e
  gerarchia.

Confini di sicurezza:
- Usa esclusivamente .NET 11 (TargetFramework: net11.0), Minimal API e xUnit.
- Non eseguire `git commit` né `git push` senza ordine esplicito.
- Non dichiarare completato il progetto se un criterio in 03-COLLAUDO.md fallisce.
```
