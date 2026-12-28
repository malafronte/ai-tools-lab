# Protocollo Smart Delegation e review

Questa risorsa completa `orchestrate` per il flusso in chat introdotto da Smart Delegation. Tutti gli identificativi e le trascrizioni qui sotto sono sintetici. Non usare dati personali, segreti, ragionamenti privati o intere trascrizioni come esempi o riferimenti.

### Protocollo host automatico (3.2.6)

A ogni promemoria Smart o richiesta di diagnostica, prima di pianificare, esegui questa procedura senza chiedere all’utente di copiare i metadati. L’agente ha accesso agli strumenti dell’host, il processo CLI no. Non usare dati di turni precedenti.

1. Leggi `CODEX_THREAD_ID` dall’ambiente del turno. Chiama lo strumento Codex App `read_thread` (`mcp__codex_app__read_thread`) con `threadId` corrente, `includeTurns:false` e `includeOutputs:false`. Verifica che `thread.id` coincida. Seleziona unicamente `thread.id`, `thread.model` e `thread.reasoningEffort`. Non usare titolo, anteprima, testo o file di sessione. In caso di discordanza fermati. Con dati parziali lascia sconosciuti i campi assenti.
2. Chiama `list_agent_models` o l’equivalente dell’host. In `catalog` trasmetti tutti i modelli selezionabili pertinenti al profilo con tutti gli effort esposti. Con Adaptive Solo OpenAI includi Luna, Sol e Astra se presenti. Non limitarti al supervisore. Con `supervisor_only_catalog` o `incomplete_catalog` ricontrolla l’elenco prima della decisione finale. Non inventare rotte né rimuovere restrizioni. Per ID GPT nativi la CLI risolve OpenAI, altrimenti serve provider osservato o ID qualificato.
3. Compila sempre `delegation` con `toolAvailable` (spawn_agent esposto) e `authorized` (avvio consentito in questa richiesta). Usa true, false oppure null se ignoto. La skill richiede esplicitamente la delega condizionata alla decisione Smart in modalità automatica. Se l’host ammette una richiesta esplicita nella skill, considera questa istruzione senza esigere che l’utente ripeta la richiesta a ogni turno. Rispetta sempre regole dell’host, vincoli del progetto e dinieghi dell’utente. Il consenso di Orchestrator da solo non conferisce permessi. In `capabilities` riporta canRead, canWrite, canIsolate, canReview verificati. Non sintetizzare il vecchio canDelegate. Indica in parallel gli slot utilizzabili verificati. Se puoi avviare un worker singolo usa 1 come limite operativo prudente. Se ignoto usa null, riserva 0 per esaurimento accertato. Non ricavare gli slot dall’autorizzazione.
4. Crea in memoria un oggetto con `threadId` da thread.id, `model`, `reasoningEffort`, `catalog`, `delegation`, `capabilities` e `trace` del promemoria (manual per invocazione esplicita senza hook). Non passare l’intera risposta degli strumenti. Tramite stdin invialo a `cxo smart doctor --runtime=- --trace=ID_TURNO` e inoltra anche i flag osservati dall’hook. Usa una serializzazione JSON sicura, mai comandi costruiti interpolando valori non validati. Non salvare il JSON su disco. Ripeti lo stesso invio a `smart plan --guided`, `smart record` e `smart start` per la stessa unità. Con --runtime usa i parametri posizionali al posto di --input o --host.
5. Se manca uno strumento usa soltanto dati verificabili del turno, inclusi quelli espliciti dell’hook. Senza ID esegui `smart doctor` senza runtime. Spiega i dati mancanti senza inventare identità o capacità. Esegui comunque il piano per distinguere il lavoro diretto da un blocco. Non avviare worker se il controllo operativo fallisce. Con attivazione automatica richiedi anche automaticReady. Il consenso non sostituisce le autorizzazioni dell’host.
6. Dopo un avvio reale verifica modello ed effort con i metadati della chat figlia, usando il suo identificativo, prima di registrare un esito verificato. Se il riferimento non è accessibile chiedi al worker di effettuare lo stesso controllo sui propri metadati. Non dichiarare verificata l’identità deducendola dal piano.

## Review singola dalla 3.2.8

