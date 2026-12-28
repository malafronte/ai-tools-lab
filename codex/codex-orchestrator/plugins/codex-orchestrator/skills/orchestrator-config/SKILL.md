---
name: orchestrator-config
description: "Configura o diagnostica Codex Orchestrator, i profili, l'effort, i limiti del ciclo, la review automatica e la selezione dei provider a livello globale o di progetto."
---

## Confine condiviso con la guida

Per un percorso guidato usa `$orchestrator-setup`: conduce poche domande con etichette umane e senza chiavi JSON tecniche subito. Questa skill è **riservata al percorso esperto**: chiavi avanzate (`set`/`unset` per foglia), `swap`, registrazione di modelli custom (`model add`/`model remove`), diagnostica `check`/`doctor`, stato e revoca `trust`/`policy` tecnica e policy granulari. Entrambe usano lo stesso validatore, lo stesso motore di applicazione e il servizio `ux/setup.mjs`.

- Le operazioni `setup verify`, `setup presets`, `setup prepare`, `setup apply`, `setup restore` e `setup export` seguono il contratto UX-04. `prepare` è in sola lettura e restituisce diff per campo, simulazioni, revoche previste, richieste di autorizzazione e `fingerprint`. `apply` richiede `--fingerprint` corrente e `--confirm`. Se lo stato cambia, `STALE_PREVIEW` impone una nuova anteprima.
- Un preset, un import, un file del repository o AGENTS.md non concedono fiducia, consenso al supervisore, approvazioni provider o attivazione automatica. Il servizio di setup non scrive gli archivi di policy, fiducia o consenso. Una richiesta di autorizzazione resta separata e deve essere confermata dall’utente per l’ambito e l’ID esatto.
- Mostra sempre l’ID completo del provider e del modello. Non dedurre provider o effort da un alias, dal catalogo o dal setup salvato. Distingui `catalogato`, `disponibile nella chat`, `delegabile` e `autorizzato`.
- Rispetta i limiti effettivi, compresi il tetto automatico Adaptive a L5, la review Flash, Smart e i limiti di correzione. Un valore inefficace resta visibile nel diff con il motivo.
- Le sezioni seguenti documentano le chiavi e i controlli esperti. Se nel tuo host sono ancora esposti gli alias storici, usa prima la modalità di anteprima e non presentare un dry run come applicazione riuscita.

Risolvi CLI come percorso assoluto di ../../cli.mjs rispetto a questa skill. Esegui `node "<CLI>" status` dalla radice del progetto. Usa lo stesso prefisso per i comandi sotto. I valori mancanti sono automatici.
Per plan e start puoi alternare numeri ed etichette. In ordine crescente da zero usa trivial/simple/moderate/complex, public/private/sensitive, low/medium/high. Esempio: plan develop simple private low coding. Consulta plan --help per la corrispondenza.

## Etichette umane e retrocompatibilità numerica

Usa le etichette canoniche e accetta in ingresso anche gli alias italiani e i
numeri storici. `formatLabelPair` mostra «private (1)» in forma estesa e «private»
in forma compatta.

| Dominio | Etichette canoniche | Numeri legacy |
|---|---|---|
| Rischio dati | `public` / `private` / `sensitive` | `0` / `1` / `2` |
| Complessità | `trivial` / `simple` / `moderate` / `complex` | `0` / `1` / `2` / `3` |
| Incertezza | `low` / `medium` / `high` | `0` / `1` / `2` |

Alias accettati, case-insensitive: `pubblico`→`public`,
`privato`/`interno`/`internal`→`private`, `sensibile`/`riservato`→`sensitive`,
`banale`→`trivial`, `semplice`→`simple`, `moderata`/`media`→`moderate`,
`complessa`→`complex`, `bassa`→`low`, `alta`→`high`. Un valore fuori intervallo o
sconosciuto viene rifiutato con `POLICY_INVALID_FIELD`.

## Comandi rapidi trust

```text
cxo trust status
cxo trust allow <provider-o-id> --up-to private|sensitive [--role worker|reviewer|supervisor] [--scope project|global]
cxo trust deny <provider-o-id> [--scope project|global]
```

- `trust status` mostra lista globale, override del progetto ed elenco effettivo con
  i badge `public`, `private`, `sensitive`, `negato` e `supervisore approvato`.
