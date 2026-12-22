# Risorse condivise, assistenza e test isolati

Questa guida copre UX-06 e i criteri A17–A21. Il coordinatore e il runner vivono nella radice `N` della distribuzione, accanto a `install.mjs` e `start.mjs`. Non modificano configurazioni, profili, regole dell’host o impostazioni amministrate.

## Scelta del runner

Il progetto non espone un comando `cxo test` con superfici chiuse. UX-06 usa quindi il runner locale `test-runner.mjs`, disponibile nella stessa radice `N` in entrambe le distribuzioni previste.

Prerequisiti:

- Node.js 22.12 o successivo, come richiesto da `install.mjs`.
- Sorgenti e test della distribuzione nella radice `N`.
- Per `browser` e `full`, il supervisore fornisce già `playwright-python.cmd` nel `PATH` e una directory esistente in `PLAYWRIGHT_BROWSERS_PATH`. Il runner non installa browser o dipendenze.

Comandi ammessi:

```text
node test-runner.mjs --suite unit [--json]
node test-runner.mjs --suite integration [--json]
node test-runner.mjs --suite browser [--json]
node test-runner.mjs --suite full [--json]
node test-runner.mjs --help
```

Ogni altro argomento viene respinto con codice 2. Non sono ammessi filtri, percorsi, comandi, variabili d’ambiente o opzioni aggiuntive.

Le suite ammesse sono definite in modo chiuso:

| Suite | Contenuto |
|---|---|
| `unit` | File `*.test.mjs` della radice, esclusi `*.integration.test.mjs` e `*.browser.test.mjs` |
| `integration` | File `*.integration.test.mjs` |
| `browser` | Solo `dashboard.playwright.py`, tramite l’ambiente Python Playwright già installato |
| `full` | `unit`, `integration` e `browser` in sequenza |

`browser` richiede un file `dashboard.playwright.py` regolare, `PLAYWRIGHT_BROWSERS_PATH` esistente e il comando centralizzato già installato. Su Windows il runner risolve `playwright-python.cmd` nel `PATH` prima di isolare l’ambiente, individua `.local/share/playwright-python/.venv/Scripts/python.exe` e avvia direttamente quell’eseguibile, senza `cmd` o shell. La risoluzione usa il profilo padre oppure la posizione del wrapper, quindi continua a funzionare dopo la sostituzione di `USERPROFILE`. Il passaggio browser imposta anche `PLAYWRIGHT_SKIP_BROWSER_GC=1`. Su sistemi POSIX usa `playwright-python`.

### Ambiente isolato e pulizia

Il coordinamento del run `test-<uuid>` resta in `.orchestrator/sandbox/`, dove risiedono worker e stato del coordinatore. I processi figli non usano quel percorso come profilo: il runner crea con `mkdtemp` una directory breve `cxo-t-<suffisso>` direttamente sotto la radice canonicalizzata di `os.tmpdir()`. Il profilo è figlio diretto della directory temporanea autorizzata, contiene `.cxo-owner.json` e prepara directory separate per:

- `CODEX_HOME`;
- `HOME` e `USERPROFILE`;
- `TEMP`, `TMP` e `TMPDIR`;
- dati, cache, configurazione e stato XDG;
- `APPDATA` e `LOCALAPPDATA`.

Tenere il profilo fuori dal progetto evita che `CODEX_HOME` ricada sotto la radice del progetto o sotto un antenato con `.git` e `.orchestrator/config.json`, condizione richiesta dai test di review. Anche un test annidato riceve un `TEMP` breve e può creare a sua volta il proprio profilo senza superare il limite legacy di Windows.

