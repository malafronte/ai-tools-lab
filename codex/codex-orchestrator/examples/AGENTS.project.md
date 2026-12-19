# Regole di orchestrazione per questo progetto

Questo progetto usa il setup Flash First quando è stato importato nella configurazione di progetto. Controlla status e show prima di delegare. Se manca il setup, segnala la differenza e mantieni le autorizzazioni esistenti.

- Per la documentazione pubblica usa il ruolo docs e la categoria documentation. Per i test usa test e unit-test. Valuta il rischio sui dati realmente condivisi.
- Per un compito pubblico o per codice interno ordinario autorizzato a rischio 1, usa DeepSeek Flash se è la scelta del piano ed è disponibile nella sessione. In caso di difficoltà registra l’evento e segui current per il passaggio ad Astra medium.
- Per credenziali, log sensibili e dati di utenti usa --sensitive e solo OpenAI. Se la provenienza del provider non è verificabile, sospendi la delega.
- Esegui i test pertinenti e controlla il diff. Se mancano dipendenze o permessi, registra stop e descrivi il blocco.
- I livelli 6 e 7 richiedono una difficoltà verificata o la mia richiesta esplicita. Non cambiare la configurazione globale del plugin per adattarla al progetto.