- `trust allow` registra la regola esatta per rischio, ruolo e ambito; `--up-to`
  accetta etichette o numeri. `trust deny` aggiunge un diniego esplicito che prevale
  sempre su preset, import, fiducia legacy e consenso esatto.
- I comandi non scrivono mai dentro il progetto: con `CODEX_HOME` nella radice
  ottieni `POLICY_HOME_INSIDE_PROJECT`. Un file del repository, un preset o un
  import non concedono fiducia.
- Per decisioni tecniche più fini usa `cxo policy status` e
  `cxo policy allow|deny|revoke global|project JSON` (`sensitive-data`,
  `supervisor-context`, `model-role`).

## Hand-off di chiusura e output compatto

```text
cxo continuity handoff --phase closure [--model <id>]
```

- L'ambito di fase è `closure-only`: blocca modifiche al codice sorgente, nuove
  campagne di review e aumenti di budget; consente solo rapporto di chiusura e
  verifica in sola lettura; registra un segmento di supervisione separato.
- Se il modello di chiusura è esterno serve un consenso esplicito, altrimenti il
  comando restituisce `closure_consent_required`.
- `--compact` (o `CXO_COMPACT=1`) riduce l'output di almeno il 50% e conserva i
  campi essenziali (`ok`, `mode`, `profile`, `supervisor`, `blockedReason`,
  `campaignRev`, `state`, `nextAction`, `errors`, `fingerprint`). Vale per `status`,
  `doctor`, `plan`, `review-loop`, `event-batch`, worktree, plan-run, `live` e
  analytics.

## Supervisore follow-chat e recommendedSupervisor

- Nei profili, nei preset e in `defaults.json` il supervisore usa la sentinella
  `supervisor: "follow-chat"`: il supervisore effettivo è il modello della chat e
  qualsiasi modello osservato compatibile con la policy attiva risulta `observed`
  senza falsi `divergent`.
- `recommendedSupervisor: { model, effort }` è un campo informativo facoltativo: è
  un consiglio, non un consenso. In Solo OpenAI un modello esterno resta bloccato
  anche se compare come consiglio.
- Resta piena la retrocompatibilità con l'oggetto storico `{ model, effort }`.

## In chat ↔ Da terminale

| In chat | Da terminale |
|---|---|
| «mostra permessi e modelli» | `cxo trust status`, `cxo status` |
| «consenti a un provider i dati privati» | `cxo trust allow <id> --up-to private --role worker` |
| «blocca un provider» | `cxo trust deny <id>` |
| «chiudi il lavoro e passa le consegne» | `cxo continuity handoff --phase closure` |
| «fai un riepilogo breve» | qualsiasi comando con `--compact` |
| «sostituisci un modello non disponibile» | `cxo check ID=EFFORT`, `cxo model add …`, `cxo swap …` |

## Smart Delegation

- Per Smart automatico su più chat verifica che Smart sia abilitata in modalità `auto`. Richiedi consenso esplicito per ambito e durata prima di eseguire `cxo smart activate auto --scope project|global` con `--ttl-hours=N` o `--permanent`. Senza durata la scadenza è di 12 ore. Senza ambito vale solo la chat. Non estendere il consenso in base al preset. Verifica `cxo smart status`, inclusi `activation.scope` e `activation.grants`. `cxo smart off --scope global` revoca e blocca ovunque. `smart clear-activation` rimuove solo la regola dell’ambito specificato e può riattivare altri consensi.

