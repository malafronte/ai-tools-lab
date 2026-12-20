# Scenario sintetico di sei round

Questo esempio illustra una campagna autorizzata con `maxRounds: 6`, `maxFixPasses: 5`, `maxFixAttemptsPerFinding: 4`, `maxStalledRounds: 2` e capacità residua. I livelli e i nomi A–E sono sintetici. Il round 6 verifica la versione finale e non autorizza da solo un livello L6 o L7.

| Round | Versione esaminata | Report consolidato | Classificazione e decisione |
| ---: | --- | --- | --- |
| R1 | v1 | A e B confermati | A e B sono `first_seen`. F1 tratta A e B alla rotta di base L3. |
| R2 | v2 | A ancora riproducibile, B chiuso, C preesistente sfuggito alla prima review | A è `unresolved`. F2 porta solo A alla prossima rotta ammessa, per esempio L5. C è `late_missed` e parte da L3. Annotare la lacuna della review. |
| R3 | v3 | A chiuso, C ancora irrisolto, D introdotto dalla correzione | C è `unresolved` sulla stessa prova. F3 promuove C alla prossima rotta, per esempio L5. D è `introduced` e parte da L3 con test di regressione. |
| R4 | v4 | C persiste sulla stessa prova, D chiuso | F4 porta C a L6 per difficoltà dimostrata e registra anche una diagnosi architetturale. D non cambia livello. |
| R5 | v5 | C chiuso, E emerge con una nuova fixture prima indisponibile | E è `new_evidence`: parte da L3 in F5, senza penalità al developer o al revisore. |
| R6 | v6 | Tutte le celle obbligatorie passano | Verifica finale indipendente e accettazione. Se E persistesse, la campagna terminerebbe `incomplete` con causa `round_limit`. |

## Conteggi della campagna

- Round consumati: 6 su 6.
- Passaggi di correzione: 5, indicati come F1–F5.
- Difetti aperti e poi chiusi: 5, cioè A, B, C, D ed E.
- Interventi per difetto: A due, B uno, C tre, D uno, E uno.
- Difetti promossi di effort: soltanto A e C, dopo una prova fallita sul loro ticket.
- D non viene promosso per il solo numero del round. E parte dalla rotta di base.
- Completezza iniziale retrospettiva: 2 difetti rilevabili trovati in R1 su 3 difetti dimostrabili in R1, pari a 66,7%.
- Cause dei cinque difetti: due rilievi iniziali, una lacuna della prima review, una regressione introdotta e un difetto emerso grazie a nuove prove.
- Esito finale: `accepted` al round 6 su 6.

Per i campi minimi di ogni report e le regole delle classificazioni consulta [Automatic Review Loop](../../docs/automatic-review-loop.md#revisore-indipendente-copertura-e-qualità). Il report sintetico corrispondente è in [report-finale.md](report-finale.md).
