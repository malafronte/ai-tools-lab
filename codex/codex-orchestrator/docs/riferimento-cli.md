# Riferimento della CLI `cli.mjs`

Dalla radice del progetto usa `codex-orchestrator` oppure `cxo`. Vedi [installazione dei comandi e PATH](../STRATEGIA.md).

## Setup inclusi

| Comando | Risultato |
| --- | --- |
| `cxo setup list` | Nomi, modalità, supervisori, worker e ID mancanti nel catalogo globale. |
| `cxo setup show NOME` | Stampa il JSON incluso. Usa il nome senza estensione. |
| `cxo setup current` | Mostra file globale e locale, origine del setup effettivo, preset riconosciuto e risoluzione. |
| `cxo setup apply project NOME --dry-run` | Verifica la configurazione e mostra file e autorizzazioni previste senza scrivere. |
| `cxo setup apply project NOME` | Sostituisce gli override locali con un solo backup e registra i permessi dei worker. |
| `cxo setup apply global NOME --dry-run` / `cxo setup apply global NOME` | Anteprima o applicazione del preset come default personale, conservando catalogo e preferenze. |
| `cxo setup reset project --dry-run` / `cxo setup reset project` | Anteprima o rimozione del setup locale riconosciuto, con revoca del consenso al supervisore esterno e senza cancellare fiducia e preferenze indipendenti. |

