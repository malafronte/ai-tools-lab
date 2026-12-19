# Apprendimento e statistiche

L'effort adattivo a punteggio fisso tratta allo stesso modo tutti i progetti. L'apprendimento aggiunge la memoria degli esiti: ogni assegnazione valutata dal supervisore diventa un campione statistico e, quando i campioni bastano, il motore usa quelli per scegliere il livello iniziale nei task successivi della stessa tipologia.

Tutti i profili alimentano lo storico. Solo **Adaptive** usa i dati per cambiare la scelta iniziale. Con `learning.enabled` a `false` la raccolta e l'adattamento si fermano, mentre `stats` resta consultabile.

## 1. Gli esiti

Per ogni assegnazione viene registrato **un solo esito**, quando l'assegnazione termina.

| Esito | Quando si verifica |
| --- | --- |
| `autonomous` | Il lavoro del worker supera le verifiche del supervisore senza richieste di aiuto né correzioni. |
| `assisted` | La verifica viene superata, ma solo dopo un aiuto (`help` con risposta) o una correzione sullo stesso worker. |
| `failed` | Il tentativo termina per verifica fallita (`failed`), azioni ripetute senza evidenze nuove (`stalled`) oppure un aiuto ripetuto dopo una correzione. |

Non producono alcun esito, e quindi non contano come fallimenti:

- `stop`, cioè un impedimento reale esterno al worker (permessi mancanti, dipendenze inaccessibili, annullamenti);
- `unavailable`, cioè una combinazione modello/effort assente o rifiutata dalla sessione;
- i tentativi che il supervisore corregge senza sostituire il worker (`correct`) e che poi non si concludono con un esito esplicito;
- i registri privi di esiti espliciti.

La distinzione tra `initial` (prima assegnazione) e `replacement` (subentro dopo una sostituzione) è mantenuta separata in tutte le statistiche: i subentri non guidano mai la scelta iniziale.

## 2. Le statistiche

`stats` aggrega gli esiti per ruolo, categoria, punteggio, rischio, modello, effort e fase.

```powershell
cxo stats                          # progetto, tutte le righe
cxo stats debug                    # solo ruolo debug
cxo stats develop refactor          # ruolo develop, categoria refactor
cxo stats global docs presentations # storico globale, filtrato
```

| Campo | Significato |
| --- | --- |
| `samples` | Esiti osservati nella finestra temporale |
| `autonomous`, `assisted`, `failed` | Conteggi per esito |
| `verifiedRate` | Quota di successi, autonomi e assistiti |
| `autonomousRate` | Quota di successi autonomi osservati |
| `successEstimate` | Stima di successo verificato, `(autonomous + assisted + 1) / (samples + 2)` |
| `estimate` | Stima di autonomia, `(autonomous + 1) / (samples + 2)` |
| `costSamples`, `totalCost`, `meanCost` | Costi misurati, numero, somma e media; `meanCost` è `null` senza misure |

Il `+1` al numeratore e il `+2` al denominatore sono un successo e un insuccesso "virtuali" che attenuano le stime sui campioni piccoli: con zero campioni la stima è 0,5, con un solo successo autonomo è 2/3.

## 3. Ambito locale e globale

| Ambito | Dove vive | Cosa contiene |
| --- | --- | --- |
| Progetto | `.orchestrator/runs/` nella radice Git | I registri completi dei cicli: piano, contatori, revisione, esiti. Nessun prompt, codice o messaggio. |
| Globale | `$CODEX_HOME/orchestrator/history/` | Un file per esito, con soli dati statistici. Nessun percorso, nome di progetto, testo. |

Lo storico globale serve soprattutto nelle fasi iniziali, quando un progetto nuovo non ha ancora campioni. Ogni file globale si chiama con l'hash SHA-256 dell'identificativo del ciclo e del numero di tentativo, così ripetere `sync` aggiorna lo stesso file invece di duplicarlo. I campi salvati sono `role`, `category`, `score`, `risk`, `model`, `effort`, `stage`, `at`, `outcome` ed eventualmente `cost`.

Comandi e interruttori:

