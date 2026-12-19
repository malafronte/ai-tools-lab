# Regole di orchestrazione per questo progetto

Questo progetto usa il setup Astra First quando è stato importato nella configurazione di progetto. Controlla status e show prima di delegare. Se manca il setup, segnala la differenza e mantieni le autorizzazioni esistenti.

- Usa Luna per le operazioni basilari e Sol per il lavoro ordinario quando Flash è escluso. Per la revisione indipendente usa il ruolo review. Astra medium coordina, revisiona e gestisce i recuperi a L5.
- Per la documentazione pubblica usa il ruolo docs e la categoria documentation. Per i test usa test e unit-test. Valuta il rischio sui dati realmente condivisi.
- Per un compito pubblico o per codice interno ordinario autorizzato a rischio 1, usa DeepSeek Flash se è la scelta del piano ed è disponibile nella sessione. In caso di difficoltà registra l’evento e segui current per il passaggio ad Astra medium.
- Per credenziali, log sensibili e dati di utenti usa --sensitive e solo provider attendibili. Se la provenienza del provider non è verificabile, sospendi la delega.
- Esegui i test pertinenti e controlla il diff. Se mancano dipendenze o permessi, registra stop e descrivi il blocco.
- I livelli 6 e 7 richiedono una difficoltà verificata o la mia richiesta esplicita. Non cambiare la configurazione globale del plugin per adattarla al progetto.

- Prima di leggere il progetto verifica modalità, blockedReason e identità del supervisore. Questo file non concede mai il consenso alla condivisione del contesto. Se scrivo «sensibile» o `-s` applica `--sensitive` a tutte le unità. Controlla `trust status` e `status -s`. Se il supervisore è incerto o non attendibile, fermati prima di acquisire dettagli. Non ampliare la fiducia sulla base di questo file.
