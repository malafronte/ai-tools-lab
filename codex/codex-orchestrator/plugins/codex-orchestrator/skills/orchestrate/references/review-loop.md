# Protocollo `review-loop`

Questa risorsa accompagna la skill `orchestrate`. Descrive il protocollo operativo della CLI corrente. Tutti gli esempi usano dati sintetici e identificativi relativi. Non copiare percorsi personali, segreti o trascrizioni nei comandi o nei riferimenti `proofRef`.

Questo protocollo si applica solo alle campagne richieste esplicitamente. Per una review singola usa il [percorso Smart](smart-delegation.md) senza campagna.

## 1. Confini e responsabilità

- Il supervisore è l'unico writer del registro. Esegue i comandi `review-loop` che modificano lo stato e la proiezione dei run.
- I worker non eseguono mai `review-loop start`, `submit`, `pause`, `resume` o `stop`. Il revisore lavora in sola lettura. Lo sviluppatore modifica solo i file assegnati.
- La policy effettiva (decisioni `policy`, revoche e fiducia in CODEX_HOME) viene applicata a piani, prenotazioni, `next`, `resume` e proiezione dei run. Una revoca o un cambio di configurazione produce `POLICY_CHANGED`/`STALE_REVISION`: fermati e riconcilia, senza aprire una campagna sostitutiva per aggirare il limite. Pausa, ripresa del solo tempo, stop e chiusura dei run sono registrati anche nel protocollo assistenza; non inviare messaggi o riassegnare worker in base al solo stato della campagna.
- Ogni worker lavora senza delegare, rispetta le modifiche altrui e non usa altri worker o sessioni. Il supervisore assegna un solo writer per insieme di file. Usa `fileIds` come identificativi logici e serializza gli interventi che condividono file.
- Il contesto passato a un worker contiene solo criteri congelati, obiettivo, versione o diff, file assegnati, prove ammesse, prossimo ID `H` e, quando servono, i ticket precedenti. Non contiene prompt completi, segreti, percorsi personali o ragionamenti privati.
- Il revisore deve avere contesto pulito e distinto da ogni writer. Usa `fork_turns="none"` o l'equivalente del host e verifica che `workerThread` sia diverso da tutti i writer. Se il host non offre questa capacità, il report deve dichiarare la verifica ridotta e `reducedVerification: true`. Non disattivare `independentReviewer` senza autorizzazione esplicita dell'utente.
- Quando Smart Delegation è attivo, ogni run richiede anche la prenotazione Smart prima dell'avvio. Un run di review conserva `budgetBucket: "review"` in un `ReviewLink` valido con `readOnly: true`, `automaticRepeats: 0`, massimo due round e un solo passaggio di correzione. Le due prenotazioni e i due budget restano distinti. Vedi [smart-delegation.md](smart-delegation.md).

## 2. Disponibilità del host

Prima di prenotare o riprendere leggi la disponibilità effettiva dal host. La CLI accetta una mappa JSON modello → elenco di effort, per esempio:

```json
{"gpt-6.2-sol":["low","medium","high","xhigh","max","ultra"],"gpt-6.3-astra":["medium","high"]}
```

È un esempio sintetico. Sostituiscilo con i modelli e gli effort effettivamente restituiti dal host. Passa la mappa compatta a `plan`, `start`, `next`, `worker_reserved` e `resume` con `--available=<JSON>`. La CLI accetta anche `CODEX_ORCHESTRATOR_AVAILABLE`, ma il flag esplicito evita una disponibilità obsoleta. Non inventare rotte e non usare il catalogo globale come prova che un modello sia disponibile nella sessione.

Il comando di prenotazione richiede `--available`:

```text
node "<CLI>" review-loop submit <ID> --available=<JSON> < command.json
```

Anche la ripresa richiede `--available`:

```text
node "<CLI>" review-loop resume <ID> <REV> <COMMAND_ID> --available=<JSON>
```

Senza disponibilità la CLI risponde `HOST_AVAILABILITY_REQUIRED`. Con una rotta assente risponde `MODEL_UNAVAILABLE` o `ROUTE_MISMATCH`. In tutti questi casi non avviare worker. Per l'autorità del host leggi `delegate`:

