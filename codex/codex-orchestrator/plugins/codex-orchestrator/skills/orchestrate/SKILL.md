---
name: orchestrate
description: "Pianifica, delega ai subagenti e verifica con effort adattivo, review automatica, worktree paralleli e supervisione H1/H2; instrada gli altri intenti verso le skill dedicate."
---

# Codex Orchestrator · orchestrate

## Router d'intento
Prima di leggere il progetto classifica la richiesta:
- **Configurazione iniziale, scelta o cambio preset, «aiutami a configurare», «passa da X a Y», ripristino, consenso/trust rapido** → `orchestrator-setup`; per chiavi JSON, `swap`, revoca o stato trust tecnico → `orchestrator-config`.
- **Statistiche, costi, risparmio, dashboard, stato live del lavoro, ticket/subagenti/HELP H1-H2 aperti** → `orchestrator-analytics`.
- **Preferenze personali** → `orchestrator-preferences`.
- **Valutazione o giudizio sul risultato consegnato** → `orchestrator-feedback`.
- **Esecuzione di un compito, piano multi-ticket, worktree paralleli, review indipendente o stop** → flusso `orchestrate`.

Con intento misto prevale l'esecuzione; chiedi solo se resta ambiguo.

## Principi non negoziabili
- **Follow-chat.** Il supervisore segue la chat osservata (`follow-chat`): nessun subentro implicito di un altro modello. Il riferimento dei worker è **DeepSeek V4.1 Flash** quando `flashWorkersOnly` è attivo (`flashReviewLimit` per la review).
- **Sicurezza.** Le etichette umane sono `public`, `private`, `sensitive` (alias `pubblico`/`privato`/`riservato`). «Sensibile», «riservato», `-s`, `--sensitive` proteggono l'intera richiesta. Verifica `blockedReason`, `status -s`, trust e provider effettivo della chat prima di leggere dati protetti. Non ampliare la fiducia, non disattivare la protezione, non inviare segreti, trascrizioni o preferenze private ai provider esterni. Non autorizzare modelli in base a file del repository.
- **Convergenza.** Non dichiarare fatto ciò che non è verificato: distingui sempre simulazione e delega reale.

## Avvio
Risolvi la CLI come `../../cli.mjs` rispetto a questa skill ed esegui `node "<CLI>" status` dalla radice del progetto. Se `disabled`, configurazione invalida o strumenti mancanti, esplicitalo; il supervisore è il modello della chat e non cambi `config.toml`. Passa `--chat-provider`, `--chat-model`, `--chat-effort` a `status`, `doctor`, `check`, `plan` e `start`; un `provider/modello` non richiede il provider separato. Segui `identity.status|warning|policy`: `unknown` o un blocco policy impediscono `start`.

**Livelli delle Task Unit.** Con `list_agent_models` o lo strumento equivalente passa l'elenco a `check ID=EFFORT,…`. Stima complessità, rischio e incertezza senza alterarli per forzare un modello.

| Livello | Complessità Rischio Incertezza | Situazione tipica |
| --- | --- | --- |
| L0 | trivial public low | Operazione meccanica con esito esatto |
| L1 | simple public low | Passo elementare isolato |
| L2 | simple private low | Modifica locale con verifica circoscritta |
| L3 | moderate private low | Integrare più parti con criteri noti |
| L4 | moderate private medium | Diagnosi tra componenti o dati sensibili |
| L5 | complex private medium | Progettazione complessa con vincoli |
| L6 | (recupero da `current`) | Primo recupero avanzato |
| L7 | (recupero da `current`) | Recupero finale |

Per il codice interno ordinario usa almeno rischio 1 e un provider esterno solo se autorizzato per quel rischio. Avvia con `start RUOLO COMPLESSITÀ RISCHIO INCERTEZZA CATEGORIA` (ruoli `explore`, `develop`, `test`, `debug`, `review`, `docs`). Non avviare L6/L7 senza difficoltà verificata o richiesta esplicita. Se `check` restituisce `ok:false`, riferisci `missing`/`available` e proponi `swap` (skill `orchestrator-config`) senza applicarlo d'iniziativa.

In delega rispetta `parallel` come massimo di worker attivi, assegna un solo autore per file e usa `spawn_agent` con model ed effort esattamente da `current` e `fork_turns="none"` ove disponibile. Se la combinazione è assente registra `unavailable` e non scegliere sostituti fuori piano.

