# Configurazione

**Profilo** e **preset** rispondono a due esigenze diverse. Il profilo determina come vengono scelti i modelli per ogni incarico. Il preset applica più impostazioni insieme e può includere un profilo. Per esempio, `openai-only` e `daily` usano entrambi **Adaptive**, ma solo il secondo prevede anche worker esterni. **Smart Delegation** decide quando delegare e si può configurare separatamente.

[Parti dalla guida in chat](../GUIDA-IN-CHAT.md) se vuoi confrontare le opzioni prima di modificare i file.

Nei preset principali il profilo usa `supervisor: "follow-chat"`: a coordinare è sempre il modello della chat in uso e `recommendedSupervisor` suggerisce Astra medium soltanto a titolo informativo, senza cablarlo nel profilo. Per il comando `cxo`, il limite di avvio e i due esempi di AGENTS.md consulta la [guida operativa](../STRATEGIA.md).

Il plugin funziona senza alcuna configurazione: i valori predefiniti stanno in `plugins/codex-orchestrator/defaults.json` e tutto il resto è sovrascrivibile. La configurazione automatica copre profili, livelli di effort, cicli di supervisione, apprendimento e feedback; l'utente interviene solo sulle chiavi che vuole cambiare.

## 1. I due file di override

| Ambito | Percorso | Effetto |
| --- | --- | --- |
| Globale | `$CODEX_HOME/orchestrator/config.json` (predefinito `~/.codex/orchestrator/config.json`) | Vale per tutti i progetti della macchina. |
| Progetto | `.orchestrator/config.json` alla radice Git del progetto | Vale solo per quel repository. |

I file contengono solo le chiavi da cambiare, in JSON. Un file mancante equivale a `{}`. L'installer crea quello globale vuoto. Non inserire segreti ed escludere i backup dal versionamento.

```powershell
cxo init project     # crea .orchestrator/config.json con {} se manca
cxo init global
cxo status           # mostra paths, profilo e valori effettivi
cxo show             # configurazione effettiva completa
```

## 2. Precedenza

La sezione providerPolicy accetta openaiOnly, allowedModels e maxExternalRisk. Le chiavi brevi equivalenti sono openaiOnly, externalModels e maxExternalRisk.

Il motore unisce, nell'ordine: valori predefiniti → override globale → override di progetto. Il progetto può quindi cambiare quasi tutto, ma alcune scelte globali sono vincolanti:

