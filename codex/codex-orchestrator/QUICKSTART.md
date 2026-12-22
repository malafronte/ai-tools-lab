# Quick start · La prima chat con Codex Orchestrator

Hai già [installato il plugin](README.md)? Apri la cartella o il repository in Codex e seleziona la menzione effettiva di `@Codex Orchestrator`. Puoi chiedere all’agente di configurare il progetto direttamente in chat. I comandi da terminale sono facoltativi.

**Per i provider non OpenAI serve Codex Router.** Per Solo OpenAI basta Codex con accesso ai modelli richiesti. [Quali autorizzazioni servono e come risolvere i blocchi](#permessi-e-blocchi).

## Un nuovo progetto in tre passi

### 1. Controlla cosa erediti

> @Codex Orchestrator controlla il setup attivo, da dove proviene, il modello della chat e i worker disponibili. Non cambiare impostazioni e non avviare deleghe.

Se il setup va bene, passa al punto 3. **Il plugin si installa una volta per ambiente.** Ogni progetto aperto con lo stesso `CODEX_HOME` eredita le impostazioni globali, salvo override locali. Di fabbrica si parte con Solo OpenAI. Il profilo Adaptive decide il livello di difficoltà, il setup stabilisce quali modelli possono lavorare.

### 2. Scegli una delle quattro configurazioni

| Scelta | Chat principale | Esecuzione e review | Quando usarla |
|---|---|---|---|
| [Daily](examples/daily.json) | Astra medium | Flash L0–L4; Astra L5–L7; review Flash max L4 | Vuoi usare Smart Delegation e delegare a Flash solo quando conviene |
| [Flash First](examples/flash-first.json) | Astra medium | DeepSeek V4.1 Flash via API diretta | Vuoi conservare la quota OpenAI per il coordinamento |
| [Solo OpenAI](examples/openai-only.json) | Astra medium | Modelli OpenAI | Vuoi escludere deleghe esterne nel progetto |
| [Tutto DeepSeek](examples/deepseek-only.json) | DeepSeek V4.1 Flash max | DeepSeek V4.1 Flash via API diretta | Vuoi usare Flash anche per coordinare |

Daily, Flash First e Tutto DeepSeek usano DeepSeek V4.1 Flash via API diretta e autorizzano i worker fino al rischio 1. Configura prima [Codex Router](examples/progetto-router.md#preparazione) e verifica che la sessione esponga `deepseek/deepseek-v4.1-flash` con gli effort low, high e max. Il setup non installa il provider né configura le credenziali. Le API possono comportare costi. Daily parte da Flash First, riserva Astra ai livelli L5–L7 e abilita Smart Delegation, ma non avvia review automatiche e non modifica gli hook.

**A. Flash First come default personale.** Invia una volta questo messaggio se vuoi delegare anche codice privato ordinario a DeepSeek nei progetti nuovi **e in quelli esistenti senza override**.

> @Codex Orchestrator imposta flash-first come setup globale. Autorizzo DeepSeek Flash via API diretta per attività pubbliche e codice privato ordinario. Mantieni Astra medium come supervisore e conserva le preferenze personali. Verifica il risultato senza fare chiamate ai modelli.

Se vuoi limitare la scelta alla cartella aperta, sostituisci “come setup globale” con “solo per questo progetto”. Nei due setup Flash, L0 usa low, L1 e L2 high, da L3 a L7 max. Anche il revisore usa Flash max. Se Flash è indisponibile o vietato, la delega si ferma.

**B. Daily in un repository.** Daily affida a Flash i livelli L0–L4, mantiene Astra medium per L5–L7 e usa Flash max L4 per la review indipendente, con al massimo due round e un passaggio di correzione. Non attiva hook, automazioni o review automatiche.

> @Codex Orchestrator applica daily solo a questo progetto. Autorizzo DeepSeek Flash via API diretta per attività pubbliche e codice privato ordinario. Mantieni Astra medium come supervisore e attiva Smart Delegation. Non cambiare gli hook e non avviare review automatiche. Verifica il risultato senza fare chiamate ai modelli.

**C. Solo OpenAI in un repository.** Puoi conservare Flash First o Daily negli altri progetti.

> @Codex Orchestrator applica openai-only solo a questo progetto. Controlla che il piano di sviluppo e quello di review usino solo OpenAI. Segnalami eventuali personalizzazioni locali prima di sostituirle.

**D. Tutto DeepSeek, chat compresa.** Prima di condividere contenuti privati, controlla che il modello sia selezionabile come chat principale e che supporti i subagenti.

> @Codex Orchestrator applica deepseek-only solo a questo progetto. Autorizzo i worker DeepSeek Flash per attività pubbliche e codice privato ordinario. Verifica il setup e attendi il mio consenso separato per il supervisore.

Il supervisore può ricevere **l’intera conversazione, i file condivisi e i risultati degli strumenti**. Se accetti, invia un secondo messaggio.

> @Codex Orchestrator autorizzo esplicitamente deepseek/deepseek-v4.1-flash come supervisore di questo progetto e la condivisione del contesto della chat. Registra il consenso con --allow-context.

Apri una **nuova chat** scegliendo DeepSeek V4.1 Flash con effort max. Il plugin non cambia il modello della chat in corso. Se l’host offre Flash solo come worker, scegli Flash First. Per revocare il consenso usa `cxo supervisor revoke`.

Il consenso al supervisore è separato dalla [fiducia per i dati sensibili](PROVIDER.md#provider-attendibili). Quest’ultima resta limitata a OpenAI di fabbrica. Un blocco globale esplicito dei provider esterni prevale sulle scelte locali.

### 3. Avvia il lavoro

> @Codex Orchestrator usa il setup attivo per implementare [descrivi la modifica]. Suddividi il lavoro, esegui i test e riportami il risultato.

Per aggiungere una review indipendente scrivi anche “Usa la review automatica e correggi i difetti fino alla convergenza”. Nei due setup Flash sono ammessi al massimo due round e un passaggio di correzione. Il limite da solo non attiva la review.

**Per tornare al default** chiedi “@Codex Orchestrator rimuovi il setup di questo progetto e verifica che erediti quello globale”. Non occorre reinstallare il plugin.

### Comandi equivalenti da terminale

Apri il terminale nella radice del progetto. Scegli una delle righe di applicazione della tabella. Aggiungi `--dry-run` per vedere l’anteprima senza scritture.

| Obiettivo | Comando |
|---|---|
| Leggere setup globale, locale ed effettivo | `cxo setup current` |
| Usare Daily solo in questo progetto | `cxo setup apply project daily` |
| Usare Daily come default personale | `cxo setup apply global daily` |
| Usare Flash First come default personale | `cxo setup apply global flash-first` |
| Usare Flash First solo qui | `cxo setup apply project flash-first` |
| Usare Solo OpenAI solo qui | `cxo setup apply project openai-only` |
| Usare DeepSeek anche come supervisore | `cxo setup apply project deepseek-only` |
| Consentire al supervisore di ricevere il contesto, solo se accetti | `cxo supervisor approve deepseek/deepseek-v4.1-flash --allow-context` |
| Tornare al setup ereditato | `cxo setup reset project` |
| Verificare permessi e modelli configurati | `cxo status` e `cxo trust status` |

`source` indica `factory`, `global` oppure `project`. Il valore `custom` indica un assetto personalizzato. Verifica anche `mode`, `blockedReason` e `supervisorApprovalRequired`. Per provare un piano senza chiamate API usa [`cxo plan develop moderate private low coding`](PIANO.md).

**Prima di cambiare setup** chiudi le attività aperte. L’applicazione locale sostituisce `.orchestrator/config.json` e conserva una copia `config.json.bak`. Il reset rimuove un setup riconosciuto, conserva le preferenze indipendenti e la fiducia per i dati sensibili, revoca l’autorizzazione del supervisore esterno e si ferma se la configurazione dei modelli è personalizzata. L’applicazione globale aggiorna profilo, modelli, provider e tentativi in `$CODEX_HOME/orchestrator/config.json` conservando catalogo e preferenze. Per i dettagli consulta gli [esempi](examples/README.md#uso-in-un-progetto).

### Configurazione guidata e passaggio Astra → Flash

Se preferisci non scrivere chiavi JSON, invoca `$orchestrator-setup`. Mostra una scelta per volta e accetta il numero o il testo dell’opzione. Puoi annullare e riprendere senza perdere le risposte già date, chiedere «spiega» o tornare indietro. Il percorso breve con conferma usa al massimo cinque schermate decisive. Le cinque strade sono verifica, configurazione, modifica di una sola scelta, preset portabile e ripristino.

Per passare da Astra First a Flash First solo in questo progetto, per esempio, puoi incollare:

> @Codex Orchestrator usa `$orchestrator-setup` e passa da Astra First a Flash First solo in questo progetto. Conserva Astra medium come supervisore, mostra diff e simulazioni, chiedimi di confermare l’impronta e non cambiare fiducia, revoche o consensi.

Da terminale lo stesso passaggio usa anteprima, impronta e conferma:

```powershell
cxo setup verify
cxo setup prepare --scope project --preset flash-first
# copia il valore esatto di fingerprint restituito dal comando
cxo setup apply --scope project --preset flash-first --fingerprint HASH --confirm
cxo setup verify
```

Per modificare una sola voce usa `--patch` con il solo campo interessato, per esempio `--patch '{"profiles":{"Adaptive":{"levels":{"2":{"effort":"high"}}}}}'`. Diff e simulazioni mostrano anche le modifiche inefficaci con il motivo. Se tra anteprima e applicazione cambia configurazione, policy, autorizzazioni, catalogo o disponibilità, il comando risponde `STALE_PREVIEW` e occorre ripetere `prepare`.

La sintassi storica `cxo setup apply project daily` e `cxo setup reset project` resta disponibile. Per backup, ripristino e recupero usa `cxo setup backups --scope project`, `cxo setup restore --scope project --target latest` (anteprima) e poi con `--confirm --fingerprint HASH`, oppure `cxo setup recover --scope project` dopo un’interruzione. Backup, journal e lock stanno in `$CODEX_HOME/orchestrator/ux-setup/v1/`. Un ripristino non cancella revoche, fiducia o consensi successivi.

### Segui il lavoro

Se il subagente si blocca, può usare il [protocollo H1/H2](docs/protocollo-h1-h2.md) per chiedere aiuto. Per vedere attività, modelli ed esiti esegui `cxo dashboard` nella radice del progetto. [Come leggere la dashboard e le stime di risparmio](README.md#dashboard-e-statistiche).

La dashboard ha anche la vista **Assistenza e continuità**. Distingue richiesta, risposta registrata, consegna confermata e successo verificato. Da terminale usa `cxo analytics assistance summary` e `cxo analytics assistance requests`. Una risposta registrata non dimostra che il worker l’abbia ricevuta o applicata. Se manca una prova, controlla `cxo assistance status RUN` e `cxo analytics assistance status`.

### Continuare in una nuova chat

Il supervisore effettivo è il modello della chat. Per far osservare l’identità puoi passare `--chat-provider`, `--chat-model`, `--chat-effort` e `--chat-ref` a `cxo status`, `doctor`, `check`, `plan` e `start`. Un nome senza provider richiede `--chat-provider` esplicito. Una divergenza rispetto al setup produce un solo avviso per chat e configurazione e non modifica il setup salvato. Senza dati completi lo stato è `unknown` e gli accessi che richiedono fiducia verificata restano bloccati.

Per preparare il passaggio del lavoro a un’altra chat usa `cxo continuity`:

```powershell
cxo continuity status
cxo continuity prepare SNAPSHOT_ID
cxo continuity preview CODE --chat-ref=chat_... --chat-provider=openai --chat-model=gpt-6.3-astra --chat-effort=medium
```

`prepare` restituisce una sola volta il codice monouso `cxo_resume_…`. `preview` non scrive e non consuma il codice. Nella chat destinataria acquisisci la ripresa con `cxo continuity claim CODE ...` oppure avvia il launcher con `node .\start.mjs "Riprendi il lavoro" --resume CODE --chat-provider ... --chat-model ... --chat-effort ... --chat-ref chat_... --preview`. Senza `--preview` il launcher acquisisce la ripresa e apre Codex. Un secondo destinatario o una seconda presa in carico concorrente ottiene `OWNER_CONFLICT`. Se configurazione, policy, assistenza o risorse sono cambiate ottieni `STALE_SNAPSHOT` e serve un nuovo snapshot.

Dopo la presa in carico usa `cxo continuity reconcile SNAPSHOT_ID --input=riconciliazione.json` per rileggere worker, richieste H pendenti, consegne incerte e policy. La riconciliazione non invia messaggi, non riavvia worker e non riapre run fermi. Uno stop resta chiuso. L’unica estensione ammessa è il tempo con `timeResume` autorizzato. Il plugin non cambia il selettore dell’app. Se l’host non espone il modello effettivo, fornisci i flag osservati oppure resta in una chat compatibile. Il dettaglio completo è in [continuità e ripresa](UX-CONTINUITY.md) e [identità](UX-IDENTITY.md).

### Smart Delegation e Daily

Con Daily, la chat valuta se il lavoro conviene in base al beneficio di contesto: stima i token nuovi da leggere e sottrae coordinamento, rapporto e verifica. Decide tra esecuzione diretta, delega a uno o più worker, suddivisione in raccolta e sintesi, oppure blocco. Le decisioni sono deterministiche e usano solo metadati strutturati. Una domanda breve, un piano richiesto o una richiesta già risolta in chat non devono creare worker.

Daily abilita Smart Delegation nel preset con modalità `invoked`. Se vuoi un consenso limitato alla chat, usa `cxo smart activate session` oppure `session` dal menu; per un promemoria nelle chat compatibili serve un opt-in esplicito con `cxo smart activate auto`. `cxo smart off` revoca l’attivazione della sessione e `cxo smart clear-activation` elimina il record. Senza un identificativo di chat affidabile resta disponibile soltanto la richiesta corrente. Gli hook restano indipendenti dal feedback implicito e non vengono abilitati da Daily.

Per riconoscere la decisione effettiva guarda il report della chat e le prove prodotte, non soltanto la tabella dei modelli previsti. Con `direct` non parte alcun worker. Con `delegate` trovi il worker reale, modello ed effort osservati, evidenze e test, oltre al limite del rapporto. Con `split` compaiono unità separate e una sola sintesi finale. Con `blocked` la chat spiega il motivo, la rotta mancante o il limite di budget senza avviare deleghe. Il comando `cxo smart plan` è una simulazione deterministica: non scrive, non prenota, non consuma budget e non avvia worker. La CLI non crea agenti.

Esempi di richieste quotidiane:

> @Codex Orchestrator usa Daily in questa conversazione. Rispondi direttamente alle domande brevi. Delega la raccolta ripetitiva quando conviene, chiedi risultati sintetici e occupati della diagnosi finale. Non avviare review automatiche.

> Perché la pagina delle statistiche si apre lentamente? Trova le prove e proponimi una correzione. Non modificare file.

> Confronta le tre bozze autorizzate. Estrai solo le discrepanze con riferimenti alle sezioni e proponimi un testo finale di dieci righe.

> Rispondimi in due righe senza delegare. Cosa significa il valore di copertura che abbiamo appena visto?

Con Smart Delegation attiva, il supervisore usa il brief breve e `HELP H1`/`H2` in modo distinto dalla review automatica. Prima di ripetere una strategia fallita il worker indica passo, domanda, tentativo, prova e stato del blocco. Il supervisore risponde con azione diversa e verifica, applicando `REPLY H1` una sola volta. Se la campagna è in pausa o fermata, `HELP` non autorizza la ripresa. Il limite del rapporto produce `report_too_long` senza avviare un riassuntore remoto; se manca una sola prova si chiede quella con il prossimo `HELP Hn` entro i limiti. Il dettaglio è in [H1/H2](docs/protocollo-h1-h2.md), [supervisione](docs/supervisione.md) e [riferimento CLI](docs/riferimento-cli.md).

Il protocollo assistenza registra anche i motivi (`permissions`, `environment`, `ambiguous_requirement`, `technical_error`, `insufficient_proof`, `other`, `unknown`), la consegna e l’applicazione. Un incidente di permessi non consuma correzioni. Se una consegna resta incerta dopo un’interruzione, `RECONCILE_DELIVERY` richiede di riconciliare lo stesso tentativo senza un nuovo invio. La CLI può pianificare e registrare il canale con `cxo assistance delivery`, `delivery-attempt`, `delivery-result`, `application` e `control`, senza inviare messaggi. Vedi [protocollo H1/H2](docs/protocollo-h1-h2.md) e [policy e assistenza](UX-POLICY.md).

## Permessi e blocchi

**Solo OpenAI** funziona senza Codex Router. **Per usare provider non OpenAI nell’app Codex con i setup di questa guida occorre [Codex Router](examples/progetto-router.md#preparazione)**, anche quando il modello esterno lavora solo come subagente. Vale per DeepSeek via API diretta, OpenRouter e OpenCode Go. Codex Router collega l’app ai servizi configurati. OpenRouter è uno di questi servizi. “API diretta” significa che usi l’account DeepSeek senza passare per OpenRouter.

| Cosa serve | Solo OpenAI | Flash First | Daily | Tutto DeepSeek |
|---|---|---|---|---|
| Codex Router attivo e accesso al provider | No | Sì | Sì | Sì |
| Autorizzazione dei worker esterni | No | Inclusa quando applichi il setup | Inclusa quando applichi il setup | Inclusa quando applichi il setup |
| Consenso a condividere il contesto della chat con il supervisore esterno | No | No, coordina Astra | No, coordina Astra | Sì, per ogni progetto |
| Fiducia in DeepSeek per dati sensibili | No | Solo per delegare dati sensibili | Solo per delegare dati sensibili | Prima di usare una chat DeepSeek con dati sensibili |
| Hook o automazioni Smart | Facoltativi | Facoltativi | Hook facoltativo; `activation` resta `invoked` | Facoltativi |

### Se qualcosa si blocca

Puoi chiedere all’agente di controllare la situazione senza concedere nuovi permessi.

> @Codex Orchestrator verifica setup current, status, trust status e doctor. Controlla se la sessione espone i modelli richiesti come worker e, se necessario, come supervisore. Dimmi quale blocco è attivo e cosa comporta rimuoverlo. Non cambiare impostazioni, non leggere credenziali e non avviare deleghe.

1. **Modello assente o non disponibile.** Configura l’accesso al provider in Codex Router e apri una nuova chat. Per Daily e i due setup Flash serve `deepseek/deepseek-v4.1-flash` con gli effort low, high e max. Per Tutto DeepSeek deve essere selezionabile anche nella chat principale. Un modello elencato nel catalogo o in un piano simulato potrebbe essere assente dalla sessione. Inserisci le credenziali nella configurazione del provider, mai nel prompt o nel repository. Con Daily o Flash First, se manca Flash la delega o la review si ferma e non ripiega su Astra.
2. **Blocco Solo OpenAI.** Controlla `cxo setup current` e `cxo status`. Se `globalOpenaiOnly` è vero, nessun progetto può aggirare il vincolo. Se lo hai attivato tu con `providerPolicy.openaiOnly`, rimuovilo con `cxo unset global providerPolicy.openaiOnly` solo se vuoi riattivare le autorizzazioni globali precedenti. Se deriva dal setup globale `openai-only`, devi cambiare quel setup. Se il blocco dipende solo dal setup locale, `cxo setup reset project` ripristina quello ereditato. [Come distinguere le regole globali e locali](PROVIDER.md).
3. **Worker non autorizzato** (`providerApprovalRequired: true`). Un JSON copiato da un altro computer non trasferisce il consenso. Controlla il provider e il rischio. Se accetti, applica il setup desiderato con i comandi del punto 2. Nei setup Daily e Flash il provider può ricevere il contenuto dei ticket pubblici (rischio 0) e il codice privato ordinario delegato (rischio 1). Le chiamate possono essere a pagamento.
4. **Supervisore non autorizzato** (`supervisorApprovalRequired: true`). Segui il secondo messaggio di **Tutto DeepSeek** solo se accetti di condividere il contesto completo. L’approvazione vale per quel progetto e quel supervisore e registra una decisione policy esatta. Per revocarla usa `cxo supervisor revoke` e passa a una chat OpenAI prima di inviare altri contenuti. `cxo policy status` mostra lo stato delle decisioni e delle revoche.
5. **Attività sensibile bloccata.** Controlla `cxo status -s` e `cxo trust status`. Il rischio 2, `--sensitive` e la modalità persistente `cxo sensitive on` richiedono provider attendibili. Di fabbrica è attendibile solo OpenAI. In Daily e Flash First, Astra può coordinare ma non sostituisce un worker Flash escluso. Per mantenere i dati su OpenAI scegli Solo OpenAI e apri una chat OpenAI **prima di condividere il materiale**. Non abbassare il rischio per sbloccare una delega. Una revoca (`cxo policy revoke`) prevale su fiducia legacy, consenso esatto, preset e override locali, anche dopo il ripristino di una configurazione.
6. **Feedback implicito inattivo.** Puoi comunque delegare. Se vuoi attivare il feedback, apri **Settings → Hooks** o `/hooks`, seleziona **codex-orchestrator → UserPromptSubmit**, verifica `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust**. Questo consenso riguarda l’hook, non i provider.
7. **Smart Delegation bloccata o inattiva.** Esegui `cxo smart status` e controlla `origin`, `activation`, `availability`, `blockedReason` e `manualFallback`. Un piano senza worker può dipendere da identità della chat ignota, disponibilità non osservata, consenso di sessione assente o policy. `cxo smart plan` non deduce il modello effettivo dal setup e non prende il posto di un consenso. Se Daily è attivo ma Smart Delegation non è invocata, chiedi esplicitamente di usare Daily o valuta `cxo smart activate session`; non attivare `auto` né hook senza richiesta.
8. **Anteprima di setup obsoleta o recupero interrotto.** Con `STALE_PREVIEW` riesegui `cxo setup prepare` e conferma la nuova impronta. Con `SETUP_BUSY` attesa un processo concorrente nello stesso ambito. Con `SETUP_RECOVERY_REQUIRED` esegui `cxo setup recover --scope global|project` nello stesso ambito. Non copiare manualmente configurazione, backup o journal. Ricorda che `apply` e `restore` non modificano fiducia, revoche o consensi.

### Autorizzare DeepSeek per dati sensibili solo se necessario

Prima verifica che le regole del progetto consentano l’invio. La fiducia riguarda il **provider** `deepseek`, non un singolo ticket. Non comprende `openrouter` o `opencode-go`. Per autorizzare DeepSeek mantenendo OpenAI, puoi inviare questo messaggio.

> @Codex Orchestrator controlla la lista dei provider attendibili. Solo in questo progetto autorizzo OpenAI e DeepSeek via API diretta anche per i dati sensibili. Se la lista contiene altri provider, segnalameli prima di sostituirla. Verifica il risultato senza inviare dati reali.

In alternativa, dalla radice del progetto esegui i comandi seguenti. **Il comando set sostituisce l’intera lista locale.** Le virgolette mantengono i nomi in un unico argomento anche in PowerShell.

~~~sh
cxo trust status
cxo trust project set "openai,deepseek"
cxo status -s
~~~

Per tornare alla sola fiducia in OpenAI usa `cxo trust project set openai`. Per ereditare la lista globale usa `cxo trust project reset` e verifica il risultato con `cxo trust status`. Il reset del setup lascia invariata questa lista. [Dove sono salvate le autorizzazioni](PROVIDER.md#provider-attendibili).

Se Codex chiede inoltre di approvare l’esecuzione di un comando o la scrittura di un file, verifica operazione e percorso. Quel permesso riguarda l’ambiente locale e resta separato dal consenso a inviare dati al provider.

## Review automatica: la richiesta iniziale

Con il progetto aperto, seleziona la menzione effettiva di `@Codex Orchestrator` e incolla questo prompt. La chat deve contenere il brief oppure un riferimento al piano di lavoro. Il prompt non richiede di conoscere ID, livelli o CLI.

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

### Risposta iniziale attesa

Prima di delegare, la chat deve riepilogare in modo esplicito:

- **obiettivo interpretato e criteri** osservabili, per esempio AC-01 e AC-02.
- **profilo e ruoli** previsti, con supervisore unico writer, sviluppatore, tester e revisore indipendente con contesto pulito quando l’host lo consente.
- **limiti effettivi** di round, passaggi di correzione, interventi per difetto, stalli, retry, avvii e budget. Con Flash First attivo deve indicare la riduzione a due round e un solo passaggio di correzione.
- **che cosa resta fuori**, per esempio commit, push, pubblicazione, nuovi provider o invio di materiale riservato senza richiesta esplicita.

Nessun consenso implicito autorizza a inviare materiale riservato, cambiare configurazione, pubblicare o usare servizi non autorizzati. Se manca un revisore con contesto pulito, la risposta deve dichiarare la verifica ridotta.

### Primo ciclo

Il supervisore prepara criteri e piano, coordina lo sviluppo, congela la versione, esegue i test, affida una review completa a un revisore indipendente, consolida un solo report, assegna le correzioni ai difetti riprodotti e ripete la verifica. Accetta soltanto dopo la verifica finale sulla stessa versione. Se un limite impedisce di finire, si ferma e spiega il motivo invece di dichiarare il lavoro accettato.

### Report atteso

Un esito positivo dichiara stato `accepted`, round consumati, passaggi di correzione, difetti chiusi, prove, modelli ed effort usati e costo misurato oppure `N/D` quando il listino è incompleto. Un esito `incomplete` indica i difetti residui, l’ultima prova fallita, il budget consumato e che serve una nuova richiesta per una campagna derivata. Il report non dichiara mai commit o push non eseguiti.

### Annullare o fermare

Per fermare il ciclo chiedi:

> @Codex Orchestrator sospendi la campagna e riporta stato dei ticket, prove mancanti e prossima azione sicura.

Il supervisore ferma le nuove deleghe, chiude o riconcilia i worker attivi e conserva lo stato come `cancelled` oppure `paused`. Non riprende da un messaggio di aiuto e non riapre una campagna annullata.

Per la guida completa a configurazione, audit, ripresa e comandi usa [Automatic Review Loop](docs/automatic-review-loop.md) e gli [esempi review-loop](examples/review-loop/README.md).

## Scegli chi può coordinare il lavoro

| Voglio… | Configurazione |
|---|---|
| Usare solo OpenAI | [OpenAI Only](examples/openai-only.json), comportamento iniziale senza autorizzazioni esterne |
| Usare Flash per l’esecuzione e Smart Delegation | [Daily](examples/daily.json), con Astra medium supervisore e review Flash max a due round |
| Affidare alcune attività a Flash | [Hybrid con supervisore Astra](examples/go-deepseek.json) |
| Far coordinare Flash e Astra da DeepSeek Pro | [Hybrid con supervisore esterno](examples/hybrid-go.json) |
| Usare esclusivamente modelli esterni | [External Only](examples/external-only-go.json) con DeepSeek Pro e Flash |

Per le ultime due opzioni segui prima la [procedura di autorizzazione del supervisore](PROVIDER.md#autorizzare-un-supervisore-esterno). L’importazione del file non concede accesso al contesto della chat. Dopo aver verificato il consenso apri una nuova chat con il modello scelto e usa solo materiale pubblico per questi due esempi.

**Scorciatoia per dati sensibili.** Verifica con `cxo trust status` quali servizi sono ammessi e controlla che la chat usi un provider attendibile prima di inviare dati. Di fabbrica è ammesso solo OpenAI. Scrivi `$orchestrate -s Verifica i permessi` per una richiesta o attiva `sensitive on` per il progetto. [Configura i provider attendibili](PROVIDER.md#provider-attendibili) oppure [simula una delega aziendale](examples/README.md#esempio-con-un-provider-aziendale).

Il percorso seguente parte dal setup OpenAI di fabbrica. Se hai scelto un supervisore esterno, usa la prova pubblica descritta nella [guida ai provider](PROVIDER.md#autorizzare-un-supervisore-esterno) al posto del prompt del passo 2.

## 1. Controlla la sessione

Apri una **nuova chat** nella radice di un progetto con codice, test e documentazione. Se disponibile, scegli Astra con effort **Medium**. Al passo successivo verifica il supervisore previsto dal tuo profilo. Il supervisore è il modello della chat. Il profilo Adaptive non lo cambia automaticamente.

Per provare anche il feedback implicito, apri **Settings → Hooks** oppure `/hooks` nella CLI. Seleziona **codex-orchestrator → UserPromptSubmit**, controlla il comando `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust** se richiesto. Puoi provare le deleghe anche senza autorizzare l’hook.

Digita `$` per selezionare la skill oppure incolla il messaggio.

```text
$orchestrator-config
Mostrami il profilo attivo, il supervisore previsto e i livelli di effort.
Confronta i modelli e gli effort disponibili per i subagenti con quelli
richiesti dal profilo. Segnala eventuali combinazioni mancanti.
Quali provider sono autorizzati in questo progetto? Il feedback implicito
è attivo? Non modificare la configurazione e non avviare deleghe.
```

**Cosa controllare** — Con le impostazioni di fabbrica vedrai Adaptive, Astra medium e una lista vuota di modelli esterni autorizzati. Se hai già personalizzato il progetto, verifica quali impostazioni eredita. Se manca un modello richiesto, valuta le alternative segnalate prima di procedere.

### Scegli la prima prova in base al tuo piano

- **ChatGPT Free**. Controlla che il supervisore e i modelli di recupero siano disponibili. Se manca una combinazione, chiedi a `$orchestrator-config` di proporti solo alternative presenti nella sessione. Per una prova breve esegui il solo ticket T4 del passo 2. Anche usando un [modello esterno Free](examples/free-public.json) per il subagente, il supervisore OpenAI di questo esempio continua a usare la propria quota.
- **Piano a pagamento**. Se vuoi ridurre il consumo della quota OpenAI, esegui gli stessi ticket prima con OpenAI e poi con una [configurazione ibrida](examples/README.md). Confronta risultati verificati, richieste di aiuto e sostituzioni. Controlla i consumi nei rispettivi account, includendo eventuali costi a consumo. I pesi di costo del plugin servono a confrontare le alternative e non rappresentano una fattura.

## 2. Delega la prima analisi

Usa la stessa chat. Il prompt lascia invariati i file del prodotto. Il plugin può scrivere i registri in `.orchestrator/` e aggiornare lo storico globale se abilitato. Le deleghe reali consumano la quota dei modelli.

```text
$orchestrate
Analizza questo repository con Adaptive e usa solo modelli OpenAI.
Prepara quattro Task Unit indipendenti, una per ciascun ticket.

T1 — Architettura. Descrivi i moduli e una dipendenza importante.
T2 — Qualità del codice. Individua un rischio concreto con file e riga.
T3 — Test. Indica un comportamento che sembra privo di test e come provarlo.
T4 — Documentazione. Confronta un esempio del README con il codice.

Mostrami prima una tabella con ticket, modello, effort e motivo della scelta.
Poi delega ai subagenti in parallelo entro i limiti della sessione.
Non modificare codice, test, documenti o configurazione.
Usa HELP H1 e H2 solo se necessario. Verifica le evidenze di ogni ticket.
Nel report separa il piano dalle deleghe effettive e indica per ciascun
ticket modello, effort, aiuti, sostituzioni, esito e limiti della verifica.
```

**Come riconoscere una delega riuscita** — Cerca nel report il subagente effettivo e una prova verificabile per ciascun ticket. Una tabella di modelli previsti da sola non dimostra l’esecuzione. Con il limite predefinito di tre worker, il quarto ticket attende che si liberi un posto. Se nessuno chiede aiuto, il ciclo può chiudersi senza H1 o H2. Se Codex ha lavorato direttamente, controlla la disponibilità dei subagenti al passo 1.

## 3. Prova il feedback implicito

Dopo il report, invia nella **stessa chat** un normale messaggio, senza richiamare una skill e senza usare un modulo di risposta. Esprimi un giudizio autentico. Il seguente esempio è adatto se rispecchia la tua valutazione.

> L’analisi dell’architettura è chiara. Quella della documentazione è troppo generica. Nelle revisioni preferisco un esempio concreto per ogni suggerimento.

Attendi la risposta, poi controlla che cosa è stato salvato.

```text
$orchestrator-preferences
Mostrami le preferenze e le valutazioni del progetto con ID, categoria,
provenienza e sintesi. Indica se è stata registrata una nuova preferenza
implicita dopo il mio commento. Non aggiungere né modificare voci.
```

**Se non compare nulla**, chiedi una diagnosi nella stessa chat.

```text
$orchestrator-config
Esegui doctor e spiegami feedback.implicit, hook.enabled, hook.threadKnown,
hook.started e hook.lastHookAt. Non modificare le impostazioni.
```

- `feedback.implicit` e `hook.enabled` indicano se la configurazione consente la raccolta. L’autorizzazione personale si controlla in **Settings → Hooks**.
- `threadKnown` e `started` indicano se il plugin riconosce la chat e vi ha avviato un’unità. Se manca l’avvio, verifica che il passo 2 abbia prodotto una delega.
- `lastHookAt` indica l’ultimo passaggio registrato dall’hook, anche per un messaggio successivo. Solo una voce con provenienza `implicit` conferma il salvataggio. Un commento ambiguo, duplicato o riferito a un singolo requisito può non generare una nuova preferenza.

Per registrare intenzionalmente una preferenza puoi usare `$orchestrator-feedback`. Sarà feedback diretto. Per eliminare una voce di prova usa `$orchestrator-preferences` e specifica progetto e ID.

## 4. Leggi le statistiche

```text
$orchestrator-config
Confronta le statistiche del progetto con quelle globali per ruolo,
categoria, difficoltà, rischio, modello ed effort. Mostra il numero di
campioni, i successi autonomi, quelli assistiti e i fallimenti.
Separa i tentativi iniziali dalle sostituzioni. Indica dove mancano dati.
```

Le statistiche descrivono gli esiti delle unità verificate. Le preferenze descrivono i giudizi dell’utente. Un commento sul report complessivo non assegna automaticamente un voto ai quattro worker. Alla prima prova è normale che i campioni siano insufficienti per consigliare un modello.

## 5. Facoltativo · Ripeti con OpenCode Go

Usa un progetto dimostrativo condivisibile. Servono Codex Router configurato con OpenCode Go e l’ID `opencode-go/deepseek-v4.1-flash` disponibile per i subagenti con effort low, high e max. Indica a Codex dove si trova il [file Go DeepSeek](examples/go-deepseek.json) nella copia scaricata del pacchetto.

**L’importazione sostituisce gli override locali** e mantiene una sola copia precedente. Il setup consente di condividere con il provider anche codice interno ordinario a rischio 1. Per dati sensibili o contesto non isolabile evita la delega esterna. Il veto globale esplicito resta valido.

```text
$orchestrator-config
Verifica che il setup examples/go-deepseek.json del pacchetto sia
compatibile con i subagenti di questa sessione e con la politica globale.
Se manca il file, manca un effort, esiste un veto o ci sono override
locali da preservare, fermati e spiegami il problema.
Altrimenti importa il setup solo in questo progetto. Verifica con status
e simula plan develop simple private low feature con e senza --sensitive.
Non modificare le impostazioni globali.
```

[Numeri ed etichette di plan e start](PIANO.md)

Senza storico che modifichi la scelta, il piano ordinario propone DeepSeek Flash max. Con `--sensitive` tutte le rotte restano su OpenAI. La simulazione non consuma chiamate ai worker.

Apri una nuova chat nello stesso progetto e ripeti il passo 2 **sostituendo la prima frase** con «Analizza questo repository con Adaptive e usa i modelli autorizzati dal setup Go DeepSeek». Mantieni invariati i quattro ticket. Confronta prove, correzioni e deleghe effettive. Una singola prova non basta a stimare un risparmio.

Per tornare alle sole rotte OpenAI senza sostituire gli altri override, chiedi a `$orchestrator-config` di impostare `openaiOnly` a `true` nel progetto. Per ripristinare anche la scala precedente usa la copia delle impostazioni conservata prima dell’importazione.

[Confronta i sei ticket del progetto CSV](examples/progetto-router.md) · [Consulta le regole sui provider](PROVIDER.md) · [Scopri la strategia Adaptive](STRATEGIA.md)