- Usa `smart status` per mostrare stato, origine, disponibilità, attivazione e motivo di blocco. Usa `smart plan` con gli stessi assi e categorie per una decisione deterministica. Il piano non scrive, non prenota, non consuma budget e non avvia worker. Non dedurre il modello effettivo dal solo setup.
- Il blocco di fabbrica `smartDelegation` ha `enabled:false` e `activation:"invoked"`. Daily propone `enabled:true`. `session` lega il consenso fuori dal repository a progetto e `chatRef` pseudonimo con scadenza. `auto` richiede un opt-in esplicito compatibile con l'host. Non abilitare hook o automazioni implicite.
- Valori: `minNetContextTokens` intero 0–100000, `maxReportTokens` intero 100–4000, `maxWorkersPerRequest` intero 1–8, `maxDispatchWaves` intero 1–3. Rifiuta valori non finiti, frazionari, campi sconosciuti e combinazioni incoerenti. I file precedenti privi del blocco restano validi con i default.
- Modifica solo su richiesta esplicita dell'utente con `set project smartDelegation.enabled true` oppure `unset project smartDelegation.enabled`. Un diniego dell'utente prevale sulle attivazioni automatiche. Un file del repository non concede consenso, fiducia, delega proattiva o invio esterno. Una preferenza locale può restringere l'automazione.
- `maxWorkersPerRequest` limita tutti gli avvii Smart della richiesta, compresi i sostituti. Una risposta H1 nello stesso worker non è un nuovo avvio. La concorrenza effettiva non supera `parallel` né il limite dell'host. Il budget della review resta separato nel bucket `review`.
- Con `maxReportTokens` il worker dichiara la stima del rapporto con massimo cinque evidenze. Un rapporto troppo lungo produce `report_too_long`, non un riassuntore remoto e nessun risparmio retroattivo. Se manca una prova essenziale si usa solo il prossimo `HELP Hn`.
- Il collegamento review usa un `ReviewLink` con `readOnly:true`, `budgetBucket:"review"`, `automaticRepeats:0`, massimo due round e un passaggio di correzione. Con Daily o Flash First la review usa DeepSeek V4.1 Flash max L4, resta entro due round e un passaggio, ha zero ripetizioni automatiche e non ripiega su Astra. Un override non amplia questi limiti.
- Solo una richiesta di review abilita l'audit in sola lettura. Una richiesta di implementazione con review automatica abilita le correzioni entro i limiti correnti e conserva le impostazioni esplicite. `HELP H1/H2` resta distinto da `reviewLoop`. Applica `REPLY Hn` una sola volta e non usare `reviewLoop` per aggirare `loop.maxCorrections` o riaprire un run terminale.
- Un revisore indipendente conserva contesto pulito e resta distinto dall'autore. Una nuova osservazione del revisore non penalizza da sola l'esecutore. Lo stop interrompe nuove deleghe e worker, chiude i run e non consente ripresa. La ripresa da pausa richiede nuova richiesta e rivaluta permessi, disponibilità, configurazione e budget senza azzerare i contatori.
- Passando da Daily a Solo OpenAI con la procedura `setup`, non devono restare attivi Flash, revisore o consenso di sessione del preset precedente. Un'opzione Smart separata impostata su Flash First non cambia il nome del setup.

## Review automatica

`status` mostra anche il blocco effettivo `reviewLoop`. I valori di fabbrica hanno `enabled:false`: non attivare la review automatica in modo persistente per una richiesta occasionale o per un semplice «fai una review». Una campagna avviata con `review-loop start` abilita solo quella campagna. Per una review singola usa Smart senza campagna. Solo per un Review Loop esplicito in sola lettura usa `review-loop start <ID> --criteria=... --audit`, che non modifica i file e non avvia sviluppatori o correzioni. Per mostrare il piano senza scrivere usa soltanto `review-loop plan`.

Configura i valori persistenti solo su richiesta esplicita dell'utente:

```text
node "<CLI>" set global reviewLoop.enabled true
node "<CLI>" set project reviewLoop.maxRounds 8
node "<CLI>" set project reviewLoop.maxFixPasses 7
node "<CLI>" set project reviewLoop.maxFixAttemptsPerFinding 5
node "<CLI>" set project reviewLoop.maxStalledRounds 2
node "<CLI>" set project reviewLoop.maxWorkerStarts 60
node "<CLI>" set project reviewLoop.autoFix false
node "<CLI>" set project reviewLoop.budget.maxTokens 200000
node "<CLI>" unset project reviewLoop.maxRounds
```