```powershell
cxo sync                                  # copia gli esiti locali nella finestra attiva
cxo set project learning.global false     # isola questo repository
cxo set global learning.global false      # disattiva ovunque (prevale sul progetto)
cxo set global learning.lookbackDays 60   # finestra temporale
cxo set global learning.minSamples 10     # campioni minimi per decidere
cxo set project learning.enabled false    # sospende raccolta e adattamento nel progetto
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Regole da conoscere:

- il divieto globale prevale sempre sull'ambito locale; disattivare la condivisione **non elimina** gli esiti già copiati;
- `sync` copia anche gli esiti precedenti all'attivazione della condivisione, purché dentro la finestra; va usato solo se si è autorizzati a condividere lo storico del progetto;
- la finestra temporale filtra le osservazioni, non cancella i file;
- se manca il permesso di scrittura sull'archivio globale, `event` salva l'esito nel progetto e restituisce un `warning`; si può riprovare con `sync`.

## 4. Priorità dei campioni

Per ogni candidato (coppia modello/effort) il motore sceglie **una sola popolazione**, senza sommare i campioni:

| Priorità | Fonte | Quando si usa |
| ---: | --- | --- |
| 1 | `project` | Gli esiti del progetto con lo stesso punteggio bastano. |
| 2 | `global` | Gli esiti di tutti i progetti con lo stesso punteggio bastano (comprende quelli locali già sincronizzati). |
| 3 | `global_nearby` | Nessuna delle due basta, ma gli esiti con punteggio vicino (±1) sono almeno il doppio del minimo. Per scendere di livello esclude sempre i task più facili. |

In tutti i casi ruolo, categoria, rischio, modello, effort e fase (`initial`) devono coincidere. Quando mancano esempi pertinenti il motore mantiene il livello teorico: non prende in prestito dati da categorie diverse.

## 5. L'algoritmo di raccomandazione

Con Adaptive e apprendimento attivo, per una unità con punteggio `score` il motore esamina:

- la base min(score, 5);
- tutti i livelli inferiori, **solo se il rischio è 0**;
- il livello immediatamente superiore, solo se resta entro 5.

Per ciascuno calcola i campioni necessari (`minSamples`, raddoppiati se la distanza dal teorico è di più di un livello) e applica queste regole nell'ordine.

1. **Ammissibilità dei livelli inferiori.** Per scendere di un livello serve una stima di autonomia di almeno l'85%; per scendere di due o più livelli serve almeno il 90% e il doppio dei campioni minimi.
2. **Confronto.** Tra il teorico, le alternative inferiori ammissibili e il superiore (quest'ultimo solo se anche il teorico ha dati sufficienti), sceglie la stima di successo verificato più alta e ammette alla scelta finale tutti i candidati entro `maxSuccessGapPct` punti percentuali da essa (predefinito 2).
3. **Ordinamento dei finalisti.** Se ogni finalista ha almeno 2 unità di peso di soddisfazione dell'utente per la stessa categoria e ruolo, prevale la soddisfazione media più alta. Altrimenti prevale il **costo atteso minore**; a parità di costo, la stima di successo più alta.
4. **Promozione per scarso successo.** Se resta sul livello teorico e la sua stima di successo è sotto il 60%, prova il livello superiore se è al massimo 5 ed è ancora poco conosciuto.
5. **Dati insufficienti.** Se nessun candidato ha campioni sufficienti, resta sulla base min(score, 5), salvo esplorazione facoltativa.

Il valore `feedback.reason` restituito da `start` spiega l'esito:

| Motivo | Significato |
| --- | --- |
| `initial_cap` | Punteggio 6 o 7, partenza automatica limitata a 5 |
| `explicit` | Livello 6 o 7 richiesto esplicitamente per questa unità |
| `insufficient_data` | Nessun candidato con campioni sufficienti |
| `keep` | Il teorico resta la scelta migliore tra i candidati |
| `lower_expected_cost` | Più finalisti dentro il margine di successo; scelto il costo atteso minore |
| `higher_success` | Un solo finalista ammissibile, oppure la scelta guidata dal successo |
| `user_preference` | La soddisfazione dell'utente ha invertito l'ordine tra finalisti affidabili |
| `exploration` | Prova di un livello meno costoso a rischio zero, entro il budget autorizzato |
| `low_success` | Il teorico ha successo sotto il 60% e il superiore è poco conosciuto |

Il piano di un ciclo già aperto non cambia quando arrivano nuovi esiti: la scelta viene congelata in `start`.

## 6. Il costo atteso

```text
costo atteso = costo del worker
             + tasso di assistenza × helpCost
             + (1 − stima di successo) × costo del recupero