Consulta [il flusso completo](../examples/README.md#uso-in-un-progetto). Per un JSON personalizzato usa `cxo import project FILE`.

## Convenzioni comuni

| Voce | Significato |
| --- | --- |
| `global` | File di override in `$CODEX_HOME/orchestrator/config.json` (predefinito `~/.codex/orchestrator/config.json`). Vale per tutti i progetti. |
| `project` | File di override in `.orchestrator/config.json` alla radice Git del progetto. |
| `RUOLO` | Uno tra `explore`, `develop`, `test`, `debug`, `review`, `docs`. |
| `CATEGORIA` | Una delle 30 specializzazioni restituite da `categories`. Facoltativa, predefinita `general`. |
| `VOTO` | Intero da `1` a `5`, oppure `-` per nessun voto. |
| `SINTESI` | Frase di massimo 300 caratteri tra virgolette, oppure `-`. |
| `RUN` | Identificativo UUID di un ciclo creato da `start`, oppure `-`. |

L'output è sempre JSON indentato. In caso di errore il messaggio va su `stderr`, il codice di uscita è `1` e l'output standard resta vuoto (tranne `hook`, che emette comunque `{}`).

## Radice del progetto

La CLI risale dalla directory corrente fino alla cartella che contiene `.git` e la usa come radice del progetto. Fuori da un repository Git usa la cartella configurata più vicina che contiene `.orchestrator/config.json`, altrimenti la directory corrente. Eseguire i comandi da una sottocartella del progetto dà quindi lo stesso risultato della radice.

## Diagnostica

| Comando | Descrizione |
| --- | --- |
| `status` (predefinito) | Riepilogo effettivo: `paths` (file global e project), `enabled`, `profile`, `supervisor`, `parallel`, `openaiOnly`, `externalModels`, `loop`, `reviewLoop`, `flashWorkersOnly`, `flashReviewLimit`, `learning`, `feedback`, `smartDelegation` e `smart` con origine, attivazione, disponibilità e blocco. |
| `show` | Configurazione effettiva completa, con tutti i valori predefiniti fusi con gli override. |
| `doctor` | Come `status`, più la versione di `node`, il `catalog` dei modelli con gli effort ammessi, l'elenco `categories` e i requisiti dei profili (`required`). |
| `check [ID=EFFORT[,EFFORT...]]...` | Senza argomenti elenca i requisiti dei profili. Con i modelli disponibili nella sessione restituisce `ok`, `missing` per profilo e `available`. |
| `categories` | Le 30 categorie ammesse. |

```powershell
cxo status
cxo show
cxo doctor
cxo check gpt-6-luna=low,medium,high gpt-6.2-sol=low,medium,high,xhigh gpt-6.3-astra=low,medium,high,xhigh
cxo categories
```

## Configurazione

| Comando | Descrizione |
| --- | --- |
| `init SCOPO` | Crea il file di override con `{}` solo se manca. Non sovrascrive mai. |
| `set SCOPO CHIAVE VALORE` | Imposta una chiave, con percorso puntato per i livelli interni. |
| `unset SCOPO CHIAVE` | Rimuove una chiave: il valore torna quello predefinito o, per il progetto, quello globale. |
| `import SCOPO FILE` | Sostituisce l'intero file di override con il contenuto di `FILE`. |
| `model list` | Catalogo personale registrato, modelli esterni autorizzati e stato di `openaiOnly`. |
| `model add ID EFFORT[,EFFORT...] [COSTO]` | Registra nel catalogo globale un nuovo ID OpenAI (senza `/`) oppure un modello esterno `provider/modello`, con gli effort ammessi e un costo relativo facoltativo. |
| `model remove ID` | Rimuove un modello dal catalogo personale e, se presente, dalla lista autorizzata. |
| `swap global\|project VECCHIO NUOVO [VECCHIO=NUOVO...]` | Sostituisce un modello non più disponibile nei profili dell'ambito scelto, mappando gli effort e aggiornando le alternative esterne. |

```powershell
cxo init project
cxo set project profile Balanced
cxo set global learning.minSamples 10
cxo set project profiles.Adaptive.levels.2.cost 2.5
cxo unset project profile
cxo import project .\mio-override.json
cxo model add gpt-6.4-luna low,medium,high 1.25
cxo model add provider/modello low,high 0.75
cxo model list
cxo model remove provider/modello
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Regole di `set` e `unset`:

- La chiave è un percorso puntato di sole lettere e cifre, per esempio `learning.minSamples` o `profiles.Balanced.roles.test.effort`. Le chiavi ignote vengono rifiutate, così come le chiavi non presenti nei valori predefiniti.
- I valori `true`, `false`, `null` e i numeri vengono interpretati come JSON. Per `externalModels` il valore è una lista separata da virgole. Ogni altro valore è una stringa.
- Per `profiles.Adaptive.levels.N.campo` la lista `levels` viene creata con otto posizioni se manca.
- Prima di ogni modifica la versione precedente del file viene copiata in `config.json.bak`.
- `import` sostituisce tutto il file dell'ambito. Includi nel file anche gli override da conservare. Per cambiare insieme modello ed effort usa assign.
- `model` agisce solo a livello globale: il catalogo personale non può stare nel progetto.

## Catalogo e sostituzione dei modelli

Il catalogo effettivo è formato dal catalogo integrato più il catalogo personale globale. La CLI accetta due famiglie di ID:

| ID | Tipo | Come si usa |
| --- | --- | --- |
| `gpt-6.4-luna` (senza `/`) | Modello OpenAI, anche nuovo rispetto al catalogo integrato | `model add`; poi si assegna in `profiles.*.roles.*.model`, `profiles.*.supervisor.model` o `profiles.Adaptive.levels.N.model` |
| `provider/modello` | Modello servito da un provider esterno | `model add`, autorizzazione in `externalModels`, associazione in `external` / `externalEffort` |

`check` non contatta provider e non consuma token: riceve i modelli disponibili della sessione (`list_agent_models` o equivalente) come argomenti `ID=EFFORT[,EFFORT...]`. Se un ID non è passato, usa gli effort del catalogo. Restituisce:

```json
{
  "profile": "Adaptive",
  "ok": false,
  "missing": [
    {"profile": "Adaptive", "where": "levels.2", "model": "gpt-6-luna", "effort": "high"}
  ],
  "available": {"gpt-6-luna": ["low", "medium"]},
  "catalog": {}
}
```

Se un modello OpenAI o un modello esterno non è più disponibile, l'orchestratore mostra `missing` all'utente, propone un sostituto presente in `available` e applica `swap` solo dopo la conferma. Un modello nuovo va prima registrato con `model add`:

```powershell
cxo model add gpt-6.4-luna low,medium,high
cxo swap global gpt-6-luna gpt-6.4-luna medium=high

cxo model add provider/modello-42 fast,deep
cxo swap global zai-coding/glm-5.3 provider/modello-42 low=fast high=deep max=deep
cxo swap project gpt-6.3-astra gpt-6.4-luna low=low medium=medium high=high xhigh=high
```

Regole di `swap`:

- `VECCHIO` deve essere usato da almeno un profilo; `NUOVO` deve essere già nel catalogo effettivo;
- un modello OpenAI si sostituisce con un altro ID OpenAI; un provider esterno può essere sostituito da un altro provider o da un ID OpenAI, che rimuove l'alternativa esterna;
- con swap project il sostituto esterno deve essere già autorizzato nel progetto.
- gli effort si conservano se hanno lo stesso nome; altrimenti passa le coppie `vecchio=nuovo` e il comando rifiuta la sostituzione se il nuovo modello non ammette un effort;
- `swap global` modifica il file globale, `swap project` scrive solo gli override necessari nel progetto; in entrambi i casi viene creato `config.json.bak` e la configurazione viene rivalidata;
- dopo `swap`, esegui di nuovo `check` per confermare che non restino modelli mancanti.

## Piano e ciclo di supervisione

[Numeri ed etichette di plan e start](../PIANO.md). Puoi combinare numeri ed etichette. Usa `cxo plan --help` per visualizzare le scale nel terminale.

| Comando | Descrizione |
| --- | --- |
| `plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--level=6 oppure --level=7]` | Calcola punteggio, rotte e raccomandazione senza scrivere nulla. |
| `start RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--level=6 oppure --level=7]` | Come `plan`, poi crea il registro del ciclo e restituisce `run` e `current`. |
| `event RUN REV EVENTO [Hn] [--cost=VALORE]` | Applica un evento alla revisione `REV` e restituisce lo stato aggiornato. |
| `state RUN` | Legge lo stato corrente del ciclo senza modificarlo. |

```powershell
cxo plan develop moderate public medium refactor
cxo plan review complex sensitive high security           # punteggio 7, partenza 5
cxo plan review complex sensitive high security --level=7 # richiesta esplicita per questa unità
cxo start develop moderate public medium refactor
cxo event RUN-ID 0 help H1
cxo event RUN-ID 1 reply H1
cxo event RUN-ID 2 verified
cxo state RUN-ID
```

[Numeri ed etichette di plan e start](../PIANO.md) · [Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Output di `start` (campi principali):

| Campo | Significato |
| --- | --- |
| `run` | UUID del ciclo, da usare in `event` e `state`. |
| `score` | Livello teorico da 0 a 7. |
| `current` | Combinazione `{model, effort}` del tentativo attivo. |
| `attempt`, `rev`, `corrections`, `help` | Contatori del ciclo. |
| `action` | Prossima azione del supervisore: `spawn`, `guide`, `resume`, `continue`, `correct`, `replace`, `verified`, `blocked`, `takeover`. |
| `pending` | Identificativo `Hn` della richiesta di aiuto in attesa di risposta, oppure `null`. |
| `feedback` | Solo Adaptive con apprendimento attivo: `level` scelto, `reason` ed `evidence` dei candidati. |
| `preferences` | Fino a cinque sintesi pertinenti alla categoria, da usare come indicazioni stilistiche. |

`event` rifiuta l'operazione se la revisione non è l'ultima («Revisione superata. Leggere state.») o se la configurazione è cambiata dopo `start` («Configurazione cambiata. Riesaminare il task.»). Se la copia nello storico globale fallisce restituisce comunque lo stato con un campo `warning`.

## Smart Delegation

Il sottocomando `smart` governa la decisione locale, la prenotazione del budget e il collegamento ai run. La CLI non lancia agenti: `smart start` prepara la prenotazione e usa il ciclo `start` soltanto per `delegate` o `split`; la consegna richiede l’identità osservata del modello. Tutti i comandi restituiscono JSON. Vedi [contratti e decisione](dashboard-analytics.md#smart-delegation), [configurazione](configurazione.md#9-smart-delegation-e-daily) e [protocollo H1/H2](protocollo-h1-h2.md).

| Comando | Effetto |
| --- | --- |
| `smart status` | Mostra `enabled`, `config`, `configVersion`, `origin`, `activation`, `availability`, `blockedReason` e `manualFallback`; non accetta opzioni. |
| `smart plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--context=N] [--already=N] [--report=N] [--overhead=N] [--verify=N] [--independent] [--isolatable=true\|false] [--operation=...] [--requested=...]` | Valuta la decisione `direct`, `delegate`, `split` o `blocked` con soglia, confidenza, limiti e budget residuo. Non scrive, non prenota e non avvia worker. |
| `smart plan --input=JSON [--host=JSON] [--available=JSON] [--budget=JSON] [--history=JSON]` | Accetta uno `SmartInput` diretto oppure un bundle con `input`/`inputs`, `host`, rotte, budget e storico. Gli input non validi vengono rifiutati prima del calcolo. |
| `smart record ...` | Registra la decisione senza avviare worker; utile per un ciclo manuale o per un audit sintetico. |
| `smart start ... [--request=ID] [--decision=ID] [--run=UUID] [--unit=ID] [--wave=1] [--attempt=1]` | Accetta una sola unità, registra la decisione e, solo se autorizzata, prenota e delega al ciclo `start`. `direct` e `blocked` non avviano nulla. |
| `smart reserve --request=ID --decision=ID [--unit=ID] [--run=ID] [--wave=1] [--reservation=ID]` | Prenota un worker prima dell’avvio, con replay idempotente e limiti di richiesta, ondata e concorrenza. |
| `smart link --request=ID --decision=ID --run=ID [--unit=ID] [--reservation=ID] [--review-link=JSON]` | Collega un run alla prenotazione e, se presente, il relativo `ReviewLink` separato dal budget Smart. |
| `smart complete --request=ID --run=ID --outcome=verified [--model=ID --effort=EFFORT \| --delivered=RouteJSON] [--report-tokens=N] [--evidence=0..5] [--external-tokens=N] [--reasons=a,b] [--coverage=none\|partial\|complete]` | Registra l’esito reale e l’identità osservata alla consegna. Gli esiti ammessi includono `verified`, `failed`, `blocked`, `takeover`, `cancelled`, `unavailable` e `incomplete`. |
| `smart state --request=ID` / `smart reconcile --request=ID` | Legge lo stato derivato o riconcilia una prenotazione interrotta senza inventare un esito. |
| `smart activate [session\|auto] [--ttl-ms=N \| --ttl-hours=N]` | Registra il consenso della chat in `$CODEX_HOME/orchestrator/smart/activations.json`. `session` è circoscritto a progetto e chat pseudonimo; `auto` richiede opt-in esplicito e host compatibile. |
| `smart off` / `smart clear-activation` | Revoca l’attivazione della sessione oppure elimina il record attivo della chat. |

Il flag `--context` accetta un valore singolo oppure un intervallo `MIN..MAX`. `--already` è solo il dato già presente in chat e non viene sottratto due volte; il beneficio usa il limite inferiore di `--context`. Un lotto con `--repetitive` almeno 5 può ottenere `repetitive_batch` con confidenza `low` e risparmio `N/D` quando il volume è ignoto. Per una decisione reale servono `--can-delegate`, capacità dell’host, identità della chat (`--chat-model`, `--chat-effort`, `--chat-ref` o `--host`) e disponibilità osservata (`--available` o `--host`). Senza questi dati il piano espone lo stato esplicito, per esempio `unknown_identity`.

```powershell
cxo smart status
cxo smart plan explore simple public low analysis --context=12000 --already=0 --report=500 --overhead=800 --verify=700
cxo smart plan --input=smart-input.json --host=host.json --available=available.json --budget=budget.json
cxo smart start develop simple private low coding --request=req-demo --decision=dec-demo --unit=unit-demo --run=run-demo
cxo smart state --request=req-demo
cxo smart activate session --ttl-hours=8
cxo smart off
```

## Automatic Review Loop

Il sottocomando `review-loop` governa l’accettazione di un artefatto fra versioni. Tutti i comandi restituiscono JSON e la CLI non avvia agenti. Il registro sta in `$CODEX_HOME/orchestrator/review-loops/<projectKey>/<campaignId>/`. Per il contratto e i prompt consulta [Automatic Review Loop](automatic-review-loop.md).

| Comando | Effetto |
| --- | --- |
| `review-loop plan ID --criteria=AC1,AC2 [--audit] [--override=JSON] [--roots=JSON] [--available=JSON] [-s]` | Calcola ruoli, limiti, origini, riduzioni e rotte senza scrivere file né prenotare worker |
| `review-loop start ID --criteria=AC1,AC2 [--audit] [--override=JSON] [--roots=JSON] [--available=JSON] [-s]` | Avvia la campagna e restituisce `snapshot`, `actions`, `budgetReductions` e `delegate` |
| `review-loop list` | Elenca gli ID campagna nella cartella corrente |
| `review-loop status ID` | In sola lettura, restituisce snapshot, revisione, azioni, limiti effettivi e riduzioni del budget |
| `review-loop next ID [--available=JSON]` | Restituisce la prossima azione consentita senza prenotare lavoro |
| `review-loop submit ID --available=JSON` con JSON su stdin | Applica il comando del supervisore con `expectedRev` e `commandId` |
| `review-loop pause ID REV COMMAND_ID [MOTIVO]` | Sospende conservando stato, contatori e storico |
| `review-loop resume ID REV COMMAND_ID --available=JSON [--authorize-increase=...]` | Riprende dal primo passo valido dopo aver rivalutato policy, lease, disponibilità e budget |
| `review-loop stop ID REV COMMAND_ID [MOTIVO]` | Chiude come `cancelled` dopo aver riconciliato i worker e chiuso i run pendenti |
| `review-loop report ID` | Restituisce snapshot ed eventi senza modificare lo stato |

Opzioni e semantica:

- `--criteria` è obbligatorio in `plan` e `start` ed è una lista di ID separati da virgola. `--audit` imposta `autoFix:false`. Se la review trova blocchi, `next` restituisce `paused` con motivo `audit_read_only`.
- `--override` accetta il blocco interno di `reviewLoop`, per esempio `{"maxRounds":8,"maxFixPasses":7,"maxFixAttemptsPerFinding":5,"maxStalledRounds":2,"maxWorkerStarts":60}`. Non è il frammento completo con la chiave esterna `reviewLoop` usato dai file di configurazione.
- `--available` accetta la mappa JSON modello → effort effettiva del host, per esempio `{"gpt-6.3-astra":["medium","high"],"gpt-6.2-sol":["medium","high","xhigh"]}`. È richiesta per `worker_reserved` con stima e per `resume`. `CODEX_ORCHESTRATOR_AVAILABLE` è un’alternativa. Una rotta assente produce `MODEL_UNAVAILABLE` o `ROUTE_MISMATCH` e non autorizza la delega.
- `--roots` congela più radici relative alla cartella del progetto, per esempio `[{"id":"app","path":"."},{"id":"lib","path":"../B"}]`, sullo stesso volume. I percorsi vengono normalizzati e salvati nello snapshot. Una lista diversa produce `ROOT_CONFIGURATION_MISMATCH`.
- `-s` o `--sensitive` estende la protezione a sviluppo, test, review e correzioni. La revoca durante la pausa blocca `resume` con `POLICY_CHANGED`.
- `--authorize-increase` accetta una foglia (`budget.maxTokens`, `budget.maxMinutes`, `budget.maxCost`, `budget.currency`, `budget.onUnknown`), una lista separata da virgole, JSON o `true`. Senza autorizzazione un aumento non viene applicato e compare in `budgetReductions` con `budget_increase_requires_authorization`. Le restrizioni più basse si applicano subito.
- `submit` aggiunge `schemaVersion` e `campaignId`. Un replay identico restituisce `replayed: true` e `delegate: false`. La delega è autorizzata solo quando una risposta fresca ha `delegate: true`.

Esempi verificati:

```powershell
$available = '{"gpt-6-luna":["low","medium"],"gpt-6.2-sol":["medium","high","xhigh"],"gpt-6.3-astra":["medium","high","xhigh"]}'
cxo review-loop plan C17 --criteria=AC-01,AC-02 --available=$available
cxo review-loop start C17 --criteria=AC-01,AC-02 --available=$available
cxo review-loop list
cxo review-loop status C17
cxo review-loop next C17 --available=$available
cxo review-loop report C17
Get-Content -Raw -Encoding UTF8 command.json | cxo review-loop submit C17 --available=$available
cxo review-loop pause C17 7 pause-1 user_pause
cxo review-loop resume C17 8 resume-1 --available=$available
cxo review-loop resume C17 9 resume-2 --available=$available --authorize-increase=budget.maxTokens
cxo review-loop stop C17 10 stop-1 user_stop
```

Con Flash First API diretta, `status` mostra `flashWorkersOnly: true` e `flashReviewLimit: 2`. Il piano riduce `maxRounds` a 2, `maxFixPasses` a 1, `maxFixAttemptsPerFinding` a 1 e `maxReviewRetries` a 0 con motivi `flash_review_limit`, `max_rounds_minus_one` e `limited_by_fix_passes`. Un `--override` non amplia questi limiti. Per configurare senza sovrascrivere usa `cxo set global|project reviewLoop.<chiave> <valore>` e `cxo unset`. I frammenti in [`examples/review-loop`](../examples/review-loop/README.md) sono parziali.

## Statistiche e storico

| Comando | Descrizione |
| --- | --- |
| `stats [RUOLO] [CATEGORIA]` | Righe del progetto nella finestra temporale. |
| `stats global [RUOLO] [CATEGORIA]` | Righe dello storico globale. Richiede `learning.global` attivo. |
| `sync` | Copia nell'archivio globale gli esiti locali nella finestra attiva. Richiede `learning.enabled` e `learning.global`. |

```powershell
cxo stats
cxo stats debug
cxo stats develop refactor
cxo stats global docs presentations
cxo sync
```

Ogni riga aggrega gli esiti per ruolo, categoria, punteggio, rischio, modello, effort e fase (`initial` o `replacement`). I campi sono descritti in [Apprendimento e statistiche](apprendimento.md).

## Feedback e preferenze

| Comando | Descrizione |
| --- | --- |
| `feedback SCOPO direct CATEGORIA DIMENSIONE VOTO "SINTESI" [RUN]` | Registra un voto o una preferenza dichiarati dall'utente. |
| `feedback SCOPO implicit CATEGORIA DIMENSIONE VOTO "SINTESI" [RUN]` | Registra una sintesi dedotta dalla chat. Richiede `feedback.implicit` attivo. |
| `preferences SCOPO list [CATEGORIA]` | Elenca le voci con peso corrente e i `ratings` per modello. |
| `preferences SCOPO edit ID VOTO "SINTESI"` | Modifica una voce. La voce diventa `direct`. |
| `preferences SCOPO delete ID` | Elimina una voce. |

```powershell
cxo feedback project direct presentations layout - "Preferisco slide con molto spazio bianco"
cxo feedback project direct presentations overall 5 - RUN-ID
cxo feedback project implicit writing style - "Preferisce frasi brevi" RUN-ID
cxo preferences project list presentations
cxo preferences project edit ID - "Preferisco un solo grafico per slide"
cxo preferences project delete ID
cxo preferences global list
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