Il thread è sempre sintetico con prefisso `synthetic-test-`. Le variabili di credenziali dell’ambiente padre, come chiavi API e token, non vengono copiate. `PLAYWRIGHT_BROWSERS_PATH` viene passato solo al passaggio browser. I test Node ricevono un ambiente privo di quel percorso. Su Windows i percorsi lunghi passati a Python usano il prefisso nativo `\\?\` quando superano il limite legacy.

Al termine il runner pulisce il profilo breve solo dopo aver verificato che sia figlio diretto di `os.tmpdir()`, che non sia un collegamento e che il marcatore di proprietà corrisponda. Pulisce poi l’area di coordinamento e il relativo stato. `.gitignore` esclude `.orchestrator/` e i file temporanei. Nessun file viene scritto in `$CODEX_HOME` reale.

### Esiti e codici di uscita

| Codice | Esito | Significato |
|---|---|---|
| `0` | `passed` | Tutti i passaggi richiesti sono superati |
| `2` | `invalid_usage` | Argomenti o suite non ammessi |
| `3` | `failed` | Test applicativo fallito o processo terminato con errore |
| `4` | `permission_denied` | Avvio o accesso negato, per esempio `EPERM` o `EACCES` |
| `5` | `missing_prerequisite` | Test, script browser, comando o cache browser mancanti |
| `6` | `skipped` | Il processo è terminato con test saltati e nessun fallimento |
| `7` | `error` | Errore del runner, isolamento incompleto o pulizia non riuscita |

Per i passaggi Node il runner legge il reporter TAP. Una suite con test saltati non viene marcata come superata. In `full`, un errore o fallimento prevale su permessi, prerequisiti mancanti e test saltati. Il rapporto JSON contiene solo stato, conteggi e nomi dei passaggi, senza output dei test né percorsi personali.

## Preflight delle risorse

Le richieste vengono validate prima di qualsiasi scrittura. `preflightRequest({request, root})` restituisce uno dei quattro stati del contratto:

| Stato interno | Etichetta | Significato |
|---|---|---|
| `available` | `disponibile` | La capacità è già dimostrata o autorizzata nel perimetro corrente |
| `unknown` | `ignota` | Manca evidenza locale o serve una decisione dell’host |
| `denied` | `negata` | Policy, ambiente, permessi o evidenza host rifiutano l’operazione |
| `missing` | `mancante` | Manca un prerequisito, un modulo o una risorsa necessaria |

Schema minimo della richiesta:

```js
{
  schemaVersion: 1,
  resource: { kind: 'path', path: 'fixtures' },
  operation: 'write',
  purpose: 'test',
  risk: 0,
  session: 'synthetic-session',
  version: '2.14.0',
  policy: { revision: 'policy-1', permissions: { write: 'allow' } },
  environment: { id: 'synthetic-node24', capabilities: { sqlite: 'available' } }
}
```

Tipi di risorsa ammessi: `path`, `sqlite`, `symlink`, `hardlink`, `chromium`, `secondRoot`, `process`, `network`. Coppie risorsa–operazione:

| Risorsa | Operazioni |
|---|---|
| `path`, `sqlite`, `secondRoot` | `read`, `write` |
| `symlink`, `hardlink` | `create-link` |
| `chromium` | `launch` |
| `process` | `execute` |
| `network` | `connect` |

Il rischio accetta `0`, `1` o `2`. Sono accettati anche gli alias documentati `ordinary`, `sensitive` e `privileged`. Per `path`, `sqlite` e `secondRoot` con rischio `0`, `read` e `write` sono gestiti nell’area interna del worker. Le altre operazioni, oppure un rischio maggiore di zero, passano dal coordinamento centralizzato.

La policy ammette solo i campi `revision`, `permissions`, `capabilities`, `denied`, `grants` e `authorizedRoots`. I divieti prevalgono su autorizzazioni, capacità e preset. I grant richiedono risorsa e operazione esatte. Una policy può anche elencare una seconda radice esatta con operazioni e finalità ammesse. Percorsi simili o sorelle non corrispondono.

### Sicurezza dei percorsi

Prima di creare directory o file, il coordinatore verifica:

- assenza di segmenti `..`;
- contenimento nella radice autorizzata canonicalizzata;
- assenza di collegamenti simbolici, junction o reparse point lungo tutti i componenti;
- assenza di collegamenti fisici con più nomi (`nlink > 1`);
- nomi riservati di Windows, due punti alternativi e segmenti terminanti con punto o spazio;
- radice autorizzata fisica, non un link;
- assenza di collisioni con file o directory già presenti.

Traversal, link, junction, percorsi esterni e radici collegate producono `PATH_UNSAFE` prima di qualsiasi scrittura. Una collisione sull’area worker produce `COLLISION` e non cancella contenuti già presenti. Una seconda radice viene attraversata solo quando il suo percorso canonico compare esattamente in `policy.authorizedRoots` per l’operazione e la finalità richieste.

Gli errori usano codici stabili e messaggi sanificati. Non contengono percorsi personali, stack trace o output grezzo. `serializeResourceError` restituisce i campi pubblici `code`, `message`, `action` ed eventuale `errorCode`.

### Tabella e bisogni residui

`buildPreflightTable(results)` produce righe con:

- risorsa comprensibile;
- operazione;
- stato e etichetta italiana;
- alternativa interna o centralizzata;
- azione dell’utente;
- elenco aggregato `residualNeeds` per gli stati non disponibili.

Il testo non offre mai la disattivazione delle protezioni. Le conferme residue vengono indicate come azioni mirate e raggruppate, non come autorizzazioni generiche.

## Coordinatore, prenotazioni e dinieghi

`new ResourceCoordinator({root, runId, now})` usa un run esplicito oppure ne genera uno interno. `submit(request)` valida la richiesta, registra l’intenzione e assegna un worker con identificativi generati internamente. Restituisce:

- `requestId`, `workerId` e `space` con il percorso relativo `.orchestrator/sandbox/<run>/<worker>`;
- `groupKey` e `decisionKey`;
- `state`, `route`, `source` e `reason`;
- `reservation` con ruolo `owner`, `follower`, `reused` o `none`;
- eventuale `proposal` sanificata.

### Chiavi e riutilizzo

`groupKey` lega contenuto, operazione, finalità, rischio, versione, sessione, radice, policy e ambiente. Una prova positiva viene riutilizzata solo con chiave identica.

`decisionKey` esclude la sessione e identifica il perimetro della decisione. Un diniego resta valido per richieste successive con stessa risorsa, operazione, finalità, versione, radice, policy e ambiente, anche in una nuova sessione. Cambiare policy, radice, versione o ambiente produce una nuova decisione. Un percorso simile produce sempre una chiave distinta.

Il primo richiedente crea atomicamente la cartella del gruppo e il file `claim.json`. Una sola esecuzione centralizzata può creare `executions/<groupKey>.json`. Se l’esecuzione è stata avviata ma non ha ancora un esito, il coordinatore non la ripete e `cleanupRun` rifiuta di eliminarne lo stato con `RECONCILIATION_REQUIRED`. Va risolta con `reconcile({request, status, reason, errorCode, evidenceId})` dopo aver acquisito evidenza reale.

### Decisione dell’host ed esecuzione

Flusso tipico per un’operazione privilegiata:

1. `submit(request)` crea una sola proposta per gruppo e restituisce il titolare.
2. Il supervisore registra la decisione con `decideHost({request, decision, evidenceId})`.
3. `execute({request, submission, handler})` esegue una sola volta, riutilizza l’esito per gli stessi parametri e lascia in attesa i follower privi del ruolo di titolare.
4. Un diniego, `EPERM`, prerequisito mancante o errore del test produce esiti distinti:

| Condizione | Stato | Motivo |
|---|---|---|
| `EPERM`, `EACCES`, `EROFS` | `denied` | `PERMISSION_DENIED` |
| `ENOENT`, `ENOTSUP`, `ERR_UNKNOWN_BUILTIN_MODULE` | `missing` | `PREREQUISITE_MISSING` |
| Eccezione dell’handler | `error` | `TEST_ERROR` |
| Successo | `passed` | `null` |

`decideHost` accetta solo `allow` o `deny` con un `evidenceId` sintetico e verificabile. Un secondo invio idempotente con la stessa evidenza non duplica la decisione. Una decisione incompatibile produce `DECISION_CONFLICT`.

### Misurazione

`measure({observedHostNotifications})` calcola separatamente:

- `intentions`: richieste registrate;
- `uniqueGroups`: gruppi distinti;
- `cxoRequests`: proposte create, al massimo una per gruppo invariato;
- `centralizedOperations`: esecuzioni centralizzate avviate;
- `hostConfirmations`: decisioni `allow` registrate con evidenza host;
- `denials` e `missing`: decisioni negative distinte;
- `pendingReservations` e `uncertainExecutions`;
- `hostNotifications`: `null` (N/D) salvo conteggio esplicitamente fornito da una fonte host osservabile.

Il conteggio delle notifiche dell’app non viene dedotto dalle proposte CXO. Zero richieste CXO interne e una proposta per gruppo privilegiato sono misure diverse dalle notifiche effettive dell’host.

### Prove locali e limiti

`probeResource(coordinator, request)` esegue prove minime solo dentro spazi propri:

- lettura e scrittura sintetica per `path` e `secondRoot`;
- apertura, tabella, inserimento e lettura con `node:sqlite` per `sqlite`;
- creazione e rimozione di symlink o hard link per i rispettivi tipi;
- nessun avvio locale per `chromium`, `process` o `network`, che restano `unproven` con motivo `CENTRAL_RUNTIME_REQUIRED`.

Su Windows il probe SQLite usa il percorso nativo esteso `\\?\` quando lo spazio sintetico supera il limite legacy dei 260 caratteri. Il test continua a richiedere l’esito `passed` e non considera valido un errore SQLite.

Le prove non leggono file personali. La pulizia verifica il marcatore `.cxo-owner.json` e il registro del worker prima di rimuovere qualcosa. `cleanupRun` elimina solo worker e stato con nomi propri e lascia intatti file o directory estranei. Se il marcatore è alterato restituisce `OWNERSHIP_MISMATCH` e non cancella contenuti.

## Verifica locale

La suite mirata usa solo dati sintetici, directory temporanee, `CODEX_HOME` temporaneo e thread sintetico:

```text
node --test ux-resources.test.mjs
node --test ux-resources.integration.test.mjs
```

La suite copre:

- A17: cinque worker e cinque spazi isolati, zero proposte CXO;
- A18: cinque processi, una proposta e una sola esecuzione centralizzata;
- A19: persistenza dei dinieghi, nuova policy, percorsi simili, traversal, link e pulizia;
- A20: SQLite, hard link, symlink, Chromium, seconda radice ed errori distinti;
- A21: runner, argomenti chiusi, isolamento, esiti e codici di uscita.

`ux-resources.integration.test.mjs` è il test reale della suite `integration`: esegue il runner su una distribuzione sintetica per `unit` e `integration`, verifica l’isolamento e la pulizia, e controlla la pianificazione `full`/`browser` con un esecutore fittizio. In questo modo `unit`, `integration` e `full` hanno copertura effettiva senza avviare Playwright durante i test delle risorse.

In questo host il test di creazione di una junction riporta `EPERM` e segnala il ramo come non eseguito. Il rifiuto dei link simbolici viene verificato nel ramo file consentito. Browser e `full` reali restano centralizzati dal supervisore.