Riusa lo stesso `--trace` dell’hook per `smart plan`, `smart record` e `smart start`. La CLI ricava automaticamente la richiesta da chat e turno. Per `spawned` e `complete` riusa `event.requestGroupId` e `runRef` restituiti da `start`. Con `nextAction: replay` non avviare un altro worker. Per richieste manuali distinte senza trace del turno, scegli un `--request` diverso per ciascuna e mantienilo nei tentativi successivi. Gli ID espliciti hanno precedenza. Non occorre cancellare lo storico.

Per una verifica singola in sola lettura usa direttamente Smart. Con quattro file osservati, ad esempio, esegui `smart plan review moderate private medium analysis --guided --files=4 --independent --readonly` con i dati host e il trace del turno. Controlla `diagnostics.reviewWorkflow`. Con `standalone` e decisione `delegate`, ripeti gli stessi parametri con `smart start`. Non aprire una campagna e non inviare `snapshot_sealed` o `tests_completed`.

Con `started: true`, `nextAction: spawn_agent` e permessi validi, avvia il revisore con contesto pulito e sola lettura. Rispetta il perimetro del brief. Se è richiesta solo la conferma di modello ed effort, fermati dopo la conferma. Registra `smart spawned` solo dopo l’avvio confermato dall’host, poi `smart complete` con l’identità osservata. Un replay non autorizza un altro avvio.

## Campagna strutturata richiesta esplicitamente

Solo in questo percorso aggiungi `--review-loop` ai comandi Smart di pianificazione e avvio. Il flag indica il flusso della campagna, senza crearla. Un collegamento `--review-link` implica lo stesso percorso. Con `nextAction: worker_reserved` attendi la prenotazione della campagna prima dello spawn. Non passare alla review singola per aggirare un blocco di una campagna richiesta.

1. Per un audit passa a `review-loop start` le stesse dimensioni di `smart plan`. Per `review moderate private medium analysis` usa `--audit --complexity=2 --risk=1 --uncertainty=1 --category=analysis`. Mantieni lo stesso catalogo osservato in tutti i passaggi.
2. Dopo `run_linked`, leggi la rotta della campagna e confrontala con il piano. Il valore `delegate: false` è normale. Usa due UUID distinti per il run della campagna e il run Smart, con la stessa unità. Ogni run ha un proprio file di stato.
3. Esegui `smart start` con gli stessi parametri del piano. Per uno split passa `--plan` e seleziona il figlio con `--unit`. Ogni figlio usa il proprio ruolo, rischio e complessità. La CLI ricalcola il piano corrente e avvia direttamente quello in memoria. Un piano fornito da fuori serve solo a rilevare cambiamenti.
4. Verifica `started: true` e la rotta in `run.current`. Invia `worker_reserved` alla campagna con la stima e la disponibilità corrente. Avvia il worker una sola volta, dopo `delegate: true`. Un replay non autorizza una seconda delega. Registra `smart spawned` solo dopo la conferma dell’host.
5. Registra separatamente l’esito nella campagna e in `smart complete`. Un ID già associato a una rotta diversa resta protetto da `SMART_ROUTE_MISMATCH`. Non riutilizzare i run di prove precedenti.

Il consenso Smart permanente resta valido fino a revoca. Dopo `setup apply`, la sezione `projectRequirements` segnala subito eventuali permessi mancanti o blocchi nel progetto corrente. Per un supervisore esterno, `cxo setup current` indica in `supervisorApprovalRequired` se manca il consenso all’invio del contesto del progetto. Un divieto dell’host, un modello assente o un diniego esplicito restano vincolanti.

## 1. Confini del flusso

