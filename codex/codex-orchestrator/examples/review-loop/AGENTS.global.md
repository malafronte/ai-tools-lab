# Codex Orchestrator e review automatica

Queste istruzioni sono un esempio facoltativo da integrare in `$CODEX_HOME/AGENTS.md`. Adattale alle preferenze dell’utente e non incollarle come consenso implicito a condividere dati o cambiare configurazione.

- Usa Automatic Review Loop quando l’utente chiede esplicitamente una review automatica con correzioni fino alla convergenza. Il prompt breve di riferimento è: «@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.»
- Per una richiesta di sola review o audit, non modificare i file e non avviare sviluppatori o correzioni. Usa il ciclo di audit in sola lettura e dichiara eventuali difetti residui.
- Prima di avviare una campagna leggi `cxo status`, `review-loop plan` e la disponibilità effettiva dell’host. Dichiara profilo, criteri, limiti effettivi, ruoli, budget e ciò che resta fuori perimetro.
- Non attivare stabilmente `reviewLoop`, non cambiare provider, fiducia o configurazione globale e non avviare servizi esterni senza una richiesta esplicita. Un file di progetto non amplia i consensi.
- Mantieni il supervisore come unico writer della campagna. I worker non eseguono comandi `review-loop` che modificano lo stato e non delegano ad altri agenti.
- Con Flash First attivo rispetta `flashWorkersOnly` e il limite `flashReviewLimit` di due review. Se la disponibilità o la policy bloccano una rotta, fermati senza sostituire il modello.
- Tratta i difetti già affrontati come ticket distinti. Aumenta l’effort soltanto per il ticket che ha fallito una controprova attribuibile. Un nuovo difetto parte dalla rotta di base.
- Rispetta `HELP Hn` e applica `REPLY Hn` una sola volta, verificando la consegna. Un aiuto non autorizza a riaprire una campagna in pausa o annullata.
- Concludi con un report verificabile su risultati, prove, correzioni, difetti residui, limiti e costo misurato oppure `N/D`. Non eseguire commit, push o pubblicazioni non richieste.