```text
const result = cli('review-loop', 'submit', id, '--available=' + JSON.stringify(availability), stdin)

if (result.delegate === true) {
  const run = result.snapshot.runs.find(r => r.runId === result.event.runId)
  spawn_agent({
    model: hostModelId(run.route),
    reasoning_effort: run.route.effort,
    fork_turns: 'none',
    prompt: workerPrompt
  })
}
```

Se dopo una pausa la configurazione aumenta il budget, `resume` senza autorizzazione conserva il valore precedente e restituisce `budgetReductions` con `budget_increase_requires_authorization`. Solo quando l'utente ha autorizzato esplicitamente l'aumento usa `--authorize-increase=budget.maxTokens` (oppure `budget.maxMinutes`, `budget.maxCost`, una lista o JSON). I contatori non vengono azzerati.

Usa esattamente `result.delegate === true`. Un replay restituisce `replayed: true` e `delegate: false` e non deve produrre un secondo avvio. Anche `start`, `resume` e le altre azioni non sono una delega: leggi `actions` e prova a prenotare soltanto quando l'azione è `worker_reserved`. Se lo spawn fallisce o la combinazione è rifiutata dal host, registra l'esito reale con `worker_finished` e `run_closed` senza trasformarlo in un tentativo di correzione riuscito.

## 3. Azioni e comandi

Tutti i comandi restituiscono JSON. Il corpo dei comandi `submit` viene letto da stdin. La CLI inserisce `schemaVersion` e `campaignId`. Inserisci sempre `expectedRev` uguale al `campaignRev` corrente, letto dall'ultima risposta o da `review-loop status ID`, e un `commandId` univoco. Per una ripetizione idempotente riusa lo stesso payload e lo stesso `commandId`. Un payload diverso con lo stesso `commandId` è un conflitto.

I valori numerici di `expectedRev` negli esempi seguenti sono indicativi e non formano una sequenza unica, perché alcuni esempi omettono i comandi intermedi. Sostituiscili sempre con il `campaignRev` effettivamente restituito dalla CLI.

### 3.1 Avvio e piano

Solo pianificazione, senza scritture:

```text
node "<CLI>" review-loop plan demo --criteria=AC1,AC2 --available=<JSON>
node "<CLI>" review-loop plan demo --criteria=AC1,AC2 --audit --available=<JSON>
```

Per congelare più radici relative alla cartella del progetto aggiungi `--roots` a `plan` o `start`, per esempio `--roots='[{"id":"app","path":"."},{"id":"lib","path":"../B"}]'`. I percorsi restano sullo stesso volume. Le radici vengono congelate nello snapshot e una lista diversa produce `ROOT_CONFIGURATION_MISMATCH`.

Audit in sola lettura:

```text
node "<CLI>" review-loop start demo --criteria=AC1,AC2 --audit --available=<JSON>
```

Durante un audit non creare run `development` o `fix`, non modificare file e non usare `--override` per attivare scritture. Se il report contiene difetti bloccanti, `next` restituisce `paused` con causa `audit_read_only`. Registra il report e fermati.

Avvio con correzioni automatiche:

```text
node "<CLI>" review-loop start demo --criteria=AC1,AC2 --available=<JSON>
```

Per limiti chiesti esplicitamente per questa campagna usa `--override=<JSON>`. Per dati sensibili aggiungi `-s` o `--sensitive` e passa la stessa opzione a `status`, `plan`, `start` e `next`. `start` abilita la campagna corrente. Non cambiare la configurazione persistente senza richiesta dell'utente.

### 3.2 Lettura dello stato

Prima di ogni passo leggi lo stato reale:

```text
node "<CLI>" review-loop next demo --available=<JSON>
node "<CLI>" review-loop status demo
node "<CLI>" review-loop report demo
```

`next` restituisce l'azione corrente, `blockedReason`, `pending` e i limiti effettivi. `status` restituisce lo `snapshot`, inclusi `campaignRev`, `state`, `version`, `round`, `fixPass`, `runs`, `findings`, `attempts` e `routes`. `report` restituisce anche gli eventi. Se `blockedReason` è presente o l'azione è `paused`, non delegare e non aggirare il controllo.

### 3.3 Sviluppo iniziale

Se dopo `start` lo stato è `working` e il risultato non esiste ancora, crea un run di sviluppo prima di sigillare la versione. Esempio sintetico:

