# Risoluzione dei problemi

## Installazione

**`codex plugin marketplace add` fallisce o non trova il catalogo.** Il percorso passato deve essere la cartella che contiene `.agents/plugins/marketplace.json`, cioè `codex-orchestrator`. Eseguire il comando da quella cartella con `.` oppure passare il percorso assoluto.

**`Node.js 22.12 o successivo (trovato …)`.** Aggiorna Node.js. Gli attributi di import JSON usati da `engine.mjs` richiedono quella versione.

**`Suite di test fallita: plugin non installato`.** L'installer si ferma prima di toccare la configurazione. Esegui `node --test .\orchestrator.test.mjs` per vedere quale test fallisce.

**`Esiste già codex-orchestrator@<altro marketplace>` o skill/hook duplicati.** Il pacchetto pubblico e quello sorgente usano ora lo stesso marketplace `orchestrator-local`, e l'installer rimuove automaticamente le copie duplicate e ripulisce le voci legacy `codex-orchestrator-marketplace` e `codex-orchestrator@codex-orchestrator-marketplace`; eventuali altri marketplace vengono deregistrati solo se offrono esclusivamente questo plugin. Se l'installazione manuale lascia un duplicato: `codex plugin remove codex-orchestrator@<altro-marketplace>`, `codex plugin marketplace remove <altro-marketplace>`, poi rilancia l'installer. Gli override in `$CODEX_HOME/orchestrator/` restano validi.

**La skill non compare tra quelle disponibili.** Controlla `codex plugin list --marketplace orchestrator-local --json` (`installed` e `enabled`), poi apri una **nuova chat**: le skill dei plugin vengono caricate all'avvio della chat.

**Il marketplace punta a una cartella spostata.** I marketplace locali registrano il percorso assoluto (`codex plugin marketplace list`). Se sposti il pacchetto: `codex plugin marketplace remove orchestrator-local`, poi rilancia `node install.mjs` dalla nuova posizione.

## Configurazione

**`Configurazione non valida` / `Chiave sconosciuta` / `Tipo non valido`.** Un file di override contiene una chiave che non esiste nei valori predefiniti o un valore del tipo sbagliato. `cxo show` mostra la configurazione effettiva quando è valida; per trovare l'errore ripristina il backup con `cxo import project .\.orchestrator\config.json.bak` (o l'equivalente globale) e reintroduci le chiavi una alla volta.

**`Modello o effort OpenAI non valido` / `Provider esterno sconosciuto`.** Il modello non è nel catalogo o l'effort non è ammesso. Confronta con `cxo doctor`. Un nuovo ID OpenAI va prima registrato con `cxo model add ID EFFORT,...`; un provider esterno deve essere anche presente in `externalModels`. Ricorda che in Adaptive GPT-6.3 Astra si ferma a `xhigh`.

**Un modello configurato non è più disponibile.** Esegui `cxo check` con i modelli e gli effort restituiti dalla sessione (`list_agent_models`). Se compare in `missing`, registra l'eventuale sostituto con `model add` e sostituiscilo con `cxo swap global|project VECCHIO NUOVO [VECCHIO=NUOVO...]`, poi ripeti `check`. La skill fa lo stesso prima di delegare; durante un ciclo un modello assente genera `unavailable` e passa alla rotta successiva chiedendo indicazioni all'utente.

**`Mappare con ...` durante `swap`.** Il nuovo modello non ammette lo stesso nome di effort del vecchio. Aggiungi la mappatura, per esempio `cxo swap global gpt-6-luna gpt-6.4-luna medium=high`.

**Provider non autorizzato nel progetto.** Controlla in status la lista effettiva, globalOpenaiOnly e providerApprovalRequired. Se il file proviene da un clone, esaminalo e importalo solo se approvi il rischio e gli ID indicati. Vedi [consenso locale](../PROVIDER.md).

**`Modello nuovo non in catalogo. Registrarlo prima con model add`.** `swap` accetta solo ID già presenti nel catalogo effettivo. Esegui `cxo model add` con gli ID e gli effort reali prima della sostituzione.

**`Modello non usato dai profili`.** Il vecchio ID non compare in alcun profilo o supervisore: controlla di aver indicato l'ID esatto oppure modifica direttamente il campo con `set`/`unset`.

