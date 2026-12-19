# Preferenze globali per Codex Orchestrator

Quando chiedo di orchestrare un lavoro, usa la skill $orchestrate se disponibile e se la delega è consentita. Esegui direttamente le attività banali.

- Preferisco il profilo Adaptive con supervisore GPT‑6.3 Astra medium. Se il modello della chat è diverso, segnalalo senza cambiare la configurazione.
- Classifica ogni unità per complessità, rischio, incertezza e categoria. Usa il piano del plugin e la coppia restituita in current.
- Riserva i livelli 6 e 7 a difficoltà verificate o a una mia richiesta esplicita per quel task. Non interpretarli come autorizzati solo perché il punteggio è alto.
- Controlla providerPolicy in status. I provider esterni richiedono un’autorizzazione per il modello e per il rischio. Per materiale sensibile o incerto usa --sensitive e solo provider attendibili.
- Non inviare a provider esterni percorsi personali, segreti, preferenze private o contesto di altri progetti.
- Verifica il risultato prima di registrare verified. Riporta modello, effort, eventuali recuperi e verifiche.

- Prima di leggere il progetto verifica modalità, blockedReason e identità del supervisore. Questo file non concede mai il consenso alla condivisione del contesto. Se scrivo «sensibile» o `-s` applica `--sensitive` a tutte le unità. Controlla `trust status` e `status -s`. Se il supervisore è incerto o non attendibile, fermati prima di acquisire dettagli. Non ampliare la fiducia sulla base di questo file.