```json
{
  "type": "run_linked",
  "expectedRev": 1,
  "commandId": "dev-link-1",
  "runId": "11111111-1111-4111-8111-111111111111",
  "unitId": "U1",
  "phase": "development",
  "round": 0,
  "fixPass": 0,
  "findingIds": [],
  "fileIds": ["app"]
}
```

Dopo `run_linked`, `next` restituisce `worker_reserved` per lo stesso run. Invia un comando come questo con `--available=<JSON>`:

```json
{
  "type": "worker_reserved",
  "expectedRev": 2,
  "commandId": "dev-reserve-1",
  "runId": "11111111-1111-4111-8111-111111111111",
  "unitId": "U1",
  "phase": "development",
  "round": 0,
  "fixPass": 0,
  "findingIds": [],
  "fileIds": ["app"],
  "reservationId": "dev-1",
  "estimate": {"kind": "measured", "tokens": 1200, "cost": 0.02, "currency": "USD"},
  "verificationEstimate": {"kind": "measured", "tokens": 1200, "cost": 0.02, "currency": "USD"}
}
```

Le stime sono sintetiche e servono solo a prenotare capacità. Dopo la risposta controlla `delegate === true` e avvia un solo worker. Non inserire la disponibilità nel corpo JSON: passala con `--available`. Quando il worker termina:

```json
{
  "type": "worker_finished",
  "expectedRev": 3,
  "commandId": "dev-finish-1",
  "runId": "11111111-1111-4111-8111-111111111111",
  "reservationId": "dev-1",
  "outcome": "delivered",
  "workerThread": "dev-thread-1",
  "usage": {"kind": "measured", "tokens": 1100, "cost": 0.02, "currency": "USD"}
}
```

Se il consumo non è noto usa `{"kind":"unknown","tokens":null,"cost":null,"currency":null}`. Non inventare token o costi. Il run di sviluppo viene chiuso dopo il primo report, perché la CLI attribuisce i difetti iniziali al suo `unitId`.

### 3.4 Sigillo, test e revisore

`snapshot_sealed` congela il manifest dei file. La CLI calcola o verifica `version` dal progetto. Dopo il sigillo esegui i test e registra `tests_completed` con lo stesso `version`, `round` incrementato e un `proofRef` relativo:

```json
{"type":"snapshot_sealed","expectedRev":4,"commandId":"seal-1"}
{"type":"tests_completed","expectedRev":5,"commandId":"tests-1","version":"<VERSION>","round":1,"proofRef":"tests-r1"}
```

Il secondo comando è valido solo dopo che il primo ha restituito `snapshot.version`. In `reviewing`, collega il revisore con `run_linked` in fase `review`. Usa il `round` corrente, `fixPass` corrente e `findingIds` vuoto, oppure gli `findingIds` indicati dall'azione mirata di `next`:

```json
{
  "type": "run_linked",
  "expectedRev": 6,
  "commandId": "review-link-1",
  "runId": "22222222-2222-4222-8222-222222222222",
  "unitId": "U1",
  "phase": "review",
  "round": 1,
  "fixPass": 0,
  "findingIds": []
}
```

Poi prenota il revisore con `worker_reserved` e `--available=<JSON>`. Delega solo quando la risposta ha `delegate === true`. Il prompt del revisore è in [review-prompts.md](review-prompts.md). Al ritorno registra `worker_finished` con il `workerThread` del revisore e invia un unico report consolidato:

```json
{
  "type": "review_submitted",
  "expectedRev": 8,
  "commandId": "review-submit-1",
  "reviewedVersion": "<VERSION>",
  "reviewRunId": "22222222-2222-4222-8222-222222222222",
  "round": 1,
  "findingIds": ["F1"],
  "coverage": [
    {"cellId": "AC1", "status": "fail", "proofRef": "proof-f1"},
    {"cellId": "AC2", "status": "pass", "proofRef": "proof-ac2"}
  ]
}
```

Ogni cella obbligatoria deve comparire una volta con esito `pass`, `fail`, `blocked` o `not_applicable`. Per `pass` e `fail` serve `proofRef`. Per `blocked` e `not_applicable` serve `reason`, mentre `proofRef` è facoltativo. Non inviare tre report separati per tre difetti: il supervisore consolida un solo lotto. Il rapporto operativo del worker contiene esito, massimo cinque evidenze con riferimenti puntuali, test eseguiti, incertezze e prossimo passo, conservando errori e rischi. Dichiara la stima dei token entro `reportTokenLimit`. Un rapporto oltre il limite registra `report_too_long`, non viene compresso da un altro LLM e non produce risparmio retroattivo. Se manca una sola prova essenziale, usa il prossimo `HELP Hn` mirato. Dopo `review_submitted` chiudi il run del revisore con `run_closed` e `outcome:"verified"`, quindi registra o valuta i difetti.