**`Adaptive limita GPT-6.3 Astra a xhigh`.** Un override imposta `max` o `ultra` su Astra in Adaptive. Usa un effort tra `low` e `xhigh`.

**`Servono 8 livelli`.** Un override di `profiles.Adaptive.levels` ha un numero diverso di posizioni. La CLI crea otto posizioni vuote quando manca la lista; se la scrivi a mano, mantieni tutte e otto le posizioni (anche vuote: `{}`).

**`Configurazione cambiata. Riesaminare il task.`** Hai modificato la configurazione (inclusi `learning` e `loop`) dopo `start`. Il ciclo aperto non è più valido: rivaluta l'unità ed esegui un nuovo `start`.

**`Storico globale disattivato` con `stats global`.** `learning.global` è `false` nel progetto o nel globale. `stats` senza `global` resta disponibile.

## Setup guidato e ripristino

**`STALE_PREVIEW` durante `setup apply`.** Configurazione, policy, autorizzazioni, catalogo o disponibilità sono cambiati dopo `prepare`. Esegui di nuovo `cxo setup prepare` con gli stessi argomenti, mostra il nuovo diff e conferma la nuova impronta. Non riutilizzare la conferma precedente.

**`SETUP_CONFIRMATION_REQUIRED`.** `setup apply --scope ...` richiede `--fingerprint HASH --confirm`. `setup restore --scope ...` senza `--confirm` restituisce un’anteprima. `setup reset --confirm --fingerprint HASH` richiede conferma e impronta.

**`SETUP_BUSY`.** Un altro processo sta scrivendo nello stesso ambito. Attendi che termini. Un lock rimasto dopo un’interruzione forzata richiede verifica manuale del processo e del journal prima di riprovare.

**`SETUP_RECOVERY_REQUIRED` oppure `SETUP_JOURNAL_INVALID`.** Una scrittura è stata interrotta o il journal non è coerente. Esegui `cxo setup recover --scope global|project` nello stesso ambito. Un journal incoerente non viene eseguito e richiede di fermarsi senza copiare manualmente backup o configurazione.

**`SETUP_UNSAFE_PATH` oppure `SETUP_BACKUP_NOT_FOUND`.** Il percorso o il backup indicato non è un file regolare consentito oppure non esiste nell’ambito. Controlla `cxo setup backups --scope global|project` e `cxo setup paths --scope global|project`. `CODEX_HOME` deve stare fuori dalla radice del progetto.

**`SETUP_CONSENT_FORBIDDEN` o `SETUP_UNKNOWN_FIELD`.** Il patch o il preset contiene un campo non ammesso, per esempio fiducia, revoca, consenso o campo sconosciuto. Rimuovilo. Il setup non modifica fiducia, policy, revoche, approvazioni o consenso al supervisore. Una richiesta di autorizzazione resta separata e richiede conferma esplicita.

**`SETUP_BLOCKED` oppure `applicable: false`.** Il piano è incompatibile con un blocco globale, con il profilo attivo o con la disponibilità dichiarata. Leggi `blockingReasons` e le voci inefficaci del diff. Non aggirare il blocco con un override locale. Con `--available` una rotta mancante non viene sostituita implicitamente.

**`SETUP_INVALID_CONFIG` o `SETUP_INVALID_PROJECT_CONFIG`.** La configurazione candidata non supera la validazione del motore. Controlla l’output di `prepare`, correggi il patch o il preset e ripeti l’anteprima.

**Ho annullato o ripreso la guida a metà.** Annullare non scrive nulla e conserva le risposte già date. Riprendi dal punto interrotto. Un valore già indicato non viene richiesto di nuovo.

**Ho perso il codice di ripresa.** `cxo_resume_…` è restituito una sola volta e non compare nello stato su disco. Prepara un nuovo codice con `cxo continuity prepare SNAPSHOT_ID` oppure crea un nuovo snapshot. Un codice revocato o sconosciuto produce `CONTINUITY_CODE_INVALID` o `CONTINUITY_CODE_REVOKED`.

## Identità, continuità e policy

**`IDENTITY_REQUIRED`.** Manca un’identità completa e verificata. Passa `--chat-provider`, `--chat-model` e `--chat-effort` osservati dalla chat, con `--chat-ref` quando serve, oppure usa un host che esponga il modello effettivo. Un modello `provider/modello` non richiede il provider separato. Il launcher non deduce il modello dal catalogo.

