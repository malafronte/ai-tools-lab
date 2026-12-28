# codex-orchestrator (`cxo`) 3.2.10

> **Dopo la prima installazione e ogni aggiornamento**, controlla **Settings → Hooks → codex-orchestrator → UserPromptSubmit** in Codex oppure digita `/hooks` nella CLI. Se Codex richiede una revisione, verifica `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust** solo se riconosci il comando. Un aggiornamento dello script può richiedere una nuova approvazione. Senza trust manca il promemoria automatico anche con consenso Smart permanente. La CLI resta utilizzabile. [Guida ufficiale agli hook](https://developers.openai.com/codex/hooks).

`codex-orchestrator` (`cxo`) è il plugin per Codex che trasforma una richiesta in un piano di lavoro eseguito da subagenti.
La chat principale divide il lavoro in attività, sceglie per ciascuna modello ed effort adatti e verifica il risultato prima di dichiararlo concluso.

> Vedi [CHANGELOG.md](CHANGELOG.md) per la cronologia completa delle versioni (da `1.6.0` a `3.2.10`).

## Che differenza c’è tra profilo e preset?

Il **profilo** è la regola con cui Codex sceglie il modello e il livello di ragionamento per un incarico. **Adaptive** valuta ogni compito in base a complessità, rischio e incertezza. **Economy**, **Balanced** e **Performance** usano invece assegnazioni per ruolo, per esempio sviluppo, test o revisione.

Il **preset** è un insieme di impostazioni pronte da applicare. Può scegliere il profilo, stabilire quali provider usare, indicare chi coordina la chat e impostare limiti o preferenze Smart. Applicarlo può sostituire personalizzazioni nello stesso ambito.

**Un esempio concreto.** Sia `openai-only` sia `daily` usano il profilo **Adaptive**. Con il primo lavorano solo modelli OpenAI. Il secondo prevede anche DeepSeek Flash per i compiti leggeri e abilita Smart su richiesta. Passando dall’uno all’altro puoi quindi cambiare provider senza cambiare profilo. Se chiedi solo «Usa Adaptive», i provider già autorizzati restano gli stessi.

**Smart Delegation** risponde a un’altra domanda. Conviene rispondere direttamente, delegare o suddividere il lavoro? Puoi attivarla anche con Solo OpenAI. Per la modalità automatica serve un consenso separato.

## Come verificare Smart Delegation

### Verificare l’host con Smart Doctor

Nella chat chiedi **«Verifica con Smart Doctor se puoi delegare in questa chat e spiegami cosa manca»**. Dalla 3.2.5 l’hook e la skill `orchestrate` chiedono all’agente di recuperare a ogni turno il modello e l’effort della chat corrente, consultare il catalogo dei worker e controllare gli strumenti autorizzati. La procedura non richiede di trascrivere manualmente questi dati.

Dal terminale puoi eseguire `cxo smart doctor`. La diagnosi è in sola lettura. Mostra il consenso, l’identità osservata, le capacità, i modelli candidati e la provenienza delle informazioni. Un terminale autonomo non ha accesso agli strumenti dell’agente. Se mostra `unknown_identity` o `cannot_delegate`, ripeti la verifica in chat prima di cambiare il consenso.

- **ready** indica che sono presenti i prerequisiti generali per valutare l’avvio di un worker.
- **automaticReady** richiede anche il consenso automatico attivo.
- **issues** e **advice** elencano gli impedimenti e le verifiche utili. Un piano specifico può restare diretto o bloccato per motivi di costo, rischio, ruolo o budget.

Le osservazioni passano alla CLI nel turno corrente. Non vengono memorizzate come credenziali o permessi per le chat successive. Se le informazioni sono incomplete l’agente conserva i vincoli dell’host.

### Verifica dell’hook dopo l’installazione

Chiedi all’agente «Controlla se Smart Delegation può partire automaticamente in questa chat». Da terminale usa `cxo setup verify` per il progetto e `cxo smart doctor` per la diagnostica. Entrambi mostrano `hookTrust`. La dashboard segnala i problemi anche se la raccolta Smart è disattivata. In **Impostazioni** puoi controllare lo stato e selezionare **Verifica di nuovo**.

| Stato | Cosa fare |
|---|---|
| `trusted` o `managed` | L’hook è autorizzato o gestito da Codex. Verifica separatamente il consenso Smart e le capacità della chat. |
| `untrusted` o `modified` | In **Settings → Hooks** controlla il comando di **codex-orchestrator → UserPromptSubmit** e scegli **Trust** se lo riconosci. |
| `disabled` o `missing` | Verifica che il plugin sia installato e attivo e che l’hook sia abilitato. |
| `unknown` | Codex non ha fornito un esito affidabile. Riprova dal terminale locale e controlla `/hooks` nella CLI di Codex. |

Il controllo interroga `hooks/list` sul server locale di Codex, senza eseguire l’hook o concedere autorizzazioni. Un hash già salvato non prova che lo script corrente sia autorizzato. Se il controllo non è disponibile, Smart Doctor può riconoscere il promemoria del turno tramite il trace più recente della stessa chat, valido per un’ora. In questo caso `observedThisTurn` conferma la ricezione del promemoria e lo stato del trust resta `unknown`. Un diniego esplicito prevale sempre. La verifica manuale resta disponibile anche senza promemoria automatico.

### Prova locale di tutti i preset

Dalla 3.2.10 Smart distingue le richieste tramite la chat e il trace del turno. Ripetendo lo stesso avvio nello stesso turno si recupera il run esistente. Una nuova revisione Smart indipendente ha il proprio limite di round, anche se cambi preset nella stessa chat. Il Review Loop mantiene i limiti della campagna.

La prova sequenziale usa lo stesso archivio per Solo OpenAI, Daily, Flash First, Solo DeepSeek e tutti gli altri preset del catalogo. Il test registra nel catalogo temporaneo anche i modelli opzionali di `free-public`, `go-glm-kimi` e `hybrid-azienda`. Usa dati sintetici pubblici per i dodici preset successivi ai primi quattro, simula la conferma del worker e verifica il completamento.

Dalla cartella che contiene `smart-cli.test.mjs`, esegui `node --test --test-name-pattern="3[.]2[.](9|10)" smart-cli.test.mjs hook-trust.test.mjs`. La prova usa un ambiente temporaneo e un host simulato. Non cambia il preset della chat e non invia richieste ai provider.

Per la review indipendente su quattro file sintetici, **Daily** e **Flash First** scelgono DeepSeek Flash con effort `max`. **Solo DeepSeek** (`deepseek-only`) usa Flash anche come supervisore e richiede il consenso alla condivisione del contesto del progetto. Il test copre il diniego prima del consenso e il percorso autorizzato. Con **Solo OpenAI** la prova confronta la rotta Smart con quella ordinaria per i profili Adaptive, Economy, Balanced e Performance.

Per una verifica reale usa un progetto di prova con dati non sensibili. Chiedi «Applica Daily solo a questo progetto, verifica l’hook e mostrami il piano per una review indipendente senza avviare worker». Ripeti con Flash First o Solo DeepSeek. Per quest’ultimo usa una chat con il supervisore DeepSeek previsto. L’avvio effettivo richiede un provider configurato e può consumare credito. Il piano da solo non conferma lo spawn.

### Review singola o Review Loop

«Verifica il diff in sola lettura» richiede una review singola. Anche «audit» e «review indipendente» seguono questo percorso. Smart valuta la delega e, se conviene ed è autorizzata, avvia il revisore senza aprire una campagna o richiedere test preliminari. Il revisore indipendente riceve un contesto pulito.

«Avvia un Review Loop con test, correzioni e nuova verifica» richiede una campagna strutturata. Per una campagna senza correzioni chiedi esplicitamente «Avvia un Review Loop in modalità audit». Solo le campagne richiedono il registro, le prove dei test e la prenotazione aggiuntiva del worker.

### Un solo piano per la delega

Dalla 3.2.7 puoi chiedere all’agente «Usa il preset attivo e verifica questa modifica». Il profilo stabilisce come scegliere il modello. Il preset configura i modelli, gli effort e le regole del profilo. A parità di incarico e configurazione, `cxo plan` e Smart usano lo stesso motore. Smart valuta se conviene delegare. Quando avvia un run, usa direttamente il piano appena calcolato, anche per ciascuna unità di uno split.

Con Smart attiva e profilo Adaptive, la review parte da L4 e sale a L5 per punteggi da 5 in su. Restano valide le review fissate su Flash L4. Con Solo OpenAI, una review moderata, privata e con incertezza media usa Sol xhigh. Senza Smart resta la regola ordinaria del preset.

Nello storico di una campagna, `run_linked` con `delegate: false` significa che il run è collegato. Solo una nuova prenotazione `worker_reserved` può restituire `delegate: true`. La prova dell’avvio del worker è l’evento `spawned` registrato dopo la conferma dell’host.

### Perché una delega può restare bloccata

Dalla 3.2.6 la skill richiede esplicitamente di avviare i worker selezionati quando il consenso automatico è attivo, Smart Doctor conferma i prerequisiti, il piano sceglie `delegate` o `split` e l’host consente l’operazione. Non occorre ripetere la richiesta di delega in ogni messaggio. Restano vincolanti eventuali divieti, lo stop dell’utente e i limiti dell’host.

Prova a chiedere **«Controlla se puoi delegare questa analisi e dimmi quali modelli hai effettivamente a disposizione»**. Per interpretare la risposta distingui quattro elementi.

| Controllo | Significato |
|---|---|
| Consenso Smart | La configurazione permette l’attivazione automatica. |
| Strumento | L’host espone `spawn_agent` per creare un subagente. |
| Autorizzazione | Le regole applicabili consentono la delega per la richiesta corrente. |
| Slot | Un valore sconosciuto richiede verifica. Zero indica che non ci sono slot utilizzabili. |

Con il profilo Adaptive e il preset Solo OpenAI, l’agente confronta il catalogo osservato con i worker previsti. Se vede soltanto Astra, ricontrolla la disponibilità di Luna e Sol con i relativi effort. Un modello mancante può dipendere dai limiti reali dell’host. Il plugin non lo aggiunge automaticamente al catalogo.

### Come viene stimata la convenienza

Con la 3.2.4 puoi chiedere «Analizza i file di questo modulo e dimmi se conviene delegare la verifica». La skill usa `smart plan --guided` per stimare il lavoro nuovo e controllare gli strumenti disponibili nel turno. La soglia resta **1.500 token netti**. Il piano sottrae coordinamento, rapporto e verifica dal limite inferiore della stima. Con 8.000 token nuovi e costi di 400, 600 e 500 token, il beneficio stimato è 6.500 token. È una stima del contesto risparmiato al supervisore, non un risparmio economico misurato.

- **Direct** può dipendere da un beneficio sotto soglia oppure dalla necessità di mantenere il contesto nella chat.
- **Delegate** e **Split** richiedono un modello idoneo e disponibile, identità osservata, capacità di delegare e budget. Raggiungere la soglia consente di valutare la delega, senza garantirne l’avvio.
- **Dati insufficienti** indica che mancano elementi per stimare il volume. L’agente deve cercare i dati verificabili prima di concludere.
- **Blocked** indica un impedimento operativo o di policy. Se mancano modelli disponibili, la CLI evita di chiedere un consenso esterno senza evidenze.

L’hook trasmette solo informazioni presenti nell’evento corrente. Se Codex omette provider, modello, effort o capacità, l’agente può integrare solo dati che l’host rende verificabili. Il modello raccomandato dal profilo non certifica l’identità della chat. Il consenso globale resta distinto dalla disponibilità degli strumenti.

### Indicatore e storico

Con Smart attiva, il promemoria dell’hook chiede all’agente di aprire la risposta con la decisione, il motivo e il codice breve della chat. Per esempio, **Smart Delegation · Direct** può indicare che il contesto netto stimato è sotto soglia. Se il piano manca, l’agente deve indicare **Non valutata**. La riga è generata dall’agente e può mancare se l’hook non viene eseguito o il formato della risposta è vincolato.

Puoi chiedere «Nascondi l’indicatore Smart solo in questo progetto» oppure eseguire `cxo set project smartDelegation.chatIndicator false`. Usa `global` per tutte le chat e `true` per mostrarlo. Il valore predefinito è attivo. Con `cxo unset project smartDelegation.chatIndicator` torni alla preferenza globale. Questa opzione non cambia il consenso alla delega.

In **Impostazioni → Fonti e raccolta locale** seleziona **Smart Delegation** e salva. La raccolta è facoltativa e locale. Puoi sospenderla senza disabilitare Smart né cancellare lo storico. Nella vista **Smart Delegation → Storico per chat** scegli il codice della chat e confronta le righe con lo stesso turno. I filtri per periodo e progetto valgono anche per lo storico. Categoria e setup riguardano le statistiche delle decisioni.

- **Hook** indica che il plugin ha generato il promemoria. Da solo non dimostra che l’agente lo abbia seguito.
- **Piano valutato** riporta l’azione, i motivi, i modelli proposti e la stima netta quando disponibile. Un piano diretto può non generare alcun run.
- **Run collegato** indica la registrazione operativa. **Avvio dichiarato** richiede la conferma del supervisore dopo lo spawn. **Esito** mostra l’identità osservata se disponibile.

Lo storico usa identificativi pseudonimi e non conserva prompt né trascrizioni. Registra gli eventi dalla 3.2.3 durante la raccolta autorizzata. I dati precedenti non consentono di ricostruire gli hook. Se la sorgente è spenta, il database non è scrivibile o manca l’identificativo della chat, l’assenza di una riga non prova che l’azione non sia avvenuta.

## Inizia dalla chat

Dopo l’installazione apri una nuova chat e seleziona **@Codex Orchestrator** oppure scrivi `$orchestrator-setup`. Puoi partire senza conoscere i nomi dei preset.

> @Codex Orchestrator guidami nella configurazione globale. Fammi una domanda alla volta e mostrami cosa cambierebbe prima di salvare.

| Se vuoi… | Puoi scrivere… |
|---|---|
| Cambiare solo il profilo | «Passa a Balanced solo per questo progetto. Mantieni i provider attuali.» |
| Cambiare preset | «Voglio usare solo OpenAI in tutti i progetti. Mostrami quali personalizzazioni sostituirebbe OpenAI Only.» |
| Configurare Smart | «Guidami nella modalità automatica. Aiutami a scegliere limiti e durata del consenso.» |

L’agente controlla la configurazione, propone scelte compatibili e mostra l’anteprima. Conferma solo dopo aver verificato l’ambito. [Segui una conversazione completa, con i comandi CLI equivalenti](GUIDA-IN-CHAT.md).

## I tre vantaggi

1. **Risparmio misurato in tutte e tre le modalità.** La dashboard e `cxo analytics savings` confrontano la spesa effettiva con una base di riferimento e mostrano il risparmio nelle modalità **Solo OpenAI**, **Ibrida** e **Solo Esterni**.
2. **Qualità dove serve, risparmio sul semplice.** Con `supervisor: "follow-chat"` coordina il modello della tua chat, mentre ai compiti semplici lavorano modelli economici e veloci come `deepseek/deepseek-v4.1-flash`, usato come riferimento di qualità/prezzo; i compiti difficili restano ai modelli più capaci.
3. **Piani multi-ticket autonomi e sotto controllo.** Esegui un piano di più ticket con lo **stato live nella dashboard** («Lavoro in corso»), l'**Opzione 2** (coordinatori di fase con `fork_turns="none"`), l'output anti-polling `--compact` e i **Git worktree paralleli** per lavorare su più ticket senza collisioni.

## Come usarlo: in chat o da terminale

Puoi chiedere all’agente di guidarti oppure eseguire le operazioni da terminale con `cxo`. I comandi `prepare` mostrano solo l’anteprima.

| Azione | In chat | Da terminale |
|---|---|---|
| Vedere lo stato | «@Codex Orchestrator controlla setup, autorizzazioni e modelli» | `cxo status` |
| Verificare il progetto | «Quale profilo e quale preset sto usando?» | `cxo setup verify` |
| Provare un profilo | «Simula Adaptive solo qui» | `cxo setup prepare --scope project --patch '{"profile":"Adaptive"}'` |
| Provare un preset | «Mostrami l’effetto di Solo OpenAI» | `cxo setup prepare --scope project --preset openai-only` |
| Controllare Smart | «Quali chat ereditano il consenso globale?» | `cxo smart status` |
| Autorizzare un provider | «@Codex Orchestrator autorizza DeepSeek fino a private» | `cxo trust allow deepseek --up-to private` |
| Vedere il risparmio | «Quanto ho risparmiato?» | `cxo analytics savings --compact` |
| Seguire il lavoro live e la dashboard | «A che punto è il lavoro?» | `cxo live --compact` · `cxo dashboard` |
| Lanciare un piano in ticket | «Esegui il piano in ticket paralleli» | `cxo plan-run import --file piano.json` |
| Preparare un worktree | «Prepara un worktree per il ticket T-3» | `cxo worktree create T-3` |

## Scegli in base al tuo abbonamento o provider

| Il tuo caso | Cosa fare | Scenari |
|---|---|---|
| Solo abbonamento OpenAI | Preset `openai-only`, nessun Codex Router | [Scenario 1](docs/scenari-di-configurazione.md#scenario-1--solo-abbonamento-openai) |
| OpenAI + chiave API DeepSeek | `daily` o `flash-first` con `deepseek/deepseek-v4.1-flash` | [Scenario 2](docs/scenari-di-configurazione.md#scenario-2--openai--api-dirette-deepseek) |
| Abbonamento OpenCode Go | `hybrid-go` o `external-only-go` con il supervisore esterno | [Scenario 3](docs/scenari-di-configurazione.md#scenario-3--opencode-go) |
| Chiave OpenRouter | `flash-first-openrouter`, `astra-first-openrouter` o `deepseek-openrouter-public` | [Scenario 4](docs/scenari-di-configurazione.md#scenario-4--openrouter) |
| Altro provider o modello custom | Registra con `cxo model add`, poi autorizza | [Scenario 5](docs/scenari-di-configurazione.md#scenario-5--altro-provider-esterno-o-modello-custom) |

La guida completa, con ricette per la chat e per la CLI, è in [docs/scenari-di-configurazione.md](docs/scenari-di-configurazione.md).

## Cinque esempi pronti all'uso

**1. Configura da zero.** «Guidami nel setup di questo progetto. Voglio restare su OpenAI e usare il modello della chat per coordinare.»

```sh
cxo setup verify
cxo setup prepare --scope project --preset openai-only
```

**2. Cambia preset.** «Confronta Flash First con la configurazione attuale, verifica i limiti globali e mostrami l’anteprima.»

```sh
cxo setup prepare --scope project --preset flash-first
```

Per entrambi gli esempi, se la modifica è compatibile, [conferma l’anteprima in chat o con la sua impronta](GUIDA-IN-CHAT.md#ripetere-il-setup-da-terminale).

**3. Delega un bugfix semplice.** In chat, senza toccare la configurazione:

> @Codex Orchestrator correggi il messaggio di errore sbagliato in `parseConfig`. È un lavoro semplice e privato: avvia un solo worker e riportami modello, effort e test eseguiti.

**4. Lancia un piano in ticket paralleli.** Importa il piano e apri i worktree:

```sh
cxo plan-run import --file piano.json --worktrees auto
cxo worktree preflight
cxo worktree list
```

**5. Controlla risparmio e avanzamento.** Gli stessi numeri della dashboard, in forma essenziale:

```sh
cxo analytics savings --compact
cxo live --compact
```

## I quattro preset principali

| Preset | Modalità | Chi coordina | Chi esegue | Quando usarlo |
|---|---|---|---|---|
| `openai-only` | Solo OpenAI | Modello della chat | Modelli OpenAI | Vuoi restare solo su OpenAI |
| `daily` | Ibrida | Modello della chat | Flash per il semplice, OpenAI per il difficile | Lavoro quotidiano con Smart su richiesta |
| `flash-first` | Ibrida | Modello della chat | DeepSeek Flash via API diretta | Conservi la quota OpenAI per il coordinamento |
| `external-only` | Solo Esterni | Supervisore esterno Flash max (consenso separato) | Solo modelli esterni | Vuoi usare esclusivamente modelli esterni |

## Guide di dettaglio

**Per iniziare**

1. [QUICKSTART.md](QUICKSTART.md) — i primi passi in tre mosse.
2. [docs/scenari-di-configurazione.md](docs/scenari-di-configurazione.md) — cinque scenari concreti con ricette per chat e CLI.
3. [docs/installazione.md](docs/installazione.md) — installazione, aggiornamento, rimozione.
4. [docs/configurazione.md](docs/configurazione.md) — file di override, precedenza, chiavi e valori predefiniti.

**Provider e permessi**

5. [docs/provider-esterni.md](docs/provider-esterni.md) — catalogo, autorizzazione e modelli di riferimento.
6. [PROVIDER.md](PROVIDER.md) — tre modalità di delega, provider attendibili e consenso.
7. [UX-SETUP.md](UX-SETUP.md) — configurazione guidata, preset e ripristino.

**Lavoro e orchestrazione**

8. [docs/orchestrazione-avanzata.md](docs/orchestrazione-avanzata.md) — livelli, escalation e recuperi.
9. [docs/worktree-paralleli.md](docs/worktree-paralleli.md) — Git worktree paralleli.
10. [AUTOMATIC-REVIEW-LOOP.md](AUTOMATIC-REVIEW-LOOP.md) — review automatica a più round.
11. [docs/casi-d-uso.md](docs/casi-d-uso.md) — casi d'uso pratici.

**Analisi e comandi**

12. [docs/dashboard-analytics.md](docs/dashboard-analytics.md) — dashboard, risparmio e statistiche.
13. [UX-ANALYTICS.md](UX-ANALYTICS.md) — modello dati e proiezioni delle analytics.
14. [docs/riferimento-cli.md](docs/riferimento-cli.md) — riferimento completo dei comandi.
15. [examples/README.md](examples/README.md) — esempi di configurazione e simulazioni.

**Approfondimenti**

16. [UX-POLICY.md](UX-POLICY.md) — policy dei permessi e protocollo di assistenza.
17. [UX-IDENTITY.md](UX-IDENTITY.md) — identità del supervisore in chat.
18. [UX-CONTINUITY.md](UX-CONTINUITY.md) — continuità e ripresa del lavoro tra chat.
19. [UX-RESOURCES.md](UX-RESOURCES.md) — risorse e registri locali.
20. [PIANO.md](PIANO.md) e [STRATEGIA.md](STRATEGIA.md) — livelli, etichette e strategia.
21. [CHANGELOG.md](CHANGELOG.md) — cronologia delle versioni pubblicate.

## Dashboard e analytics locali

`cxo dashboard` apre una dashboard in sola lettura sull'indirizzo locale `127.0.0.1`. La vista **Lavoro in corso** mostra ticket, worker, worktree e stato in tempo reale; la sezione risparmio confronta la spesa effettiva con la base di riferimento e la riassume nelle tre modalità. Da terminale ottieni gli stessi numeri con `cxo analytics savings --compact` e `cxo live --compact`. I valori di costo sono stime per confrontare le alternative e non rappresentano una fattura.

> **Vedi molti `N/D` al primo avvio?** Le fonti consumi (`Codex nativo`, `Codex Router`, `Smart Delegation`) sono *opt-in* e partono disattive: per attivarle apri **Impostazioni** nella dashboard e poi premi **↻ Sincronizza** (vedi [Primo avvio: perché vedi `N/D`](docs/dashboard-analytics.md#primo-avvio-perché-vedi-nd-attivare-le-fonti-opt-in)).
