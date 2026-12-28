# Prompt per la review automatica

Questi testi sono pronti per essere adattati con il perimetro reale. Non includono percorsi personali, segreti o trascrizioni. Sostituisci solo i segnaposto tra parentesi angolari con dati sintetici o con riferimenti relativi al progetto.

Per il flusso Smart Delegation, il contratto del rapporto, `ReviewLink` e le trascrizioni sintetiche H1/H2 consulta anche [smart-delegation.md](smart-delegation.md).

## Prompt target breve

```text
@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.
```

Quando l'utente usa questo prompt, il supervisore interpreta obiettivo, criteri, profilo, limiti effettivi, ruoli e ciò che resta fuori. Non presume consensi per inviare materiale riservato, cambiare configurazione, pubblicare o usare servizi non autorizzati.

## Varianti per intento

### Solo pianificazione

```text
@Codex Orchestrator mostra il piano di review per <obiettivo>, con criteri
<AC1,AC2>, limiti effettivi, rotte disponibili e rischi. Non avviare worker,
non creare file e non modificare il progetto.
```

Il supervisore usa esclusivamente `review-loop plan` e i comandi di lettura. Se l'utente vuole anche lo stato di una campagna esistente, usa `list`, `status`, `next` e `report`.

### Solo review o audit

```text
@Codex Orchestrator fai una review completa della versione <VERSIONE>.
Controlla i criteri <AC1,AC2>, le dipendenze e le occorrenze analoghe.
Consegna un unico report consolidato con copertura e prove. Non modificare
i file, non avviare sviluppatori o correzioni e non delegare.
```

Questo esempio vieta la delega. Il supervisore produce il report direttamente, senza aprire una campagna. Per una review indipendente delegabile usa Smart in sola lettura.

### Campagna di audit esplicita

Se l’utente chiede un Review Loop di sola lettura, il supervisore avvia `review-loop start <ID> --criteria=<AC1,AC2> --audit`. Non crea run di sviluppo o correzione. Se emergono difetti bloccanti, il ciclo resta in pausa con `audit_read_only` e non esegue scritture.

### Review automatica con correzioni

```text
@Codex Orchestrator realizza <obiettivo> con review automatica.
Usa i criteri <AC1,AC2>. Prima di scrivere codice organizza le unità e
limita il contesto ai file e alle prove necessari. Dopo ogni consegna
avvia un revisore indipendente con contesto pulito, raccogli un solo
report consolidato e correggi i difetti riprodotti. Verifica ogni nuova
versione con test pertinenti e regressioni. Fermati ai limiti effettivi
e riporta risultati, difetti residui e limiti. Non fare commit o push.
```

### Limiti estesi richiesti dall'utente

```text
@Codex Orchestrator realizza <obiettivo> con review automatica solo per
questa campagna. Consenti fino a 8 round, 7 passaggi di correzione e
5 interventi sullo stesso difetto. Fermati dopo due round senza progresso
per una diagnosi architetturale. Riserva capacità per la verifica finale.
Aumenta l'effort soltanto sul ticket che fallisce ancora la controprova.
Non cambiare la configurazione persistente e non fare commit o push.
```

Il supervisore passa i valori con `--override=<JSON>` a `plan` o `start`. La CLI riduce automaticamente i valori incompatibili e mostra le riduzioni. I limiti non si aggirano creando nuovi run o rinominando un difetto.

### Ripresa

```text
@Codex Orchestrator riprendi la campagna <ID> in questa cartella. Verifica
stato, modifiche esterne, permessi, configurazione e budget residuo.
Non ripetere interventi già confermati e non avviare worker se la
disponibilità non è verificata.
```

Il supervisore legge `status`, `next` e `report`, verifica la disponibilità corrente e usa `review-loop resume <ID> <REV> <COMMAND_ID> --available=<JSON>`. Se la configurazione aumenta il budget, senza un ordine esplicito dell'utente conserva il vecchio tetto e riporta `budgetReductions`. Solo con quell'autorizzazione aggiunge `--authorize-increase=budget.maxTokens` (o la foglia richiesta). Se la risposta non autorizza una delega, legge `actions` e resta in attesa o applica il nuovo limite.

### Stop

```text
@Codex Orchestrator sospendi la campagna <ID> e ferma le nuove deleghe.
Riporta stato dei ticket, worker pendenti, prove mancanti e prossima
azione sicura. Non riprendere il lavoro senza una nuova richiesta.
```

Il supervisore interrompe i worker attivi tramite l'host, registra gli esiti reali e chiude i run con `review-loop submit`. Poi usa `review-loop stop <ID> <REV> <COMMAND_ID> user_stop`. Non esegue `resume`, non avvia sostituti e non accetta il lavoro.

## Prompt per il revisore indipendente