## Riferimento rapido delle chiavi

| Chiave | Predefinito | Intervallo |
| --- | --- | --- |
| `profile` | `Adaptive` | `Adaptive`, `Economy`, `Balanced`, `Performance` |
| `enabled` | `true` | booleano |
| `openaiOnly` | `false` | Se attivato globalmente impedisce tutte le deleghe esterne. |
| `maxExternalRisk` | 0 | 0 oppure 1 |
| `externalModels` | `[]` | lista di ID `provider/modello` |
| `externalCatalog` | `[]` | lista di modelli personali OpenAI o `provider/modello`; solo globale |
| `feedback.implicit` | `true` | booleano; il progetto può solo restringere |
| `feedback.halfLifeDays` | `180` | 1–3650 |
| `learning.enabled` | `true` | booleano |
| `learning.global` | `true` | booleano; il progetto può solo restringere |
| `learning.maxSuccessGapPct` | `2` | 0–100 |
| `learning.helpCost` | `1` | numero ≥ 0 |
| `learning.minSamples` | `5` | 3–1000 |
| `learning.lookbackDays` | `90` | 1–3650 |
| `loop.enabled` | `true` | booleano |
| `loop.maxCorrections` | `2` | 0–2 |
| `loop.maxAttempts` | 2 in Adaptive Solo OpenAI, altrimenti 4 salvo override | 1–10 |
| `loop.maxEvents` | `16` | 1–100 |
| `smartDelegation.enabled` | `false` | booleano; Daily propone `true` |
| `smartDelegation.activation` | `invoked` | `invoked`, `session`, `auto` |
| `smartDelegation.minNetContextTokens` | `1500` | intero 0–100000 |
| `smartDelegation.maxReportTokens` | `600` | intero 100–4000 |
| `smartDelegation.maxWorkersPerRequest` | `2` | intero 1–8 |
| `smartDelegation.maxDispatchWaves` | `1` | intero 1–3 |
| `smartDelegation.preferCurrentSupervisor` | `true` | booleano |
| `reviewLoop.enabled` | `false` | booleano |
| `reviewLoop.mode` | `adaptive` | `adaptive`, `fixed` |
| `reviewLoop.maxRounds` | `5` | 1–30 |
| `reviewLoop.maxFixPasses` | `4` | 0–29, effettivo ≤ `maxRounds - 1` |
| `reviewLoop.maxFixAttemptsPerFinding` | `4` | 1–20 |
| `reviewLoop.maxStalledRounds` | `2` | 1–10 |
| `reviewLoop.maxReviewRetries` | `1` | 0–3 |
| `reviewLoop.maxWorkerStarts` | `40` | 1–200 |
| `reviewLoop.blockingSeverities` | `["P0","P1","P2"]` | senza duplicati, sempre con `P0` |
| `reviewLoop.budget.maxTokens`, `maxMinutes` | 300000, 120 | intero positivo o `null` |
| `reviewLoop.budget.maxCost`, `currency`, `onUnknown` | `null`, `null`, `warn` | costo positivo con valuta ISO, `warn` o `pause` |
| `profiles.<nome>.parallel` | 2–6 | 1–12 |
| `profiles.Adaptive.flashReviewLimit` | `0` | intero 0–2; Daily e Flash First usano `2` |
| `profiles.Adaptive.flashWorkersOnly` | `false` | booleano; `true` nel solo Flash First API diretta |
| `profiles.<nome>.levels[N].cost` | 1–8 | numero ≥ 0 |