**`unknown`, divergenza o avviso duplicato dell’identità.** `unknown` indica dati mancanti e blocca gli accessi che richiedono fiducia verificata. `divergent` segnala una rotta effettiva diversa da quella prevista senza riscrivere il setup salvato. Lo stesso cambio resta un solo avviso per chat, configurazione e stato di sicurezza. Senza `chatRef` stabile la chiave diventa volatile e l’avviso può ricomparire.

**`OWNER_CONFLICT` durante la ripresa.** Lo snapshot è già stato acquisito da un altro destinatario o da un altro proprietario concorrente. Lo stesso destinatario può recuperare una presa in carico già avvenuta dopo un’interruzione. Non forzare una seconda presa in carico. Se serve un nuovo destinatario, prepara un nuovo snapshot.

**`STALE_SNAPSHOT`.** Configurazione, policy, assistenza o risorse sono cambiate dopo la preparazione dello snapshot. Crea un nuovo snapshot e un nuovo codice. Lo snapshot precedente non viene riutilizzato.

**`CONTINUITY_EXPIRED`, `CONTINUITY_EVIDENCE_MISSING`, `CONTINUITY_RELEASE_UNPROVEN`.** Il codice o lo snapshot sono scaduti, oppure manca la prova di riconciliazione o di rilascio dei file di un worker non raggiungibile. Non marcare un worker come libero senza prova esplicita. Un lavoratore raggiungibile conserva il proprio stato.

**`RECONCILE_DELIVERY` durante la riconciliazione.** Esiste una consegna `attempted`, `accepted` o `unknown` non conclusa. Verifica lo stato reale dello stesso tentativo con `cxo assistance status RUN --recover` e registra l’esito. Non inviare un secondo messaggio.

**`POLICY_BUSY`, `POLICY_CONFLICT`, `POLICY_UNKNOWN_FIELD`, `POLICY_UNSUPPORTED_SCHEMA`.** Un’altra scrittura è in corso oppure la revisione è cambiata: rileggi `cxo policy status` prima di ripetere. Campi sconosciuti o versioni future vengono rifiutati. `POLICY_HOME_INSIDE_PROJECT` indica che `CODEX_HOME` è dentro il progetto, sposta il profilo fuori dal repository.

**Una revoca sembra scomparsa dopo il ripristino di un backup.** Le revoche sono autorevoli e restano attive anche se la configurazione viene ripristinata. Controlla `cxo policy status` e `cxo trust status`. Una revoca impedisce accessi successivi e non annulla dati già trasferiti.

**`ID non consecutivo` o `H2 prima di H1`.** Gli ID di assistenza sono progressivi per run. Una richiesta per volta e risposta con lo stesso ID. Un run terminale non si riapre e una risposta tardiva viene rifiutata.

**La dashboard Assistenza e continuità è vuota o mostra `N/D`.** Verifica `cxo analytics assistance status`, esegui `cxo analytics assistance sync` solo se la raccolta è autorizzata e controlla filtri, progetto escluso, periodo e retention. Con la raccolta disattivata `sync` restituisce `telemetry_disabled`. Per provare l’interfaccia usa `cxo analytics assistance demo` oppure `GET /api/ux/demo`. Una risposta registrata non basta per il successo: servono consegna confermata ed esito verificato.

**`UX_LOCAL_AUTH_REQUIRED` o `403` sulle rotte `/api/ux/*`.** Le rotte richiedono il cookie di sessione locale `cxo_session` emesso da `/api/session` o dal caricamento della dashboard e, per le mutazioni, `X-CSRF-Token`. Apri la dashboard dallo stesso host locale e verifica Origine. Il CORS non è abilitato.

## Supervisione

**`Revisione superata. Leggere state.`** L'evento è già stato registrato o la revisione non è l'ultima. Leggi `cxo state RUN` e prosegui da lì, senza duplicare la consegna.

**`Ciclo chiuso`.** L'unità è già in `verified`, `blocked` o `takeover`. Per nuovo lavoro sulla stessa unità esegui un nuovo `start`.