| Chiave | Regola |
| --- | --- |
| `providerPolicy.mode` | [OpenAI Only](../PROVIDER.md#tre-modalità-di-delega) globale impedisce l’uso di provider esterni anche se attendibili. |
| [Fiducia per dati sensibili](../PROVIDER.md#provider-attendibili) | `trust project set` sostituisce la lista globale. `trust project reset` ripristina l’eredità. Il consenso è separato dai JSON importabili. |
| `openaiOnly` | Se è `true` nel globale, resta `true` anche nel progetto. |
| `externalModels` | La lista locale autorizzata sostituisce quella globale. Vedi [precedenza e consenso](../PROVIDER.md). |
| `learning.global` | Se è `false` nel globale, resta `false` anche nel progetto. |
| `feedback.implicit` | Se è `false` nel globale, resta `false` anche nel progetto. |
| `externalCatalog` | Può stare solo nel globale. |

Ogni scrittura viene validata prima di essere salvata: un valore fuori intervallo, una chiave ignota o un modello non in catalogo vengono rifiutati con un messaggio e il file resta com'era.

## 3. Comandi

```powershell
cxo set global profile Adaptive
cxo set project profile Balanced
cxo unset project profile
cxo set project profiles.Adaptive.parallel 2
cxo set project profiles.Adaptive.levels.1.effort high
cxo set project profiles.Balanced.roles.test.effort high
cxo set global learning.maxSuccessGapPct 2
cxo set project learning.helpCost 1
cxo set global learning.minSamples 10
cxo set project learning.lookbackDays 60
cxo set project learning.enabled false
cxo set project loop.maxAttempts 3
cxo set project loop.enabled false
cxo set project smartDelegation.enabled true
cxo unset project smartDelegation.enabled
cxo set project smartDelegation.minNetContextTokens 2000
cxo set project smartDelegation.maxReportTokens 500
cxo smart status
cxo set global reviewLoop.enabled true
cxo set project reviewLoop.maxRounds 8
cxo set project reviewLoop.maxFixPasses 7
cxo set project reviewLoop.maxFixAttemptsPerFinding 5
cxo unset project reviewLoop.maxRounds
cxo set global feedback.implicit false
cxo set global enabled false
cxo import project .\mio-override.json
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

| Comando | Effetto |
| --- | --- |
| `set SCOPO CHIAVE VALORE` | Scrive la chiave. `true`, `false`, `null` e i numeri sono interpretati come JSON; `externalModels` accetta una lista separata da virgole. |
| `unset SCOPO CHIAVE` | Rimuove la chiave: torna il predefinito oppure, nel progetto, il valore globale. |
| `import SCOPO FILE` | Sostituisce l'intero file dell'ambito con il contenuto di `FILE`. |
| `init SCOPO` | Crea il file vuoto solo se manca. |

Prima di ogni modifica la versione precedente viene copiata in `config.json.bak`, da non versionare. Per ripristinarla basta reimportarla nello stesso ambito. Per modifiche simultanee a più chiavi, prepara un file con le sole chiavi interessate e usa `import`.

## 4. Valori predefiniti e intervalli

| Chiave | Predefinito | Intervallo | Significato |
| --- | --- | --- | --- |
| `profile` | `Adaptive` | i quattro profili | Profilo attivo. |
| `enabled` | `true` | booleano | `false` sospende l'orchestrazione: `plan` e `start` vengono rifiutati. |
| `openaiOnly` | `false` | booleano | Solo modelli OpenAI: quelli integrati o registrati con `model add`; esclude i provider esterni. |
| `providerPolicy.maxExternalRisk` | 0 | 0 o 1 | Rischio massimo consentito agli esterni. |
| `externalModels` | `[]` | ID `provider/modello` | Provider esterni autorizzati. |
| `externalCatalog` | `[]` | `{id, efforts, cost}` | Modelli personali registrati con `model add`: nuovi ID OpenAI oppure `provider/modello`. |
| `feedback.implicit` | `true` | booleano | Feedback implicito attivo. |
| `feedback.halfLifeDays` | `180` | 1–3650 | Emivita del peso delle preferenze. |
| `learning.enabled` | `true` | booleano | Raccolta esiti e adattamento. |
| `learning.global` | `true` | booleano | Storico condiviso tra progetti. |
| `learning.maxSuccessGapPct` | `2` | 0–100 | Margine di successo per il confronto economico, in punti percentuali. |
| `learning.helpCost` | `1` | ≥ 0 | Peso di un'assistenza nel costo atteso. |
| `learning.explorationPct` | 0 | intero 0–100 | Probabilità di prova a rischio zero. |
| `learning.explorationBudget` | 0 | intero 0–10000 | Massimo cumulativo per progetto. |
| `learning.takeoverCost` | 0 | numero ≥ 0 | Peso del subentro del supervisore. |
| `learning.minSamples` | `5` | 3–1000 | Campioni minimi per valutare una coppia modello/effort. |
| `learning.lookbackDays` | `90` | 1–3650 | Finestra temporale delle osservazioni. |
| `loop.enabled` | `true` | booleano | Ciclo di supervisione. Con `false` il supervisore subentra al primo impedimento. |
| `loop.maxCorrections` | `2` | 0–2 | Correzioni per unità. |
| `loop.maxAttempts` | 2 in Adaptive Solo OpenAI, altrimenti 4 salvo override | 1–10 | Assegnazioni per unità. |
| `loop.maxEvents` | `16` | 1–100 | Eventi per unità. |
| `smartDelegation.enabled` | `false` | booleano | Attiva Smart Delegation. Daily propone `true`; non cambia il default di fabbrica. |
| `smartDelegation.activation` | `invoked` | `invoked`, `session`, `auto` | Quando valutare la delega: su invocazione, con consenso della chat o dopo opt-in compatibile con l’host. |
| `smartDelegation.minNetContextTokens` | `1500` | intero 0–100000 | Soglia inclusiva del beneficio di contesto. |
| `smartDelegation.maxReportTokens` | `600` | intero 100–4000 | Tetto stimato del rapporto del worker. |
| `smartDelegation.maxWorkersPerRequest` | `2` | intero 1–8 | Worker Smart della richiesta, sostituti inclusi. |
| `smartDelegation.maxDispatchWaves` | `1` | intero 1–3 | Ondate massime della richiesta. |
| `smartDelegation.preferCurrentSupervisor` | `true` | booleano | Se la rotta scelta coincide con il supervisore effettivo, preferisce l’esecuzione in chat salvo indipendenza o suddivisione. |
| `reviewLoop.enabled` | `false` | booleano | Attiva il ciclo esterno per una campagna o in modo persistente. |
| `reviewLoop.mode` | `adaptive` | `adaptive`, `fixed` | Segue il profilo e l’escalation oppure mantiene ruoli ed effort fissi. |
| `reviewLoop.maxRounds` | `5` | 1–30 | Round di review, prima review inclusa. |
| `reviewLoop.maxFixPasses` | `4` | 0–29, effettivo ≤ `maxRounds - 1` | Passaggi di correzione. |
| `reviewLoop.maxFixAttemptsPerFinding` | `4` | 1–20 | Interventi per singolo difetto, subordinati ai passaggi. |
| `reviewLoop.maxStalledRounds` | `2` | 1–10 | Round senza progresso prima della diagnosi architetturale. |
| `reviewLoop.maxReviewRetries` | `1` | 0–3 | Integrazioni del report sulla stessa versione. |
| `reviewLoop.maxWorkerStarts` | `40` | 1–200 | Avvii delegati, inclusi revisori, tester e sostituti. |
| `reviewLoop.independentReviewer` | `true` | booleano | Richiede un revisore distinto dai writer. |
| `reviewLoop.freshReviewerContext` | `true` | booleano | Richiede contesto pulito per la review. |
| `reviewLoop.requireRegressionTests` | `true` | booleano | Richiede test di regressione quando previsti. |
| `reviewLoop.requireFinalVerification` | `true` | booleano | Richiede la verifica finale sulla stessa versione. |
| `reviewLoop.autoFix` | `true` | booleano | Con `false` osserva e non assegna correzioni. |
| `reviewLoop.blockingSeverities` | `P0,P1,P2` | lista senza duplicati, sempre con `P0` | Severità che bloccano l’accettazione. |
| `reviewLoop.budget.maxTokens`, `maxMinutes` | 300000, 120 | intero positivo o `null` | Soglie operative tra un’operazione e l’altra. |
| `reviewLoop.budget.maxCost`, `currency`, `onUnknown` | `null`, `null`, `warn` | costo positivo con valuta ISO, `warn` o `pause` | Con un tetto monetario effettivo `onUnknown` diventa `pause`. |
| `profiles.<nome>.parallel` | 2–6 | 1–12 | Worker simultanei oltre al supervisore. |
| `profiles.Adaptive.flashWorkersOnly`, `flashReviewLimit` | `false`, `0` | booleani / intero 0–2 | Flash First limita i worker e le review; Daily imposta il solo limite review a 2. |
| `profiles.<nome>.supervisor` | vedi profili | ID con effort | Supervisore usato dal launcher. Per un provider esterno occorre il consenso al contesto. |
| `profiles.Adaptive.levels[N]` | vedi livelli | `cost`, `model`, `effort`, `external`, `externalEffort` | Gli otto livelli, indici 0–7. |
| `profiles.<fisso>.roles.<ruolo>` | vedi ruoli | `model`, `effort`, `external`, `externalEffort` | I sei ruoli di Economy, Balanced, Performance. |

## 5. Catalogo dei modelli

I modelli e gli effort ammessi sono in [Provider esterni](provider-esterni.md#3-catalogo-dei-modelli). `cxo doctor` restituisce il catalogo effettivo (integrato più personale) insieme alle categorie e ai requisiti dei profili (`required`). I valori predefiniti riflettono i modelli disponibili per l'autore nel dicembre 2026: verifica con `list_agent_models` quali sono disponibili nella propria sessione prima di delegare.

Un modello nuovo può essere aggiunto al catalogo globale con `cxo model add ID EFFORT[,EFFORT...] [COSTO]`. L'ID può essere un nuovo modello OpenAI senza `/` (per esempio `gpt-6.4-luna`) oppure un modello esterno `provider/modello`. Se un modello configurato non è più disponibile, `cxo check ID=EFFORT[,EFFORT...]…` lo segnala in `missing` per profilo; `cxo swap global|project VECCHIO NUOVO [VECCHIO=NUOVO…]` lo sostituisce nei profili mappando gli effort. Dettagli in [Riferimento della CLI](riferimento-cli.md#catalogo-e-sostituzione-dei-modelli).

## 6. Categorie

Le categorie distinguono le tipologie di lavoro nelle statistiche e nelle preferenze. Il supervisore ne assegna una prima di scegliere il modello. Il vocabolario è fisso (30 voci) così che lo storico globale resti confrontabile tra progetti.

| Area | Categorie |
| --- | --- |
| Programmazione | `coding`, `feature`, `refactor`, `bugfix`, `algorithm`, `architecture`, `performance`, `security`, `database`, `ui`, `infrastructure` |
| Test e analisi | `unit-test`, `integration-test`, `analysis` |
| Testi | `writing`, `creative-writing`, `editing`, `translation`, `documentation` |
| Produzione di documenti | `documents`, `presentations`, `spreadsheets` |
| Grafica e immagini | `graphic-design`, `illustration`, `image-editing` |
| Produzione multimediale | `video`, `animation`, `audio`, `multimedia` |
| Senza categoria | `general` (predefinita e usata per i vecchi registri) |

Come combinare ruolo e categoria:

- Per lo sviluppo usa `develop` con `feature`, `refactor`, `bugfix`, `algorithm`, `ui`, `database` o un'altra categoria specifica; `coding` è per la programmazione generica.
- Per i testi usa `docs` con `writing` (saggistica e testi informativi), `creative-writing` (narrativa, dialoghi, sceneggiature), `editing` o `translation`; per il prodotto impaginato `docs` con `documents`, `presentations` o `spreadsheets`; per la documentazione tecnica `documentation`.
- Per i contenuti visivi e sonori usa `develop` con `graphic-design`, `illustration`, `image-editing`, `video`, `animation` o `audio`; `multimedia` è per un prodotto integrato non separabile.
- Per valutare un prodotto usa `review` con la categoria del prodotto, così realizzazione e revisione condividono la stessa classificazione cambiando ruolo.
- Per attività indipendenti, per esempio sceneggiatura e montaggio, classifica separatamente le unità ed evita doppie registrazioni dello stesso prodotto.

```powershell
cxo categories
cxo plan docs moderate public medium presentations
cxo stats global docs presentations
```

[Numeri ed etichette di plan e start](../PIANO.md)

## 7. Attivare e disattivare

```powershell
cxo set project enabled false    # solo questo progetto
cxo set global enabled false     # ovunque
cxo unset project enabled        # torna a ereditare
```

Con `enabled` a `false` la skill `$orchestrate` lo dichiara e, se consentito, lavora direttamente senza delegare; `stats` e `preferences` restano consultabili.

La [guida operativa](../README.md) mostra come usare assign per convalidare insieme modello ed effort. I limiti di esplorazione del progetto possono solo restringere quelli globali.

Con Smart inattiva e `profiles.Adaptive.reviewAndEscalation` attivo, Solo OpenAI di fabbrica, [Astra Only](../examples/README.md#come-scegliere-astra-only), la variante [Flash First via OpenRouter](../examples/flash-first-openrouter.json) e [Astra First](../examples/README.md#come-lavora-astra-first) assegnano le revisioni e il primo recupero da L0–L4 a L5. La scelta vale anche con Flash escluso. In Adaptive Solo OpenAI il valore predefinito è attivo. Gli override espliciti del progetto prevalgono su quelli globali. Con [Flash First API diretta](../examples/flash-first.json), `flashWorkersOnly` prevale sul recupero e i ruoli worker restano DeepSeek Flash max da L3 a L7. La review usa Flash max a L4 e il limite delle due review riduce il ciclo a due round.

Con [Daily](../examples/README.md#come-lavora-daily), `flashWorkersOnly` resta falso: L0–L4 usano soltanto Flash esterno, L5–L7 restano Astra medium, high e xhigh, e la review usa Flash max a L4. Il campo nativo dei livelli L0–L4 non diventa un ripiego su Astra quando Flash manca o non è autorizzato.

Con `profiles.Adaptive.pairExternalFallback` attivo il primo recupero dopo un modello esterno è riservato al modello OpenAI dello stesso livello, anche dopo una discesa adattiva. Il valore predefinito è false. Vedi gli [esempi Astra e Flash](../examples/README.md).

## 8. Automatic Review Loop

Il blocco `reviewLoop` è distinto da `loop`. Il primo governa l’accettazione di un artefatto fra versioni, con revisione indipendente, copertura completa, correzioni collegate a ID stabili e verifica finale. Il secondo resta il protocollo H1/H2 di una singola assegnazione. Non modificare `loop.maxCorrections` per far spazio a più passaggi di review.

La precedenza è per foglia: valori predefiniti, override globale, override di progetto e override effimero della singola campagna passato con `--override` a `review-loop plan` o `start`. Le liste si sostituiscono. `false`, `0` e `null` sono valori espliciti. `unset` ripristina l’eredità. Un file di progetto non amplia consensi, fiducia dei provider o protezioni `-s`. Alla ripresa vengono rivalutate anche configurazione, sensibilità e disponibilità.

I frammenti [`global.json`](../examples/review-loop/global.json), [`project-extended.json`](../examples/review-loop/project-extended.json) e [`audit.json`](../examples/review-loop/audit.json) sono override parziali. Non copiarli sopra un file esistente e non usare `cxo import` per applicarli a un file che contiene altre chiavi, perché l’import sostituisce l’intero ambito. Applica le singole foglie con `cxo set` oppure unisci il frammento a una copia dopo aver salvato quella originale. I comandi `cxo unset project reviewLoop.maxRounds`, `cxo unset project reviewLoop.maxFixPasses` e `cxo unset project reviewLoop.autoFix` ripristinano l’eredità. Se `reviewLoop.enabled` era assente, rimuovilo con `cxo unset global reviewLoop.enabled`. Se era presente, riapplica il valore salvato.

`reviewLoop.autoFix: false` e `review-loop start ... --audit` impediscono le correzioni. Un audit resta in sola lettura e con difetti bloccanti si sospende con `audit_read_only`. `reviewLoop.enabled: false` disabilita il ciclo automatico, ma `plan`, gli audit espliciti e i comandi di lettura restano governati dalle rispettive autorizzazioni.

### Flash First e limiti effettivi

Con Flash First API diretta, `profiles.Adaptive.flashWorkersOnly: true` riserva tutti i ruoli worker a DeepSeek Flash. La chat coordina (`supervisor: "follow-chat"`; `recommendedSupervisor` suggerisce Astra medium) e non subentra come worker. `profiles.Adaptive.flashReviewLimit: 2` limita le review della stessa chat e dello stesso progetto. Un limite positivo riduce anche la configurazione della campagna:

| Richiesta | Effettiva con limite 2 | Motivo in `reductions` |
| --- | ---: | --- |
| `maxRounds` | 2 | `flash_review_limit` |
| `maxReviewRetries` | 0 | `flash_review_limit` |
| `maxFixPasses` | 1 | `max_rounds_minus_one` |
| `maxFixAttemptsPerFinding` | 1 | `limited_by_fix_passes` |

Un `--override` o un `set` non amplia questi limiti finché il setup resta attivo. `cxo review-loop plan` mostra `settings`, `roles` e `reductions` senza chiamare modelli. La variante OpenRouter conserva la propria configurazione. Per la guida completa usa [Automatic Review Loop](automatic-review-loop.md).

## 9. Smart Delegation e Daily

Il blocco `smartDelegation` è separato da `reviewLoop` e dai permessi dei provider. Accetta soltanto le sette chiavi elencate nella tabella della sezione 4; un file precedente senza il blocco resta valido e riceve i valori di fabbrica. I valori possono essere letti con `cxo setup show daily`, `cxo setup current` e `cxo smart status`. `cxo smart status` espone anche `origin`, `activation`, `availability`, `blockedReason` e `manualFallback`; la disponibilità dei modelli resta ignota finché l’host non la osserva.

`cxo smart plan` riceve ruolo, complessità, rischio, incertezza, categoria ed eventuali stime compatte (`--context`, `--already`, `--report`, `--overhead`, `--verify`, `--independent`, `--isolatable`, `--operation`, `--requested`) oppure un JSON validato con host, rotte, budget e storico. Il calcolo non scrive, non prenota, non consuma budget e non avvia worker. Restituisce `direct`, `delegate`, `split` o `blocked`, con motivi stabili, beneficio di contesto, confidenza, limite del rapporto e budget residuo. Per esempio:

```powershell
cxo smart plan explore simple public low analysis --context=12000 --already=0 --report=500 --overhead=800 --verify=700
```

Un piano da sola configurazione può indicare `unknown_identity`, `availability` ignota o `policy_denied`: non deduce il modello effettivo della chat e non sostituisce capacità, consenso e disponibilità osservate. La soglia è inclusiva: 1499 resta sotto la soglia di 1500, mentre 1500 e 1501 sono ammissibili a parità di condizioni. Un lotto di almeno cinque operazioni indipendenti può produrre `repetitive_batch` con confidenza `low` e risparmio `N/D`.

L’attivazione richiede un consenso esplicito, separato dalla configurazione. Per estenderla a più chat imposta prima `smartDelegation.enabled` su `true` e `smartDelegation.activation` su `auto` nell’ambito desiderato. Per tutte le chat e tutti i progetti usa la configurazione globale. Scegli un solo comando in base all’ambito.

| Ambito | Comando di esempio |
|---|---|
| Sessione corrente del progetto (12 ore predefinite) | `cxo smart activate auto` |
| Tutte le chat del progetto | `cxo smart activate auto --scope project --permanent` |
| Tutti i progetti per 24 ore | `cxo smart activate auto --scope global --ttl-hours=24` |
| Tutti i progetti fino a revoca | `cxo smart activate auto --scope global --permanent` |

Senza durata esplicita il consenso scade dopo 12 ore. Per il progetto puoi anche scegliere una durata. `--permanent` esclude le opzioni di durata ed è vietato per la singola chat. Il comando storico `cxo smart activate session` resta circoscritto alla chat. I consensi sono salvati fuori dal repository in `$CODEX_HOME/orchestrator/smart/activations.json`.

`cxo smart status` mostra l’ambito effettivo in `activation.scope` e le regole registrate in `activation.grants`. Fra i consensi validi prevale quello più specifico (chat, progetto, globale). Alla scadenza torna valido il consenso più ampio. Un blocco esplicito prevale sempre.

- `cxo smart off` esclude la chat corrente. Con `--scope project` esclude l’intero progetto.
- `cxo smart off --scope global` revoca il consenso globale e blocca anche i consensi più specifici.
- `cxo smart clear-activation --scope global` elimina solo la regola globale. Eventuali consensi locali tornano efficaci. Usa `--scope project` o ometti l’ambito per eliminare rispettivamente la regola del progetto o della chat.

Il cambio di instradamento revoca i consensi di sessione interessati. Conserva i blocchi e i consensi di progetto e globali. Questi ultimi restano inattivi dove Smart è disabilitata o la modalità effettiva non è `auto`. L’hook richiede una chat identificabile e un host compatibile. Le autorizzazioni per i provider e i dati restano indipendenti.

Daily abilita `smartDelegation.enabled: true`, imposta `activation: "invoked"` e `profiles.Adaptive.flashReviewLimit: 2`. Non cambia i default di fabbrica, non abilita hook o automazioni e non conserva Flash, revisore o consenso di sessione quando si passa a Solo OpenAI tramite `setup`. `cxo setup apply project daily --dry-run` mostra in anteprima il file e le deleghe autorizzate; `cxo smart status` verifica l’esito. I registri operativi stanno in `$CODEX_HOME/orchestrator/smart/`, con lock, eventi append-only e riconciliazione. La telemetria per dashboard ed export è una fonte analytics opt-in (`sources.smart: false`), separata dal budget operativo. Vedi [Dashboard e analytics](dashboard-analytics.md#smart-delegation) e [Riferimento CLI](riferimento-cli.md#smart-delegation).

## 10. Servizio di setup guidato e ripristino

Oltre a `set`, `unset` e `import`, la versione 3.2.10 espone un servizio di setup unico per la skill `$orchestrator-setup`, la skill `$orchestrator-config` e la CLI. Il servizio rilegge configurazione, policy, autorizzazioni e catalogo con lo stesso risolutore del motore. Le operazioni di verifica, anteprima, esportazione e anteprima del ripristino sono in sola lettura.

| Comando | Effetto |
| --- | --- |
| `cxo setup verify [--available JSON]` | Mostra setup attivo, origine `factory`, `global` o `project`, limiti globali, policy e revoche, preset compatibili, differenze, blocchi e simulazioni. |
| `cxo setup presets [--available JSON]` | Elenca i preset catalogati con compatibilità, capacità richieste e motivi di indisponibilità. |
| `cxo setup prepare --scope global\|project (--preset NOME \| --patch JSON \| --file PRESET.json) [--available JSON]` | Prepara l’anteprima con diff per campo, origine, valori efficaci, voci inefficaci, simulazioni, revoche previste, richieste di autorizzazione e `fingerprint`. |
| `cxo setup apply --scope global\|project ... --fingerprint HASH --confirm` | Applica solo se l’impronta coincide con lo stato corrente. |
| `cxo setup restore --scope global\|project [--target latest\|backup\|inherited] [--backup ID] [--confirm --fingerprint HASH]` | Anteprima o ripristino di un backup o dell’eredità globale, senza toccare fiducia, revoche o consensi. |
| `cxo setup reset --confirm --fingerprint HASH` | Riporta il progetto all’eredità globale. Senza `--confirm` restituisce l’anteprima. |
| `cxo setup export [--scope global\|project]` | Esporta un preset portabile senza dati locali, fiducia, revoche, approvazioni, percorsi, chat o segreti. |
| `cxo setup import --scope global\|project --file PRESET.json [--available JSON]` | Valida un preset portabile e restituisce l’anteprima; per applicarlo ripeti con `apply --file ... --fingerprint HASH --confirm`. |
| `cxo setup backups --scope global\|project` | Elenca i backup dell’ambito con metadati e hash verificato del contenuto. |
| `cxo setup recover --scope global\|project` | Completa un journal già scritto oppure ripristina il backup. Un journal incoerente produce `SETUP_JOURNAL_INVALID`. |
| `cxo setup paths [--scope global\|project]` | Mostra percorsi di configurazione, backup, journal e lock dell’ambito. |

Per esempio, per passare da Astra First a Flash First solo nel progetto corrente:

```powershell
cxo setup verify
cxo setup prepare --scope project --preset flash-first
cxo setup apply --scope project --preset flash-first --fingerprint HASH --confirm
cxo setup verify
```

`--patch` accetta un oggetto JSON parziale e fonde solo i campi indicati. Per modificare una sola voce usa per esempio `--patch '{"profiles":{"Adaptive":{"levels":{"2":{"effort":"high"}}}}}'`. Per `levels` puoi indicare un oggetto con indici come chiavi oppure un array. Un valore incompatibile, un campo sconosciuto o un tentativo di impostare fiducia o consenso vengono rifiutati. Se il profilo attivo è a ruoli, il diff dei livelli resta visibile come inefficace fino a una conversione esplicita ad Adaptive.

L’impronta `fingerprint` è un digest SHA-256 del diff, delle precondizioni, della configurazione candidata, delle simulazioni e delle revoche previste. Se tra anteprima e applicazione cambiano configurazione, policy, autorizzazioni, catalogo o disponibilità, il servizio risponde `STALE_PREVIEW`. In quel caso ripeti `prepare` e mostra la nuova anteprima. Una seconda conferma identica sullo stesso contenuto è idempotente e non crea un secondo backup.

Le simulazioni coprono un compito pubblico semplice, un compito privato complesso, un compito sensibile e una review indipendente. Non avviano worker, non creano run o prenotazioni, non consumano budget e non concedono consensi. Con `--available JSON` la mappa modello → effort è quella osservata nell’host. Una rotta mancante blocca il piano senza sostituzioni implicite. Senza `--available`, le simulazioni vengono dichiarate come tali e non dimostrano la disponibilità effettiva.

Backup, journal e lock vivono in `$CODEX_HOME/orchestrator/ux-setup/v1/`, fuori dal progetto:

```text
$CODEX_HOME/orchestrator/ux-setup/v1/
  backups/<global|projectKey>/<backupId>.json
  journals/<global|projectKey>.json
  locks/<global|projectKey>.lock
```

Il lock impedisce due scritture concorrenti nello stesso ambito e un lock occupato produce `SETUP_BUSY`. Un lock rimasto dopo un’interruzione forzata richiede verifica manuale. Il journal copre un’interruzione tra backup, scrittura e verifica. Se il ripristino automatico non è verificato, esegui `cxo setup recover --scope global|project` nello stesso ambito. File di configurazione, backup e journal non possono essere collegamenti simbolici o hard link. `CODEX_HOME` deve stare fuori dalla radice del progetto.

`apply` e `restore` non scrivono fiducia, decisioni policy, revoche, approvazioni dei provider o consenso al supervisore. Se il routing cambia, revocano le attivazioni Smart di sessione dell’ambito. Un preset importato nel progetto può descrivere modelli esterni, che il risolutore filtra con le autorizzazioni correnti. Un import globale non aggiunge modelli a `externalModels` globale. Il backup contiene solo la configurazione precedente e non contiene dati di fiducia o consenso. Per questo una revoca successiva al backup continua a valere dopo il ripristino.

La sintassi storica `setup list`, `setup show NOME`, `setup current`, `setup apply global|project NOME [--dry-run]` e `setup reset project [--dry-run]` resta disponibile e mantiene la semantica precedente. Quando `apply` riceve `--scope`, `--fingerprint` o `--confirm`, e quando `reset` riceve `--fingerprint` o `--confirm`, la CLI usa il servizio descritto qui. Il ripristino di un backup si fa con `setup restore`, non con `setup apply`.

Policy, fiducia e consensi hanno archivi separati sotto `$CODEX_HOME/orchestrator/`:

- `ux-policy/v1/` contiene `global.json`, `projects/<projectKey>.json` e `revocations.jsonl`. Le decisioni esatte si gestiscono con `cxo policy allow|deny|revoke` e le revoche restano autorevoli anche dopo un ripristino della configurazione.
- `provider-approvals/` e `session-controls/` restano gli archivi del consenso locale ai worker e al supervisore esterno.
- `sensitive-trust/` è la forma storica letta dalla migrazione `cxo trust migrate`, idempotente e in sola lettura quando lo stato v1 lo contiene già.

Vedi [UX-SETUP.md](../UX-SETUP.md) per il contratto completo e [Riferimento CLI](riferimento-cli.md#servizio-di-setup) per l'elenco dei comandi.

## 11. Etichette, preset e percorso guidato

### Etichette umane

In chat e nei comandi puoi descrivere un'attività con etichette in chiaro. Sono equivalenti ai numeri storici e restano compatibili con le configurazioni precedenti.

| Dominio | Etichette | Numeri equivalenti |
| --- | --- | --- |
| Rischio | `public` · `private` · `sensitive` | 0 · 1 · 2 |
| Complessità | `trivial` · `simple` · `moderate` · `complex` | 0 · 1 · 2 · 3 |
| Incertezza | `low` · `medium` · `high` | 0 · 1 · 2 |

Il dominio rischio decide chi può ricevere il lavoro: `public` è condivisibile, `private` è il codice interno ordinario, `sensitive` richiede provider attendibili. Complessità e incertezza sommate al rischio producono il livello L0–L7 della scala dei worker. Gli stessi valori si usano in `cxo plan` e `cxo start`:

```powershell
cxo plan develop simple private low coding
cxo start review moderate sensitive medium security --sensitive
```

### I quattro preset principali

| Preset | Modalità | Chi coordina | Chi esegue |
| --- | --- | --- | --- |
| `openai-only` | Solo OpenAI | Modello della chat | Modelli OpenAI |
| `daily` | Ibrida | Modello della chat | Flash sul semplice, OpenAI sul difficile |
| `flash-first` | Ibrida | Modello della chat | DeepSeek Flash via API diretta |
| `external-only` | Solo Esterni | Supervisore esterno Flash max (consenso separato) | Solo modelli esterni |

I preset non concedono fiducia né consenso: autorizzano solo le rotte e le associazioni. La fiducia per i dati sensibili e il consenso al supervisore esterno restano separati. Per elencarli e applicarli:

```powershell
cxo setup presets
cxo setup list
cxo setup apply project daily --dry-run
cxo setup apply project daily
```

Per scegliere in base al tuo abbonamento o provider consulta [scenari di configurazione](scenari-di-configurazione.md).

### Il percorso guidato a tre scelte

In chat, la skill `$orchestrator-setup` accompagna la prima configurazione con tre decisioni in sequenza, una per volta:

1. **Ambito** — globale (tutti i progetti senza override) oppure questo progetto.
2. **Modalità** — Solo OpenAI, Ibrido o Solo esterni.
3. **Preset** — il preset compatibile con la modalità scelta.

Da terminale ottieni lo stesso esito con `cxo setup prepare` e `cxo setup apply`:

```powershell
cxo setup verify
cxo setup prepare --scope project --preset daily
cxo setup apply --scope project --preset daily --fingerprint HASH --confirm
```

L'anteprima mostra diff, simulazioni e revoche previste; l'applicazione non scrive fiducia, revoche, decisioni di policy o consensi.

### Comandi rapidi per la fiducia

```powershell
cxo trust status
cxo trust allow <provider-o-id> --up-to public|private|sensitive [--role worker|reviewer|supervisor] [--scope project|global]
cxo trust deny <provider-o-id> [--scope project|global]
```

`trust allow` registra una regola esatta per rischio, ruolo e ambito; `--up-to` indica il livello massimo di dati consentito. `trust deny` aggiunge un diniego esplicito, che prevale sempre su preset, import, fiducia legacy e consenso esatto. `trust status` mostra le liste globale, locale ed effettiva con l'origine. Dettagli in [provider esterni](provider-esterni.md#decisioni-esatte-revoche-e-ripristino) e [UX-POLICY.md](../UX-POLICY.md).

### Verificare l’host con Smart Doctor

Nella chat chiedi **«Verifica con Smart Doctor se puoi delegare in questa chat e spiegami cosa manca»**. Dalla 3.2.5 l’hook e la skill `orchestrate` chiedono all’agente di recuperare a ogni turno il modello e l’effort della chat corrente, consultare il catalogo dei worker e controllare gli strumenti autorizzati. La procedura non richiede di trascrivere manualmente questi dati.

Dal terminale puoi eseguire `cxo smart doctor`. La diagnosi è in sola lettura. Mostra il consenso, l’identità osservata, le capacità, i modelli candidati e la provenienza delle informazioni. Un terminale autonomo non ha accesso agli strumenti dell’agente. Se mostra `unknown_identity` o `cannot_delegate`, ripeti la verifica in chat prima di cambiare il consenso.

- **ready** indica che sono presenti i prerequisiti generali per valutare l’avvio di un worker.
- **automaticReady** richiede anche il consenso automatico attivo.
- **issues** e **advice** elencano gli impedimenti e le verifiche utili. Un piano specifico può restare diretto o bloccato per motivi di costo, rischio, ruolo o budget.

Le osservazioni passano alla CLI nel turno corrente. Non vengono memorizzate come credenziali o permessi per le chat successive. Se le informazioni sono incomplete l’agente conserva i vincoli dell’host.

### Perché una delega può restare bloccata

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

Dalla 3.2.6 la skill richiede esplicitamente di avviare i worker selezionati quando il consenso automatico è attivo, Smart Doctor conferma i prerequisiti, il piano sceglie `delegate` o `split` e l’host consente l’operazione. Non occorre ripetere la richiesta di delega in ogni messaggio. Restano vincolanti eventuali divieti, lo stop dell’utente e i limiti dell’host.

Prova a chiedere **«Controlla se puoi delegare questa analisi e dimmi quali modelli hai effettivamente a disposizione»**. Per interpretare la risposta distingui quattro elementi.

| Controllo | Significato |
|---|---|
| Consenso Smart | La configurazione permette l’attivazione automatica. |
| Strumento | L’host espone `spawn_agent` per creare un subagente. |
| Autorizzazione | Le regole applicabili consentono la delega per la richiesta corrente. |
| Slot | Un valore sconosciuto richiede verifica. Zero indica che non ci sono slot utilizzabili. |

Con il profilo Adaptive e il preset Solo OpenAI, l’agente confronta il catalogo osservato con i worker previsti. Se vede soltanto Astra, ricontrolla la disponibilità di Luna e Sol con i relativi effort. Un modello mancante può dipendere dai limiti reali dell’host. Il plugin non lo aggiunge automaticamente al catalogo.
