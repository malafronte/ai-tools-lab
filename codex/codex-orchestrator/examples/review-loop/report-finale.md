# Report finali sintetici

Questi esempi mostrano la forma del messaggio finale del supervisore. Non contengono identificativi di sessioni reali, percorsi personali o segreti.

## Campagna accettata

> Campagna C17 accettata al round 6 su 6. Cinque lotti di correzione, cinque difetti chiusi. Due rilievi iniziali, una lacuna della prima review, una regressione e un difetto emerso grazie a nuove prove. Solo A e C hanno richiesto un aumento di effort. Tutti i criteri obbligatori risultano verificati sulla versione finale. Il costo monetario è N/D perché il listino è incompleto. Nessun commit o push.

Dettaglio sintetico verificabile:

| Voce | Valore |
| --- | --- |
| Stato finale | `accepted` |
| Versione verificata | `v6` sulla stessa fotografia usata da `final_checked` |
| Round | 6 su 6 |
| Passaggi di correzione | 5, da F1 a F5 |
| Difetti | A e B `first_seen`, C `late_missed`, D `introduced`, E `new_evidence` |
| Difetti residui | Nessuno |
| Prove mancanti | Nessuna cella obbligatoria priva di esito e prova |
| Effort aumentato | A e C, ciascuno sulla prova fallita del proprio ticket |
| Costo | Misurato N/D per copertura incompleta del listino. Token misurati: 86.200, valore sintetico. |
| Limiti | Test con host finto o simulatore, salvo diversa prova reale allegata |
| Commit o push | Nessuno |

## Campagna incompleta

> Campagna C18 incompleta al round 5 su 5 per `round_limit`. Quattro lotti di correzione, tre difetti chiusi. Restano aperti D, criterio AC-04, gravità P1, e E, criterio AC-05, gravità P1. Ultima prova fallita: `node --test test/export-filter.test.mjs`, codice di uscita 1, prova `proof-C18-r5`. Budget consumato: 284.000 token misurati e 12.000 stimati su 300.000 disponibili. Il costo monetario è N/D per listino incompleto. Per riprendere serve una nuova richiesta esplicita per una campagna derivata da C18, con budget e limiti verificati, oppure una nuova campagna dopo aver corretto i blocchi esterni. La campagna originale è terminale e non può essere riaperta con `resume`. Nessun commit o push.

Dettaglio sintetico verificabile:

| Voce | Valore |
| --- | --- |
| Stato finale | `incomplete` |
| Motivo | `round_limit` |
| Versione esaminata | `v5` |
| Round | 5 su 5 |
| Difetti residui | D su AC-04, P1, `unresolved`. E su AC-05, P1, prova ancora assente. |
| Ultimo test fallito | `node --test test/export-filter.test.mjs`, uscita 1, `proof-C18-r5` |
| Budget consumato | 284.000 token misurati, 12.000 stimati, 0 riservati su 300.000 |
| Costo monetario | N/D per copertura incompleta del listino |
| Condizione per riprendere | Nuova richiesta dell’utente, verifica delle modifiche esterne e della disponibilità, budget aggiornato e una nuova campagna derivata con `predecessorId: C18` |
| Commit o push | Nessuno |

Se la causa fosse un budget temporaneamente esaurito e la campagna fosse soltanto `paused`, il supervisore potrebbe usare `review-loop resume` dopo un aumento esplicitamente autorizzato con `--authorize-increase=budget.maxTokens`. Un aumento di configurazione senza questo flag mantiene il tetto precedente e riporta `budget_increase_requires_authorization`.

[Scenario a sei round](scenario-sei-round.md) · [Guida completa](../../docs/automatic-review-loop.md)
