# Fixture di accettazione Smart Delegation

Materiale sintetico e deterministico del ticket SD-07. Non contiene dati
personali, prompt reali, credenziali, percorsi utente o risultati di chiamate
remote.

## Oracoli indipendenti

Gli esiti attesi sono ricavati da `01-STRATEGIA.md`, `02-METRICHE.md` e
`04-COLLAUDO.md`, senza copiare i risultati dei moduli di produzione:

- il beneficio di contesto usa il limite inferiore della stima e sottrae una
  sola volta coordinamento, rapporto e verifica;
- il conteggio economico ricostruisce i totali dalle righe, conserva gli importi
  per valuta e tratta come N/D i confronti privi di riferimento o di prezzo;
- un'unità terminale non crea prenotazioni, avvii o campioni;
- una ripetizione dello stesso evento o della stessa prenotazione non incrementa
  i totali.

## Corpus T33 preregistrato

`t33-corpus.json` fissa prima dell'esecuzione 24 scenari quotidiani distribuiti
in modo uguale fra sei categorie. Dodici hanno etichetta `delegate` e dodici
`direct`; i casi diretti includono richieste brevi o con volume ignoto
insufficiente. La soglia di accordo è fissata all'85% prima di osservare il
classificatore. La classe positiva è `delegate`: un falso positivo è un'azione
con worker (`delegate` o `split`) prevista dove l'annotazione richiede `direct`,
mentre un falso negativo è una delega attesa non prodotta. La suite riporta
sempre matrice, falsi positivi, falsi negativi ed eccezioni.

Il corpus non viene modificato dopo l'esecuzione. Qualsiasi correzione dello
scenario richiede una nuova versione e una nuova preregistrazione.