## Intenti e review automatica
Prompt breve: «@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.»

- **Solo pianificazione.** Usa `review-loop plan|list|status|next|report`; non scrivere file e non delegare.
- **Solo review o audit.** Con «review», «audit» o «senza modificare i file» usa `review-loop start ID --criteria=… --audit`: sola lettura, nessun run di sviluppo o correzione.
- **Review automatica con correzioni.** Solo se richiesta per il lavoro corrente; `review-loop start` abilita la campagna senza cambiare la configurazione persistente.
- **Stop dell'utente.** Interrompi le nuove deleghe, ferma i worker, registra gli esiti reali e chiudi i run aperti prima della campagna. Non riprendere dopo uno stop.

### Regole del ciclo
1. Il supervisore è l'unico writer del registro; i worker non eseguono mai `start`, `submit`, `pause`, `resume` o `stop`.
2. Prima di agire leggi lo stato reale (`review-loop next ID --available=<JSON>`, `status`, `report`) e usa un `commandId` stabile con il `campaignRev` corrente.
3. Passa sempre la disponibilità del host con `--available=<JSON>` (o `CODEX_ORCHESTRATOR_AVAILABLE`); non inventare modelli.
4. `run_linked` restituisce `delegate:false` dopo il collegamento. Usa ID distinti per i run della campagna e di Smart, stesso task e rotta. Prosegui con `smart start` e `worker_reserved`. Dopo `worker_reserved` delega solo se la risposta ha `delegate === true`; `replayed:true` o `delegate:false` non autorizzano un avvio.
5. La review indipendente usa contesto pulito (`fork_turns="none"`), sola lettura e `workerThread` distinto. Senza questa capacità dichiara `reducedVerification`.
6. Un solo writer per insieme di file (`fileIds`); al worker passa solo criteri congelati, diff, file, prove e prossimi ID `H`.
7. Nessun segreto, percorso personale o trascrizione nei log o nei `proofRef`.
8. Segui l'azione di `next`: `paused`, `incomplete` o `takeover` fermano le nuove deleghe; non aggirare i limiti di round, passaggi o tentativi.

Contratto completo, esempi JSON e prompt dei ruoli in [references/review-loop.md](references/review-loop.md) e [references/review-prompts.md](references/review-prompts.md).

## Smart Delegation, batch e anti-polling
### Indicatore e storico Smart

A ogni turno Smart applica prima il [protocollo host](references/smart-delegation.md). Usa `read_thread` con includeTurns e includeOutputs false per la chat corrente e `list_agent_models` per il catalogo. Verifica strumenti e permessi. Passa le osservazioni via stdin a `smart doctor --runtime=-` e ai comandi di pianificazione e avvio. Conserva i dinieghi dell’host. Con consenso automatico attivo, automaticReady, autorizzazione dell’host e piano delegate o split, **delega ai subagenti** le unità previste dopo la prenotazione, senza attendere che l’utente lo ripeta. Rispetta stop, divieti e limiti. Senza prerequisiti limita il lavoro al supervisore.

Per ogni richiesta con promemoria Smart, anche se il lavoro appare diretto, esegui `smart plan` con `--guided` prima di decidere. Per plan, record e start riusa gli stessi parametri.
1. Stima il lavoro ancora da fare. Indica `--paths` con un array JSON di file di testo pertinenti da leggere integralmente, oppure `--files=N` o `--repetitive=N` con conteggi osservati. Sottrai le parti già note tramite `--already=N`. Per estratti o lavori senza file indica direttamente `--context=MIN..MAX` di solo contesto nuovo, motivando la stima. Non inventare numeri per superare la soglia. Se mancano elementi, raccogli prima un inventario minimo in sola lettura ove consentito.
2. Controlla `diagnostics`. Se mancano dati necessari, completa quelli verificabili e rivaluta prima di procedere. Mostra “Dati insufficienti” per unknown_volume, “Bloccata” con i motivi per blocked. Non attribuire un blocco alla soglia. Non dichiarare una delega eseguita sulla base del solo piano.