1. La chat interpreta la richiesta e prepara solo i metadati della decisione. `smart plan` senza `--trace` è in sola lettura. Con il trace registra solo metadati analytics se autorizzati. Non prenota e non avvia worker. Un esito `direct`, `blocked` o `plan_only` non crea worker né run fittizi.
2. Smart Delegation decide se delegare. La prenotazione Smart registra il budget del worker prima di ogni avvio e comprende anche i sostituti. Una risposta `HELP` nello stesso worker non è un nuovo avvio.
3. Solo se il run appartiene alla campagna `review-loop` richiesta esplicitamente, il run deve avere anche la normale prenotazione della campagna. Il responso deve avere `delegate === true`. Se una delle due prenotazioni manca o non è verificabile, non avviare il worker.
4. La review singola usa il budget Smart della richiesta (`maxWorkersPerRequest`). Solo la campagna ha anche il budget separato `budgetBucket: "review"`. Una prenotazione Smart non sostituisce mai quella della campagna e viceversa.
5. Il supervisore è l'unico writer dei registri Smart e `review-loop`. I worker non avviano subagenti, sessioni, altri worker o comandi che modificano i registri. Restituiscono solo artefatti, prove e osservazioni.
6. Un report o un'osservazione del revisore non modifica direttamente lo storico dell'esecutore. Un nuovo rilievo resta un'osservazione tecnica finché non è valutato e attribuito come difetto non risolto dell'assegnazione. I run del revisore restano registrati con ruolo `review`.

## 2. Brief e mandato breve

Prima di avviare un worker, il supervisore prepara un brief con obiettivo verificabile, file assegnati, vincoli, prove attese, limite `reportTokenLimit`, modalità in sola lettura quando richiesta e prossimo identificativo `H`. `buildWorkerBrief` in `review/bridge.mjs` compone il testo operativo senza aggiungere prompt altrui.

Il mandato deve contenere sempre:

- divieto di delegare, avviare subagenti o modificare file non assegnati
- massimo cinque evidenze con riferimenti puntuali e relativi al progetto
- esito, test eseguiti, incertezze e prossimo passo
- obbligo di conservare errori e rischi
- stima dichiarata dei token del rapporto, entro `reportTokenLimit`
- regola `HELP Hn`, applicazione di `REPLY Hn` una sola volta e verifica
- limite di contesto e divieto di inviare segreti o trascrizioni

Per una review o un audit richiesto dall'utente il brief impone sola lettura. Un audit non crea run di sviluppo o correzione e non modifica file. Una richiesta di implementazione con review automatica abilita invece le correzioni solo entro i limiti effettivi.

## 3. H1/H2

Gli identificativi `H` sono per run, consecutivi e non riutilizzabili. Il primo è `H1`. Una nuova richiesta può arrivare solo dopo la risposta alla precedente. Un run terminale non accetta nuovi `HELP`. Un errore ripetuto non apre un secondo thread parallelo con lo stesso `Hn`.

Il worker invia un solo messaggio breve con:

- passo corrente e domanda precisa
- tentativo già eseguito e strategia fallita
- evidenza sintetica o `proofRef`
- indicazione `bloccato: sì` oppure `bloccato: no`

Se è bloccato termina il turno. Se non è bloccato prosegue soltanto con attività indipendenti. Non esegue polling e non reinvia la richiesta.

Il supervisore controlla lo stato effettivo, la policy, il budget e la disponibilità, poi prepara una sola risposta breve con problema osservato, azione diversa e verifica attesa. Registra `reply Hn` con lo stesso identificativo e consegna `REPLY Hn` una volta. Applicare la stessa risposta due volte è un errore. Per i run collegati a `review-loop`, `help` e `reply` non cambiano `campaignRev`. Se la campagna è in pausa o l'utente ha chiesto lo stop, `HELP` non autorizza la ripresa.

Con la CLI centrale registra il motivo enumerato della richiesta e l’esito reale della consegna:

```text
node "<CLI>" event RUN REV help H1 --reason=permissions --blocking=true --worker-thread=<id>
node "<CLI>" event RUN REV reply H1 --reason=permissions
node "<CLI>" assistance status RUN
node "<CLI>" assistance delivery RUN H1 --worker-active --recipient=<rif>
node "<CLI>" assistance delivery-attempt RUN H1 --channel=send_message --recipient=<rif>
node "<CLI>" assistance delivery-result RUN H1 --attempt=1 --state=confirmed
```

`reply` eredita dalla richiesta aperta lo stesso motivo se `--reason` è omesso. Un motivo `permissions` non consuma correzioni. Usa `followup_task` per un worker inattivo raggiungibile e `final_response` quando non esiste un canale intermedio; la CLI non avvia worker. Dopo un’interruzione, `delivery` restituisce `RECONCILE_DELIVERY` finché lo stesso tentativo non ha un esito certo: non reinviare. Registra l’applicazione solo con evidenza reale (`assistance application RUN H1 --state=verified|not_verified|unknown|abandoned`). Lo stato operativo resta in CODEX_HOME, fuori dal progetto, e non contiene testo libero.

