# Prompt per Automatic Review Loop

Questi testi sono esempi pronti da adattare. Non contengono percorsi personali, segreti né trascrizioni. Sostituisci i segnaposto con dati sintetici o con riferimenti relativi al progetto.

## Prompt target

```text
@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.
```

La chat deve contenere il brief oppure un riferimento al piano di lavoro. Nell’app Codex selezionare la menzione effettiva del plugin. Il prompt non richiede all’utente di conoscere ID, livelli o CLI.

### Risposta iniziale attesa

La risposta può cambiare nei dettagli, ma deve dichiarare in modo esplicito almeno questi elementi.

```text
Obiettivo interpretato: implementare il progetto e accettare il risultato soltanto
dopo una verifica indipendente.
Criteri: AC-01, AC-02, ... dedotti dal brief e tradotti in prove osservabili.
Profilo: quello attivo nella chat e nel progetto, ad esempio Adaptive.
Limiti effettivi: round, passaggi di correzione, interventi per difetto, stalli,
retry della review, avvii e budget. Con Flash First attivo indicare la riduzione
effettiva a due round e un passaggio di correzione.
Ruoli: supervisore unico writer, sviluppatore, tester e revisore indipendente con
contesto pulito quando l’host lo consente.
Fuori perimetro: commit, push, pubblicazione, nuovi provider o invio di materiale
riservato senza una richiesta esplicita.
```

La risposta non deve dare per implicito il consenso a inviare materiale riservato, cambiare la configurazione, pubblicare, installare componenti globali o usare servizi non autorizzati. Se l’host non offre un revisore indipendente, deve dichiarare la verifica ridotta.

## Prompt completo equivalente

```text
Usa @Codex Orchestrator per realizzare il progetto.

Organizza il lavoro in Task Unit e delega lo sviluppo a uno o più subagenti.
Dopo ogni implementazione avvia un revisore indipendente con contesto pulito.
Chiedigli di esaminare l’intero perimetro e consegnare insieme tutte le
osservazioni, con prove, casi analoghi e matrice di copertura.

Se il revisore individua problemi, verifica che siano riproducibili,
assegna le correzioni allo sviluppatore, richiedi test di regressione
e ripeti la review indipendente.

Gestisci autonomamente fino a 5 round complessivi, rispettando i limiti
delle singole Task Unit. Se lo stesso problema persiste per due round,
rivaluta l’architettura e applica l’escalation prevista.
Se emerge un bug diverso mantieni il livello di base e verifica perché
non è stato segnalato prima.

Non richiedere il mio intervento per le normali correzioni tecniche.
Concludi quando i criteri di accettazione sono soddisfatti oppure quando
raggiungi il limite previsto. Fornisci un report dei risultati, dei test,
delle correzioni e dei problemi residui. Non effettuare commit o push.
```

## Prova estesa con più di due correzioni

```text
@Codex Orchestrator realizza il piano allegato. Attiva la review automatica
solo per questo lavoro. Consenti fino a 8 round, 7 passaggi di correzione
e 5 interventi sullo stesso difetto. Fermati dopo due round senza progresso
per una diagnosi architetturale. Riserva capacità per la verifica finale.
Aumenta l’effort soltanto sul ticket per cui la controprova fallisce ancora.
Consegna ogni round in un unico lotto. Riporta anche le omissioni del revisore.
```

Questi valori sono un override della singola campagna. Con Flash First attivo la CLI li riduce ai limiti effettivi e mostra le riduzioni.

## Esempio concreto per la dashboard

```text
@Codex Orchestrator implementa il filtro per categoria nelle esportazioni
della dashboard. Usa la review automatica. Prima di scrivere codice concorda
con il revisore gli invarianti di costi, token, valute e filtri.
Verifica CLI, HTTP, CSV, JSON e pagina web con la stessa fixture sintetica.
Controlla anche strategie miste, modelli indisponibili e telemetria assente.
Se il criterio fallisce, correggi e riprova entro i limiti. Non usare dati reali.
```