## Hook

`hook` è il comando richiamato da Codex per l'evento `UserPromptSubmit`. Legge l'evento da `stdin`, non stampa nulla di sensibile e risponde `{}` quando non deve intervenire. Quando Smart Delegation è attiva con consenso di sessione o `auto`, può aggiungere un promemoria breve e deduplicato per turno, senza creare worker né registrare il testo del prompt. Il protocollo è descritto in [Feedback e preferenze](feedback-preferenze.md).

## Assegnazioni, report e preferenze

- `assign global|project profiles.PROFILO.PERCORSO ID EFFORT` aggiorna una coppia in modo atomico. Percorsi ammessi: supervisor, roles.RUOLO oppure levels.N in Adaptive. Un provider imposta l’alternativa per i worker o il modello principale per il supervisore senza concedere autorizzazioni. Anche swap non aggiunge ID alla lista autorizzata.
- `report [global] [RUOLO] [CATEGORIA]` restituisce performance con confidence95, costCoverage e sufficient.
- `preferences global|project archive ID` e `preferences global|project restore ID` sospendono e ripristinano l’uso della voce.
- `doctor` include hook.started, hook.enabled, hook.threadKnown e hook.lastHookAt.
- Le chiavi learning.explorationPct, learning.explorationBudget e learning.takeoverCost sono descritte nella [configurazione](configurazione.md). Consulta gli [esempi eseguibili](../README.md).