`HELP H1` seguito da `REPLY H1` assiste lo stesso worker e resta un solo tentativo. Dopo un secondo scambio, `current` può chiedere una sostituzione dentro i limiti già prenotati. Non si crea un nuovo run per aggirare un blocco `H1/H2` o un run terminale. Il limite interno resta `loop.maxCorrections`, distinto dai round della review.

## 4. Contratto del rapporto

Il worker dichiara una stima dei token. Il supervisore la verifica con `checkReport` usando `reportTokenLimit`. Se l'host non offre un tetto rigido, il limite è un'istruzione e questa limitazione deve essere dichiarata nel report. Un rapporto oltre il limite è già stato ricevuto, quindi:

- genera il motivo stabile `report_too_long`
- non produce un risparmio retroattivo
- conserva evidenze, errori e rischi rilevanti
- non avvia un altro LLM per comprimerlo

Se manca una prova essenziale, il supervisore formula una sola richiesta mirata alla prova mancante, usando il prossimo `HELP Hn` entro i limiti. Non chiede di rileggere tutti i file e non replica la cronologia. Se il rapporto contiene già le informazioni necessarie, non avvia un riassuntore e continua la verifica.

## 5. Review nativa e `review-loop`

`createReviewLink` costruisce un contratto `ReviewLink` per le revisioni collegate. Una review singola non lo richiede. I campi fissi non sono negoziabili:

- `readOnly: true`
- `budgetBucket: "review"`
- `automaticRepeats: 0`
- `maxRounds` da 1 a 2
- `maxCorrectionPasses` da 0 a 1
- `freshContext: true` e `reviewerRunRef` diverso da `authorRunRef` quando `independent` è vero

`advanceReviewLink` applica le sole transizioni valide: `requested`, `running`, `delivered`, `correction_pending`, `completed`, `blocked`, `stopped`. Una correzione tra i round incrementa `correctionPassesUsed`, passa al round 2 e azzera `reviewerRunRef` per un revisore nuovo. `completed`, `blocked` e `stopped` sono terminali e non si riaprono. `authorize` e `authorizeReviewLink` rifiutano rotte, identità o contesti incoerenti.

Il revisore usa un contesto pulito con `fork_turns="none"` o equivalente del host e un `workerThread` diverso da ogni writer. Se l'indipendenza richiesta non è disponibile, la review si blocca. Non si presenta una verifica ridotta come indipendente.

Con Daily il ruolo review usa DeepSeek V4.1 Flash max a L4 e la campagna è limitata a due round, un passaggio di correzione, un tentativo per difetto e zero ripetizioni automatiche. Un `--override` non amplia questi limiti. Se Flash manca, è vietato o è bloccato, la review si sospende senza subentro di Astra.

## 6. Stop e ripresa

Allo stop dell'utente il supervisore interrompe subito le nuove deleghe, ferma i worker attivi, registra gli esiti reali, chiude i run aperti e chiude la campagna con `cancelled`. Una richiesta `HELP` non cambia questo esito. Dopo uno stop non si esegue `resume`, non si avvia un sostituto e non si dichiara accettato il lavoro.

La ripresa è possibile solo da una pausa e dopo una nuova richiesta dell'utente. Rivaluta configurazione, revoche, fiducia, sensibilità, disponibilità del host e budget residuo. Un aumento di budget richiede autorizzazione esplicita sulla singola foglia. I contatori non tornano a zero. Si prenota un nuovo worker solo quando il responso aggiornato autorizza `delegate === true`.

`event RUN REV stop` chiude il run anche se una revoca o un cambio di policy hanno già invalidato l’impronta precedente. Per sospendere e trasferire il lavoro tra chat usa `continuity create|prepare|preview|claim|reconcile` oppure `start.mjs --resume <codice>` con identità osservata completa: nessuna presa in carico implicita, nessun reinvio e nessun azzeramento dei contatori.

## 7. Trascrizioni sintetiche

### 7.1 Dialogo H1 e H2

