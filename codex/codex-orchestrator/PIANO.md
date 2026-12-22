# Come leggere i numeri di plan e start

Per simulare una modifica circoscritta a codice privato, con requisiti chiari, scegli **una** di queste forme equivalenti nel terminale del progetto.

~~~sh
cxo plan develop simple private low coding
cxo plan develop 1 1 0 coding
codex-orchestrator plan develop simple 1 low coding
~~~

`plan` mostra il piano senza aprire un ciclo né invocare modelli. `start` accetta gli stessi argomenti e registra un nuovo ciclo di supervisione. Per ricordare le etichette nel terminale usa `cxo plan --help` o `cxo start --help`.

## Come leggere il comando

`cxo plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA]`

| Posizione | Esempio | Come interpretarlo |
| --- | --- | --- |
| Ruolo | `develop` | Il worker deve sviluppare una modifica. |
| Complessità | `1` o `simple` | La modifica riguarda un componente. |
| Rischio | `1` o `private` | Il codice è interno e ordinario. La delega esterna richiede un’autorizzazione adeguata. |
| Incertezza | `0` o `low` | Il comportamento atteso è chiaro e verificabile. |
| Categoria | `coding` | Raggruppa attività simili per confrontare gli esiti e recuperare le preferenze. Se omessa vale `general`. |

## Numeri ed etichette

Scegli una voce per colonna, da sinistra a destra. I valori sono indipendenti. Le etichette inglesi accettano anche maiuscole e si possono alternare ai numeri. Il risultato JSON riporta i valori numerici.

| Valore | Complessità · quanto lavoro richiede? | Rischio · cosa potrebbe essere esposto o danneggiato? | Incertezza · quanto è chiaro il risultato? |
| --- | --- | --- | --- |
| 0 | `trivial` · correggere un refuso | `public` · materiale pubblico e modifica reversibile | `low` · requisiti precisi e test riproducibili |
| 1 | `simple` · aggiungere una validazione locale | `private` · codice interno ordinario o rischio di regressione | `medium` · ipotesi da verificare |
| 2 | `moderate` · coordinare più componenti | `sensitive` · dati personali, segreti, operazioni critiche o rischio di perdita di dati | `high` · causa sconosciuta o evidenze contrastanti |
| 3 | `complex` · riprogettare un modulo esteso | — | — |