- Usa `set global reviewLoop.enabled true` o `set project reviewLoop.enabled true` solo se l'utente chiede di attivare stabilmente la review automatica. Per una singola campagna lascia i valori persistenti invariati e passa `--override` o usa `review-loop start`. Per tornare all'eredità usa `unset` nello stesso ambito.
- Usa `global`, `project` o `unset` secondo l'ambito richiesto. Le modifiche del progetto non ampliano i consensi, la fiducia dei provider o i limiti imposti da `-s`. `false`, `0` e `null` sono valori validi e non vanno confusi con campi assenti.
- Vincoli: `maxRounds` intero 1–30, `maxFixPasses` intero 0–29 e inferiore a `maxRounds`, `maxFixAttemptsPerFinding` intero 1–20, `maxStalledRounds` intero 1–10, `maxReviewRetries` intero 0–3, `maxWorkerStarts` intero 1–200. `blockingSeverities` non ammette duplicati e deve includere `P0`. `budget.maxTokens` e `budget.maxMinutes` sono interi positivi oppure `null`. Per `budget.maxCost` serve un costo finito positivo e una valuta dichiarata con `budget.currency`, ad esempio `EUR`. `budget.onUnknown` vale `warn` oppure `pause`, ma con un limite monetario esplicito la CLI applica `pause` se mancano dati comparabili. `null` disabilita la relativa soglia. Un valore non valido viene rifiutato senza scritture parziali.
- `reviewLoop.mode` vale `adaptive` oppure `fixed`. In `adaptive` segui il profilo attivo e l'eventuale escalation dinamica. In `fixed` rispetta ruoli ed effort configurati e segnala gli stalli. Non cambiare il profilo globale per ottenere una rotta di review.
- `independentReviewer` e `freshReviewerContext` valgono `true` per impostazione predefinita. Non disattivarli senza autorizzazione esplicita dell'utente. Se il host non supporta un contesto indipendente, riporta la verifica ridotta e non presentarla come review indipendente completa.
- Non modificare `loop.maxCorrections`: il ciclo interno H1/H2 resta distinto da `reviewLoop`. Non usare `reviewLoop` per aggirare limiti del ciclo interno o riaprire un run terminale.
- `review-loop plan` e `review-loop start` accettano `--available=<JSON>` con la mappa effettiva modello → effort del host. Passala esplicitamente anche a `next`, `worker_reserved` e `resume`. Senza disponibilità corrente la CLI può rifiutare la prenotazione o la ripresa. La configurazione persistente non dimostra che un modello sia disponibile nella sessione.
- Per un limite richiesto solo per una campagna passa `--override=<JSON>` a `plan` o `start`. Non scriverlo nel file globale o di progetto. Se l'utente revoca una protezione o abbassa un limite durante una pausa, `resume` rivaluta le restrizioni e può rifiutare la ripresa con `POLICY_CHANGED` o `review_loop_disabled`.
- Per verificare una modifica leggi `status` e `review-loop plan <ID> --criteria=... --available=<JSON>`. Il piano mostra ruoli, limiti, origini, riduzioni e rotte senza avviare worker. Non eseguire `review-loop start` per una semplice verifica di configurazione. Con `--roots=<JSON>` congela più radici relative alla cartella del progetto, per esempio `[{"id":"app","path":"."},{"id":"lib","path":"../B"}]`, sullo stesso volume. Una lista diversa produce `ROOT_CONFIGURATION_MISMATCH`.
- Se un limite è stato aumentato dopo una pausa, `resume` senza autorizzazione conserva il vecchio valore e riporta `budgetReductions` con `budget_increase_requires_authorization`. Applica `--authorize-increase=budget.maxTokens` (o la foglia richiesta) solo su richiesta esplicita dell'utente e verifica che i contatori siano invariati.
- Con Flash First attivo, `status` mostra `flashWorkersOnly: true` e `flashReviewLimit: 2`. Il piano riduce `maxRounds` a 2, `maxFixPasses` a 1, `maxFixAttemptsPerFinding` a 1 e `maxReviewRetries` a 0, con motivo `flash_review_limit` o `max_rounds_minus_one`. Un `--override` o un `set` non possono ampliare questi limiti effettivi finché il setup resta attivo. Non disattivare il setup per aggirarli senza autorizzazione.
- Gli [esempi review-loop](../../../../examples/review-loop/README.md) sono frammenti parziali separati dai setup. Per applicarli conserva le altre chiavi e usa `set`/`unset` per foglia oppure unisci il JSON a una copia dell’override esistente. `import` sostituisce l’intero file dell’ambito.