```

Il calcolo si ripete per ogni recupero previsto fino al limite di tentativi, correzioni o eventi. Alla fine si applica learning.takeoverCost (0 di default). Un recupero con dati insufficienti ha probabilità stimata 0,5 e assistenza 0. I campioni replacement riordinano solo i recuperi confrontabili, lasciando fissi il primo worker e il ritorno al livello teorico. In Solo OpenAI di fabbrica, Flash First, [Astra Only](../examples/README.md#come-scegliere-astra-only) e [Astra First](../examples/README.md#come-lavora-astra-first) un punteggio da 2 in su esclude L0 e L1 dalle discese, anche durante l’esplorazione. La revisione resta a L5 salvo richiesta esplicita superiore. Il primo recupero dai livelli inferiori resta a L5. Se profiles.Adaptive.pairExternalFallback è attivo, dopo un worker esterno ha precedenza la riserva OpenAI del livello scelto. I dettagli sono nella [guida operativa](../README.md).

Per usare costi reali, aggiungi `--cost=VALORE` all'evento che conclude l'assegnazione, con lo stesso totale del worker (supervisore escluso) e la stessa scala in tutti i progetti che condividono l'archivio:

```powershell
cxo event RUN-ID 2 verified --cost=2.5
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Quando tutti gli esiti di un campione sufficiente hanno un costo, si usa la media osservata (`costSource: "observed"`), altrimenti il costo del catalogo personale, se presente, o il peso del livello (`"configured"`). Il campo `feedback.evidence` di `start` riporta per ogni candidato fonte, campioni, stime, costo e costo atteso, così il supervisore può spiegare la decisione e distinguere i dati misurati da quelli configurati.

## 7. Un esempio con i numeri

Un profilo personalizzato accumula, in `develop` con punteggio 5 e rischio 0, 19 successi autonomi e un fallimento per GPT-6.2 Sol `medium` (livello 2). La stima di autonomia è `(19 + 1) / (20 + 2) = 0,909`, cioè il 90,9%.

In un repository nuovo, Adaptive riceve `start develop complex public high` (punteggio 5, rischio 0).

| Candidato | Campioni | Stima autonomia | Ammissibile |
| --- | ---: | ---: | --- |
| Livello 5, Astra medium | 0 | — | no |
| Livelli 0, 1 | — | — | esclusi per i punteggi da 2 in su |
| Livello 2, Sol medium | 20 (fonte `global`) | 0,909 | sì, perché serve 0,90 con almeno 10 campioni |
| Livelli 3, 4 | 0 | — | no |
| Livello 6, Astra high | — | — | riservato ai recuperi o alle richieste esplicite |

Adaptive sceglie Sol medium a L2 con motivo `higher_success`. Il costo atteso è `3 + (1 − 20/22) × 6 ≈ 3,55`. Con due assegnazioni disponibili, se Sol fallisce subentra Astra medium e il punteggio registrato resta 5.

Il limite è nella natura stessa dei dati: se nessuno assegna mai task difficili a Sol, non esistono prove per scegliere Sol sui task difficili. Per raccogliere prove facoltative su task reali consulta il [README](../README.md). Solo start può impegnare il budget. report mostra confidence95 e costCoverage per fase e gruppo.

## 8. Limiti dichiarati

- Le stime dipendono dalla classificazione del supervisore e dalla qualità delle sue verifiche. Non dimostrano che un modello sia in assoluto migliore.
- Non misurano i costi reali, salvo `--cost=` fornito dall'utente.
- L'apprendimento non deduce preferenze estetiche dell'utente: quelle passano dal feedback (vedi [Feedback e preferenze](feedback-preferenze.md)).
- Una modifica efficace alla configurazione invalida il registro di un ciclo aperto; cambia configurazione tra due cicli.