Anche una modifica banale può essere sensibile. Se il materiale è riservato o di provenienza incerta usa `--sensitive` (o `-s`) fin dall’inizio e verifica che la chat stessa usi un provider attendibile. Il flag imposta il rischio a 2 anche se hai scritto `public` o `private`. Leggi [come scegliere i provider attendibili](PROVIDER.md#provider-attendibili).

## Dal punteggio al modello

In Adaptive il motore somma **complessità + rischio + incertezza**. Per l’esempio iniziale il punteggio è **1 + 1 + 0 = 2**. A storico vuoto il punto di partenza è L2. Il modello e l’effort dipendono dal [setup e dalla tabella dei livelli](examples/README.md#livelli-con-storico-vuoto).

| Setup e permessi | Prima scelta a L2 |
| --- | --- |
| Daily con DeepSeek autorizzato per il rischio 1 | DeepSeek Flash high |
| Flash First con DeepSeek autorizzato per il rischio 1 | DeepSeek Flash high |
| Astra First con la stessa autorizzazione | DeepSeek Flash max |
| Solo OpenAI di fabbrica | GPT Sol medium |
| [Astra Only](examples/README.md#come-scegliere-astra-only) | GPT Astra medium |

Con rischio 2 il punteggio minimo è 4. Per esempio `simple private low` con `--sensitive` diventa 1 + 2 + 0 = 3, portato a 4. Sono ammessi solo provider attendibili. Se non c’è un percorso consentito il lavoro viene bloccato.

L’avvio automatico si ferma a L5 anche se il punteggio è 6 o 7. L6 e L7 sono riservati alle difficoltà verificate o a una richiesta esplicita con `--level=6` o `--level=7`. Lo storico può modificare la scelta iniziale entro i limiti previsti. Controlla `score`, `initialLevel` e la prima voce di `routes` nel piano effettivo.

Con Solo OpenAI di fabbrica, Astra Only e [Astra First](examples/README.md#come-lavora-astra-first) il ruolo `review` parte da L5 anche se il punteggio è inferiore. Con Daily, Flash First via API diretta e Tutto DeepSeek la review usa Flash max a L4. Consulta gli [esempi di lavoro da L0 a L7](examples/README.md#che-cosa-significano-i-livelli-da-l0-a-l7).

## Smart Delegation e Daily

Daily non cambia il significato di `plan`: il punteggio, il livello e le rotte restano quelli del setup. Aggiunge una decisione deterministica prima della delega, tramite `cxo smart plan`, che confronta il beneficio di contesto con la soglia di 1500 token:

**beneficio di contesto = token nuovi da leggere − coordinamento − rapporto previsto − dati da rileggere per la verifica**.

Per esempio, con 12000 token nuovi, 800 di coordinamento, 500 di rapporto e 700 di verifica il beneficio è 10000 token. In forma compatta:

~~~sh
cxo smart plan explore simple public low analysis --context=12000 --already=0 --report=500 --overhead=800 --verify=700
~~~

Il comando è solo una simulazione: non scrive registri, non prenota worker e non chiama modelli. Senza identità della chat, capacità dell’host o disponibilità osservate può restituire `blocked` o `unknown_identity`; una configurazione non dimostra che un modello sia disponibile. Se Daily è attivo e la chat usa la stessa rotta del supervisore, la scelta ordinaria è `direct`, salvo indipendenza richiesta o suddivisione esplicita.

Le azioni possibili sono `direct`, `delegate`, `split` e `blocked`. Con `direct` non parte alcun worker; con `delegate` il report della chat deve mostrare worker, modello, effort, evidenze e test reali; con `split` compaiono unità separate con una sola sintesi finale; con `blocked` viene indicato il motivo e non si avvia nulla. Una soglia pari a 1500 è inclusiva: 1499 conclude `direct`, 1500 e 1501 sono ammissibili a parità di altre condizioni. Un lotto di almeno cinque operazioni indipendenti può produrre `repetitive_batch` con confidenza bassa e risparmio `N/D`; non si inventa un volume.

Con `maxReportTokens` 600 il worker deve dichiarare una stima del rapporto e usare al massimo cinque evidenze. Oltre il limite il risultato è `report_too_long`: il rapporto è già stato ricevuto, non genera un risparmio retroattivo e non si avvia un riassuntore. Per una prova mancante si usa il prossimo `HELP Hn` mirato. `maxWorkersPerRequest` due limita anche i sostituti; una risposta H1 nello stesso worker non è un nuovo avvio. Le ondate predefinite sono una.

`cxo smart status` mostra `origin`, `activation`, `availability`, `blockedReason` e `manualFallback`. L’attivazione `invoked` vale quando la skill viene invocata, `session` consente la chat corrente tramite un record pseudonimo fuori dal repository e `auto` richiede un opt-in esplicito compatibile con l’host. Un file di progetto non concede fiducia, consenso al supervisore o automazione.

## Chi assegna i valori in chat?

Per esempio puoi scrivere `$orchestrate Aggiungi la validazione dell’indirizzo email al modulo di registrazione`. Il supervisore valuta ogni Task Unit separatamente. Se il modulo è interno, la modifica è locale e i test sono già definiti, può scegliere `simple private low`. Non occorre indicare i punteggi nella richiesta.

## Altri numeri della CLI

Le etichette si applicano ai tre argomenti di `plan` e `start`. Negli altri comandi i numeri conservano il significato specifico del parametro.

| Esempio | Significato |
| --- | --- |
| `profiles.Adaptive.levels.2` | Indice L2 della scala Adaptive. |
| `parallel 2` | Limite di due worker simultanei. |
| `model add … fast,deep 0.75` | Due effort consentiti e un costo relativo di 0,75. |
| `event RUN-ID 0 help H1` | `0` è la revisione corrente del ciclo. `H1` identifica la richiesta di aiuto. `--cost` indica il costo osservato. |
| `feedback … 5` o `preferences … 5` | Voto su scala da 1 a 5. |
| `learning.minSamples 10` | Soglia di dieci osservazioni. |
| `learning.explorationBudget 10` | Limite di dieci esplorazioni per il progetto, con contatore persistente. |
| `learning.explorationPct 5` e `learning.maxSuccessGapPct 2` | Percentuale di esplorazione e scarto massimo di successo in punti percentuali. |
| `learning.lookbackDays 60` e `feedback.halfLifeDays 90` | Giorni di storico considerati e giorni necessari a dimezzare il peso di un feedback. |
| `maxExternalRisk 1` | Limite di rischio ordinario autorizzato per i worker esterni. |
| `learning.helpCost 1` | Costo relativo attribuito a un intervento di aiuto. |
| `loop.maxCorrections 1`, `loop.maxAttempts 3` e `loop.maxEvents 8` | Limiti di correzioni, tentativi ed eventi del ciclo. |
| `minNetContextTokens 1500`, `maxReportTokens 600` | Soglia inclusiva del beneficio di contesto e tetto stimato del rapporto Smart Delegation. |
| `maxWorkersPerRequest 2`, `maxDispatchWaves 1` | Worker complessivi della richiesta, sostituti inclusi, e numero massimo di ondate. |

## Identità e disponibilità nelle simulazioni

`plan` e `start` accettano anche `--chat-provider`, `--chat-model`, `--chat-effort` e `--chat-ref`. Un nome nel formato `provider/modello` non richiede il provider separato. Un nome senza provider richiede `--chat-provider` esplicito. Una divergenza fra la rotta prevista e quella osservata non cambia il piano né il setup salvato e produce un solo avviso per chat e configurazione. Senza osservazione completa lo stato è `unknown` e `start` si ferma con `IDENTITY_REQUIRED`. `status --chat-...` e `doctor --chat-...` mostrano lo stesso confronto.

Per le simulazioni del servizio di setup e per le prenotazioni che richiedono la disponibilità corrente, `--available` accetta una mappa modello → effort come `{"deepseek/deepseek-v4.1-flash":["low","high","max"]}`. Senza questa mappa il piano è dichiarato simulato e non dimostra che i modelli siano presenti nella sessione. Con la mappa, una rotta mancante blocca il piano senza sostituzioni implicite. Vedi [UX-SETUP.md](UX-SETUP.md) e [UX-IDENTITY.md](UX-IDENTITY.md).