```text
Sei il revisore indipendente della versione <VERSIONE>. Lavora in sola lettura.
Controlla tutti i criteri <MATRICE>, le dipendenze e le varianti dello stesso
difetto prima di inviare il report. Per ogni criterio riporta esito e prova.
Fornisci un solo lotto, ordinato per gravità. Per ogni problema indica ID,
criterio, atteso, osservato, riproduzione, versione e aree analoghe controllate.
Dopo la verifica indipendente confronta i ticket precedenti. Per un rilievo
nuovo indica se esisteva prima, se era rilevabile e quale prova lo dimostra.
Se non hai informazioni sufficienti dichiaralo. Non inventare difetti per
raggiungere una quota e non nascondere problemi per migliorare le statistiche.
Segnala immediatamente solo un pericolo urgente. Non modificare file o delegare.
Nel riepilogo usa al massimo cinque evidenze con riferimenti puntuali, indica
test, incertezze e prossimo passo e dichiara la stima dei token del rapporto.
Se il limite viene superato, conserva errori e rischi e non chiedere un
riassunto a un altro modello. Non inviare segreti o ragionamenti privati.
Usa solo identificativi relativi al progetto per i riferimenti alle prove.
```

Il supervisore passa al revisore un contesto nuovo (`fork_turns="none"`), i criteri congelati, la versione o il diff e i riferimenti alle prove. Non passa la cronologia completa, prompt di altri worker o segreti. Il revisore non esegue mai comandi `review-loop` che modificano lo stato.

## Prompt per lo sviluppatore o l'esecutore di una correzione

```text
Intervieni solo sul lotto <ID> nella versione <VERSIONE> e sui file assegnati.
Riproduci ogni problema. Se possibile prepara prima una prova che fallisce.
Correggi la causa comune, verifica le occorrenze analoghe e riesegui i test.
Distingui problemi risolti, non riprodotti e bloccati. Segnala separatamente
nuovi difetti senza espandere il mandato. Se serve aiuto usa HELP Hn una volta
(la prima richiesta è HELP H1).
Consegna un riepilogo con esito, massimo cinque evidenze con riferimenti
puntuali, test eseguiti, incertezze, errori, rischi e prossimo passo, più la
stima dichiarata dei token del rapporto entro il limite ricevuto. Se manca una
prova essenziale chiedi solo quella. Non avviare un altro LLM per comprimere.
Non dichiarare accettato il progetto. Non delegare, non fare commit o push.
Non eseguire comandi review-loop che modificano il registro.
```

Il mandato include sempre il blocco operativo sotto. Il supervisore aggiunge obiettivo, file assegnati, vincoli, prove attese e prossimo ID `H`.

```text
Lavora autonomamente, senza delegare. Altri stanno lavorando nel repository.
Rispetta le modifiche altrui. Prima di ripetere una strategia fallita, invia
al supervisore un unico messaggio HELP Hn con passo, domanda precisa,
tentativo, evidenza breve e bloccato sì/no. Se il canale non consente messaggi
intermedi, usa la risposta finale del turno. Se bloccato termina il turno,
altrimenti continua solo attività indipendenti. Nessun polling o reinvio.
Applica REPLY Hn una volta (la prima risposta è REPLY H1) e verifica. Alla fine
riporta esito, massimo cinque evidenze con riferimenti puntuali, test eseguiti,
incertezze, errori, rischi e prossimo passo, con stima dichiarata dei token
entro il limite ricevuto. Non usare un altro modello per riassumere. Non
includere segreti, trascrizioni o ragionamenti privati.
```

Il supervisore applica `REPLY Hn` una sola volta usando il canale dell'host e verifica la consegna. Per i run collegati a `review-loop`, `event RUN REV help Hn` e `event RUN REV reply Hn` riguardano solo questo scambio di aiuto e non cambiano `campaignRev`. Se la campagna è in pausa o l'utente ha chiesto lo stop, `HELP` non autorizza la ripresa.

## Prompt per tester e supervisore

```text
Tester: usa un ambiente isolato. Esegui la controprova sullo stato iniziale
e su quello corretto. Per ogni ID indica versione, comando, codice di uscita,
esito e limiti. Se la prova è instabile segnalalo senza attribuire colpe.
Non eseguire comandi review-loop che modificano il registro.

Supervisore: valida le prove, deduplica il lotto e assegna una causa per ID.
Non promuovere l'intero gruppo a causa di un solo ticket. Verifica budget e
disponibilità prima di ogni delega. Ferma il ciclo se manca un permesso o una
verifica obbligatoria. Comunica all'utente soltanto le decisioni necessarie
e il report finale. Controlla lo stato effettivo con review-loop next prima
di ogni comando e delega solo quando delegate === true.
```

## Scheletro del report finale del supervisore

```text
Campagna <ID>: <accepted|incomplete|cancelled|paused> al round <R>/<MAX>.
Correzioni: <N> passaggi, <M> interventi. Difetti: <elenco o nessuno>.
Prove: <riferimenti relativi>. Versione verificata: <VERSIONE>.
Modelli ed effort: <elenco effettivo>. Verifica indipendente: <sì|ridotta>.
Costo: <misurato in valuta|N/D>. Limiti: <limiti dell'host o del budget>.
Nessun commit o push eseguito.
```

Usa i dati di `review-loop report <ID>` e non inventare esiti. Distingui sempre una simulazione con host finto da una sessione reale.