```text
# dati sintetici, un solo worker e una sola rotta disponibile
run: run_demo_1
start -> action=spawn route=openai/demo effort=low
worker -> HELP H1 | passo=riproduzione | domanda=quale fixture usare | tentativo=suite-A | prova=proof_a | bloccato=no
supervisor -> event help H1 -> action=guide pending=H1 rev=1
supervisor -> REPLY H1: usa fixture_b e verifica AC2
supervisor -> event reply H1 -> action=resume pending=null rev=2 corrections=1
supervisor -> event reply H1 -> rifiutato: risposta duplicata, stato invariato rev=2
worker -> HELP H2 | passo=verifica | domanda=quale versione confrontare | tentativo=diff-1 | prova=proof_b | bloccato=sì
supervisor -> event help H2 -> action=guide pending=H2 rev=3
supervisor -> REPLY H2: confronta con versione-base e fermati se manca la prova
supervisor -> event reply H2 -> action=resume pending=null rev=4 corrections=2
worker termina il turno perché bloccato
```

Se la rotta corrente offrisse un sostituto autorizzato, il secondo `reply` può restituire `replace` con `attempt=2` invece di `resume`. Il limite dei tentativi e il budget restano quelli già approvati. Un eventuale `HELP H3` oltre il limite produce blocco o subentro, non una nuova risposta.

### 7.2 Audit in sola lettura e stop

```text
# dati sintetici
campaign: audit_demo
start --audit -> state=testing autoFix=false
run_linked phase=development -> rifiutato: audit_read_only
tests_completed -> review_submitted possibile senza worker di correzione
finding_registered P1 -> paused reason=audit_read_only
pause -> resumed con nuova richiesta -> resta paused/audit_read_only e non prenota worker
stop -> state=cancelled, action=closed
resume -> rifiutato: stato terminale, nessun nuovo worker
```

Una review di sola lettura non produce modifiche. L'eventuale passaggio in pausa riporta il limite reale e non attiva `autoFix`.

### 7.3 ReviewLink con due round

```text
# dati sintetici
link1 = createReviewLink(round=1, maxRounds=2, maxCorrectionPasses=1, independent=true)
link1.state=requested, reviewerRunRef=null, correctionPassesUsed=0
start(reviewerRunRef=run_review_1) -> running
deliver -> delivered, reviewerRunRef=run_review_1
request_correction -> correction_pending
next_round -> requested, round=2, correctionPassesUsed=1, reviewerRunRef=null
start(reviewerRunRef=run_review_2) -> running, revisore differente da run_author_1
deliver -> delivered
complete -> completed
next_round -> rifiutato: REVIEW_TERMINAL
```

Il secondo revisore non riutilizza `run_review_1`. Un secondo passaggio di correzione, un round 3 o un tentativo di riaprire il link non sono validi.

### 7.4 Rapporto troppo lungo con prova mancante

```text
# dati sintetici
checkReport(tokenEstimate=720, tokenLimit=600, evidenceCount=5, missingProofs=[proof_3], nextHelpId=H1)
-> withinLimit=false, reasons=[report_too_long], compressWithModel=false
-> retainedEvidenceCount=5, preserveErrorsAndRisks=true
-> targetedHelp={id:H1, onlyMissingProofs:true, once:true}
```

Il rapporto resta ricevuto con le sue cinque evidenze e i rischi. Il supervisore chiede una sola volta la terza prova e non avvia un riassuntore.

## 8. Anti-polling, batch atomici e output compatto

### 8.1 Quattro regole anti-polling obbligatorie

1. **Attesa per ondata, mai polling a vuoto.** Dopo lo spawn di N worker indipendenti il supervisore o il Coordinatore di fase non interroga lo stato in ciclo stretto: attende la notifica di completamento oppure usa una sola attesa batch con timeout congruo al compito. Il silenzio da solo non è uno stallo.
2. **Nessun turno di solo «controllo progressi».** Un'interrogazione senza un nuovo evento utile (file pronto, notifica, errore) è vietata.
3. **Aggregazione dei risultati.** Le verifiche e le registrazioni di più ticket completati nella stessa ondata si raggruppano in un solo turno e in una sola chiamata CLI batch.
4. **Telemetria dedicata.** Il sistema registra `waitTurns` (turni di attesa/polling), `coordinatorTurns`, `rootTurns` e `workerTurns`, così la dashboard mostra l'effettiva riduzione dell'overhead di coordinamento e il rapporto tra turni di coordinamento e turni produttivi.