### 3.5 Difetti e chiusura dei run

Registra un nuovo difetto con `finding_registered`:

```json
{
  "type": "finding_registered",
  "expectedRev": 10,
  "commandId": "finding-F1",
  "reviewedVersion": "<VERSION>",
  "round": 1,
  "findingId": "F1",
  "unitId": "U1",
  "criterionId": "AC1",
  "severity": "P1",
  "classification": "first_seen",
  "proofRef": "proof-f1"
}
```

Le classificazioni e i campi di provenienza devono rispettare lo schema corrente. Per `duplicate` o `reopened` indica `relatedId`. Per `late_missed`, `introduced` e `new_evidence` aggiungi una motivazione e i riferimenti disponibili. Non inventare una classificazione per nascondere un difetto. Un difetto duplicato mantiene alias e contatore dell'ID canonico.

Se esiste un run di sviluppo, chiudilo dopo aver registrato tutti i difetti del report. Se il `unitId` non ha difetti bloccanti iniziali usa `outcome:"verified"`, altrimenti `outcome:"review_rejected"` con l'elenco esatto dei relativi `findingIds`. Per un difetto già corretto in un giro successivo la chiusura tardiva deve comunque usare l'esito corretto per la consegna iniziale. La CLI rifiuta un'attribuzione diversa con `ATTRIBUTION_MISMATCH`.

Invia `triaged` con l'elenco esatto dei difetti bloccanti:

```json
{"type":"triaged","expectedRev":12,"commandId":"triage-1","reviewedVersion":"<VERSION>","findingIds":["F1"]}
```

Se `next` chiede una diagnosi architetturale, fornisci `diagnosisRef` e `approachRef`. Se esiste una lacuna della review, `next` può restituire un `run_linked` mirato in fase `review`: collegalo, prenotalo con `--available`, delega solo con `delegate === true` e passa `recheckRunId` e `recheckProofRef` a `triaged`.

### 3.6 Correzione e nuova verifica

In stato `fixing`, `next` restituisce `run_linked` con `findingIds` e la rotta autorizzata. Collega un run `fix`, poi esegui `fix_assigned` per il ticket prima di prenotare:

```json
{
  "type": "fix_assigned",
  "expectedRev": 14,
  "commandId": "assign-F1-1",
  "findingId": "F1",
  "fixAttemptId": "F1-a1",
  "runId": "33333333-3333-4333-8333-333333333333",
  "fixPass": 1,
  "beforeVersion": "<VERSION>"
}
```

Il link del run `fix` ha `phase:"fix"`, `round` corrente, `fixPass` corrente, `findingIds` dell'azione e `fileIds` assegnati. Poi invia `worker_reserved` con `--available=<JSON>` e delega solo se `delegate === true`. Dopo il ritorno del worker registra `worker_finished`. Se il lotto contiene un difetto `introduced`, la chiusura richiede un test di regressione. Invia:

```json
{
  "type": "fixes_completed",
  "expectedRev": 16,
  "commandId": "fixes-done-1",
  "beforeVersion": "<VERSION>",
  "proofRef": "fix-proof-1",
  "regressionProofRef": "regression-proof-1"
}
```

La CLI verifica e inserisce la nuova versione del manifest. Se il worker non ha prodotto una modifica sostanziale, non dichiarare `fixes_completed`: registra un esito reale o sospendi. Poi esegui `tests_completed` per il nuovo round e una nuova review indipendente con contesto pulito.

Per un intervento precedente, `next` restituisce `finding_evaluated`. Esempio sintetico:

```json
{
  "type": "finding_evaluated",
  "expectedRev": 18,
  "commandId": "eval-F1-1",
  "reviewedVersion": "<VERSION>",
  "round": 2,
  "findingId": "F1",
  "unitId": "U1",
  "criterionId": "AC1",
  "severity": "P1",
  "classification": "verified_fixed",
  "proofRef": "proof-f1-fixed",
  "fixPass": 1,
  "fixAttemptId": "F1-a1",
  "sourceRunId": "33333333-3333-4333-8333-333333333333",
  "reviewRunId": "<REVIEW_RUN_ID>",
  "beforeVersion": "<VERSION>",
  "decision": {"reason": "verified", "fromLevel": 2, "toLevel": 2}
}
```

