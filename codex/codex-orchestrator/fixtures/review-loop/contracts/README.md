# Contratto operativo v1

Tutte le funzioni sono sincrone e pure salvo gli accessi espliciti in store e CLI.
I validatori restituiscono l’input oppure lanciano un errore con `code` stabile.
Firme di integrazione previste sotto `review/` (gli argomenti fra parentesi graffe sono oggetti).

| Modulo | Firma e risultato |
|---|---|
| config.mjs | `validateReviewConfig(value)`, `resolveReviewConfig(global={}, project={}, override={}) → { requested, effective, origins, reductions }`. Ogni input è il solo blocco reviewLoop parziale. settings riceve effective. origins è una mappa piatta per foglia come budget.maxTokens, con valori default, global, project o override. |
| store.mjs | `readCampaign({ home, projectKey, campaignId }) → { events, snapshot }`, `appendEvent({ home, projectKey, campaignId, event, snapshot }) → { event, snapshot, replayed }`. Controllo sotto lock, replay prima del confronto di revisione. |
| coverage.mjs | `validateCoverage(cells, { requiredIds, version })` controlla la matrice completa. Le celle pubblicate sono { cellId, status, proofRef?, reason? }. |
| findings.mjs | `validateFinding(finding)`, `classifyFinding(finding, context) → classification`. Conservare in privato le prove estese. |
| policy.mjs | `decideRoute({ finding, routes, settings, context }) → { route, decision }`, decision è { reason, fromLevel, toLevel }. |
| budget.mjs | `checkBudget({ settings, spent, reserved, estimate, elapsedMinutes, workerStarts }) → { allowed, reason }`. Misure { tokens, cost, currency, kind }, kind è measured, estimated o unknown. |
| engine.mjs | `reduceCampaign(previous, command, at) → { events, snapshot, actions }` e `nextActions(snapshot) → actions`. |
| contracts.mjs | `validateCommand(command, previous?)`, `validateEvent(event, previous?)`, `toEvent(command, previous, at) → event`, `nextState(previous, event) → string`, `createFakeHost(script).delegate(reservationId) → reply`. |

### Protocollo

Solo il supervisore autenticato dall’host può scrivere. Tutte le azioni mutanti corrispondono al campo type della tabella seguente. I worker forniscono prove. Nessun campo libero è un comando. plan, status, list, next e report leggono soltanto. submit su stdin usa i comandi degli esempi. previous ha campaignId, campaignRev, state, version, round, fixPass e resumeState durante una sospensione. La validazione senza previous serve solo a importare la struttura. Per scrivere occorrono previous e i controlli del riduttore sullo storico, sulle autorizzazioni e sulle prove.

ID opachi ASCII da 1 a 128 caratteri, iniziale alfanumerica, poi anche trattino e underscore. Le versioni ammettono punto e due punti fino a 256 caratteri. Non usare gli ID come percorsi senza ulteriori verifiche locali. Il log parte da campaignRev 1. Ogni evento aumenta campaignRev di uno e ha eventId uguale a campaignId seguito da -E e revisione. at è UTC ISO con secondi e millisecondi facoltativi. Il comando usa expectedRev al posto di campaignRev, eventId e at. schemaVersion vale 1. I campi obbligatori e facoltativi di ciascun tipo sono le ultime due colonne di rules in contracts.mjs.

