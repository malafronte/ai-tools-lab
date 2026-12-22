# H1/H2 · Come un subagente chiede aiuto

Un subagente sta correggendo un’esportazione CSV. Il test continua a fallire e ripetere lo stesso tentativo non gli darebbe nuove informazioni. Con **H1/H2** può chiedere al supervisore un’indicazione precisa, mostrare la prova del problema e ripartire senza che tu debba trasferire messaggi fra due chat.

**H1 è la prima richiesta di aiuto della stessa unità di lavoro, H2 la seconda.** Il numero identifica lo scambio. La gravità del difetto, il livello di effort e il round di review hanno contatori diversi.

## Quando serve

| Situazione | Cosa fa il subagente |
|---|---|
| Ha un’ipotesi nuova e un test sicuro per verificarla | Prosegue autonomamente. |
| Manca una decisione tecnica e sta per ripetere un tentativo fallito | Invia una richiesta di aiuto con passo, domanda precisa, tentativo, prova sintetica e `bloccato: sì/no`. |
| Può completare una parte indipendente mentre attende | Segnala che il blocco è parziale e prosegue solo su quella parte. |
| Manca un permesso o occorre una decisione dell’utente | Si ferma sul passaggio interessato. Il supervisore chiede l’autorizzazione necessaria. |
| Il modello non è disponibile | Il supervisore registra l’indisponibilità e verifica le alternative consentite. |

Nella chat puoi usare questa richiesta.

> @Codex Orchestrator correggi l’esportazione CSV e aggiungi un test di regressione. Se un subagente si blocca, usa il protocollo H1/H2 e riportami le prove del risultato.

Con la supervisione attiva il protocollo fa già parte delle istruzioni ai subagenti. Puoi usarlo anche senza attivare la review automatica.

Quando Smart Delegation è attivo con Daily, il brief breve del supervisore contiene obiettivo verificabile, file assegnati, vincoli, prove attese, `reportTokenLimit`, prossimo identificativo `H` e divieto di delegare o aprire subagenti. Il worker restituisce esito, massimo cinque evidenze con riferimenti puntuali, test eseguiti, incertezze e prossimo passo, conservando sempre errori e rischi. Dichiara anche una stima dei token del rapporto. Se l’host non offre un tetto rigido, il limite resta un’istruzione e va dichiarato nel report.

## Un esempio completo

Il requisito è conservare i centesimi e usare la virgola decimale nel CSV italiano. Lo sviluppatore ha già provato a modificare il formato della colonna.

**1. Il subagente chiede aiuto prima di ripetere la modifica.**

> **HELP H1** · Il test si aspetta `12,50` ma trova `13,00`. Ho impostato due decimali nell’esportatore. Il valore arriva già arrotondato? Posso verificare il dato prima della formattazione? Sono bloccato sul calcolo, posso continuare i test delle intestazioni.

**2. Il supervisore indica una prova che distingue due possibili cause.**

> **REPLY H1** · Controlla il valore numerico in ingresso all’esportatore. Se è già 13, risali alla conversione dei centesimi. Aggiungi un test con 1250 centesimi e verifica che il risultato intermedio sia 12,5.

Se il test individua la causa e la correzione funziona, il subagente consegna le prove e lo scambio termina qui. H2 serve solo se resta un ostacolo.

**3. Il subagente porta una nuova evidenza.**

> **HELP H2** · Confermo che la conversione restituisce 13. La stessa funzione viene usata dal riepilogo, che deve mostrare euro interi. Modificarla cambia anche il riepilogo. Dove va applicato l’arrotondamento? Sono bloccato.

**4. Il supervisore delimita la correzione e la verifica.**

> **REPLY H2** · Conserva i centesimi nella conversione condivisa e arrotonda solo nel riepilogo. Verifica sia il CSV con `12,50` sia il riepilogo con `13`.

