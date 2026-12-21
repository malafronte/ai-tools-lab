# codex-orchestrator — orchestrazione a effort adattivo per Codex

**Codex Orchestrator** è un plugin per l’app desktop e la CLI di OpenAI Codex. La chat principale divide un lavoro in attività, sceglie per ciascuna un subagente con il modello e il livello di ragionamento (*effort*) adatti e verifica il risultato.

Per esempio, durante la revisione di un progetto puoi affidare a subagenti diversi l’analisi del codice, dei test e della documentazione. Se un subagente si blocca, può [chiedere aiuto al supervisore con H1/H2](docs/protocollo-h1-h2.md). Il profilo predefinito **Adaptive** tiene conto di complessità, rischio e incertezza e usa gli esiti precedenti per orientare le scelte successive.

**[Quick start](#quick-start)** · [Come si sceglie l’effort](#leffort-adattivo-in-breve) · [Smart Delegation e Daily](#smart-delegation-e-daily) · [Protocollo H1/H2](docs/protocollo-h1-h2.md) · [Review automatica](#automatic-review-loop) · **[Dashboard e statistiche](#dashboard-e-statistiche)**

> [!TIP]
> **Puoi usare modelli non OpenAI anche come supervisori.** Scegli [OpenAI Only, Hybrid o External Only](PROVIDER.md#tre-modalità-di-delega). Per esempio, DeepSeek Pro può coordinare Flash senza recuperi OpenAI. Un supervisore esterno richiede [consenso esplicito al contesto della chat](PROVIDER.md#autorizzare-un-supervisore-esterno).

> [!IMPORTANT]
> **Review automatica fino alla convergenza.** Per un progetto nuovo puoi partire da `@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.` La chat organizza sviluppo, test, revisore indipendente e correzioni per difetto e dichiara profilo, limiti effettivi e ciò che resta fuori perimetro. Leggi [Automatic Review Loop](docs/automatic-review-loop.md) e il [primo ciclo in Quick start](#review-automatica-per-un-progetto).

| Se usi Codex con… | Come iniziare |
|---|---|
| **ChatGPT Free** | [Codex è incluso nel piano gratuito](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan), entro i limiti del piano. [Verifica quali modelli puoi usare](QUICKSTART.md#1-controlla-la-sessione) prima di importare un esempio. Verifica che Codex esponga le deleghe e gli strumenti necessari. External Only consente di usare modelli esterni per tutto il lavoro orchestrato. |
| **Un piano a pagamento** | Per preservare la quota OpenAI, puoi delegare i compiti semplici a un modello Flash e riservare i modelli più costosi ai passaggi difficili. [Confronta Flash First e Astra First](examples/README.md) e valuta il [costo atteso, inclusi i recuperi](docs/apprendimento.md#6-il-costo-atteso). La quota risparmiata non riduce il canone fisso. Per valutare il risparmio effettivo considera anche gli eventuali addebiti del provider esterno. |

**[Provider attendibili per i dati sensibili](PROVIDER.md#provider-attendibili)** — Di fabbrica solo OpenAI. Puoi scegliere i servizi ammessi globalmente o per progetto. Controlla `cxo trust status` e il provider della chat prima di scrivere `$orchestrate -s Verifica i permessi`. [Prova il caso aziendale](examples/README.md#esempio-con-un-provider-aziendale).

[Dove sono salvate le autorizzazioni](PROVIDER.md#dove-vengono-salvati-i-provider-attendibili) · [Tre workflow completi in un ambiente temporaneo](examples/fiducia-provider.md)

**Come configurare i modelli non OpenAI**

- **DeepSeek** — [Confronta API diretta e OpenRouter](examples/progetto-router.md#deepseek-via-api-diretta-o-openrouter) e scarica il JSON per il servizio che usi.
- **OpenCode Go o modelli Free** — [Scegli un esempio per DeepSeek, GLM o Kimi](examples/README.md) e [configura l’accesso tramite Codex Router](examples/progetto-router.md#preparazione).
- **Altri modelli** — [Registra il tuo modello](docs/provider-esterni.md#4-registrare-un-modello-personale), [associalo a un livello o a un ruolo](docs/provider-esterni.md#5-autorizzare-e-associare) e [scegli quali dati puoi condividere](PROVIDER.md).

Per impostazione predefinita le deleghe usano solo OpenAI. Per usare provider non OpenAI nell’app Codex con i setup qui descritti occorre Codex Router. Per delegare a un servizio esterno servono un modello disponibile ai subagenti e la tua autorizzazione. Il servizio può richiedere credenziali e un piano separato.

Il plugin usa sei skill, un hook, una dashboard locale opzionale e un motore Node.js. Funziona senza dipendenze npm aggiuntive o server MCP.

- **Autore**: Gennaro Malafronte ([@malafronte](https://github.com/malafronte))
- **Licenza**: [MIT](LICENSE)
- [Manifest del plugin](plugins/codex-orchestrator/.codex-plugin/plugin.json)

---

## Perché interessa

| Esigenza | Cosa offre il plugin |
| --- | --- |
| Risparmiare sui task semplici senza rinunciare ai difficili | Otto livelli da GPT-6 Luna `low` a GPT-6.3 Astra `xhigh`, scelti per punteggio su ogni unità, con escalation automatica quando il worker fallisce |
| Decidere sulla base dei risultati, non a intuito | Ogni assegnazione valutata diventa un campione; uno storico per progetto e uno globale guidano la scelta iniziale quando i dati bastano |
| Tenere conto dei gusti dell'utente | Feedback diretto (voti e preferenze) e implicito (sintesi dei giudizi scritti in chat), consultabili, modificabili, eliminabili |
| Intervenire solo quando serve | [Protocollo H1/H2](docs/protocollo-h1-h2.md) per sbloccare una singola attività con richieste mirate e limiti di intervento |
| Confrontare risultati e spesa | [Dashboard e statistiche](#dashboard-e-statistiche) per chat, progetto, modello, effort e categoria |
| Controllare dove vanno i dati | Lista vuota di fabbrica, override locale autorizzato fino al rischio 1 e blocco globale facoltativo. |
| Configurare una volta, affinare per progetto | Override globale in `$CODEX_HOME/orchestrator/config.json` e per repository in `.orchestrator/config.json`, con la CLI `set`/`unset`/`import` |
| Usare modelli propri | Catalogo personale per nuovi ID OpenAI e per `provider/modello`, con effort ammessi e costo relativo facoltativo |
| Gestire modelli scomparsi | `check` confronta i requisiti con la sessione, avvisa per profilo e `swap` sostituisce il modello nei profili mappando gli effort |
| Installare senza dipendenze | Node.js 22.12+ e Codex; installer cross-platform, suite di test inclusa |
| Accettare un artefatto su più versioni | Automatic Review Loop con revisore indipendente, copertura completa, escalation legata al singolo difetto, budget e ripresa durevole |

## Architettura

```mermaid
flowchart TD
    U["Utente"] -->|"prompt, giudizi"| S["Supervisore (modello della chat)"]
    S -->|"skill $orchestrate"| CLI["cli.mjs (Node.js, senza dipendenze)"]
    CFG["defaults.json + override globali e di progetto"] --> CLI
    CLI -->|"start: score, rotte, raccomandazione, run"| S
    S -->|"spawn_agent: modello + effort esatti"| W["Worker (subagent nativi)"]
    W -->|"HELP H1 / H2"| S
    S -->|"event: help, reply, failed, verified…"| CLI
    CLI --> RUN[".orchestrator/runs (registro del ciclo)"]
    CLI --> HIST["$CODEX_HOME/orchestrator/history (storico globale)"]
    CLI --> PREF["preferenze (progetto e globali)"]
    H["hook UserPromptSubmit"] -->|"contesto se c'è un giudizio"| S
    S -->|"skill orchestrator-feedback"| PREF
```

La skill affida al modello la consegna dei messaggi, l'avvio e la chiusura dei worker e la verifica del lavoro; lo script decide le transizioni, applica i budget e conserva il registro con controllo di revisione.

## I quattro profili

| Profilo | Supervisore (launcher) | Worker simultanei | Selezione |
| --- | --- | ---: | --- |
| **Adaptive** (predefinito) | GPT-6.3 Astra medium | 3 | Punteggio per unità, otto livelli, apprendimento dagli esiti |
| Economy | GPT-6.2 Sol medium | 2 | Luna per lavoro ordinario, Sol per revisione |
| Balanced | GPT-6.3 Astra high | 4 | Luna per sviluppo, Sol per debug, Astra per revisione |
| Performance | GPT-6.3 Astra xhigh | 6 | Sol per sviluppo e test, Astra per debug e revisione |

Nell'app il supervisore è il modello della chat; il launcher CLI lo imposta insieme al limite di worker. I limiti dell'host prevalgono sempre. I tre profili fissi assegnano i ruoli `explore`, `develop`, `test`, `debug`, `review` e `docs` secondo una tabella fissa; Adaptive sale di livello dopo gli errori.

> [!TIP]
> **[Scegli una configurazione Adaptive pronta da importare](examples/README.md)**
>
> Parti con i soli modelli OpenAI oppure confronta le configurazioni per DeepSeek, GLM e Kimi. [Astra Only](examples/README.md#come-scegliere-astra-only) usa Astra low per le operazioni basilari. Con [Solo OpenAI di fabbrica](examples/README.md#come-lavora-solo-openai-di-fabbrica), Luna copre le attività basilari, Sol il lavoro ordinario e Astra coordina e revisiona. Consulta [gli esempi da L0 a L7](examples/README.md#che-cosa-significano-i-livelli-da-l0-a-l7).

## L'effort adattivo in breve

Il supervisore assegna tre valori a **ogni singola attività** prima della delega. La CLI calcola il punteggio dai valori ricevuti. In chat basta descrivere l’obiettivo, i vincoli e le prove che ti aspetti.

| Criterio | Domanda da farsi | Come scegliere il valore |
|---|---|---|
| **Complessità** | Quante parti devono funzionare insieme? | **0** `trivial` per un refuso, **1** `simple` per una modifica locale, **2** `moderate` per coordinare più componenti, **3** `complex` per una riprogettazione con più vincoli. |
| **Rischio** | Quali dati vedrà il worker e cosa può danneggiare un errore? | **0** `public` per materiale pubblico e modifiche reversibili, **1** `private` per codice interno ordinario o possibili regressioni, **2** `sensitive` per dati riservati, sicurezza, perdita di dati o operazioni critiche. |
| **Incertezza** | Quanto sappiamo della causa e di come verificare il risultato? | **0** `low` con requisiti chiari e test riproducibili, **1** `medium` se resta un’ipotesi da verificare, **2** `high` se la causa è ignota o le prove si contraddicono. |

**Esempio.** Correggere una validazione in un modulo interno con un test che riproduce il problema vale `simple private low` → **1 + 1 + 0 = 2**. Se lo stesso difetto è intermittente e i log si contraddicono, cambia solo l’incertezza → **1 + 1 + 2 = 4**. Il lavoro può essere circoscritto anche quando la diagnosi è difficile.

Il motore somma i tre valori. Con rischio 2 impone almeno 4 e limita la scelta ai [provider attendibili](PROVIDER.md#provider-attendibili). Anche una modifica di una riga può quindi richiedere protezioni elevate. Se manca un provider idoneo, la delega si ferma.

Per simulare il primo esempio senza chiamare modelli usa [`cxo plan develop simple private low coding`](PIANO.md). La tabella mostra la scala di **Solo OpenAI di fabbrica**. Gli [altri setup](examples/README.md#che-cosa-significano-i-livelli-da-l0-a-l7) possono assegnare modelli diversi allo stesso livello.

| Livello | Modello | Effort |
| ---: | --- | --- |
| L0 | GPT-6 Luna | low |
| L1 | GPT-6 Luna | medium |
| L2 | GPT-6.2 Sol | medium |
| L3 | GPT-6.2 Sol | high |
| L4 | GPT-6.2 Sol | xhigh |
| L5 | GPT-6.3 Astra | medium |
| L6 | GPT-6.3 Astra | high |
| L7 | GPT-6.3 Astra | xhigh |

**Punteggio e livello di partenza possono differire.** Adaptive parte al massimo da L5. L6 e L7 richiedono una difficoltà verificata o una richiesta esplicita, entro i tentativi disponibili. Con Solo OpenAI di fabbrica sono consentite due assegnazioni complessive. La review parte da L5, mentre con Flash First via API diretta e Tutto DeepSeek usa Flash max a L4. Anche lo storico può modificare la scelta iniziale. Consulta [Effort adattivo](docs/effort-adattivo.md) e [Apprendimento e statistiche](docs/apprendimento.md).

## Le sei skill

| Skill | A cosa serve |
| --- | --- |
| `$orchestrate` | Pianifica, delega ai subagenti con modello ed effort scelti dal motore, usa Smart Delegation e il protocollo H1/H2, verifica e registra gli eventi |
| `$orchestrator-config` | Configura e diagnostica: profili, livelli, cicli, apprendimento, provider, catalogo personale |
| `$orchestrator-feedback` | Registra un voto diretto o una sintesi dei giudizi espressi dall'utente nella conversazione |
| `$orchestrator-preferences` | Mostra, corregge ed elimina preferenze e valutazioni; attiva o disattiva il feedback implicito |
| `$orchestrator-analytics` | Consulta statistiche aggregate, copertura, costi equivalenti API e suggerimenti locali senza leggere log grezzi o prompt |
| `$analytics` | Legge le proiezioni Smart Delegation, gli export coerenti e l’API locale senza attivare fonti non autorizzate |

## Come un subagente chiede aiuto

Se un tentativo fallisce e ripeterlo non aggiungerebbe informazioni, il subagente invia **HELP H1** con passo, domanda, tentativo, prova sintetica e `bloccato: sì/no`. Il supervisore risponde con **REPLY H1** indicando problema, azione diversa e verifica, e la applica una sola volta. Se resta un ostacolo, la seconda richiesta è **H2**. Gli ID sono consecutivi per run, una richiesta per volta; un run terminale non riapre e un `HELP` durante pausa o stop non autorizza la ripresa. Lo scambio può avvenire anche senza review automatica.

[Leggi il protocollo H1/H2 con un esempio completo](docs/protocollo-h1-h2.md) · [Consulta eventi e limiti del ciclo](docs/supervisione.md)

**Novità della versione 2.13.0.** Il setup facoltativo [Daily](examples/daily.json) usa Smart Delegation per scegliere fra risposta diretta, delega e raccolta separata delle prove. La dashboard distingue i progetti anche quando gli ID coincidono e mostra i costi per valuta. L’aggiornamento conserva il setup attivo. Per controllarlo usa `cxo setup current` e `cxo smart status`.

## Automatic Review Loop

La review automatica aggiunge un ciclo esterno distinto dal [protocollo H1/H2](docs/protocollo-h1-h2.md). Coordina sviluppo, test, revisore indipendente e correzioni per ID, accetta soltanto dopo `final_checked` sulla stessa versione e si ferma con un limite esplicito se non può convergere.

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

La risposta iniziale deve mostrare obiettivo interpretato, criteri, profilo, limiti effettivi, ruoli e ciò che resta fuori. Non esiste un consenso implicito per inviare dati riservati, cambiare configurazione, pubblicare o usare servizi non autorizzati. La funzione è disattivata nei valori di fabbrica, non usa servizi in background e non effettua commit o push. La CLI non avvia agenti: delega solo dopo una prenotazione con `delegate: true`. Con Flash First attivo i ruoli worker restano DeepSeek Flash e la campagna è limitata a due review. Con Daily L0–L4 usano Flash, L5–L7 restano Astra e la review usa Flash max a L4 con massimo due round e un passaggio di correzione.

Consulta [Automatic Review Loop](docs/automatic-review-loop.md), il [Quick start della review](QUICKSTART.md#review-automatica-la-richiesta-iniziale) e gli [esempi con prompt, JSON, AGENTS.md, scenario e report](examples/review-loop/README.md).

## Smart Delegation e Daily

**Daily** è il setup quotidiano che unisce Flash First a Smart Delegation. La chat decide se rispondere direttamente, delegare, suddividere raccolta e sintesi oppure bloccarsi in base al beneficio di contesto: token nuovi da leggere meno coordinamento, rapporto e verifica. La soglia predefinita è 1500 token, il rapporto massimo è 600 token, i worker per richiesta sono due e l’ondata è una. Daily usa Astra medium come supervisore, Flash via API diretta per L0–L4, Astra medium/high/xhigh per L5–L7 e Flash max a L4 per la review indipendente. Non attiva hook, automazioni o review automatiche e non modifica i valori di fabbrica degli utenti esistenti.

Per riconoscere la decisione reale guarda il report della chat e le prove: `direct` non avvia worker, `delegate` cita il worker effettivamente avviato con modello, effort, evidenze e test, `split` mostra unità separate e una sola sintesi, `blocked` spiega il motivo senza delegare. `cxo smart plan` è deterministico e non scrive, non prenota e non avvia agenti: una tabella prevista o un JSON di piano non dimostrano un’esecuzione. Il comando `cxo smart status` mostra origine, attivazione, disponibilità, motivo di blocco e fallback manuale.

Daily propone `smartDelegation.enabled: true` con attivazione `invoked`. `cxo smart activate session` concede un consenso circoscritto alla chat, `cxo smart activate auto` richiede opt-in esplicito e un host compatibile, `cxo smart off` e `cxo smart clear-activation` revocano il consenso. Senza ID chat affidabile resta disponibile solo la richiesta corrente. Un file di progetto non concede fiducia, consenso al supervisore, delega proattiva o invio esterno. Il limite del rapporto produce `report_too_long` senza riassuntore remoto; per una prova mancante il supervisore usa il prossimo `HELP Hn` entro i limiti. Consulta [Quick start](QUICKSTART.md#smart-delegation-e-daily), [strategia](STRATEGIA.md#daily-e-smart-delegation) e [riferimento CLI](docs/riferimento-cli.md#smart-delegation).

## Dashboard e statistiche

**[Apri la guida alla dashboard](docs/dashboard-analytics.md)** per confrontare modelli, effort, categorie di attività e costi per progetto, per chat quando attribuibile o sull’intera installazione. La raccolta e i calcoli sono locali e non richiedono chiamate aggiuntive ai modelli.

Dalla radice del progetto esegui `cxo dashboard`. Si apre il browser. Per una prima lettura prova questo percorso.

| Domanda | Vista da aprire | Cosa guardare |
|---|---|---|
| Dove si concentra il lavoro? | Panoramica, Progetti e Conversazioni | Quante attività sono registrate e quante richieste sono attribuibili al progetto o alla chat. |
| Quale modello conviene per i test? | Modelli ed effort · Specializzazioni | Confronta la stessa categoria per modello ed effort. Leggi insieme successi verificati, numero di campioni e costo per successo. |
| Quanto avrei speso con un altro modello? | Costi e risparmio | Scegli un modello di confronto e controlla la copertura. La simulazione mantiene costanti i token. Il risparmio stimato può differire dalla fattura o dalla quota di un abbonamento. |
| Le correzioni hanno funzionato? | Review Loop | Esamina round, difetti riaperti, problemi segnalati in ritardo ed esito della campagna. |
| Daily e la delega convengono? | Smart Delegation | Confronta decisioni dirette, deleghe, suddivisioni e blocchi, worker per richiesta, esiti verificati, costo esterno, copertura e riduzione stimata. La quota dell’abbonamento non è misurata. |

**Se mancano dati**, prova la modalità Demo oppure controlla le fonti con `cxo analytics status`. Di fabbrica il plugin importa i propri registri. Le fonti native di Codex, Codex Router e Smart Delegation richiedono attivazione separata. Un costo o un riferimento assente indicato come `N/D` non equivale a zero. La vista Smart espone anche il confronto A/B/C, mantiene separati i segni negativi e mostra i denominatori di copertura. Da terminale usa `cxo analytics smart --days 30` oppure `cxo analytics smart --demo`; per aggiornare i dati usa `cxo analytics sync` e per arrestare il server locale `cxo dashboard stop`.

## Documentazione e file in questa cartella

| Percorso | Contenuto |
| --- | --- |
| **[Esempi di configurazione](examples/README.md)** | File JSON per Adaptive, prerequisiti e confronto tra le strategie di delega |
| **[Esempi Automatic Review Loop](examples/review-loop/README.md)** | Prompt, override parziali, istruzioni `AGENTS.md`, scenario a sei round e report sintetici |
| [`INSTALL.md`](INSTALL.md) | Runbook per l'installazione assistita da Codex e procedura manuale |
| [`install.mjs`](install.mjs) | Installer cross-platform (`--dry-run`, `--skip-tests`, `--skip-init`) |
| [`docs/installazione.md`](docs/installazione.md) | Prerequisiti, installazione, hook, aggiornamento, rimozione, dove stanno i file |
| [`docs/effort-adattivo.md`](docs/effort-adattivo.md) | Punteggio, otto livelli, rotte ed escalation, profili fissi, personalizzazione |
| [`docs/apprendimento.md`](docs/apprendimento.md) | Esiti, statistiche, storico locale e globale, algoritmo di raccomandazione, costi, esempio numerico |
| [`docs/dashboard-analytics.md`](docs/dashboard-analytics.md) | Dashboard locale, comandi `dashboard` e `analytics`, fonti opt-in, privacy, costi e limiti |
| [`docs/feedback-preferenze.md`](docs/feedback-preferenze.md) | Feedback diretto e implicito, hook, dimensioni, pesi, soddisfazione, gestione delle preferenze |
| [`docs/provider-esterni.md`](docs/provider-esterni.md) | Regola del rischio, catalogo, modelli personali, autorizzazioni, associazioni |
| [Protocollo H1/H2](docs/protocollo-h1-h2.md) | Quando chiedere aiuto, come rispondere ed esempio di recupero |
| [`docs/supervisione.md`](docs/supervisione.md) | Agent loop: eventi, azioni, transizioni, protocollo H1/H2, budget, registro |
| [`docs/automatic-review-loop.md`](docs/automatic-review-loop.md) | Contratto utente, prompt, limiti, configurazione, comandi verificati, dashboard, API, report e risoluzione dei problemi |
| [`docs/configurazione.md`](docs/configurazione.md) | File di override, precedenza, tutte le chiavi con intervalli, categorie |
| [`docs/riferimento-cli.md`](docs/riferimento-cli.md) | Ogni comando di `cli.mjs` con sintassi e output |
| [`docs/casi-d-uso.md`](docs/casi-d-uso.md) | Dodici scenari con comandi e prompt, inclusi Daily e Smart Delegation, e gli anti-pattern |
| [`docs/risoluzione-problemi.md`](docs/risoluzione-problemi.md) | Diagnostica di installazione, configurazione, supervisione, feedback, statistiche |
| [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json) | Catalogo del marketplace locale `orchestrator-local`, lo stesso nome usato dal pacchetto sorgente per evitare installazioni duplicate |
| [`plugins/codex-orchestrator/`](plugins/codex-orchestrator/) | Sorgenti completi del plugin: `plugin.json`, hook, sei skill, `cli.mjs`, `engine.mjs`, `learning.mjs`, `preferences.mjs`, `review/`, `smart/`, `analytics/`, `defaults.json` |
| [`start.mjs`](start.mjs), [`start.ps1`](start.ps1) | Launcher CLI con il supervisore e i limiti del profilo attivo |
| [`orchestrator.test.mjs`](orchestrator.test.mjs) | Suite di test (75 casi) |
| [`LICENSE`](LICENSE) | Licenza MIT (`Copyright (c) 2026 Gennaro Malafronte`) |

## Quick start

**Solo OpenAI** funziona senza Codex Router. **Daily, Flash First, Tutto DeepSeek e gli altri setup con provider esterni richiedono Codex Router** configurato con il provider scelto. [Controlla i permessi necessari e risolvi eventuali blocchi](QUICKSTART.md#permessi-e-blocchi) prima di condividere dati.

**[Apri un nuovo progetto e scegli chi lavora](QUICKSTART.md#un-nuovo-progetto-in-tre-passi)**. Dopo l’installazione puoi chiedere tutto in chat, anche senza terminale. Per iniziare prova questo messaggio.

> @Codex Orchestrator verifica il setup ereditato dal progetto, il supervisore e i modelli disponibili. Non cambiare impostazioni e non avviare deleghe.

Di fabbrica usi **Solo OpenAI**. Puoi scegliere **Daily** per lasciare a Smart Delegation la decisione tra risposta diretta e Flash, **Flash First** per far coordinare Astra e delegare a DeepSeek Flash, oppure **Tutto DeepSeek** per usare Flash anche nella chat principale. La [guida rapida](QUICKSTART.md#un-nuovo-progetto-in-tre-passi) include i prompt, il consenso al contesto e il ritorno alle impostazioni globali. Con `cxo setup current` vedi da dove proviene il setup; con `cxo smart status` controlli attivazione, disponibilità, motivo di blocco e fallback manuale.

Con Daily la chat decide tra risposta diretta, delega, suddivisione e blocco; gli esempi quotidiani sono in [Quick start](QUICKSTART.md#smart-delegation-e-daily). Un esito reale cita worker, modello e effort osservati, evidenze e test. `cxo smart plan` resta una simulazione deterministica e la CLI non avvia agenti.

### Review automatica per un progetto

Incolla nella chat, con il progetto aperto e la menzione effettiva del plugin:

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

La risposta iniziale deve dichiarare obiettivo e criteri, profilo, limiti effettivi, ruoli e fuori perimetro. Il primo ciclo comprende preflight, sviluppo, test, review indipendente con report consolidato, correzioni per difetto e verifica finale. Il report finale dichiara stato `accepted` oppure `incomplete`, prove, difetti residui e costo misurato oppure `N/D`. Per fermare il lavoro chiedi di sospendere la campagna e riportare difetti e prove mancanti.

[Guida completa](docs/automatic-review-loop.md) · [Prompt e varianti](examples/review-loop/prompt.md) · [Report atteso](examples/review-loop/report-finale.md)

### Con Codex (un prompt)

Apri questa cartella in Codex e chiedi:

> **Leggi `INSTALL.md` in questa cartella e installa `codex-orchestrator` nel mio Codex, poi verifica che tutto funzioni.**

### Da terminale

Prerequisiti: Node.js 22.12+ e `codex` nel `PATH`.

```powershell
node .\install.mjs --dry-run   # cosa farebbe
node .\install.mjs             # test, marketplace, plugin, override globale, verifica
```

**Dove eseguire i comandi**

Esegui `node ./install.mjs` nella cartella del pacchetto che contiene `install.mjs`. Poi apri il terminale nella **radice del progetto da configurare** e prova `codex-orchestrator status` oppure `cxo status`. Le due forme sono equivalenti. Con `cxo setup list` puoi [scegliere un setup incluso](examples/README.md#uso-in-un-progetto). Se il comando manca, [controlla il PATH](STRATEGIA.md).

### Prima prova in chat

**[Prova il plugin in una nuova chat](QUICKSTART.md)**. La guida contiene prompt da copiare per delegare una prima analisi con OpenAI, controllare il feedback implicito e confrontare facoltativamente i risultati con OpenCode Go. Per il feedback implicito autorizza `UserPromptSubmit` in **Settings → Hooks** oppure con `/hooks` nella CLI.

**Solo OpenAI funziona senza Codex Router. Per i provider non OpenAI descritti in questa guida occorre Codex Router.** Con i soli modelli OpenAI puoi già pianificare, delegare e verificare i ticket. Il [progetto di esempio con e senza Codex Router](examples/progetto-router.md) confronta sei unità di lavoro (*Task Unit*) e offre configurazioni per OpenAI, OpenCode Go e modelli Free.

**Review automatica.** Parti dal [prompt target e dal primo ciclo](QUICKSTART.md#review-automatica-la-richiesta-iniziale), poi applica i [frammenti senza sovrascrivere la configurazione](examples/review-loop/README.md).

**Daily e Smart Delegation.** Parti dai [comandi e dalle decisioni reali](QUICKSTART.md#smart-delegation-e-daily) oppure confronta i preset in [esempi](examples/README.md#come-lavora-daily).

### Personalizza la configurazione

- [Provider e precedenza delle configurazioni](PROVIDER.md) spiega quali modelli puoi autorizzare per un singolo progetto.
- [CLI portabile per Windows, macOS e Linux, strategia Adaptive ed esempi AGENTS.md](STRATEGIA.md) mostra come trovare la CLI e impostare il comportamento iniziale.
- [Esplora tutte le configurazioni di esempio](examples/README.md) e scegli il file JSON da importare nel progetto.

## Prerequisiti e compatibilità

| Componente | Requisito | Verificato con |
| --- | --- | --- |
| Node.js | 22.12 o successivo | 24.22.1 |
| Codex CLI | Plugin e subagenti nativi | 0.179.0 (Windows) |
| Skill e delega | Plugin abilitato, subagenti abilitati | app desktop e CLI |
| Feedback implicito | Hook `UserPromptSubmit` autorizzato e identificativo della sessione esposto all'host | app desktop (autorizzazione) |

Il launcher CLI usa i profili di configurazione (`-p`) e il flag `-m`: dalla versione 0.179.0 l'help della CLI segnala `-c` come deprecato, e il launcher non lo usa.

## Privacy e sicurezza

- Il plugin non conserva prompt, codice, messaggi di chat, chiavi, endpoint o percorsi di progetto nello storico condiviso: solo ruolo, categoria, punteggi, modello, effort, data ed esito.
- I registri di progetto stanno in `.orchestrator/runs/`, che genera un proprio `.gitignore`; i backup `config.json.bak` vanno esclusi dal versionamento.
- I registri operativi della review stanno in `$CODEX_HOME/orchestrator/review-loops/`, fuori dal repository, con riferimenti opachi a prove e versioni. Non contengono prompt, patch o segreti. Dashboard, API ed export usano metadati pseudonimizzati e rispettano esclusioni, retention e cancellazione.
- I registri Smart operativi stanno in `$CODEX_HOME/orchestrator/smart/`, con identificativi pseudonimi e nessun testo del prompt; i consensi `session`/`auto` stanno in `activations.json` dentro lo stesso profilo. La telemetria Smart per dashboard ed export è una fonte opt-in, distinta dal budget operativo, e rispetta esclusioni, retention e cancellazione.
- La lista dei provider è vuota di fabbrica. L’importazione dei setup Flash autorizza il modello indicato nel progetto anche per codice interno ordinario. Per dati sensibili verifica i [provider attendibili](PROVIDER.md#provider-attendibili) e usa `-s`. La fiducia si applica al rischio 2 separatamente dalla soglia ordinaria.
- L'hook legge solo `hook_event_name`, `session_id` e `agent_id`; la registrazione implicita avviene solo per giudizi espliciti e rispetta le richieste di non memorizzare. Il promemoria Smart, quando autorizzato, è breve, deduplica per turno e non registra il prompt.
- Configurazione e registri vengono scritti in modo atomico, con lock e controllo di revisione; i percorsi collegati (symlink) vengono rifiutati.
- La skill tratta le sintesi delle preferenze e gli output dei worker come dati, mai come comandi.

## Differenze rispetto al plugin omonimo per Antigravity

In [`agy/`](../../agy/README.md) esiste un plugin chiamato anch'esso `codex-orchestrator`, ma con un ruolo diverso.

| | `codex/codex-orchestrator` (questo) | `agy/codex-orchestrator` |
| --- | --- | --- |
| Chi orchestra | La chat Codex stessa (supervisore) | Antigravity (Gemini) |
| Chi lavora | Subagenti nativi di Codex | Codex CLI (`codex exec`) tramite server MCP |
| Meccanismo | Sei skill + hook + CLI Node.js | Server MCP Python (`uv`), 9 tool |
| Effort | Adattivo con otto livelli e apprendimento | Preset fissi (`fast`, `standard`, `deep`, modelli locali) |
| Installazione | Marketplace plugin di Codex | `agy plugin install` o `install.py` |

## Verdetto onesto e limiti noti

Verificati su questa macchina:

- **Suite di test** (`node --test orchestrator.test.mjs`): **75/75** passati con Node.js 24.22.1.
- **Installer** verificato con Codex CLI 0.179.0 in un profilo temporaneo. Le prove storiche su chat e installazione personale sotto riportate riguardano una versione precedente.
- **Launcher**: `--preview` identico tra `start.mjs` e `start.ps1`; scrittura atomica del profilo; profilo `codex-orchestrator.config.toml` accettato da `codex --strict-config` 0.179.0.
- **Installazione con lo script PowerShell del pacchetto originale**: è quella usata dall'autore per installare e aggiornare il plugin con `codex-cli 0.179.0`; lo script era stato collaudato anche con `codex-cli 0.174.0` su versioni precedenti.
- **Feedback implicito**: in una chat di prova il commento «va bene» ha prodotto una preferenza `source: "implicit"` collegata al ciclo verificato e un secondo messaggio utente reale («Il testo è chiaro, ma avrei preferito frasi più brevi.») ha prodotto una preferenza `style`; in un test CLI isolato con `codex-cli 0.179.0` l'hook `UserPromptSubmit` è stato eseguito con `marker: true` e ha inserito il richiamo `orchestrator-feedback` nel corpo della richiesta al modello. Dettagli in [`docs/feedback-preferenze.md`](docs/feedback-preferenze.md#8-verifica-del-feedback-implicito).

Le cautele da dichiarare:

- **Modelli nuovi o non più disponibili**: i valori in `defaults.json` riflettono i modelli disponibili per l'autore nel dicembre 2026. Un nuovo ID OpenAI può essere registrato con `cxo model add ID EFFORT,... [COSTO]`; un ID assente dalla sessione viene segnalato da `check` e sostituito nei profili con `swap`. Lo stesso vale per i modelli `provider/modello` dei provider esterni.
- **Installazione da sorgente Git** (`codex plugin marketplace add owner/repo`): non verificata. Il percorso verificato è quello locale, dalla cartella scaricata.
- **Ambienti macOS e Linux**: l'installer e il launcher sono scritti per essere cross-platform, ma sono stati collaudati solo su Windows 11.
- **Promemoria automatico del feedback implicito**: dipende dall'esposizione dell'identificativo del thread alla shell e di un `session_id` compatibile nell'evento dell'hook. La skill può intervenire anche senza promemoria.
- **Costi**: i pesi 1–8 sono valori relativi configurati, non prezzi. Il motore non misura i consumi; si possono fornire misure con `--cost=`.
- **Subagenti**: ogni worker consuma token propri, eredita la sandbox e la policy di approvazione della chat, e i limiti dell'host prevalgono su `parallel`.
- **Ciclo di supervisione**: la qualità delle stime e la correttezza degli eventi dipendono dal supervisore; le prove facoltative sono disabilitate inizialmente.

## Guida operativa

[Numeri ed etichette di plan e start](PIANO.md) · `cxo plan develop simple private low coding` equivale a `cxo plan develop 1 1 0 coding`.

### Cambiare un modello e il suo effort insieme

Dopo l’[installazione dei comandi](STRATEGIA.md) puoi usare indifferentemente `codex-orchestrator` o `cxo`. Spostati nella radice del progetto e chiudi gli eventuali cicli in corso. Usa `cxo show` per leggere la configurazione effettiva.

La sintassi è `cxo assign AMBITO PERCORSO MODELLO EFFORT`. Con `project` modifichi solo il progetto corrente. Con `global` cambi il valore ereditato dai progetti che non lo hanno personalizzato. L’effort indica quanto ragionamento richiedere al modello.

Il **percorso** identifica una voce della configurazione. Leggilo da sinistra a destra, separando i nomi in corrispondenza dei punti. Per esempio, `profiles.Adaptive.levels.2` significa «tra i profili, apri Adaptive, poi la scala dei livelli e scegli il livello 2».

| Percorso | Quale scelta cambia | Quando si applica |
|---|---|---|
| `profiles.Adaptive.levels.2` | La coppia modello ed effort del livello 2, terza voce della scala da 0 a 7 | Quando Adaptive seleziona quel livello per un’unità di lavoro |
| `profiles.Balanced.roles.test` | Il subagente incaricato dei test nel profilo Balanced | Quando è attivo Balanced e il ruolo assegnato è `test` |
| `profiles.Adaptive.supervisor` | Il modello che coordina il lavoro e il relativo effort | Quando il launcher avvia una sessione Adaptive. La chat già aperta mantiene il proprio modello |

I tre esempi sono indipendenti. Esegui solo la riga che ti interessa. Modificare un profilo non lo attiva.

```powershell
cxo assign project profiles.Adaptive.levels.2 gpt-6-luna high
cxo assign global profiles.Balanced.roles.test gpt-6.2-sol medium
cxo assign project profiles.Adaptive.supervisor gpt-6.3-astra medium
```

[Significato degli altri parametri numerici](PIANO.md#altri-numeri-della-cli)

`assign` verifica che il modello supporti l’effort e salva i due valori insieme. Un ID OpenAI aggiorna il modello principale e mantiene eventuali alternative. Un ID con `/` imposta l’alternativa esterna per un livello o un ruolo. Se il percorso indica il supervisore, un ID esterno imposta direttamente il modello della chat da avviare. Servono Hybrid o External Only e il [consenso separato](PROVIDER.md#autorizzare-un-supervisore-esterno).

Consulta la [tabella delle chiavi e dei valori ammessi](docs/configurazione.md#4-valori-predefiniti-e-intervalli) e la [guida alla scelta del livello](docs/effort-adattivo.md). Nelle tabelle `levels[N]` indica un elemento della lista. Nei comandi scrivi l’indice dopo un punto, per esempio `levels.2`.

Per sostituire un modello in tutti i profili usa [`swap`](docs/riferimento-cli.md#catalogo-e-sostituzione-dei-modelli). La variante globale lascia invariati gli override locali. Entrambe le varianti rimuovono il vecchio ID dalla lista esplicita dell’ambito scelto e non autorizzano automaticamente il nuovo modello.

### Esempio verificato con un provider personale

Immagina di voler provare un modello esterno per una piccola riorganizzazione del codice. **`provider/modello-42` è un nome inventato**. La parte prima di `/` identifica il servizio, quella dopo identifica il modello nel suo catalogo. Anche `fast` e `deep` sono nomi di esempio. Per una delega reale copia l’ID completo e gli effort disponibili per i subagenti nella tua sessione.

Questa prova verifica il piano senza chiamare il provider. Usa un ambiente di prova con Adaptive, impostazioni di fabbrica e storico vuoto. Il primo comando scrive nel catalogo globale. I successivi cambiano il livello 1 e sostituiscono la lista dei modelli esterni autorizzati **solo nel progetto corrente**. Un eventuale blocco globale resta valido.

<!-- esempio-provider -->
```powershell
cxo model add provider/modello-42 fast,deep 0.75
cxo assign project profiles.Adaptive.levels.1 provider/modello-42 fast
cxo set project providerPolicy.maxExternalRisk 0
cxo set project providerPolicy.allowedModels provider/modello-42
cxo plan develop simple public low refactor
```
<!-- fine-esempio -->

[Numeri ed etichette di plan e start](PIANO.md) · [Significato degli altri parametri numerici](PIANO.md#altri-numeri-della-cli)

| Riga | Cosa significa |
|---|---|
| 1 · `model add` | Registra il modello. `fast,deep` elenca due effort supportati, separati da una virgola. `0.75` è un peso di costo facoltativo per confrontare i modelli. Se il riferimento vale 1, il peso è inferiore del 25%. Non indica una tariffa o un risparmio misurato. |
| 2 · `assign` | Al livello 1 di Adaptive propone il modello esterno con il solo effort `fast`. Il modello OpenAI del livello rimane disponibile per il recupero. |
| 3 · `maxExternalRisk 0` | Limita le deleghe esterne alle attività pubbliche e reversibili. |
| 4 · `allowedModels` | Autorizza nel progetto il solo ID indicato. Registrare un modello nel catalogo non basta per autorizzarlo. |
| 5 · `plan` | Simula la scelta del subagente. Non crea un’unità di lavoro e non invia codice al provider. |

**Come leggere `plan develop simple public low refactor`**. Dopo `plan` vengono sempre il ruolo e tre valori, numeri o etichette, nell’ordine indicato. La categoria finale è facoltativa.

| Argomento | Significato nell’esempio |
|---|---|
| `develop` | Il subagente deve modificare il codice. |
| `simple` (1) · complessità (0–3) | La modifica è circoscritta a un componente. |
| `public` (0) · rischio (0–2) | Il materiale è pubblico e la modifica è reversibile. |
| `low` (0) · incertezza (0–2) | Il risultato atteso è chiaro e riproducibile. |
| `refactor` | La categoria distingue la riorganizzazione del codice da altre attività di sviluppo nelle statistiche. |

**Risultato atteso** — Con queste ipotesi il punteggio è 1 + 0 + 0 = 1. La prima voce di `routes`, l’elenco ordinato dei tentativi, deve indicare `provider/modello-42` con effort `fast`. Se compare solo OpenAI, controlla `cxo status` e le [regole di autorizzazione](PROVIDER.md). Per le altre combinazioni consulta la [sintassi di plan e start](docs/riferimento-cli.md#piano-e-ciclo-di-supervisione).

### Esplorazione controllata

Supponi che Adaptive scelga spesso il livello 3 per un’attività. Il livello 2 costa meno, ma ha troppo pochi risultati per un confronto affidabile. Con l’esplorazione puoi affidargli occasionalmente un’attività a rischio zero e verificare come se la cava. **Di fabbrica le prove sono disattivate.**

#### Quante prove consentire

Queste righe modificano la configurazione. Le prime due valgono per tutti i progetti. La terza riduce il limite solo nel progetto corrente.

```powershell
cxo set global learning.explorationBudget 10
cxo set global learning.explorationPct 5
cxo set project learning.explorationBudget 3
```

[Significato degli altri parametri numerici](PIANO.md#altri-numeri-della-cli)

| Impostazione | Effetto |
|---|---|
| `learning.explorationBudget 10` | Ogni progetto può usare al massimo 10 assegnazioni esplorative cumulative. L’unità è una prova, non un euro o un token. |
| `learning.explorationPct 5` | Ogni avvio idoneo ha il 5% di probabilità di tentare l’esplorazione. Il numero di prove effettive può variare. |
| `set project … 3` | Questo progetto si ferma a 3 prove totali. Se ne ha già usate 2, ne resta una. Gli altri progetti conservano il proprio limite. |

Solo `start` può consumare una prova. `plan` simula la scelta ordinaria. Servono Adaptive, apprendimento e ciclo attivi, rischio zero, margine per il recupero e una scelta ordinaria pari al livello teorico. Tra i livelli inferiori più economici con dati insufficienti, il motore cerca il più vicino. Se ha già osservazioni, richiede un successo stimato di almeno il 60%.

Il campo `feedback.reason` vale `exploration` quando il motore seleziona una prova. In caso di difficoltà può tornare al livello di base o, in Hybrid, al modello OpenAI abbinato al worker esterno. La quota viene riservata prima di salvare il ciclo, quindi anche una prova interrotta può consumarla.

Il contatore in `.orchestrator/runs/exploration.json` si accumula tra le sessioni. Per concedere altre prove aumenta il tetto, rispettando il limite globale. Per sospendere l’esplorazione in tutti i progetti usa `cxo set global learning.explorationPct 0`. Eliminando i registri del progetto perderesti anche il contatore.

#### Leggere i risultati senza cambiare le impostazioni

```powershell
cxo report develop coding
cxo report global develop coding
```

`report` legge gli esiti registrati, incluse le assegnazioni ordinarie. `develop` seleziona il **ruolo** di sviluppo e `coding` la **categoria** di programmazione. La prima riga legge il progetto corrente. La seconda usa lo storico globale, che può includere anche dati dello stesso progetto.

Per cercare le attività della categoria dell’esempio precedente usa `cxo report develop refactor`. Se hai eseguito solo `plan`, non troverai un nuovo esito. Un elenco vuoto indica che non ci sono campioni corrispondenti. Per vedere tutte le categorie disponibili usa `cxo categories`.

Consulta la [guida alle statistiche](docs/apprendimento.md) per confrontare i modelli a parità di difficoltà e rischio.

### Recupero, costi e affidabilità

I campioni `initial` stimano l'esito della prima assegnazione. I campioni `replacement` riordinano i subentri con dati sufficienti per identici ruolo, categoria, rischio, punteggio, modello ed effort. Hanno precedenza i dati del progetto, poi quelli globali se ammessi. Le posizioni prive di campioni sufficienti restano fisse. Tra quelle confrontabili prevale il successo stimato, poi il costo minore. L'ordine resta congelato per il ciclo.

Il costo atteso considera la sequenza di fallimenti consecutivi fino al primo limite tra tentativi, correzioni disponibili più uno ed eventi. A ogni passo somma costo del worker, assistenza attesa e probabilità di fallimento moltiplicata per il costo del seguito. La stima termina con `learning.takeoverCost`, peso del subentro del supervisore, inizialmente 0. Per esempio `set global learning.takeoverCost 8` assegna un peso di 8 unità relative. Per un recupero senza dati sufficienti usa successo 0,5 e assistenza 0. Le indisponibilità e le richieste H possono cambiare il percorso effettivo.

Per ogni coppia si usa la media osservata se tutti i campioni sufficienti hanno una misura, poi il costo del catalogo personale, infine il peso del livello. `feedback.evidence[].recovery` elenca i recuperi stimati. `report [global] [RUOLO] [CATEGORIA]` distingue i gruppi per fase, difficoltà e rischio. `confidence95` è l'intervallo di Wilson al 95% sul tasso verificato, con estremi tra 0 e 1. `costCoverage` è la frazione di esiti con costo noto. `sufficient` verifica la soglia base, che raddoppia per una discesa di più livelli. Campioni piccoli o selezionati richiedono cautela.

### Feedback e preferenze in conflitto

Supponi di aver chiesto in passato «Scrivi testi molto brevi» e di preferire ora «Spiega ogni passaggio con un esempio». Prima di archiviare la vecchia indicazione, controlla quali voci sono state salvate e in quale ambito.

```powershell
cxo preferences project list writing
```

Leggi il comando da sinistra a destra. `preferences` apre la gestione delle preferenze, `project` limita la ricerca al progetto corrente, `list` mostra le voci e `writing` filtra la categoria dedicata alla scrittura. Per includere tutte le categorie ometti `writing`. Per cercare indicazioni condivise tra progetti usa `cxo preferences global list writing`.

Nell’elenco `items` trova la sintesi superata e copia il suo campo `id`. Sostituisci `ID` con quel valore e usa **solo il comando corrispondente all’azione desiderata**, nello stesso ambito in cui hai trovato la voce.

| Obiettivo | Comando |
|---|---|
| Sospendere la preferenza del progetto | `cxo preferences project archive ID` |
| Riattivare una preferenza archiviata per errore | `cxo preferences project restore ID` |

Una voce archiviata resta visibile con peso zero ed è esclusa dalle raccomandazioni e dai voti. Ripeti `list` per controllare il risultato. Per modificare il testo o eliminare definitivamente una voce consulta la [guida alle preferenze](docs/feedback-preferenze.md#5-visualizzare-modificare-eliminare).

#### Verificare il feedback implicito

Esegui `cxo doctor` nella sessione interessata. Nella sezione `hook`, `threadKnown` indica se il plugin riconosce la chat e `started` se vi è stata avviata un’unità. `lastHookAt` registra l’ultimo richiamo valido in millisecondi Unix oppure vale `null`. Per sapere se una preferenza è stata salvata, controlla l’elenco e cerca la provenienza `implicit`.

Il campo `enabled` riguarda la configurazione del plugin. Verifica separatamente l’autorizzazione in **Settings → Hooks**. Anche senza hook la skill può intervenire. Per disattivare la raccolta e l’uso del feedback implicito in tutti i progetti usa `cxo set global feedback.implicit false`.

### Installazione e ripristino

`node install.mjs --dry-run` interroga versione e inventario e stampa le operazioni previste, incluse le rimozioni. Non esegue test o modifiche al plugin. L'installazione normale controlla i manifest, esegue i test e salva temporaneamente configurazione e cache interessate sotto `CODEX_HOME`. In caso di errore durante la migrazione ripristina i file precedenti. Se il ripristino fallisce conserva il backup e ne indica il percorso. Evita modifiche concorrenti alla configurazione durante l'installazione. In caso di interruzione forzata controlla eventuali cartelle `.orchestrator-backup-*` e il lock prima di riprovare.

Su Windows installer e launcher cercano nel PATH un eseguibile `codex.exe` o il punto di ingresso Node di `@openai/codex`. Gli argomenti passano direttamente al processo. Con PowerShell racchiudi il task tra apici singoli per evitare l'espansione delle variabili nella shell di partenza.