**`Richiesta pendente o risposta duplicata`.** C'è una richiesta `Hn` in attesa: il prossimo evento deve essere `reply` con lo stesso ID. Oppure hai inviato `reply` senza una richiesta pendente.

**`ID richiesta errato`.** Gli ID sono progressivi: dopo `help H1` e `reply H1` la richiesta successiva è `help H2`.

**Il worker non usa il modello assegnato.** Interrompi il tentativo e registra `unavailable`: il motore passa alla rotta successiva senza consumare correzioni. Non scegliere sostituti fuori piano.

**Lock residuo dopo un arresto anomalo.** Controlla che nessun processo stia lavorando sul ciclo, poi rimuovi `<run>.json.lock` in `.orchestrator/runs/`.

## Automatic Review Loop

**`MISSING_CRITERIA` oppure `INVALID_OPTIONS`.** `review-loop plan` e `start` richiedono un ID e `--criteria=AC1,AC2`. Usa `cxo review-loop --help`, passa i flag nella forma `--flag=valore` e non usare `--override` per un file completo: l’override effimero contiene il blocco interno di `reviewLoop`.

**`HOST_AVAILABILITY_REQUIRED`, `MODEL_UNAVAILABLE` o `ROUTE_MISMATCH`.** Passa a `plan`, `start`, `next`, `worker_reserved` e `resume` la mappa effettiva del host con `--available=<JSON>` oppure `CODEX_ORCHESTRATOR_AVAILABLE`. La mappa deve contenere modelli ed effort realmente disponibili nella sessione. Non avviare worker e non sostituire il modello manualmente quando la rotta non è autorizzata.

**`ROOT_CONFIGURATION_MISMATCH`.** Le radici congelate con `--roots` sono diverse dalla lista passata. Usa la stessa lista relativa alla cartella del progetto, per esempio `[{"id":"app","path":"."},{"id":"lib","path":"../B"}]`, oppure ometti il flag nelle chiamate successive. Le radici devono restare sullo stesso volume.

**`VERSION_MISMATCH`, `STALE_REVISION`, `ROUND_MISMATCH`, `PASS_MISMATCH`.** Il file è cambiato dopo il congelamento oppure la revisione non è corrente. Leggi `review-loop status ID` o `next ID`, registra la nuova versione con il flusso previsto e usa il `campaignRev` restituito. Non riutilizzare comandi con revisioni vecchie e non azzerare i costi già sostenuti.

**`review_loop_disabled` o `POLICY_CHANGED`.** `reviewLoop.enabled` è falso, l’orchestrazione è disabilitata oppure una protezione o fiducia è cambiata. Rivaluta configurazione e sensibilità. Non riattivare silenziosamente un provider o rimuovere `-s` per far passare la ripresa.

**`audit_read_only`.** La review di audit ha trovato difetti bloccanti e il ciclo resta in sola lettura. Chiudi con `incomplete` o avvia una richiesta distinta con correzioni solo se l’utente lo autorizza. Non convertire un audit in `fixing`.

**`round_limit`, `fix_pass_limit`, `finding_attempt_limit`, `worker_start_limit`.** Un limite del ciclo è esaurito. Chiudi i run aperti e termina con `incomplete`, riportando ID residui, ultima prova e budget. Non rinominare un difetto, non aprire un nuovo run per lo stesso blocco e non cambiare i contatori a mano. Una campagna incompleta è terminale: serve una nuova richiesta derivata.

**`insufficient_budget`, `unknown_cost`, `monetary_budget_unverifiable`.** Mancano token, tempo o un costo confrontabile. La prenotazione viene rifiutata prima della delega. Mostra il dato `N/D`, non convertire valute e non trattare l’ignoto come zero. Dopo una pausa puoi riprendere solo con disponibilità verificata e, se la configurazione aumenta il budget, con `--authorize-increase=budget.maxTokens` (o la foglia richiesta) autorizzato dall’utente. Senza flag il vecchio tetto resta attivo e compare `budget_increase_requires_authorization`.

**`review_incomplete` o report respinto.** La matrice di copertura è incompleta, contiene una prova mancante o un duplicato, oppure sono esauriti i retry. Chiedi al revisore di integrare lo stesso round e la stessa versione. Per `blocked` e `not_applicable` serve `reason`, con `proofRef` facoltativo. Solo `pass` e `fail` richiedono `proofRef`. Non aprire una review pulita su una versione diversa per aggirare il problema.