### 8.2 Batch atomici e idempotenti

`cxo review-loop submit-batch <ID> --available=<JSON>` accetta su stdin (o `--file=<path>`) un payload `{ "batchCommandId", "expectedRev", "commands": [...] }`:

- **Atomicità tutto-o-niente:** se un comando fallisce validazione o transizione, non viene scritto nulla e la risposta indica indice e codice del comando fallito.
- **Idempotenza su replay:** lo stesso `batchCommandId` nello stesso stato restituisce `{ ok: true, replayed: true }` senza duplicare eventi o consumare contatori.
- **Conflitto di revisione:** `expectedRev` obsoleto produce `REV_MISMATCH`.

`cxo event-batch [--file=<path>]` registra in una sola invocazione gli eventi conclusivi o di avanzamento di più run (`RUN`, `REV`, `EVENTO`, con `Hn`, `--worker-thread`, `--turn`), applicando le stesse regole di revisione, idempotenza e atomicità. Il Root aggiorna il registro globale solo con questi batch.

### 8.3 Output compatto

`--compact` (o `CXO_COMPACT=1`) è supportato da `status`, `plan`, `review-loop next`/`submit-batch`, `analytics savings`, `analytics live`, `smart`, `setup` e dai comandi `ux`. Senza flag l'output JSON resta identico alla versione precedente; con il flag restano i soli campi operativi, con riduzione mediana dei byte ≥ 50%.

### Pianificazione guidata da CLI

```powershell
cxo smart plan explore simple private low analysis --guided --paths='["README.md"]'
cxo smart plan explore moderate private low analysis --guided --files=12 --already=2000
cxo smart plan test simple private low coding --guided --repetitive=8
cxo smart plan explore simple private low analysis --guided --context=8000 --overhead=400 --report=600 --verify=500
```

Gli esempi calcolano una stima senza creare worker. I percorsi partono dalla radice Git del progetto anche se esegui il comando in una sottocartella. Sostituisci il percorso di esempio con un file presente nel tuo repository. La CLI in un terminale senza le osservazioni dell’host può rispondere `blocked` anche con una stima alta.

| Dato | Regola della 3.2.4 |
|---|---|
| `--paths` | Array JSON di 1–256 file di testo pertinenti, relativi al progetto. Usa solo dimensioni, elimina duplicati ed esclude collegamenti e percorsi esterni. Intervallo euristico da byte/5 a byte/3. Per letture parziali preferisci `--context`. |
| `--files` e `--repetitive` | Usa il maggiore dei due conteggi. Per unità stima almeno 200, 450, 800 o 1.200 token secondo la complessità da trivial a complex. Limite superiore doppio. |
| `--already` | Sottrae i token già presenti dalla stima lorda basata su dimensioni o conteggi. |
| `--context=N` o `--context=MIN..MAX` | Volume nuovo esplicito, senza ulteriore sottrazione. Non combinare con `--paths`. |
| Costi predefiniti | Coordinamento 400 token per modifiche, 250 negli altri casi. Rapporto pari a `maxReportTokens`. Verifica 450 per modifiche e revisioni, 200 altrimenti, più 100 per livello di complessità da 0 a 3. I valori espliciti hanno precedenza. |

Per ogni unità riusa gli stessi parametri in `plan`, `record` e `start`. Con `--guided` il piano espone `diagnostics.status`, `source`, `estimates`, `net`, `identity`, `capabilities`, `availableRoutes` e `missing`. L’elenco indica i prerequisiti da verificare prima di delegare. Possono essere assenti anche se il lavoro diretto è conveniente. Il codice `unknown_volume` conserva l’azione prudenziale `direct` con stato `insufficient_data`. Solo `--trace` richiede la registrazione del piano nelle analytics autorizzate.

L’adattatore legge dall’evento le capacità booleane `capabilities.canDelegate/canRead/canWrite/canIsolate/canReview`, `capabilities.parallel` e le rotte `available_routes` o `availableRoutes` quando presenti. Per integrare osservazioni usa `--chat-provider`, `--chat-model`, `--chat-effort`, `--available`, `--can-delegate`, `--parallel` e le capacità specifiche solo se verificate. Queste opzioni descrivono l’host, non concedono autorizzazioni. Non dedurre la disponibilità dal preset.