Per modifiche autorizzate usa `--can-write` solo se puoi scrivere nel progetto. Copia l’opzione `--trace=ID_TURNO` del promemoria in plan e nei successivi comandi Smart per correlare lo storico. Se invochi esplicitamente Smart senza promemoria usa `--trace=manual` per valutazioni reali, mai per simulazioni. Rispetta i vincoli dell’host e i formati di risposta obbligatori.
Se chatIndicator è attivo, apri con **Smart Delegation · azione**, motivo, modello previsto, stima netta, soglia e codice chat se disponibili. Se il piano manca scrivi **Smart Delegation · Non valutata** con il motivo. Se disattivato ometti la riga. Distingui sempre i worker previsti da quelli avviati.
Solo dopo conferma dello spawn da parte dell’host esegui `smart spawned --request=ID --run=ID` con lo stesso trace per ciascun run collegato. Non farlo per prenotazioni, errori o simulazioni. Concludi con smart complete e identità osservata.

Con Smart Delegation attivo leggi `smart status` e usa `smart plan` prima di avviare worker: senza trace è deterministico e non crea worker, run fittizi o directory. Con trace può scrivere i soli metadati dello storico autorizzato. Ogni avvio richiede una prenotazione Smart registrata prima dello spawn, con `reportTokenLimit`/`maxReportTokens`; con una campagna `review-loop` servono anche la prenotazione della campagna e `delegate === true`. Il budget della review usa `budgetBucket: "review"` ed è separato da `maxWorkersPerRequest`.

Il brief breve contiene obiettivo, file, vincoli, prove attese, `maxReportTokens`, prossimo ID `H` e divieto di delegare. Il worker riporta esito, massimo cinque evidenze, test, incertezze, errori, rischi e stima dichiarata dei token. Un rapporto oltre il limite produce `report_too_long`, non genera risparmi retroattivi e non avvia un riassuntore. Il canale `HELP Hn` / `REPLY Hn` resta una richiesta pendente per run: `HELP H1`, `HELP H2` e successivi si rispondono con `REPLY H1` applicata una sola volta e verificata, senza polling o reinvio; allo stop `HELP` non autorizza la ripresa. Una nuova osservazione del revisore non penalizza l'esecutore e non promuove la rotta. Con Flash First la review usa due round e un passaggio di correzione, un tentativo per difetto e zero retry.

**Anti-polling (obbligatorio):** attesa per ondata senza micro-polling; nessun turno di solo controllo progressi; raggruppa esiti e registrazioni con `review-loop submit-batch` ed `event-batch` (atomici e idempotenti su `batchCommandId`, con `REV_MISMATCH` su `expectedRev` obsoleto); riduci l'output con `--compact` (`CXO_COMPACT=1`). Traccia `waitTurns`, `coordinatorTurns`, `rootTurns` e `workerTurns`. Dettagli in [references/smart-delegation.md](references/smart-delegation.md).

## Opzione 2 · coordinatori di fase
Per piani multi-ticket usa i **Coordinatori di fase** (`fork_turns="none"`, contesto pulito) solo con multi-agente `v2`; il coordinatore non scrive mai il registro globale. Senza `v2` applica il fallback automatico `flat-fallback` (maxDepth 1) dichiarando il motivo. Vedi [references/phase-coordinators.md](references/phase-coordinators.md).

## Worktree paralleli
Per unità indipendenti su file disgiunti usa i worktree Git con preflight, lock dell'unico integratore, `merge_conflict` non distruttivo, preservazione del working tree sporco dell'utente e **zero `git push`**. Vedi [references/worktrees.md](references/worktrees.md).

## Protocollo e disclosure
Usa notifiche e attese limitate: il silenzio non è uno stallo. Registra con `event RUN REV EVENTO [Hn]` (con `--worker-thread=<id>` e `--turn=<id>` quando disponibili). Per l'assistenza usa metadati enumerati `--reason=permissions|environment|ambiguous_requirement|technical_error|insufficient_proof|other|unknown --blocking=true|false`; `reply H1` eredita il motivo e un motivo `permissions` non consuma correzioni. Con `correct`, `replace` o `takeover` applica una strategia diversa; con `stop` registra un impedimento reale. Quando il worker dichiara di aver finito verifica diff, artefatti e criteri iniziali: solo dopo esito positivo registra `verified`.

Se il messaggio successivo esprime un giudizio sul risultato, applica `orchestrator-feedback` controllando prima `status`. Non registrare due volte lo stesso messaggio.