Il supervisore segue l’azione restituita dal motore. Con `resume` riprende lo stesso subagente. Con `replace` il supervisore interrompe il tentativo precedente e affida a un altro worker il requisito, le prove confermate e l’indicazione ricevuta.

## Perché il ciclo si ferma

C’è una sola richiesta in sospeso per volta. La risposta deve avere lo stesso ID e si applica una volta sola. Il subagente non reinvia la domanda e non trasferisce l’intera cronologia. Il supervisore evita di contare lo stesso incidente sia come richiesta di aiuto sia come fallimento. Prima di ripetere una strategia fallita il worker deve indicare passo corrente, domanda precisa, tentativo già eseguito e strategia fallita, prova sintetica o `proofRef`, più `bloccato: sì` oppure `bloccato: no`. Se è bloccato termina il turno. Se non lo è prosegue soltanto con attività indipendenti, senza polling né reinvii.

In un’esecuzione senza correzioni precedenti, la prima risposta normalmente fa riprendere il lavoro. Alla seconda il motore può cambiare worker **solo se restano tentativi e una rotta autorizzata**. Se manca un’alternativa, può ancora far proseguire il worker attuale nei limiti previsti. Anche un errore precedente può aver già consumato parte del budget.

`HELP H1` seguito da `REPLY H1` assiste lo stesso worker e resta un solo tentativo. Una risposta di aiuto nello stesso worker non è un nuovo avvio per `maxWorkersPerRequest`; un nuovo run o una sostituzione consumano il budget già previsto. Un errore ripetuto non apre un thread parallelo con lo stesso identificativo. Gli identificativi sono per run, consecutivi e non riutilizzabili; dopo un run terminale non si accetta un nuovo `HELP`. Se la campagna è in pausa o l’utente ha chiesto lo stop, `HELP` non autorizza la ripresa.

**Rapporto oltre il limite.** Se la stima supera `maxReportTokens`, il motivo stabile è `report_too_long`. Il rapporto è già stato ricevuto e non produce un risparmio retroattivo. Conserva evidenze, errori e rischi rilevanti e non avvia un altro LLM per comprimerlo. Se manca una prova essenziale, il supervisore formula una sola richiesta mirata alla prova mancante usando il prossimo `HELP Hn` entro i limiti. Non chiede di rileggere tutti i file e non replica la cronologia. Se le informazioni necessarie ci sono già, continua la verifica senza un riassuntore.

| Limite | Cosa conta |
|---|---|
| `loop.maxCorrections` | Correzioni disponibili, incluse le risposte di aiuto e le correzioni dopo un fallimento. |
| `loop.maxAttempts` | Assegnazioni complessive, compresa la prima. |
| `loop.maxEvents` | Eventi del ciclo, comprese richieste e risposte. |

Con Solo OpenAI di fabbrica, un lavoro partito con Sol medium a L2 può passare ad Astra medium a L5. Con Flash First via API diretta può passare da Flash high a Flash max. Con Daily L0–L4 usano Flash e L5–L7 restano Astra; se il budget o una rotta mancano, il supervisore può subentrare solo dove è consentito. Daily e Flash First non sostituiscono una review Flash esclusa con Astra. Tutto DeepSeek blocca la delega esaurita senza sostituire Flash con Astra.

## Motivi, consegna e applicazione

Gli eventi del protocollo assistenza usano un contratto chiuso con identificativi pseudonimi e soli campi enumerati. I motivi ammessi sono `permissions`, `environment`, `ambiguous_requirement`, `technical_error`, `insufficient_proof`, `other` e `unknown`. Un incidente `permissions` non consuma correzioni: quando il supervisore risponde con quel motivo il motore restituisce `resume` e conserva `corrections`. Gli ID restano progressivi anche oltre H2 se il budget lo consente. Gli eventi sono conservati in `$CODEX_HOME/orchestrator/ux-assistance/v1/events.jsonl`, fuori dal progetto, senza prompt, log, trascrizioni o testo libero.