La policy verifica `fromLevel` e `toLevel`. Per `verified_fixed`, `blocked`, `flaky` o `unknown` usa il livello corrente del finding. Per `unresolved`, usa la rotta autorizzata successiva presente in `snapshot.routes` per quel finding, oppure lo stesso livello quando non esiste una rotta successiva o il profilo è fisso. Non promuovere per il solo numero del round. Dopo l'esito chiudi il run di correzione con `verified` o `review_rejected` e i relativi `findingIds`.

### 3.7 Verifica finale e chiusura

Quando `state` è `final_check`, verifica personalmente la stessa versione e tutte le prove richieste. Se supera la verifica invia `final_checked` con `passed:true` e `proofRef`. Se fallisce invia `passed:false` e non dichiarare accettato. Dopo la verifica riuscita `next` restituisce `run_closed` per gli eventuali run aperti oppure `closed` con esito `accepted`:

```json
{
  "type": "final_checked",
  "expectedRev": 20,
  "commandId": "final-check-1",
  "reviewedVersion": "<VERSION>",
  "passed": true,
  "proofRef": "final-proof-1"
}
```

```json
{
  "type": "closed",
  "expectedRev": 21,
  "commandId": "close-accepted-1",
  "reviewedVersion": "<VERSION>",
  "outcome": "accepted",
  "reason": "verified"
}
```

Un esito `incomplete` o `cancelled` richiede la stessa chiusura dei run aperti prima di `closed`. Non usare `accepted` se `next` non lo restituisce o se lo stato non diventa `accepted`.

### 3.8 Pausa, ripresa e stop

```text
node "<CLI>" review-loop pause <ID> <REV> <COMMAND_ID> user_pause
node "<CLI>" review-loop resume <ID> <REV> <COMMAND_ID> --available=<JSON>
node "<CLI>" review-loop resume <ID> <REV> <COMMAND_ID> --available=<JSON> --authorize-increase=budget.maxTokens
node "<CLI>" review-loop resume <ID> <REV> <COMMAND_ID> --available=<JSON> --authorize-increase=budget.maxMinutes --max-minutes=480
node "<CLI>" review-loop next <ID> --available=<JSON>
node "<CLI>" review-loop stop <ID> <REV> <COMMAND_ID> user_stop
```

`pause` e `stop` accettano un motivo facoltativo. `resume` non accetta un motivo. La ripresa rivaluta configurazione, revoche, sensibilità, lease e disponibilità. Un aumento di budget richiede `--authorize-increase` sulla foglia esplicitamente autorizzata dall'utente; senza il flag il vecchio tetto resta attivo. Per `resume`, `--max-minutes=N` richiede `--authorize-increase=budget.maxMinutes` (oppure un'autorizzazione che includa quella foglia). Accetta solo un intero positivo strettamente maggiore del limite corrente e aumenta il tempo disponibile della sola campagna indicata: non modifica la configurazione del progetto o globale, non amplia gli altri budget o il numero di avvii e conserva il valore originale nella baseline. Senza autorizzazione o con un valore non valido il comando è rifiutato senza modificare la campagna. Se restituisce `delegate:false`, leggi `actions` e usa un nuovo `worker_reserved` solo dopo aver verificato `delegate === true`. Se l'utente chiede lo stop, interrompi i worker attivi, registra `worker_finished` con l'esito reale e chiudi i relativi run con `run_closed` prima di `stop`. Nessuna nuova delega o ripresa dopo lo stop e nessuna riapertura tramite `HELP`.

## 4. Fasi e azioni correnti

