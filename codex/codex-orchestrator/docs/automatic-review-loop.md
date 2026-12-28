# Automatic Review Loop

**La review automatica porta un lavoro fino alla convergenza verificata.** La chat principale coordina sviluppatore, tester e revisore indipendente. Il supervisore conserva lo stato, assegna le correzioni e accetta il risultato soltanto dopo una verifica sulla stessa versione.

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

Per una prima prova in chat leggi [Quick start](../QUICKSTART.md#review-automatica-la-richiesta-iniziale). Per copiare configurazioni e prompt usa [gli esempi review-loop](../examples/review-loop/README.md).

## A cosa serve

La normale supervisione H1/H2 aiuta un worker durante una singola assegnazione. Automatic Review Loop governa invece l’accettazione dell’artefatto attraverso più versioni, con un ciclo esterno distinto e collegato ai run nativi.

```text
brief e criteri
  -> sviluppo
  -> versione congelata
  -> test
  -> review indipendente completa
  -> triage e correzioni per ID
  -> nuova versione e nuova verifica
  -> accettazione oppure limite esplicito
```

Il ciclo parte dalla richiesta esplicita dell’utente. Nei valori di fabbrica `reviewLoop.enabled` è `false`. Una review singola in sola lettura usa Smart senza aprire una campagna. Per un audit strutturato richiedi esplicitamente il Review Loop con `--audit`. La frase target attiva la review automatica soltanto per la campagna corrente, senza cambiare la configurazione persistente.

### Vantaggi

- Un unico report consolidato per round, con matrice di copertura completa e un solo lotto di correzioni.
- Revisore indipendente con contesto pulito quando l’host lo consente.
- Escalation di effort legata al singolo difetto che fallisce una controprova. Un difetto nuovo non eredita la penalità di un altro.
- Round, passaggi, tentativi, avvii e budget espliciti. Ogni riduzione dei limiti viene mostrata.
- Stato durevole fuori dal repository, ripresa dopo interruzione, idempotenza dei comandi e controllo della versione effettiva dei file.
- Dashboard, CLI e API usano la stessa proiezione per campagne, difetti, copertura e costi.

### Limiti e confini

- Non esiste un servizio in background. Nessun lavoro prosegue dopo la chiusura della chat senza una nuova richiesta esplicita.
- La CLI non avvia agenti. Il supervisore delega soltanto dopo una prenotazione che restituisce `delegate: true`.
- I limiti di round, tempo e token sono controlli tra operazioni. Non sono un tetto rigido del provider durante una chiamata già partita.
- Il ciclo esterno non modifica `loop.maxCorrections`, non riapre run terminali e non aggira un blocco H1/H2.
- I costi sconosciuti restano `N/D` e non vengono mai trattati come zero. Valute diverse non si sommano.
- La raccolta analytics resta soggetta a consenso, esclusioni, retention e cancellazione. Il report operativo della CLI funziona anche senza analytics.
- Non sono inclusi commit, push, pubblicazioni, installazioni globali o attivazione implicita di provider. Servono richieste separate.

## Primo ciclo e risposta attesa

In una chat Codex, con il progetto aperto, seleziona la skill o incolla il prompt target. Il ciclo parte dal brief o dal riferimento al piano. Non occorre indicare ID, livelli o comandi CLI.

### Risposta iniziale attesa

```text
Obiettivo interpretato: ...
Criteri osservabili: AC-01, AC-02, ...
Profilo: Adaptive oppure il profilo attivo del progetto
Limiti effettivi: 5 round, 4 passaggi di correzione, 4 interventi per difetto,
2 round senza progresso, 1 retry della review, 40 avvii, budget configurato.
Con Flash First attivo: 2 round, 1 passaggio, 1 intervento per difetto, 0 retry.
Ruoli: supervisore unico writer, sviluppatore, tester e revisore indipendente
con contesto pulito quando l'host lo consente.
Fuori perimetro: commit, push, pubblicazione, nuovi provider, dati riservati
senza verifica esplicita.
```

La risposta deve distinguere ciò che l’host può realmente fare. Se manca la capacità di avviare un revisore con contesto pulito, deve dichiararlo o chiedere un’autorizzazione esplicita per una verifica ridotta. Non deve dare per implicito il consenso a cambiare configurazione, inviare materiale riservato o usare servizi non autorizzati.

### Che cosa accade nel primo ciclo

1. **Preflight.** Il supervisore ricava i criteri dal brief, congela perimetro e criteri di accettazione e verifica disponibilità, profilo e limiti. Il preflight non consuma un round di review.
2. **Sviluppo iniziale.** I worker realizzano il lavoro in Task Unit indipendenti. Il supervisore conserva un solo writer per insieme di file.
3. **Prima versione.** Quando le scritture sono concluse, il supervisore congela il manifest dell’artefatto con `snapshot_sealed`. Sono inclusi i file modificati non committati, i nuovi file e le cancellazioni pertinenti.
4. **Test e prima review.** Il supervisore registra le prove, avvia un revisore indipendente in sola lettura e attende un unico report consolidato con matrice completa.
5. **Triage.** I difetti bloccanti ricevono ID stabili e vengono assegnati a un passaggio di correzione. Una segnalazione mancante, senza prova o con versione errata richiede un’integrazione sulla stessa versione e non avvia sviluppatori.
6. **Correzione e nuova verifica.** Lo sviluppatore interviene sui file assegnati. Il supervisore congela la nuova versione e avvia una nuova review indipendente. I test di regressione sono richiesti quando previsti.
7. **Verifica finale.** Quando non restano blocchi, il supervisore controlla personalmente versione e prove con `final_checked`. Solo allora può chiudere con `accepted`.
8. **Limite.** Se un budget, un round o un permesso si esauriscono, il ciclo si ferma con stato `paused` o `incomplete` e riporta i difetti residui.

Il report finale atteso dichiara stato, round consumati, passaggi di correzione, difetti chiusi e residui, prove, modelli ed effort effettivamente usati, verifica ridotta se presente, costo misurato oppure `N/D` e limiti dell’host. Gli esempi sono in [report-finale.md](../examples/review-loop/report-finale.md).

## Prompt pronti

### Prompt target breve

```text
@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.
```

### Prompt completo equivalente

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

### Prova estesa con più di due correzioni

```text
@Codex Orchestrator realizza il piano allegato. Attiva la review automatica
solo per questo lavoro. Consenti fino a 8 round, 7 passaggi di correzione
e 5 interventi sullo stesso difetto. Fermati dopo due round senza progresso
per una diagnosi architetturale. Riserva capacità per la verifica finale.
Aumenta l’effort soltanto sul ticket per cui la controprova fallisce ancora.
Consegna ogni round in un unico lotto. Riporta anche le omissioni del revisore.
```

### Esempio concreto per la dashboard

```text
@Codex Orchestrator implementa il filtro per categoria nelle esportazioni
della dashboard. Usa la review automatica. Prima di scrivere codice concorda
con il revisore gli invarianti di costi, token, valute e filtri.
Verifica CLI, HTTP, CSV, JSON e pagina web con la stessa fixture sintetica.
Controlla anche strategie miste, modelli indisponibili e telemetria assente.
Se il criterio fallisce, correggi e riprova entro i limiti. Non usare dati reali.
```

### Varianti brevi obbligatorie

- **Review singola** — «@Codex Orchestrator fai una review completa del diff. Un solo report consolidato, senza modificare i file.»
- **Campagna di audit** — «Avvia un Review Loop in modalità audit, con criteri di accettazione e test, senza correzioni.»
- **Solo OpenAI** — «@Codex Orchestrator implementa il ticket con review automatica usando esclusivamente modelli OpenAI per tutti i ruoli e i recuperi.»
- **Hybrid facoltativo** — «@Codex Orchestrator usa il setup Hybrid già autorizzato. Delega a DeepSeek i ticket pubblici compatibili, mantieni il supervisore e il reviewer configurati e verifica la disponibilità prima di inviare il contesto.»
- **External Only** — «@Codex Orchestrator applica la configurazione External Only già autorizzata, inclusi supervisore e revisore. Se non esiste una rotta ammessa, sospendi il lavoro.»
- **Sensibile** — «@Codex Orchestrator considera sensibile tutto il progetto. Verifica la fiducia dei provider e la chat prima di leggere i dati. Esegui il ciclo solo dove consentito.»
- **Ripresa** — «@Codex Orchestrator riprendi la campagna [ID] in questa cartella. Verifica stato, modifiche esterne e budget residuo. Non ripetere interventi già confermati.»
- **Stop** — «@Codex Orchestrator sospendi la campagna [ID] e riporta stato dei ticket, prove mancanti e prossima azione sicura.»

Per il caso sensibile verifica il provider effettivo della chat e la lista dei provider attendibili prima di incollare materiale riservato. Il flag protegge l’intero lavoro, compresi test, review, correzioni e sostituti.

### Prompt operativi per i ruoli

**Revisore indipendente**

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

**Sviluppatore incaricato delle correzioni**

```text
Intervieni solo sul lotto [ID] nella versione [VERSIONE] e sui file assegnati.
Riproduci ogni problema. Se possibile prepara prima una prova che fallisce.
Correggi la causa comune, verifica le occorrenze analoghe e riesegui i test.
Distingui problemi risolti, non riprodotti e bloccati. Segnala separatamente
nuovi difetti senza espandere il mandato. Se serve aiuto usa HELP Hn una volta.
Consegna un riepilogo per ID, file modificati e risultati verificabili.
Non dichiarare accettato il progetto. Non delegare, non fare commit o push.
```

**Tester e supervisore**

```text
Tester: usa un ambiente isolato. Esegui la controprova sullo stato iniziale
e su quello corretto. Per ogni ID indica versione, comando, codice di uscita,
esito e limiti. Se la prova è instabile segnalalo senza attribuire colpe.

Supervisore: valida le prove, deduplica il lotto e assegna una causa per ID.
Non promuovere l’intero gruppo a causa di un solo ticket. Verifica il budget
prima di ogni delega. Ferma il ciclo se manca un permesso o una verifica
obbligatoria. Comunica all’utente soltanto le decisioni necessarie e il report.
```

## Contratto operativo

### Due cicli distinti

| Ciclo | Oggetto | Limiti | Quando interviene |
| --- | --- | --- | --- |
| H1/H2 (`loop`) | Una singola assegnazione nativa | `maxCorrections`, `maxAttempts`, `maxEvents` invariati | Il worker chiede aiuto o fallisce durante il proprio incarico |
| Review Loop (`reviewLoop`) | Accettazione dell’artefatto fra versioni | `maxRounds`, `maxFixPasses`, `maxFixAttemptsPerFinding`, `maxWorkerStarts`, budget | Dopo una consegna, una review o una correzione post-review |

Una correzione post-review è una nuova assegnazione collegata alla campagna, alla segnalazione e alla versione di partenza. Non è un nuovo tentativo occulto dentro lo stesso run. `loop.enabled=false` disabilita l’assistenza automatica H1/H2. Non si crea un nuovo run per aggirare quel blocco e non si riapre un run terminale. Il solo review-loop non modifica mai `loop.maxCorrections`.

Per i run collegati alla campagna, `event RUN REV help H1` e `event RUN REV reply H1` servono soltanto allo scambio di aiuto. Non cambiano `campaignRev`. Se la campagna è in pausa o l’utente ha chiesto lo stop, un messaggio di aiuto non autorizza la ripresa. `REPLY H1` viene consegnato una sola volta e verificato.

### Entità e stati

`campaignId` identifica un obiettivo. `unitId` identifica una Task Unit. `runId` identifica un’assegnazione nativa. `round` identifica una review su una versione congelata. `fixPass` identifica un passaggio di correzioni. `findingId` identifica un difetto persistente. `campaignRev`, la revisione del run e la versione dell’artefatto sono riferimenti indipendenti.

| Stato | Significato |
| --- | --- |
| `draft` | La campagna non è ancora iniziata |
| `working` | Sviluppo o preparazione del lavoro |
| `testing` | Versione congelata, test e preparazione della review |
| `reviewing` | Review indipendente in corso o report in attesa |
| `triage` | Classificazione del report e decisione sui blocchi |
| `fixing` | Interventi collegati a ID precisi |
| `final_check` | Verifica indipendente del supervisore sulla stessa versione |
| `paused` | Impedimento recuperabile, per esempio budget, audit con difetti o disponibilità |
| `accepted` | Terminale, criteri soddisfatti sulla versione finale |
| `cancelled` | Terminale, annullamento dell’utente |
| `incomplete` | Terminale, limite raggiunto senza accettazione |

`accepted`, `cancelled` e `incomplete` non si riaprono. Una nuova campagna derivata richiede una nuova richiesta e conserva il riferimento alla precedente. Ogni difetto irrisolto rimane visibile.

### Revisione, prove e persistenza

Il registro operativo è in `$CODEX_HOME/orchestrator/review-loops/<projectKey>/<campaignId>/`, fuori dal repository. Contiene eventi durevoli, snapshot e lock. La stessa chiave idempotente con lo stesso payload restituisce la stessa risposta. Un payload diverso produce conflitto. Un lock di un proprietario vivo non viene rimosso.

La versione dell’artefatto deriva da un manifest ordinato dei file pertinenti, incluse modifiche non committate, file nuovi e cancellazioni. Non usa soltanto `HEAD`. Dati runtime, segreti e output di test vengono esclusi. Su più radici si registra una versione per radice. Se cambia il contenuto durante la review, il report viene respinto come obsoleto e il costo già sostenuto resta registrato.

Il contratto ammette soltanto riferimenti opachi e campi tipizzati. Prompt, patch, output integrali, comandi arbitrari e percorsi personali non diventano comandi o transizioni. Le celle di copertura valide sono `pass`, `fail`, `blocked` e `not_applicable`. `pass` e `fail` richiedono `proofRef`. `blocked` e `not_applicable` richiedono `reason`. Una cella obbligatoria mancante, un duplicato o una prova assente richiede un’integrazione sulla stessa versione e non avvia uno sviluppatore.

### Budget

Prima di ogni delega si prenota capacità per il worker, il test e la verifica finale. Le riserve inutilizzate vengono rilasciate. Il consumo effettivo viene riconciliato dopo il ritorno. Si distinguono consumo misurato, stimato e sconosciuto. Con `analytics` disabilitata restano attivi i limiti di round, tempo e avvii, mentre i dati aggregati possono mancare.

`budget.maxTokens` e `budget.maxMinutes` sono interi positivi oppure `null`. `budget.maxCost` richiede un valore finito positivo e `budget.currency` in formato ISO a tre lettere. Con un limite monetario esplicito, `onUnknown: "warn"` viene forzato a `pause` se mancano dati comparabili. Un costo ignoto non diventa zero e due valute diverse non vengono sommate.

## Configurazione e precedenza

I valori predefiniti sono in [defaults.json](../plugins/codex-orchestrator/defaults.json). I profili dei modelli restano nella sezione `profiles`. Il blocco `reviewLoop` governa soltanto il ciclo di review.

| Campo | Predefinito | Regola |
| --- | --- | --- |
| `enabled` | `false` | Deve essere vero nella campagna avviata. L’intento esplicito lo attiva per quella campagna |
| `mode` | `adaptive` | `adaptive` segue il profilo e l’escalation. `fixed` mantiene ruoli ed effort e segnala gli stalli |
| `maxRounds` | 5 | Intero 1–30, prima review inclusa. L’ultimo round serve a verificare |
| `maxFixPasses` | 4 | Intero 0–29, effettivo al massimo `maxRounds - 1` |
| `maxFixAttemptsPerFinding` | 4 | Intero 1–20, subordinato ai passaggi e ai round |
| `maxStalledRounds` | 2 | Intero 1–10. A soglia scatta una diagnosi architetturale |
| `maxReviewRetries` | 1 | Intero 0–3. Un report non valido consuma un retry sulla stessa versione |
| `maxWorkerStarts` | 40 | Intero 1–200. Conta ogni avvio delegato, anche se indisponibile |
| `independentReviewer` | `true` | Richiede un revisore distinto dai writer |
| `freshReviewerContext` | `true` | Richiede un contesto pulito per il revisore |
| `requireRegressionTests` | `true` | Richiede la prova di regressione quando prevista |
| `requireFinalVerification` | `true` | Richiede `final_checked` sulla stessa versione |
| `autoFix` | `true` | Con `false` il ciclo osserva e non assegna correzioni |
| `blockingSeverities` | `["P0","P1","P2"]` | Lista senza duplicati, sempre con `P0` |
| `budget.maxTokens` | 300000 | Intero positivo oppure `null` |
| `budget.maxCost` | `null` | Costo finito positivo con valuta, oppure `null` |
| `budget.currency` | `null` | Codice ISO a tre lettere se `maxCost` è impostato |
| `budget.maxMinutes` | 120 | Intero positivo oppure `null` |
| `budget.onUnknown` | `warn` | `warn` oppure `pause`. Con limite monetario effettivo diventa `pause` |

La precedenza è per foglia: valori predefiniti, `$CODEX_HOME/orchestrator/config.json`, `.orchestrator/config.json` del progetto e infine l’override della singola campagna. Le liste vengono sostituite. `false`, `0` e `null` sono valori validi. `unset` ripristina l’eredità.

Un file di progetto non amplia consensi, fiducia dei provider o protezioni `-s`. Le impostazioni effettive e la provenienza vengono congelate all’avvio. Alla ripresa vengono rivalutate revoche, sensibilità, disponibilità e budget. Le restrizioni sopravvenute si applicano subito. Gli aumenti di budget richiedono un’autorizzazione esplicita e non azzerano i contatori.

Per modificare una chiave di review persistente con anteprima e ripristino puoi usare il servizio di setup: `cxo setup prepare --scope global|project --patch '{"reviewLoop":{"maxRounds":8}}'`, poi `cxo setup apply --scope ... --fingerprint HASH --confirm`. Il diff mostra anche le voci inefficaci, per esempio una riduzione imposta dal limite Flash. Il servizio non modifica fiducia, revoche o consenso al supervisore.

I frammenti [global.json](../examples/review-loop/global.json), [project-extended.json](../examples/review-loop/project-extended.json) e [audit.json](../examples/review-loop/audit.json) sono override parziali. Non vanno copiati sopra un file esistente. Per non perdere altre chiavi usa `cxo set` per singola foglia, come mostrato più avanti.

## Flash First, Daily e limiti effettivi

Il setup Flash First attiva due proprietà del profilo Adaptive. Daily imposta `flashReviewLimit: 2` senza `flashWorkersOnly` e usa Flash soltanto per L0–L4, riservando L5–L7 ad Astra. Queste proprietà non vanno confuse con `reviewLoop`.

| Proprietà | Effetto |
| --- | --- |
| `profiles.Adaptive.flashWorkersOnly` | Nel setup Flash First i ruoli worker da L0 a L7 usano soltanto DeepSeek Flash via API diretta. Il supervisore `follow-chat` (il modello della chat) coordina e non subentra come worker. Con Daily restano attivi Astra L5–L7 e la review Flash; L0–L4 non ripiegano su Astra se Flash manca |
| `profiles.Adaptive.flashReviewLimit` | Limita a due le review per chat e progetto e riduce la configurazione del ciclo a due round. Il primo round è la review completa, il secondo può verificare una sola correzione. Raggiunto il limite non si avvia un sostituto Astra |

Con un limite positivo la CLI applica alla risoluzione di `reviewLoop` le seguenti riduzioni prima di avviare la campagna.

| Campo richiesto | Effettivo con limite 2 | Motivo esposto |
| --- | ---: | --- |
| `maxRounds` | 2 | `flash_review_limit` |
| `maxReviewRetries` | 0 | `flash_review_limit` |
| `maxFixPasses` | 1 | `max_rounds_minus_one` |
| `maxFixAttemptsPerFinding` | 1 | `limited_by_fix_passes` |

Un `--override` con otto round non amplia questi limiti. `review-loop plan` mostra `settings`, `roles`, `reductions` e `loop`. Con Flash First attivo la review usa DeepSeek Flash max a L4. Un rischio che esclude DeepSeek sospende la review senza passare ad Astra.

Con Daily la campagna segue la stessa riduzione a due round, un passaggio di correzione, un tentativo per difetto e zero retry automatici. Il revisore resta indipendente, ha contesto pulito e usa Flash max a L4; non entra nel budget `maxWorkersPerRequest` dei worker Smart. Una richiesta di implementazione con review automatica consente le correzioni entro questi limiti. Una richiesta di sola review o audit resta in sola lettura. Daily non abilita il ciclo di per sé e un override non amplia i limiti. Se Flash non è ammesso per il rischio, la review si sospende senza subentro di Astra. Se esiste anche una campagna `review-loop`, ogni avvio Smart richiede una prenotazione Smart e la normale prenotazione della campagna: se una manca o non è verificabile, il worker non parte.

Per una prova con il setup API diretta, dopo aver applicato `flash-first` in un progetto sintetico, il piano mostra una riduzione come `{"field":"maxRounds","requested":8,"effective":2,"reason":"flash_review_limit"}`. Il setup OpenRouter conserva la strategia OpenRouter e non va sostituito con l’API diretta.

## Priorità, classificazione ed effort

### Severità e criteri

| Severità | Significato | Trattamento predefinito |
| --- | --- | --- |
| P0 | Danno grave imminente o perdita di dati | Bloccante, sempre presente in `blockingSeverities` |
| P1 | Errore funzionale centrale | Bloccante di default |
| P2 | Difetto riproducibile circoscritto | Bloccante di default |
| P3 | Rifinitura o proposta di miglioramento | Resta nel report, non blocca salvo eccezione motivata |

Ogni criterio di accettazione deve avere scenario minimo, comportamento atteso, superfici da confrontare e prova. Per lavori creativi le prove diventano rubriche verificabili su fonti, vincoli del brief, leggibilità, coerenza e resa finale. Le preferenze soggettive restano separate dai difetti.

### Classificazione dei rilievi

| Classificazione | Segnale e trattamento |
| --- | --- |
| `first_seen` | Nuovo ID confermato nel primo report. Parte dalla rotta di base |
| `unresolved` | Stessa prova fallisce dopo un intervento attribuibile su quel preciso ID. Consente l’escalation del solo ticket |
| `reopened` | Stesso criterio e causa già chiusi, ora riprodotti di nuovo. Conservare la storia |
| `late_missed` | Difetto distinto già rilevabile in una copertura dichiarata sana. Annotare la lacuna della review |
| `new_evidence` | Prima non osservabile con le prove disponibili. Nessuna penalità retroattiva |
| `introduced` | Una prova passava prima e fallisce dopo per una causa distinta. Ticket collegato al cambiamento e regressione |
| `duplicate` | Seconda formulazione dello stesso difetto. Un ID canonico, alias conservati, un solo intervento |
| `invalid` | Segnalazione respinta con controprova |
| `out_of_scope` | Requisito nuovo o comportamento fuori dal perimetro. Separare dal lotto |
| `blocked`, `flaky`, `unknown` | Prova assente, instabile o insufficiente. Diagnosi prudente, nessuna escalation automatica |
| `verified_fixed` | La stessa prova e i test correlati ora passano. Chiudere il ticket e fermare la sua escalation |

Su versioni obsolete un esito viene rifiutato. Un ID nuovo non aumenta i fallimenti di un ID esistente. Una scoperta tardiva valida viene accettata e misurata come omissione solo quando esiste la controprova che era rilevabile prima.

### Regole di effort

Per ogni difetto confermato e ancora aperto:

1. Se manca una prova o una dipendenza, si assegna una diagnosi e non si promuove il livello.
2. Se il difetto non è mai stato corretto, si usa la base dell’unità compatibile con il ruolo.
3. Se la stessa correzione è già stata valutata, si riusa la decisione registrata.
4. Se l’esito è `unresolved` o `reopened` attribuibile, si registra una volta `(findingId, fixAttemptId, versione)` e si sceglie la rotta ammessa successiva per quel ticket.
5. Se cambiano categoria o rischio, si ricalcolano i vincoli e si registra il motivo.
6. Si applicano disponibilità, budget e numero massimo di interventi. Si raggruppano soltanto ticket compatibili per livello e proprietario dei file.

In Adaptive si preferisce l’effort successivo dello stesso modello quando esiste nella scala autorizzata. Altrimenti si usa la rotta di recupero configurata. Non si inventano fallback. L0–L1 restano basilari. Il primo avvio automatico non supera L5. L6 e L7 richiedono difficoltà dimostrata sul ticket interessato o richiesta esplicita con motivazione. Se tutte le alternative sono esaurite, si apre una diagnosi del supervisore o si mette in pausa.

Un round è in stallo se, sui difetti già affrontati, nessun blocco si chiude e nessuna prova utile cambia. Nuovi difetti da soli non sono stallo del developer. Alla soglia `maxStalledRounds` scatta una diagnosi architetturale. Se resta capacità si concede al massimo un tentativo con approccio diverso. Alla successiva assenza di progresso si ferma il ciclo.

Se `advance()` ha già promosso per lo stesso incidente H1/H2, il supervisore registra il collegamento e non promuove una seconda volta. Un `takeover` non autorizza il riavvio nascosto dello stesso lavoro. Nei profili fissi si rispettano ruolo ed effort configurati e non si cambia il profilo globale.

Lo [scenario sintetico di sei round](../examples/review-loop/scenario-sei-round.md) mostra A e C come soli ticket promossi, con D ed E alla rotta di base.

## Revisore indipendente, copertura e qualità

Il revisore lavora in sola lettura, con contesto pulito e distinto da ogni writer. Per ogni cella obbligatoria pubblica uno stato e un riferimento. Non modifica file e non delega. Un report completo arriva in un solo lotto, ordinato per gravità. I giudizi intermedi sono ammessi soltanto per un pericolo urgente.

Un report valido che trova difetti è comunque una review tecnicamente riuscita. Non va confuso con una consegna negativa del worker o con un feedback dell’utente. Un secondo report sulla stessa versione non crea un round pulito. Se cambia il codice, la review precedente viene invalidata e il costo già sostenuto resta nei contatori.

La matrice di copertura viene validata dal motore. Per le celle `pass` e `fail` serve `proofRef`. Per `blocked` e `not_applicable` serve `reason`, con `proofRef` facoltativo. Celle mancanti, duplicati o prove incoerenti producono `review_rejected` con motivo strutturale e consumano un retry. Superato `maxReviewRetries` la campagna va in pausa per `review_incomplete`. Una cella obbligatoria `blocked` impedisce l’accettazione anche se il report è strutturalmente valido.

Un P0 o P1 dimostrabile in una cella dichiarata sana, oppure almeno due omissioni confermate in due round consecutivi, richiedono un riesame mirato del revisore con contesto diverso o più capace prima del lotto successivo, quando la capacità lo consente. I limiti e i costi del riesame vengono registrati. Se manca capacità, la lacuna resta dichiarata. L’effort dello sviluppatore non viene alzato per compensare una review incompleta.

Per un rilievo tardivo valido il registro deve permettere di ricostruire prima versione che lo riproduce, prima versione in cui era rilevabile, cella coperta in precedenza, causa della scoperta tardiva e prova. Se il dato non è dimostrabile, si usa `unknown`. Non si premiano il numero di difetti trovati né il silenzio. Le metriche del revisore restano inizialmente informative e non modificano routing, fiducia o provider.

## Comandi CLI verificati

Tutti i comandi `review-loop` restituiscono JSON. Gli errori vanno su `stderr` e il codice di uscita è `1`, salvo risposte valide che riportano `delegate: false` o riduzioni dei limiti. La CLI non lancia agenti.

### Risolvere la CLI

Se la shell espone `cxo` o `codex-orchestrator`, usa quel comando dalla radice del progetto. Senza comando di shell, apri una volta la cartella che contiene `resolve-cli.mjs` e salva il percorso.

**PowerShell su Windows, macOS o Linux**

```powershell
$pkg = (Get-Location).Path
$cli = node (Join-Path $pkg 'resolve-cli.mjs') --source
if ($LASTEXITCODE -ne 0) { throw 'CLI non disponibile' }
node "$cli" status
```

**Bash o zsh su macOS e Linux**

```sh
pkg="$PWD"
cli="$(node "$pkg/resolve-cli.mjs" --source)" && node "$cli" status
```

Con il plugin installato puoi usare lo stesso script senza `--source`, come descritto in [Percorsi portabili](../STRATEGIA.md#risolvere-la-cli-senza-un-percorso-personale). Con `--source` i test usano i sorgenti del pacchetto. Tutti gli esempi seguenti presuppongono `cxo` disponibile oppure sostituiscono `cxo` con `node "$cli"`.

### Disponibilità e radici multiple

La disponibilità del host è una mappa JSON modello → elenchi di effort. Non usare il catalogo globale come prova che un modello sia disponibile nella sessione. Passa la mappa effettiva con `--available` a `plan`, `start`, `next`, `submit` con prenotazione e `resume`. La CLI accetta anche la variabile `CODEX_ORCHESTRATOR_AVAILABLE`, ma il flag esplicito evita valori vecchi.

Esempio sintetico per il profilo OpenAI predefinito:

```powershell
$available = '{"gpt-6-luna":["low","medium"],"gpt-6.2-sol":["medium","high","xhigh"],"gpt-6.3-astra":["medium","high","xhigh"]}'
```

```sh
available='{"gpt-6-luna":["low","medium"],"gpt-6.2-sol":["medium","high","xhigh"],"gpt-6.3-astra":["medium","high","xhigh"]}'
```

Per il setup Flash First API diretta:

```powershell
$available = '{"deepseek/deepseek-v4.1-flash":["low","high","max"]}'
```

La mappa deve corrispondere ai modelli del host. Se la prima rotta manca, la risposta è `MODEL_UNAVAILABLE_<ruolo>` oppure `MODEL_UNAVAILABLE`. Se una prenotazione o una ripresa non ricevono disponibilità, la risposta è `HOST_AVAILABILITY_REQUIRED`.

Per congelare più radici nella stessa cartella di lavoro usa `--roots` con identificativi univoci e percorsi relativi alla cartella del progetto. I percorsi devono restare sullo stesso volume quando il filesystem non permette collegamenti fra volumi.

```powershell
$roots = '[{"id":"app","path":"."},{"id":"lib","path":"../B"}]'
cxo review-loop plan C17 --criteria=AC-01,AC-02 --roots=$roots --available=$available
cxo review-loop start C17 --criteria=AC-01,AC-02 --roots=$roots --available=$available
```

```sh
roots='[{"id":"app","path":"."},{"id":"lib","path":"../B"}]'
cxo review-loop plan C17 --criteria=AC-01,AC-02 --roots="$roots" --available="$available"
```

La CLI normalizza i percorsi come relativi alla radice del progetto, per esempio `.` e `../B`. Le radici vengono congelate nello snapshot. Se una chiamata successiva passa un elenco diverso, la risposta è `ROOT_CONFIGURATION_MISMATCH`. Il manifest rileva modifiche anche fuori dalla radice principale. Senza `--roots` viene usata soltanto la cartella corrente.

### Pianificare, avviare e leggere lo stato

`plan` non scrive registri e non avvia worker. La sintassi reale richiede un ID campagna e `--criteria`.

```text
cxo review-loop plan C17 --criteria=AC-01,AC-02 --available=$available
cxo review-loop plan C17 --criteria=AC-01,AC-02 --audit --available=$available
cxo review-loop start C17 --criteria=AC-01,AC-02 --available=$available
cxo review-loop start AUD-01 --criteria=AC-01,AC-02 --audit --available=$available
cxo review-loop list
cxo review-loop status C17
cxo review-loop next C17 --available=$available
cxo review-loop report C17
```

Per limiti diversi solo sulla campagna aggiungi `--override` con il blocco interno di `reviewLoop`.

```powershell
$override = '{"maxRounds":8,"maxFixPasses":7,"maxFixAttemptsPerFinding":5,"maxStalledRounds":2,"maxWorkerStarts":60}'
cxo review-loop plan C17 --criteria=AC-01,AC-02 "--override=$override" --available=$available
cxo review-loop start C17 --criteria=AC-01,AC-02 "--override=$override" --available=$available
```

`plan` restituisce la proposta `campaign_started`, i ruoli calcolati, i limiti effettivi, le origini e le riduzioni. `start` crea la campagna e restituisce `snapshot`, `actions`, `budgetReductions` e `delegate`. `list` restituisce gli ID della cartella corrente. `status` e `report` sono in sola lettura. `next` calcola la prossima azione consentita senza prenotare lavoro.

Per un audit, `start --audit` imposta `autoFix:false` e non collega run di sviluppo o correzione. Se la review trova difetti bloccanti, `next` restituisce `paused` con motivo `audit_read_only` e non autorizza scritture. Un audit senza difetti arriva a `final_check` e ad `accepted`.

### Inviare un comando e leggere `delegate`

Il supervisore invia un comando con `review-loop submit`. Inserisce `expectedRev` uguale a `campaignRev`, un `commandId` stabile e il tipo di comando. La CLI aggiunge `schemaVersion` e `campaignId`. Un replay con lo stesso payload e la stessa chiave restituisce `replayed: true` e `delegate: false`. Un payload diverso con la stessa chiave produce conflitto.

**PowerShell**

```powershell
Get-Content -Raw -Encoding UTF8 command.json | cxo review-loop submit C17 --available=$available
```

**Bash o zsh**

```sh
cxo review-loop submit C17 --available="$available" < command.json
```

Esempio sintetico di `run_linked`. La revisione indicata è solo un esempio. Sostituiscila con il `campaignRev` restituito dalla CLI.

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
  "findingIds": ["AC-01"]
}
```

Dopo `run_linked`, `next` restituisce `worker_reserved`. Si prenota con un JSON come il seguente e si delega soltanto se la risposta contiene `delegate: true`.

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
  "findingIds": ["AC-01"],
  "reservationId": "dev-1",
  "estimate": {"kind": "measured", "tokens": 300, "cost": 0, "currency": "USD"},
  "verificationEstimate": {"kind": "measured", "tokens": 150, "cost": 0, "currency": "USD"}
}
```

Le stime sono sintetiche. In un ciclo reale registra soltanto consumi misurabili, stime motivate o `unknown`. Il supervisore registra `worker_finished`, `snapshot_sealed`, `tests_completed`, `review_submitted`, `finding_registered`, `finding_evaluated`, `triaged`, `fix_assigned`, `fixes_completed`, `final_checked` e `closed` seguendo l’azione di `next`. Il protocollo completo con i campi ammessi si trova nella skill installata in `plugins/codex-orchestrator/skills/orchestrate/references/review-loop.md`.

### Configurare senza sovrascrivere

Leggi prima stato e valori effettivi.

```text
cxo status
cxo show
cxo review-loop plan C17 --criteria=AC-01,AC-02 --available=$available
```

Per applicare i valori standard di [global.json](../examples/review-loop/global.json):

```text
cxo set global reviewLoop.enabled true
cxo set global reviewLoop.maxRounds 5
cxo set global reviewLoop.maxFixPasses 4
cxo set global reviewLoop.maxFixAttemptsPerFinding 4
```

Per applicare [project-extended.json](../examples/review-loop/project-extended.json) al solo progetto:

```text
cxo set project reviewLoop.maxRounds 8
cxo set project reviewLoop.maxFixPasses 7
cxo set project reviewLoop.maxFixAttemptsPerFinding 5
cxo set project reviewLoop.maxStalledRounds 2
cxo set project reviewLoop.maxWorkerStarts 60
```

Per un audit persistente aggiungi `reviewLoop.enabled true`, `reviewLoop.autoFix false`, `reviewLoop.maxRounds 1` e `reviewLoop.maxFixPasses 0` con `set project`. Il valore `global` vale per tutti i progetti, `project` solo per la cartella risolta e `unset` rimuove l’override. Ogni scrittura salva il file precedente in `config.json.bak`.

Per tornare all’eredità:

```text
cxo unset project reviewLoop.maxFixAttemptsPerFinding
cxo unset project reviewLoop.maxFixPasses
cxo unset project reviewLoop.maxRounds
```

Se `reviewLoop.enabled` era assente prima della prova, rimuovilo con `cxo unset global reviewLoop.enabled`. Se era presente, ripristina il valore salvato invece di cancellarlo. Lo stesso vale per ogni altra foglia modificata. `cxo import` sostituisce l’intero file dell’ambito, quindi non usarlo per applicare un frammento parziale sopra un file esistente.

### Sospendere, riprendere e aumento di budget

La pausa conserva stato e contatori. `resume` rivaluta configurazione, revoche, sensibilità, lease e disponibilità. Non azzera round, tentativi o costi. `resume` non restituisce `delegate: true` e non avvia direttamente un worker. Dopo la ripresa si legge `actions` e si prenota un nuovo worker solo se richiesto.

```text
cxo review-loop pause C17 7 pause-1 user_pause
cxo review-loop resume C17 8 resume-1 --available=$available
cxo review-loop next C17 --available=$available
cxo review-loop stop C17 9 stop-1 user_stop
```

Il motivo di `pause` e `stop` è facoltativo. `resume` non accetta un motivo. Per fermare davvero il lavoro bisogna interrompere i worker attivi, registrare gli esiti reali e chiudere i relativi run prima di `stop`. Dopo uno stop non si riprende quella campagna.

Un aumento di budget non viene applicato in silenzio. Se la configurazione aumenta `maxTokens`, `maxMinutes` o `maxCost`, una `resume` senza autorizzazione conserva il valore precedente e restituisce `budgetReductions` con `reason: "budget_increase_requires_authorization"`. Per autorizzare esplicitamente la foglia richiesta:

```text
cxo review-loop resume C17 9 resume-2 --available=$available --authorize-increase=budget.maxTokens
```

`--authorize-increase` accetta una foglia, una lista separata da virgole, una lista JSON o `true`. Esempi validi sono `budget.maxTokens`, `budget.maxTokens,budget.maxMinutes` e `{"budget":{"maxTokens":true}}`. Un cambio di valuta o un limite monetario più alto richiedono l’autorizzazione corrispondente. Le restrizioni più basse si applicano subito anche senza autorizzazione.

### Esaurimento del budget

Questo esempio sintetico è stato eseguito con una `CODEX_HOME` temporanea. Imposta 500 token, tenta una prenotazione che riserva 600 token complessivi e riceve `insufficient_budget`. Poi autorizza esplicitamente 2000 token senza perdere lo storico.

```text
cxo set project reviewLoop.budget.maxTokens 500
cxo review-loop start C17 --criteria=AC-01,AC-02 --available=$available
```

Salva il primo comando come `link.json`. `campaignRev` è 1 dopo `start`. Ogni run usa un UUID nuovo, anche fra campagne diverse.

```json
{
  "type": "run_linked",
  "expectedRev": 1,
  "commandId": "dev-link-1",
  "runId": "44444444-4444-4444-8444-444444444444",
  "unitId": "U1",
  "phase": "development",
  "round": 0,
  "fixPass": 0,
  "findingIds": ["AC-01"]
}
```

Invia il comando dalla radice del progetto.

```powershell
Get-Content -Raw -Encoding UTF8 link.json | cxo review-loop submit C17 --available=$available
```

Poi salva `reserve.json`. La revisione attesa è 2.

```json
{
  "type": "worker_reserved",
  "expectedRev": 2,
  "commandId": "dev-reserve-1",
  "runId": "44444444-4444-4444-8444-444444444444",
  "unitId": "U1",
  "phase": "development",
  "round": 0,
  "fixPass": 0,
  "findingIds": ["AC-01"],
  "reservationId": "dev-1",
  "estimate": {"kind": "measured", "tokens": 300, "cost": 0, "currency": "USD"},
  "verificationEstimate": {"kind": "measured", "tokens": 300, "cost": 0, "currency": "USD"}
}
```

Invia la prenotazione.

```powershell
Get-Content -Raw -Encoding UTF8 reserve.json | cxo review-loop submit C17 --available=$available
```

La risposta è `insufficient_budget`, il codice di uscita è 1 e nessun worker viene avviato. Poi sospendi, aumenta la configurazione e verifica il comportamento con e senza autorizzazione.

```text
cxo review-loop pause C17 2 pause-1 budget_exhausted
cxo set project reviewLoop.budget.maxTokens 2000
cxo review-loop resume C17 3 resume-1 --available=$available
cxo review-loop pause C17 4 pause-2 user_pause
cxo review-loop resume C17 5 resume-2 --available=$available --authorize-increase=budget.maxTokens
```

La prima `resume` conserva 500 token effettivi e riporta la riduzione. La seconda registra `budgetAuthorization: ["budget.maxTokens"]` sull’evento, applica 2000 token e mantiene round, passaggi, run e consumi. Per delegare occorre poi una nuova prenotazione con una revisione e un `reservationId` nuovi.

### Estendere il tempo di una sola campagna

Se il tempo è scaduto, controlla con `cxo review-loop status ID` che lo stato sia `paused`. Dopo l’autorizzazione esplicita, indica il nuovo limite **totale** in minuti dall’avvio, compresa la pausa. Per esempio, con revisione 5 e meno di 240 minuti trascorsi, scegli un identificativo di comando nuovo e usa la disponibilità effettiva dell’host.

~~~powershell
cxo review-loop resume C17 5 ripresa-tempo-1 --max-minutes=240 --authorize-increase=budget.maxMinutes --available=$available
cxo review-loop next C17 --available=$available
~~~

Il valore dev’essere un intero positivo superiore al limite corrente e al tempo già trascorso. La CLI mantiene le autorizzazioni, i consumi e i limiti di review e correzione. L’estensione non cambia le altre campagne o i valori predefiniti. Una campagna già chiusa con esito `incomplete` non può essere riaperta con questo comando.

### Audit e annullamento

Per un audit in chat basta il prompt «Solo audit». In CLI:

```text
cxo review-loop start AUD-01 --criteria=AC-01,AC-02 --audit --available=$available
cxo review-loop next AUD-01 --available=$available
cxo review-loop report AUD-01
```

Il ciclo non crea run di sviluppo o correzione. Con difetti bloccanti la campagna si sospende con `audit_read_only`. L’utente può annullare con il prompt di stop. Il supervisore ferma i worker attivi, registra gli esiti reali, chiude i run aperti e chiude la campagna con `outcome: "cancelled"` e un motivo come `user_stop`. Una campagna annullata non viene ripresa.

## Dashboard, API ed esportazioni

La dashboard osserva Automatic Review Loop in sola lettura. Aggiunge la vista **Review Loop** e un collegamento dai dettagli di progetto, chat e Task Unit. La vista **Smart Delegation** resta distinta: mostra decisioni, worker per richiesta, esiti verificati, costo esterno e riduzione stimata con copertura. Entrambe usano gli stessi filtri e valori assenti `N/D`; la raccolta, l’importazione e le viste non invocano LLM.

| Comando | Risultato |
| --- | --- |
| `cxo analytics reviews [--project] [--days N] [--campaign ID] [--state STATO] [--severity P1] [--page N] [--page-size N]` | Report aggregato con filtro sulle campagne intere |
| `cxo analytics export reviews.csv [--project] [--days N] [--out FILE]` | Una riga per campagna e valuta, senza duplicare i costi |
| `cxo analytics export review-findings.csv [--project] [--days N] [--out FILE]` | Una riga per difetto, senza token o importi ripetuti |
| `cxo analytics export reviews.json [--project] [--days N] [--out FILE]` | Stesso schema JSON versionato di CLI e HTTP |
| `cxo dashboard [--no-open]` e `cxo dashboard stop` | Avvio e arresto del server locale su loopback |

Gli endpoint HTTP corrispondenti sono `GET /api/reviews`, `GET /api/reviews/:id`, `GET /api/export/reviews.csv`, `GET /api/export/review-findings.csv`, `GET /api/export/reviews.json` e `GET /api/demo`. La paginazione HTTP usa `page` e `pageSize`. I filtri non validi producono `400`, una campagna assente `404`.

### Schema JSON del report

Tutti i mezzi di lettura condividono uno schema con questi campi principali:

```text
schemaVersion: 1
total: numero di campagne filtrate
page, pageSize: paginazione
kpis: acceptance, cancelled, paused, unknown, firstFix, provisional,
      completeness, precision, persistence, reopened, pending, late,
      costs, phases
campaigns: elenco delle campagne della pagina
```

Ogni campagna contiene `campaignId`, `projectId`, `startedAt`, `updatedAt`, `quality`, `pendingRuns`, `state`, `trusted`, `reason`, `round`, `maxRounds`, `openFindings`, `budget`, `totalMs`, `activeMs`, `findings`, `rounds`, `proofs`, `complete`, `coverage`, `roles`, `costs`, `phases` e `attribution`. Se la qualità non è completa o esistono run pendenti, `trusted` è falso e lo stato esposto è `unknown`. Un costo senza copertura completa resta `null` e viene mostrato come `N/D`.

I rapporti con numeratore e denominatore espongono `{numerator, denominator, value}`. Se il denominatore è zero, `value` è `null`. Per esempio, l’accettazione usa le campagne chiuse e tiene le cancellate in un contatore separato. La completezza iniziale è una stima retrospettiva provvisoria fino alla chiusura. Le definizioni complete sono in [Dashboard e analytics](dashboard-analytics.md).

### Modalità demo

`GET /api/demo` restituisce un payload sintetico con `demo: true`, `notice` e il campo `reviews` costruito dallo stesso serializzatore del report reale. In modalità demo `reviews.schemaVersion` è 1, `reviews.total` è 2, `reviews.page` è 1 e `reviews.pageSize` è 25. Le campagne sono `demo-open` in pausa e `demo-done` accettata. La demo non scrive in `analytics.db` e non si mescola ai dati utente. La dashboard abilita la demo soltanto con il controllo esplicito.

## Report finale

### Campagna accettata

> Campagna C17 accettata al round 6 su 6. Cinque lotti di correzione, cinque difetti chiusi. Due rilievi iniziali, una lacuna della prima review, una regressione e un difetto emerso grazie a nuove prove. Solo A e C hanno richiesto un aumento di effort. Tutti i criteri obbligatori risultano verificati sulla versione finale. Il costo monetario è N/D perché il listino è incompleto. Nessun commit o push.

### Campagna incompleta

> Campagna C18 incompleta al round 5 su 5 per `round_limit`. Quattro lotti di correzione, tre difetti chiusi. Restano aperti D, criterio AC-04, gravità P1, e E, criterio AC-05, gravità P1. Ultima prova fallita: `node --test test/export-filter.test.mjs`, uscita 1, prova `proof-C18-r5`. Budget consumato: 284.000 token misurati e 12.000 stimati su 300.000 disponibili. Costo monetario N/D per listino incompleto. Per riprendere serve una nuova richiesta esplicita per una campagna derivata da C18 con budget e limiti verificati. La campagna originale è terminale e non si riapre con `resume`. Nessun commit o push.

Una campagna `paused` da budget può invece essere ripresa con `review-loop resume` dopo un aumento autorizzato con `--authorize-increase`. Il report deve dire esattamente quale condizione manca, quale prova è l’ultima fallita, quanto budget è stato consumato e quali ID restano aperti. Gli esempi completi sono in [report-finale.md](../examples/review-loop/report-finale.md).

## Risoluzione dei problemi

| Sintomo o codice | Causa e intervento |
| --- | --- |
| `MISSING_CRITERIA` | `plan` o `start` senza `--criteria`. Indica criteri stabili, per esempio `--criteria=AC-01,AC-02` |
| `INVALID_OPTIONS`, `INVALID_ARGUMENTS` | Flag non supportato dal sottocomando o ID mancante. Esegui `cxo review-loop --help` e usa `--flag=valore` |
| `HOST_AVAILABILITY_REQUIRED` | Prenotazione o ripresa senza `--available` o `CODEX_ORCHESTRATOR_AVAILABLE`. Passa la mappa effettiva del host |
| `MODEL_UNAVAILABLE` o `MODEL_UNAVAILABLE_<ruolo>` | Modello o effort non disponibile nella sessione. Non avviare worker e verifica la disponibilità reale |
| `ROUTE_MISMATCH` | Rotta proposta diversa da quella autorizzata. Non sostituire il modello a mano |
| `ROOT_CONFIGURATION_MISMATCH` | `--roots` diverso da quello congelato. Usa la stessa lista relativa o lascia vuoto il flag |
| `VERSION_MISMATCH` | Artefatto cambiato dopo il congelamento o versione sbagliata. Registra la nuova versione con il flusso previsto e conserva il costo |
| `STALE_REVISION`, `ROUND_MISMATCH`, `PASS_MISMATCH` | Revisione, round o passaggio non correnti. Leggi `status` o `next` e usa i valori attuali |
| `review_loop_disabled` | `reviewLoop.enabled` è falso nella configurazione risolta o l’orchestrazione è disabilitata. Non aggirare il controllo |
| `audit_read_only` | La review di audit ha trovato blocchi. Il ciclo resta in sola lettura. Apri una richiesta diversa solo se l’utente autorizza correzioni |
| `round_limit`, `fix_pass_limit`, `finding_attempt_limit`, `worker_start_limit` | Limite raggiunto. Chiudi in modo esplicito come `incomplete` con i residui. Non azzerare i contatori |
| `insufficient_budget`, `unknown_cost`, `monetary_budget_unverifiable` | Capacità insufficiente o costo non confrontabile. Ferma le deleghe, mostra il dato e chiedi un’autorizzazione esplicita se serve un aumento |
| `review_incomplete` | Retry della review esauriti o report obbligatorio incompleto. Integra la copertura o resta in pausa con la lacuna dichiarata |
| `POLICY_CHANGED`, `BUDGET_CHANGE_NOT_AUTHORIZED` | Policy revocata o configurazione cambiata durante la campagna. Rivaluta e riprendi solo se la nuova policy lo consente |
| `budget_increase_requires_authorization`, `currency_change_requires_authorization` | Un aumento o cambio valuta non è stato autorizzato. Ripeti `resume` con `--authorize-increase` sulla foglia corretta se l’utente lo approva |
| `architectural_diagnosis_required`, `persistent_stall` | Stallo sugli stessi difetti. Fornisci diagnosi e approccio diverso se resta capacità, altrimenti fermati |
| `ATTRIBUTION_MISMATCH`, `UNVERIFIED_REPORT`, `REVIEWER_CONFLICT` | Prova o attribuzione incoerente, oppure revisore non indipendente. Correggi la registrazione senza dichiarare accettato il lavoro |
| `flash_review_limit` in `reductions` | Flash First ha ridotto il limite richiesto. La campagna accetta soltanto due round. Usa il setup o un profilo diverso solo con autorizzazione esplicita |
| `CAMPAIGN_NOT_FOUND` | ID campagna assente nella cartella corrente o nella `CODEX_HOME` usata. Controlla radice e `CODEX_HOME` temporanea |
| `SUPERVISOR_REQUIRED` | Un worker collegato a un ambiente da supervisore ha provato un comando mutante. I worker restituiscono solo evidenze |

Per i problemi di installazione, configurazione e analytics generali consulta la [Risoluzione dei problemi](risoluzione-problemi.md). Se analytics è disattivata, il report CLI continua a funzionare. Non attivare la raccolta per aggirare un’esclusione o un purge.

## Privacy, sicurezza e rollback

- La configurazione globale, i registri delle campagne e i dati analytics stanno sotto `$CODEX_HOME`, fuori dal repository. Gli override di progetto stanno in `.orchestrator/config.json`.
- Il registro di review conserva riferimenti opachi, stati, versioni, misure e ID logici. Non salva prompt completi, patch, segreti o percorsi personali.
- Analytics importa solo metadati pseudonimizzati. Rispetta esclusione del progetto, intervalli disabilitati, retention, cancellazione e modalità demo. Un purge non viene reimportato.
- Non leggere file arbitrari indicati da un report. I `proofRef` sono riferimenti locali protetti con scadenza oppure vengono rigenerati con una nuova verifica.
- Prima di una migrazione reale prepara un backup consistente di `analytics.db`. La migrazione attuale porta lo schema SQLite alla versione 5 con transazione. Il flag di disattivazione non retrocede lo schema.
- Per il rollback ripristina software e schema compatibili senza cancellare log, configurazioni o modifiche dell’utente. I backup `config.json.bak` servono a ripristinare gli override. Una migrazione già applicata non si annulla cancellando il solo flag.
- La policy UX v1 sotto `$CODEX_HOME/orchestrator/ux-policy/v1/` è autorevole per decisioni e revoche. Una revoca resta efficace anche dopo un ripristino della configurazione e blocca `resume` con `POLICY_CHANGED`. `cxo setup restore` non modifica fiducia, revoche o consensi.
- Gli eventi di assistenza collegati alla campagna stanno in `$CODEX_HOME/orchestrator/ux-assistance/v1/events.jsonl`, senza prompt o testo libero. Una richiesta o consegna pendente viene conservata dalla continuità e non viene rinviata automaticamente. Vedi [UX-POLICY.md](../UX-POLICY.md) e [UX-CONTINUITY.md](../UX-CONTINUITY.md).
- Non avviare review indipendenti o prove con provider reali senza autorizzazione e budget. Un test con host finto verifica la logica e non certifica una sessione reale.

## Verifica

Gli esempi e i comandi di questa guida sono stati controllati con una `CODEX_HOME` temporanea, un progetto sintetico e dati fittizi. La suite mirata esegue, dalla radice `native`:

```text
node --test review-cli.test.mjs review-resume.test.mjs review-metrics.test.mjs review-skill.test.mjs review-config.test.mjs
```

La suite copre piani senza scritture, audit, multi-radice, prenotazioni con `--available`, Flash First con riduzione dei round, ripresa con `--authorize-increase`, chiamate HTTP e CLI, demo, importazioni ed export. Questi test non avviano worker reali e non usano la rete esterna.