**`REVIEWER_REQUIRED` o `REVIEWER_CONFLICT`.** Serve un revisore diverso dai writer e, con `freshReviewerContext`, distinto da ogni altra review. Usa un contesto pulito. Se l’host non lo consente, dichiara la verifica ridotta e chiedi autorizzazione esplicita prima di disattivare `independentReviewer`.

**Flash First riduce i round.** Con `flashWorkersOnly` e `flashReviewLimit: 2`, `plan` mostra `reductions` con `flash_review_limit`, `max_rounds_minus_one` e `limited_by_fix_passes`. Non è un errore: due round sono il limite effettivo. Un `--override` con più round viene ridotto e la review non passa ad Astra se Flash manca o è vietato.

**La dashboard Review Loop è vuota o mostra `N/D`.** Verifica `cxo analytics status`, esegui `cxo analytics sync` solo se la raccolta è autorizzata e controlla filtri, progetto escluso, periodo, retention e qualità `unknown`. Se analytics è disattivata, `cxo review-loop report ID` resta disponibile. Per provare l’interfaccia usa la modalità demo esplicita: `GET /api/demo` restituisce `demo: true` e `reviews` con lo stesso schema reale, senza scrivere in SQLite.

**Migrazione o rollback.** Prima di aggiornare un database reale esegui un backup consistente di `analytics.db`. Lo schema corrente è v5. Disattivare `analytics` o `reviewLoop` non retrocede il database. Per il rollback ripristina software e schema compatibili conservando log, configurazioni e dati dell’utente. Non cancellare il registro operativo per forzare una risincronizzazione e non riattivare un progetto escluso o un purge.

## Feedback e preferenze

**L'hook non interviene.** Verifica, in ordine: `feedback.implicit` e `enabled` attivi in `cxo status`; hook autorizzato in **Settings → Hooks** o `/hooks`; il ciclo avviato con `start` dalla stessa chat (l'indicatore di sessione viene creato solo se Codex espone l'identificativo del thread alla shell); `session_id` compatibile con quell'identificativo. In ogni caso resta la skill `$orchestrator-feedback` manuale.

**`Apprendimento implicito disattivato`.** `feedback.implicit` è `false` (nel globale o nel progetto). Un feedback `implicit` richiede il consenso attivo; `direct` funziona sempre.

**`Il feedback richiede un ciclo verificato della stessa categoria`.** Il `RUN` passato non è `verified`, oppure la categoria del feedback differisce da quella del ciclo. Controlla con `cxo state RUN`.

**`Preferenza non trovata`.** L'ID non esiste nell'ambito indicato. Elenca con `preferences project list` e `preferences global list`.

**Le preferenze sono scomparse dopo un aggiornamento di Codex.** Non sono scomparse: il peso decade con `feedback.halfLifeDays`. Elencale per vedere il `weight` corrente.

## Statistiche

**`stats` non mostra nulla.** Non ci sono esiti nella finestra (`lookbackDays`, 90 giorni) oppure il supervisore non ha registrato `verified`/`failed`. Gli esiti si registrano solo con `event`.

**Le stime non cambiano la scelta.** Servono almeno `minSamples` esiti per ruolo, categoria, punteggio, rischio, modello ed effort. All'inizio è normale restare sul livello teorico.

**`Sincronizzazione disattivata`.** `sync` richiede `learning.enabled` e `learning.global` attivi.

**`Esito salvato solo nel progetto. Riprovare con sync.`** Manca il permesso di scrittura su `$CODEX_HOME/orchestrator/history/`. L'esito è al sicuro nel progetto; `sync` lo copia quando il permesso torna.

## Launcher CLI

**`Configurazione non valida` all'avvio.** Come per il caso nella sezione Configurazione: il launcher legge `status` prima di partire.

**Il launcher scrive in una cartella diversa da quella attesa.** Il launcher usa `CODEX_HOME` se definita, altrimenti `~/.codex`. Il profilo è `codex-orchestrator.config.toml` in quella cartella.

**Su Windows il launcher non trova `codex`.** Deve stare nel `PATH` della shell. Con fnm, verifica che l'alias di default punti a una versione con `codex.cmd` presente (`where.exe codex`).