| Situazione | `next` o comando | Responsabilità del supervisore |
| --- | --- | --- |
| `working` con lavoro da fare | `run_linked` `development` seguito da `worker_reserved` | Assegna file, prenota con `--available`, delega solo con `delegate === true` |
| `working` o `fixing` con scritture concluse | `snapshot_sealed` | Congela il manifest e passa a `testing` |
| `testing` con versione e test mancanti | `tests_completed` | Registra versione, round e prova relativa |
| `reviewing` senza revisore | `run_linked` fase `review` | Usa contesto pulito, sola lettura e nessuna delega ricorsiva |
| Dopo `run_linked` | `worker_reserved` | Passa `--available`, delega solo con `delegate === true`, poi `worker_finished` |
| `reviewing` con report | `review_submitted` | Consolida copertura e difetti in un solo lotto, poi chiude il run revisore |
| `triage` | `finding_registered`, `finding_evaluated`, `run_closed` | Registra ogni ID una volta e attribuisce la chiusura corretta |
| `triage` con bloccanti | `triaged` | Passa esattamente i bloccanti, oppure diagnosi o recheck se richiesti |
| `fixing` | `run_linked` `fix`, `fix_assigned`, `worker_reserved` | Un solo writer per file, test di regressione se richiesto |
| Dopo la correzione | `fixes_completed`, `tests_completed`, nuova review | Verifica la nuova versione con un revisore nuovo |
| `final_check` | `final_checked`, poi `run_closed` o `closed` | Verifica indipendente del supervisore sulla stessa versione |

## 5. Sequenza di smoke con host finto

Una simulazione completa e ripetibile, senza rete e con `CODEX_HOME` temporaneo, esegue nell'ordine:

1. `plan` in sola lettura, senza creare file o avviare worker.
2. `start`, poi `run_linked` e `worker_reserved` per lo sviluppo.
3. Primo `worker_reserved` con `delegate === true`: un solo spawn. Lo stesso comando ripetuto restituisce `delegate:false` e nessuno spawn.
4. `worker_finished`, `snapshot_sealed`, `tests_completed`, `run_linked` revisore, `worker_reserved` revisore, `worker_finished`.
5. `review_submitted`, `run_closed` revisore, `finding_registered`, `run_closed` sviluppo, `triaged`.
6. `run_linked` correzione, `fix_assigned`, `worker_reserved` con `--available`, `worker_finished`, `fixes_completed`, `tests_completed`, nuova review indipendente.
7. `finding_evaluated`, `run_closed` correzione, `triaged`, `final_checked`, `closed` con `accepted`.

Lo smoke controlla che il numero di spawn del host sia uguale al numero di risposte fresche con `delegate === true`, che i replay non producano spawn, che ogni revisore abbia un contesto nuovo e che la CLI non chieda messaggi intermedi dell'utente per i passaggi ordinari.

## 6. Limiti e sicurezza

- Se manca un modello, un permesso o una prova obbligatoria non inventare un risultato. Registra `unavailable` o `blocked`, oppure lascia che la CLI sospenda la campagna.
- Non usare il ciclo per aggirare `loop.maxCorrections`, i limiti di round o un run terminale. Il ciclo esterno governa l'accettazione e resta distinto dal ciclo interno H1/H2.
- Con Flash First attivo (`flashWorkersOnly` e `flashReviewLimit`), i ruoli worker usano solo DeepSeek Flash API diretta e la campagna è limitata a due review. `plan` o `start` riducono `maxRounds` a 2, `maxFixPasses` a 1, `maxFixAttemptsPerFinding` a 1 e `maxReviewRetries` a 0. Un `--override` non amplia questi limiti.
- Con `analytics` disabilitata restano attivi i limiti locali di round, tempo e avvii. Non attivare la raccolta analytics per eseguire il ciclo.
- Il flag `-s` protegge l'intera richiesta e viene conservato nello snapshot. Una revoca o una restrizione sopravvenuta blocca la ripresa. Non ampliare la fiducia né cambiare la modalità dei provider per far passare un comando.
- Con `HELP H1` o `HELP Hn` un worker chiede aiuto al supervisore. Il supervisore controlla lo stato effettivo, prepara una sola risposta con azione diversa e verifica, e la consegna una volta con `REPLY Hn`. Un identificativo pendente accetta solo la propria risposta e una risposta duplicata non modifica lo stato. Nessun polling, reinvio, riapertura di run terminali o modifica dello stato della campagna da parte del worker. Una nuova osservazione del revisore non penalizza da sola l'esecutore.
- Il report finale riporta stato CLI reale, round, passaggi, difetti residui, prove, modelli ed effort effettivamente usati, costo misurato o `N/D`, verifica ridotta se presente e limiti dell'host. Un host finto non certifica una sessione reale.