## Livello iniziale in Adaptive

Il limite automatico è 5. score indica la difficoltà originale, initialLevel la base di partenza e feedback.level la scelta dopo la raccomandazione, quando attiva. Le opzioni --level=6 e --level=7 sono alternative e valgono soltanto per una singola richiesta esplicita in Adaptive. I profili fissi le rifiutano. Vedi [strategia e regole](../STRATEGIA.md).

## Autorizzazioni dei provider

| Comando | Effetto |
|---|---|
| `set project providerPolicy.mode MODALITÀ` | Imposta `openai-only`, `hybrid` o `external-only`. Usa `unset project providerPolicy.mode` per ereditare la scelta globale. |
| `supervisor approve ID --allow-context` | Consenso al contesto per il supervisore esterno del progetto e del profilo attivo. Verifica prima ID e soglia con `status`. |
| `supervisor revoke` | Ritira il consenso del progetto. Non chiude sessioni aperte. |
| `trust status` | Mostra le liste globale e locale, la fonte e la lista effettiva. |
| `trust global set openai,azienda` | Sostituisce i provider attendibili per i progetti senza override. |
| `trust project set openai` | Consente solo OpenAI per i dati sensibili in questo progetto. Con `none` blocca tutti. |
| `trust project reset` e `trust global reset` | Ripristinano rispettivamente l’eredità dal globale e la lista di fabbrica. |
| `sensitive on`, `sensitive off`, `sensitive status` | Attiva, disattiva o controlla la protezione persistente del progetto. |
| `plan … -s`, `start … -s` | Alias di `--sensitive` per una singola unità. Con supervisore non attendibile blocca il piano. |

