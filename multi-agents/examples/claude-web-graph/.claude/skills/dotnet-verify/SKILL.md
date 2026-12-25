---
name: dotnet-verify
description: Esegue build e test .NET 11 riportando solo l'esito essenziale e le diagnostiche rilevanti.
allowed-tools: Bash, Read, Grep
context: fork
---

Esegui in sequenza:
1. `dotnet build --no-restore` (oppure `dotnet build` se è la prima compilazione).
2. `dotnet test --no-build`.

Se tutti i test passano, rispondi in massimo 3 righe con totale test superati ed esito verde.
In caso di errore, riporta solo file, riga, messaggio di errore del compilatore o del test fallito e causa probabile.