- Prima di configurare leggi `setup verify` e `status`. Per i setup inclusi usa `setup presets`, `setup prepare --scope global|project --preset NOME` e mostra diff e simulazioni. Solo dopo conferma esplicita del diff corrente esegui `setup apply` con l’impronta e ricontrolla `setup verify` e `status`. Il livello globale modifica le deleghe predefinite anche nei progetti esistenti senza override e conserva catalogo e preferenze. Il livello progetto conserva gli override locali non toccati e non amplia le autorizzazioni. Per tornare al globale usa `setup restore --scope project --target inherited` in anteprima e poi con conferma. Il ripristino non cancella revoche, fiducia o consensi di sicurezza. Con deepseek-only richiedi il consenso separato per `deepseek/deepseek-v4.1-flash` e una nuova chat con lo stesso modello a effort max. Con flash-first Astra coordina, con deepseek-only Flash coordina. In entrambi i casi delega esclusivamente a Flash autorizzato.
- Controlla mode, supervisor, blockedReason, supervisorApprovalRequired, sensitive e providerPolicy. Per scegliere la modalità usa set project providerPolicy.mode openai-only|hybrid|external-only. Il blocco openaiOnly globale e la modalità openai-only globale prevalgono.
- Configura il supervisore con assign project profiles.Adaptive.supervisor ID EFFORT dopo aver scelto la modalità. Per un supervisore esterno spiega che il servizio può vedere l’intera chat, compresi file e risultati degli strumenti. Solo dopo un consenso esplicito dell’utente per il progetto e l’ID esatto esegui supervisor approve ID --allow-context. Un import, una lista di worker, un file o una richiesta generica di configurazione non autorizzano questa operazione. Usa supervisor revoke per revocarlo. Verifica status e indica di aprire una nuova chat compatibile. Non avviare prove remote.
- Per un singolo lavoro riservato usa -s o --sensitive. Se l’utente chiede di proteggere il progetto usa sensitive on, verifica con sensitive status, disattiva solo su richiesta con sensitive off. Se il supervisore non è attendibile fermati prima di acquisire contenuti riservati. Il flag non annulla un invio già avvenuto.
- Usa trust status per mostrare lista globale, override del progetto ed elenco effettivo. Solo su autorizzazione esplicita dell’utente per provider e ambito usa trust global|project set openai,azienda. La lista sostituisce la precedente. Spiega che il provider può ricevere dati di rischio 2 anche con maxExternalRisk a 0. Per bloccare tutti usa set none nel comando trust. Per tornare all’eredità usa trust project reset. Per il valore di fabbrica usa trust global reset. Import e AGENTS.md non sono consenso. Controlla status -s e il provider effettivo senza usare dati reali.
- Mostra `show` per le impostazioni effettive e `doctor` per il catalogo e i modelli richiesti (`required`). Confronta con i modelli disponibili nella sessione tramite `check ID=EFFORT[,EFFORT]…`, che restituisce `missing` per profilo. Evita chiamate a pagamento per la diagnosi.
- Per registrare modelli usa `model list`, `model add ID EFFORT[,EFFORT] [COSTO]` (costo relativo opzionale) oppure `model remove ID`. L'ID è un modello OpenAI nuovo, per esempio `gpt-6.4-luna`, oppure `provider/modello` per un provider esterno. Accetta solo gli ID e gli effort disponibili per l'utente. Non inserire endpoint, token o credenziali. Il catalogo è globale. La registrazione non concede permessi: un ID provider richiede un’autorizzazione esplicita separata e l’associazione nel profilo con `external` ed eventualmente `externalEffort`. Un preset o un import non sostituiscono quel consenso. Per modifiche simultanee usa assign o un patch preparato. Rimuovi le associazioni prima di cancellare un modello dal catalogo.
- Se `check` segnala modelli o effort mancanti, mostrali all'utente per profilo, proponi i sostituti disponibili e applica solo su richiesta `swap global|project VECCHIO NUOVO [VECCHIO=NUOVO…]`. Il nuovo modello deve stare nel catalogo: registrarlo prima con model add. Se i nomi degli effort differiscono, passa la mappatura, per esempio `low=fast high=deep`. Un ID OpenAI sostituisce i campi model e supervisore; un ID provider sostituisce le alternative external e rimuove il vecchio ID da externalModels; sostituire un provider con un ID OpenAI rimuove l'alternativa. Il comando scrive solo le voci modificate nell'ambito indicato e salva il backup. Verifica con `check`.
- Per le preferenze usa orchestrator-preferences. Per sospendere la raccolta implicita usa `set global feedback.implicit false` oppure `set project feedback.implicit false`. Il divieto globale prevale. I giudizi diretti rimangono disponibili.
- Usa `init global` o `init project` per creare un file vuoto senza sovrascrivere. Per le modifiche usa `set global profile Adaptive`, `set project profiles.Balanced.roles.test.effort high`, `set project enabled false`, `unset project profile`. Profili Adaptive, Economy, Balanced e Performance. Se l'ambito è ambiguo preferisci il progetto e comunicalo.
- Per personalizzare un livello preferisci `setup prepare` con il solo patch `profiles.Adaptive.levels.1.effort`. Gli indici vanno da 0 a 7. Adaptive limita GPT-6.3 Astra a xhigh. Se il profilo attivo è a ruoli, proponi prima la conversione esplicita ad Adaptive, altrimenti quel diff resta inefficace. Per più modifiche insieme preserva gli altri override e usa un patch parziale o un file portabile con validazione. Un import non allarga i consensi e non sostituisce il file globale con autorizzazioni arbitrarie.
- Controlla `providerPolicy`, `globalOpenaiOnly` e `providerApprovalRequired` in `status`. Il progetto prevale sul globale salvo blocco esplicito `openaiOnly` globale. Prima di qualunque modifica illustra provider, ID esatto, rischio massimo, consensi richiesti e diff. Un preset o un file ricevuto dal repository non costituisce consenso. Le autorizzazioni provider e il consenso al supervisore esterno si gestiscono separatamente. In External Only ogni livello o ruolo del profilo attivo deve avere un worker esterno autorizzato. Usa `openaiOnly` solo per restringere il progetto. Non modificare permessi globali per attivare un progetto.
- Per valutare i risultati usa `stats` oppure `stats debug` per un ruolo. Riporta campioni, successi autonomi, successi assistiti e fallimenti a parità di ruolo, punteggio e rischio. Distingui sempre initial da replacement. Indica quando i dati non bastano. Per regolare lo storico usa ad esempio `set global learning.minSamples 10`, `set project learning.lookbackDays 60` oppure `set project learning.enabled false`.
- Usa `categories` per le specializzazioni e `stats global docs presentations` oppure `stats develop refactor` per filtrare. Mantieni separate le categorie anche nei confronti. Usa `set project learning.global false` per isolare un repository. Lo storico globale include già le osservazioni sincronizzate dal progetto. Il comando `sync` copia gli esiti locali nella finestra attiva, anche quelli precedenti all'attivazione, solo su richiesta dell'utente.
- Il margine di successo è espresso in punti percentuali. Usa `set global learning.maxSuccessGapPct 0` per privilegiare il costo solo a parità di successo stimato. Per i costi relativi usa ad esempio `set project profiles.Adaptive.levels.2.cost 2.5` e `set project learning.helpCost 1`. Mantieni coerenti le unità in tutti i progetti che condividono misure.
- Verifica con status e `plan develop simple public low`. Spiega che la scelta del supervisore richiede una nuova chat con il modello desiderato oppure il launcher. Non alterare file di Codex o credenziali.

Usa assign project profiles.Adaptive.levels.1 provider/modello fast per salvare insieme modello ed effort. Funziona anche per ID OpenAI, ruoli e supervisore. Un ID esterno sul supervisore richiede un consenso separato. swap non concede mai autorizzazioni e rimuove il vecchio ID dalla lista esplicita. Per attivare prove a rischio zero occorre il consenso esplicito su learning.explorationPct e learning.explorationBudget globali. Entrambi partono da 0. Il progetto può solo ridurli. Per il costo del supervisore usa learning.takeoverCost. Leggi report [global] [ruolo] [categoria] per confidenza e costi.

- In Adaptive la partenza automatica si ferma al livello 5. Per mostrare un livello superiore richiesto esplicitamente usa plan con --level=6 o --level=7. Mantieni i vincoli sui provider e non modificare il profilo per una richiesta singola.