Controlla `mode`, `sensitive`, `supervisorApprovalRequired` e `blockedReason` in `status`. Il launcher accetta gli stessi flag per la sessione. Vedi [esempi e limiti](../PROVIDER.md#lavoro-sensibile).

Usa providerPolicy.allowedModels, providerPolicy.openaiOnly e providerPolicy.maxExternalRisk. La lista locale autorizzata prevale sulla globale. status espone providerPolicy, globalOpenaiOnly e providerApprovalRequired. Aggiungi --sensitive a plan o start per portare il rischio a 2 e usare solo i [provider attendibili](../PROVIDER.md#provider-attendibili). Consulta [esempi e consenso](../PROVIDER.md).

## Dashboard e analytics locali

Per architettura, fonti opt-in, privacy, costi e limiti consulta [Dashboard e Analytics](dashboard-analytics.md).

| Comando | Effetto |
| --- | --- |
| `cxo dashboard [--no-open] [--port N]` | Sincronizza, avvia il server locale su `127.0.0.1` e apre il browser (riutilizza l'istanza attiva). |
| `cxo dashboard stop` | Arresta solo il server della dashboard locale. |
| `cxo analytics status` | Stato delle fonti abilitate, statistiche DB e ultimo import. |
| `cxo analytics sync` | Importazione incrementale delle fonti abilitate. |
| `cxo analytics summary [--project] [--days N]` | Riepilogo aggregato e copertura delle attribuzioni. |
| `cxo analytics models [--category CAT] [--days N]` | Performance modello × effort con intervalli di Wilson 95%. |
| `cxo analytics smart [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--demo] [--csv] [--out FILE] [--json]` | Proiezione Smart con decisioni uniche, copertura, esclusioni, costo esterno e riduzione stimata; `--demo` usa dati sintetici senza database reale. |
| `cxo analytics reviews [--project] [--days N] [--campaign ID] [--state STATO] [--severity P1] [--page N] [--page-size N]` | Report delle campagne di review con KPI, difetti, copertura e costi per valuta. |
| `cxo analytics export reviews.csv\|review-findings.csv\|reviews.json [--project] [--days N] [--out FILE]` | Export di review con schema condiviso. `reviews.csv` ha una riga per campagna e valuta, `review-findings.csv` una per difetto senza costi duplicati. |
| `cxo analytics export smart.csv\|smart.json [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--out FILE]` | Export Smart con colonne canoniche, una riga per decisione, valori assenti distinti da zero e protezione da formule. |
| `cxo analytics savings [--baseline REF] [--mode constant_tokens\|historical_effort\|per_verified_task] [--days N]` | Confronto economico nelle tre modalità supportate (rifiuta confronti tra valute miste senza cambio). |
| `cxo analytics recommendations [--project] [--mode project\|global\|adaptive] [--days N]` | Suggerimenti statistici locali (zero chiamate LLM), isolati per progetto/periodo e casi insufficienti. |
| `cxo analytics doctor` | Verifica `node:sqlite`, fonti disponibili e stato del server. |
| `cxo analytics export csv\|strategies.csv\|models.csv\|json [--out FILE]` | Esportazione anonimizzata (CSV protetto da formula injection): strategie economiche, metriche individuali o JSON. |
| `cxo analytics disable` / `enable` | Sospende o ripristina la raccolta locale senza riattivare fonti non autorizzate. |

I comandi `event` supportano inoltre i flag facoltativi `--worker-thread=<id>` e `--turn=<id>` per collegare esplicitamente un tentativo al thread del worker e al turno.

Gli endpoint HTTP di review sono `GET /api/reviews` (filtri e paginazione `page`, `pageSize`), `GET /api/reviews/:id`, `GET /api/export/reviews.csv`, `GET /api/export/review-findings.csv`, `GET /api/export/reviews.json` e `GET /api/demo`. CLI, HTTP e dashboard restituiscono lo stesso schema `schemaVersion: 1` con `total`, `page`, `pageSize`, `kpis` e `campaigns`. Gli endpoint Smart sono `GET /api/analytics/smart`, `GET /api/export/smart.csv` e `GET /api/export/smart.json`, con gli stessi filtri `project`, `days`, `setup` e `category`; `/api/demo` include anche `smart`. Maggiori dettagli in [Dashboard e analytics](dashboard-analytics.md).
