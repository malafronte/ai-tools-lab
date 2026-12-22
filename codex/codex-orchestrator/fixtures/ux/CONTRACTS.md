# Contratti UX v1 · 2.14.0

JSON UTF-8 schemaVersion 1. Rifiutare versioni future, campi di sicurezza sconosciuti e dati non validati. Funzioni pure salvo adattatori di persistenza e trasporto. Errori con code stabile e indicazione operativa sanificata. N è la radice della distribuzione, P è plugins/codex-orchestrator.

| Interfaccia | Input | Risultato e vincolo |
|---|---|---|
| P/ux/identity.mjs observeIdentity | {expected, observed, chatRef, configVersion, securityState, now} con identità {model,provider,effort,source,at,scope} | {status, effective, warningKey} observed, divergent o unknown. Campi mancanti null, nessuna deduzione dal catalogo. ID completo modello |
| P/ux/policy.mjs evaluatePolicy | {model, role, risk, projectKey, ...vincoli} | {allowed, reason}. Ruoli worker, reviewer, supervisor. Deny prevale su consenso esatto, legacy e preset. POLICY_DENIED o IDENTITY_REQUIRED se manca prova obbligatoria |
| P/ux/setup.mjs prepareSetup | {scope, patch, available, ...stato} | {diff, fingerprint, simulations}. Solo conferma attuale sotto lock consente applicazione. STALE_PREVIEW su divergenza. Journal prima di scrivere, ripristino senza ripristinare consensi |
| N/risorse | richieste con risorsa, operazione, finalità, rischio, sessione, versione, policy e ambiente | ignota, disponibile, negata o mancante. Una prenotazione per gruppo identico. PATH_UNSAFE prima di uscire dalla radice |
| P/ux/continuity.mjs | snapshot con progetto, scadenza, revisioni, incarichi, prove, contatori e destinatario | sospeso → preparato → rivendicato → riconciliato. STALE_SNAPSHOT o OWNER_CONFLICT bloccano la ripresa. Stop terminale. Nessuna estensione o riassegnazione implicita |
| Assistenza | progetto pseudonimo, run, Hn, fase, id evento, tentativo, istante UTC | help → reply → tentativo di consegna → esito trasporto → eventuale applicazione. Una richiesta pendente, revisione ottimistica, nessun reinvio incerto. Nessun testo libero |

Stato di sicurezza e passaggi nel profilo utente esterno al progetto. Il progetto può restringere. La revoca esplicita opera anche dopo rollback. L’host attesta identità, disponibilità, trasporto e permessi, CXO registra separatamente le evidenze. In assenza di selettori usare testo numerato e nuova chat verificata. In assenza di hook verificare a ogni ingresso.

Coorte per istante UTC della richiesta con inizio incluso e fine esclusa. Ricongiungere risposte ed esiti anche successivi alla finestra. Mediana aritmetica, p95 per rango più vicino superiore. Denominatore nullo e costo ignoto danno N/D. Valute separate. Un H successivo o sostituzione esclude il successo precedente. Import idempotente anche invertito.

Proprietà esclusiva per modulo e relativi test. Identità e Smart osservazioni a UX-02, policy e motore a UX-03/07, risorse a UX-06, setup a UX-04/05, launcher e passaggi a UX-08, SQLite e proiezioni a UX-09, server ed export a UX-10, web e browser a UX-11, CLI centrale e hook a UX-12, distribuzione a UX-13. Coordinare adattatori condivisi prima di scrivere.