La consegna è un passaggio distinto dalla risposta. La CLI sceglie `send_message` per un worker attivo, `followup_task` per uno inattivo se supportato e `final_response` quando non esistono messaggi intermedi. In ogni caso la risposta non riavvia il worker. `delivery_attempted` precede `delivery_result` (`accepted`, `error`, `confirmed`, `unknown`). Dopo un’interruzione un tentativo non concluso viene marcato `unknown`: `RECONCILE_DELIVERY` impone di osservare lo stesso tentativo, senza un nuovo invio. Una sola applicazione `verified` è ammessa per richiesta e richiede una consegna confermata.

```powershell
cxo event RUN REV help H1 --reason=permissions --blocking=true
cxo event RUN REV reply H1
cxo assistance status RUN
cxo assistance delivery RUN H1 --worker-active
cxo assistance delivery-attempt RUN H1 --channel=send_message --recipient=REF
cxo assistance delivery-result RUN H1 --attempt=1 --state=confirmed
cxo assistance application RUN H1 --state=verified
cxo assistance control RUN --control=pause
```

`assistance control` registra `start`, `pause`, `resume_time`, `resume`, `replace`, `stop` e `end`. In pausa nuove richieste e risposte sono bloccate. Dopo stop o fine run una risposta tardiva non riapre il lavoro. `resume_time` autorizza esplicitamente il solo campo `time` e lascia invariati gli altri limiti e contatori. La CLI non invia messaggi e non avvia worker. Dashboard e `cxo analytics assistance` distinguono richiesta, risposta registrata, consegna confermata e successo verificato. Vedi [UX-POLICY.md](../UX-POLICY.md) e [Dashboard e analytics](dashboard-analytics.md#assistenza-e-continuità).

Con la continuità tra chat, una richiesta H pendente resta visibile nello snapshot e nella riconciliazione. Una richiesta H1 aperta resta aperta, una consegna `attempted`, `accepted` o `unknown` resta segnalata con `deliveryReconcileRequired: true` e non viene rinviata automaticamente. Un run in pausa o terminale non viene riaperto da una risposta tardiva. Vedi [UX-CONTINUITY.md](../UX-CONTINUITY.md).

## H1/H2 e review automatica

H1/H2 interviene **durante una singola assegnazione**. L’[Automatic Review Loop](automatic-review-loop.md) verifica **il risultato prodotto** e gestisce i difetti fra versioni. Una richiesta H2 non avvia una seconda review e non riapre una campagna sospesa. Nei run collegati a una campagna, `help` e `reply` non cambiano `campaignRev` e non consentono al worker di eseguire comandi `review-loop`. I due meccanismi possono lavorare insieme.

Se Smart Delegation e una campagna `review-loop` sono entrambi attivi, ogni avvio richiede due prenotazioni: quella Smart per il budget della richiesta e quella normale della campagna. La review usa un `ReviewLink` con `readOnly: true`, `budgetBucket: "review"`, `automaticRepeats: 0`, contesto pulito e `reviewerRunRef` diverso dall’autore. Il budget della review è separato dal limite dei worker Smart. Una nuova osservazione del revisore non penalizza da sola l’esecutore e non cambia automaticamente la sua rotta. Daily ammette massimo due round e un passaggio di correzione; un override non amplia questi limiti.

Allo stop dell’utente il supervisore interrompe subito nuove deleghe, ferma i worker attivi, registra gli esiti reali e chiude i run prima di chiudere la campagna come `cancelled`. La ripresa da una pausa richiede una nuova richiesta, rivaluta configurazione, revoche, fiducia e disponibilità e non azzera i contatori. Un `HELP` non modifica questo esito.

Per approfondire consulta la [guida tecnica agli eventi e alle transizioni](supervisione.md), la [scelta dell’effort](effort-adattivo.md) e la [dashboard](dashboard-analytics.md).