| Evento | Da → a | Contatori e vincoli del riduttore |
|---|---|---|
| campaign_started | draft → working oppure testing in audit | Inizializza a zero, congela criteri, impostazioni, fonti e policy. |
| run_linked | attivo → invariato | Una relazione per run anche con più ID. |
| worker_reserved | attivo → invariato | +1 avvio anche se indisponibile, prenotare prima della delega, vietare writer in audit o concorrenti. |
| worker_finished | attivo o paused → invariato | Rilascio singolo, addebito effettivo, nessun intervento per indisponibilità. |
| run_closed | attivo o paused → invariato | Un esito tecnico per run collegato. |
| snapshot_sealed | working, fixing, testing → testing | Versione congelata solo dopo la conclusione delle scritture. |
| tests_completed | testing → reviewing | +1 round sulla versione congelata, retry azzerati. |
| review_submitted | reviewing → triage | Un report consolidato valido per round e versione. |
| review_rejected | reviewing → reviewing oppure testing | Report invalido consuma retry e costo. Una versione cambiata invalida la precedente e richiede nuova fotografia e nuovo round, senza recuperare il round consumato. |
| finding_registered | triage → invariato | Deduplicare e conservare alias. |
| triaged | triage → fixing oppure final_check | +1 fixPass solo con ID bloccanti autorizzati e round residuo. Se manca capacità chiudere incomplete, se impedimento temporaneo usare paused. |
| fix_assigned | fixing → invariato | Un intervento per ID e lotto, consumato solo alla consegna sostanziale. |
| fixes_completed | fixing → testing | Congelare nuova versione e prova. |
| finding_evaluated | triage → invariato | Una decisione per ID, intervento e versione con controprova. |
| route_changed | attivo → invariato | Nessun nuovo addebito per incidente H1/H2 già trattato. |
| budget_updated | attivo o paused → invariato | Riconciliare consumi senza duplicare worker_finished. |
| paused, resumed | attivo → paused → stato sospeso | Nessun reset, rivalutare limiti, versione, revoche e lease. |
| final_checked | final_check → invariato o triage | Verifica del supervisore sulla stessa versione, esito negativo riapre il triage. |
| closed | attivo o paused → terminale | accepted solo da final_check con verifica positiva attuale e senza blocchi. cancelled per stop, incomplete per limite definitivo. |

Limiti in parallelo su consumo + riserve + nuova richiesta, inclusa capacità per test e verifica. Rifiutare se supera il residuo. Non convertire valute, non assimilare ignoto a zero. Con soglia monetaria e dati non confrontabili sospendere, altrimenti rispettare onUnknown. Alla ripresa mantenere contatori e applicare restrizioni. Controlli tra chiamate, riportare sforamenti.

Errori strutturali INVALID_FIELD, MISSING_FIELD, UNKNOWN_FIELD, UNKNOWN_TYPE, INVALID_EVENT_ID, INVALID_REVISION. Errori di contesto MISSING_STATE, CAMPAIGN_MISMATCH, STALE_REVISION, INVALID_STATE, VERSION_MISMATCH, ROUND_MISMATCH, PASS_MISMATCH. Nessuna scrittura in caso di errore. Un report inadeguato produce invece un comando valido review_rejected. Un riesame mirato nella stessa versione consuma avvio, costo e retry prima del lotto, senza doppio report accettato.

### Chiusura e ripresa

La consegna rimane provvisoria. Il supervisore registra run_closed solo per un run gestito. verified indica mandato verificato, compreso il revisore che ha trovato difetti. review_rejected è il terminale tecnico della consegna respinta per difetti attribuiti, elencati in findingIds. Per tre ID risolti su quattro registrare quattro valutazioni e una chiusura negativa per il solo quarto. Una scoperta nuova non penalizza gli altri ID. Non chiamare advance(failed). Non assimilare a stop, takeover o fallimento un’indisponibilità. Non riaprire un terminale.

Il registro della campagna è la fonte. Scrivere prima l’intenzione durevole run_closed, poi proiettarla nel registro nativo sotto lock verificando run.rev e memorizzando eventId nello stesso aggiornamento atomico. Alla ripresa completare le intenzioni mancanti prima di nuove deleghe. Una proiezione già presente con lo stesso ID è inerte, una discordante sospende per conflitto. Stesso commandId e stesso contenuto normalizzato restituiscono la risposta originale prima del controllo revisione. Contenuto diverso produce conflitto. Una prenotazione senza ritorno richiede verifica del worker, mai una seconda patch automatica.

Nella migrazione da v4 lasciare sconosciuti i collegamenti storici. Importare review_rejected del run come terminale tecnico distinto con costi ordinari e contatore dedicato. L’evento omonimo di report invalido conta fra i retry, senza chiudere il run di sviluppo. Per apprendimento al massimo un esito per assegnazione e osservazione negativa solo per ID attribuito, separata dai dati di routing ordinari e dal feedback utente. Nessuna retrodatazione o doppia escalation.