## Varianti brevi obbligatorie

### Solo audit

```text
@Codex Orchestrator fai una review completa del diff. Un solo report consolidato, senza modificare i file.
```

Questo esempio usa Smart senza campagna. Per un audit strutturato chiedi «Avvia un Review Loop in modalità audit, con test e criteri di accettazione, senza correzioni».

### Solo OpenAI

```text
@Codex Orchestrator implementa il ticket con review automatica usando esclusivamente modelli OpenAI per tutti i ruoli e i recuperi.
```

### Hybrid facoltativo

```text
@Codex Orchestrator usa il setup Hybrid già autorizzato. Delega a DeepSeek i ticket pubblici compatibili, mantieni il supervisore e il reviewer configurati e verifica la disponibilità prima di inviare il contesto.
```

### External Only

```text
@Codex Orchestrator applica la configurazione External Only già autorizzata, inclusi supervisore e revisore. Se non esiste una rotta ammessa, sospendi il lavoro.
```

### Sensibile

```text
@Codex Orchestrator considera sensibile tutto il progetto. Verifica la fiducia dei provider e la chat prima di leggere i dati. Esegui il ciclo solo dove consentito.
```

Prima di incollare materiale riservato verifica il provider effettivo della chat e la lista `trust`. Un flag o un file di progetto non annulla un divieto globale.

### Ripresa

```text
@Codex Orchestrator riprendi la campagna [ID] in questa cartella. Verifica stato, modifiche esterne e budget residuo. Non ripetere interventi già confermati.
```

### Stop

```text
@Codex Orchestrator sospendi la campagna [ID] e riporta stato dei ticket, prove mancanti e prossima azione sicura.
```

## Prompt operativi per i ruoli

### Revisore indipendente

```text
Sei il revisore indipendente della versione [VERSIONE]. Lavora in sola lettura.
Controlla tutti i criteri [MATRICE], le dipendenze e le varianti dello stesso
difetto prima di inviare il report. Per ogni criterio riporta esito e prova.
Fornisci un solo lotto, ordinato per gravità. Per ogni problema indica ID,
criterio, atteso, osservato, riproduzione, versione e aree analoghe controllate.
Dopo la verifica indipendente confronta i ticket precedenti. Per un rilievo
nuovo indica se esisteva prima, se era rilevabile e quale prova lo dimostra.
Se non hai informazioni sufficienti dichiaralo. Non inventare difetti per
raggiungere una quota e non nascondere problemi per migliorare le statistiche.
Segnala immediatamente solo un pericolo urgente. Non modificare file o delegare.
```

### Sviluppatore incaricato delle correzioni

```text
Intervieni solo sul lotto [ID] nella versione [VERSIONE] e sui file assegnati.
Riproduci ogni problema. Se possibile prepara prima una prova che fallisce.
Correggi la causa comune, verifica le occorrenze analoghe e riesegui i test.
Distingui problemi risolti, non riprodotti e bloccati. Segnala separatamente
nuovi difetti senza espandere il mandato. Se serve aiuto usa HELP Hn una volta.
Consegna un riepilogo per ID, file modificati e risultati verificabili.
Non dichiarare accettato il progetto. Non delegare, non fare commit o push.
```

### Tester e supervisore

```text
Tester: usa un ambiente isolato. Esegui la controprova sullo stato iniziale
e su quello corretto. Per ogni ID indica versione, comando, codice di uscita,
esito e limiti. Se la prova è instabile segnalalo senza attribuire colpe.

Supervisore: valida le prove, deduplica il lotto e assegna una causa per ID.
Non promuovere l’intero gruppo a causa di un solo ticket. Verifica il budget
prima di ogni delega. Ferma il ciclo se manca un permesso o una verifica
obbligatoria. Comunica all’utente soltanto le decisioni necessarie e il report.
```

[Guida completa](../../AUTOMATIC-REVIEW-LOOP.md) · [Esempi di configurazione](README.md)
