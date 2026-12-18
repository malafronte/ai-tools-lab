# Risoluzione dei problemi

## Installazione

**`codex plugin marketplace add` fallisce o non trova il catalogo.** Il percorso passato deve essere la cartella che contiene `.agents/plugins/marketplace.json`, cioè `codex-orchestrator`. Eseguire il comando da quella cartella con `.` oppure passare il percorso assoluto.

**`Node.js 22.12 o successivo (trovato …)`.** Aggiorna Node.js. Gli attributi di import JSON usati da `engine.mjs` richiedono quella versione.

**`Suite di test fallita: plugin non installato`.** L'installer si ferma prima di toccare la configurazione. Esegui `node --test .\orchestrator.test.mjs` per vedere quale test fallisce.

**`Esiste già codex-orchestrator@<altro marketplace>` o skill/hook duplicati.** Il pacchetto pubblico e quello sorgente usano ora lo stesso marketplace `orchestrator-local`, e l'installer rimuove automaticamente le copie duplicate e ripulisce le voci legacy `codex-orchestrator-marketplace` e `codex-orchestrator@codex-orchestrator-marketplace`; eventuali altri marketplace vengono deregistrati solo se offrono esclusivamente questo plugin. Se l'installazione manuale lascia un duplicato: `codex plugin remove codex-orchestrator@<altro-marketplace>`, `codex plugin marketplace remove <altro-marketplace>`, poi rilancia l'installer. Gli override in `$CODEX_HOME/orchestrator/` restano validi.

**La skill non compare tra quelle disponibili.** Controlla `codex plugin list --marketplace orchestrator-local --json` (`installed` e `enabled`), poi apri una **nuova chat**: le skill dei plugin vengono caricate all'avvio della chat.

**Il marketplace punta a una cartella spostata.** I marketplace locali registrano il percorso assoluto (`codex plugin marketplace list`). Se sposti il pacchetto: `codex plugin marketplace remove orchestrator-local`, poi rilancia `node install.mjs` dalla nuova posizione.

## Configurazione

**`Configurazione non valida` / `Chiave sconosciuta` / `Tipo non valido`.** Un file di override contiene una chiave che non esiste nei valori predefiniti o un valore del tipo sbagliato. `node $cli show` mostra la configurazione effettiva quando è valida; per trovare l'errore ripristina il backup con `node $cli import project .\.orchestrator\config.json.bak` (o l'equivalente globale) e reintroduci le chiavi una alla volta.

**`Modello o effort OpenAI non valido` / `Provider esterno sconosciuto`.** Il modello non è nel catalogo o l'effort non è ammesso. Confronta con `node $cli doctor`. Un nuovo ID OpenAI va prima registrato con `node $cli model add ID EFFORT,...`; un provider esterno deve essere anche presente in `externalModels`. Ricorda che in Adaptive GPT-6.3 Astra si ferma a `xhigh`.

**Un modello configurato non è più disponibile.** Esegui `node $cli check` con i modelli e gli effort restituiti dalla sessione (`list_agent_models`). Se compare in `missing`, registra l'eventuale sostituto con `model add` e sostituiscilo con `node $cli swap global|project VECCHIO NUOVO [VECCHIO=NUOVO...]`, poi ripeti `check`. La skill fa lo stesso prima di delegare; durante un ciclo un modello assente genera `unavailable` e passa alla rotta successiva chiedendo indicazioni all'utente.

**`Mappare con ...` durante `swap`.** Il nuovo modello non ammette lo stesso nome di effort del vecchio. Aggiungi la mappatura, per esempio `node $cli swap global gpt-6-luna gpt-6.4-luna medium=high`.

**`Provider esterno non autorizzato globalmente` durante `swap project`.** Il progetto non può aggiungere un provider esterno: esegui prima `node $cli set global externalModels ID,...` includendo anche gli altri provider da mantenere e `node $cli set global openaiOnly false`, poi ripeti lo `swap project`.

**`Modello nuovo non in catalogo. Registrarlo prima con model add`.** `swap` accetta solo ID già presenti nel catalogo effettivo. Esegui `node $cli model add` con gli ID e gli effort reali prima della sostituzione.

**`Modello non usato dai profili`.** Il vecchio ID non compare in alcun profilo o supervisore: controlla di aver indicato l'ID esatto oppure modifica direttamente il campo con `set`/`unset`.

**`Adaptive limita GPT-6.3 Astra a xhigh`.** Un override imposta `max` o `ultra` su Astra in Adaptive. Usa un effort tra `low` e `xhigh`.

**`Servono 8 livelli`.** Un override di `profiles.Adaptive.levels` ha un numero diverso di posizioni. La CLI crea otto posizioni vuote quando manca la lista; se la scrivi a mano, mantieni tutte e otto le posizioni (anche vuote: `{}`).

**`Configurazione cambiata. Riesaminare il task.`** Hai modificato la configurazione (inclusi `learning` e `loop`) dopo `start`. Il ciclo aperto non è più valido: rivaluta l'unità ed esegui un nuovo `start`.

**`Storico globale disattivato` con `stats global`.** `learning.global` è `false` nel progetto o nel globale. `stats` senza `global` resta disponibile.

## Supervisione

**`Revisione superata. Leggere state.`** L'evento è già stato registrato o la revisione non è l'ultima. Leggi `node $cli state RUN` e prosegui da lì, senza duplicare la consegna.

**`Ciclo chiuso`.** L'unità è già in `verified`, `blocked` o `takeover`. Per nuovo lavoro sulla stessa unità esegui un nuovo `start`.

**`Richiesta pendente o risposta duplicata`.** C'è una richiesta `Hn` in attesa: il prossimo evento deve essere `reply` con lo stesso ID. Oppure hai inviato `reply` senza una richiesta pendente.

**`ID richiesta errato`.** Gli ID sono progressivi: dopo `help H1` e `reply H1` la richiesta successiva è `help H2`.

**Il worker non usa il modello assegnato.** Interrompi il tentativo e registra `unavailable`: il motore passa alla rotta successiva senza consumare correzioni. Non scegliere sostituti fuori piano.

**Lock residuo dopo un arresto anomalo.** Controlla che nessun processo stia lavorando sul ciclo, poi rimuovi `<run>.json.lock` in `.orchestrator/runs/`.

## Feedback e preferenze

**L'hook non interviene.** Verifica, in ordine: `feedback.implicit` e `enabled` attivi in `node $cli status`; hook autorizzato in **Settings → Hooks** o `/hooks`; il ciclo avviato con `start` dalla stessa chat (l'indicatore di sessione viene creato solo se Codex espone l'identificativo del thread alla shell); `session_id` compatibile con quell'identificativo. In ogni caso resta la skill `$orchestrator-feedback` manuale.

**`Apprendimento implicito disattivato`.** `feedback.implicit` è `false` (nel globale o nel progetto). Un feedback `implicit` richiede il consenso attivo; `direct` funziona sempre.

**`Il feedback richiede un ciclo verificato della stessa categoria`.** Il `RUN` passato non è `verified`, oppure la categoria del feedback differisce da quella del ciclo. Controlla con `node $cli state RUN`.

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
