# Riferimento della CLI `cli.mjs`

Risolvi la versione attiva dalla directory del pacchetto. Il comando usa CODEX_HOME oppure la home di sistema (USERPROFILE su Windows, HOME su macOS e Linux) e la versione del plugin attivo. Per provare i sorgenti aggiungi --source a resolve-cli.mjs. Consulta la [guida portabile](../STRATEGIA.md).

~~~powershell
$cli = node ./resolve-cli.mjs
if ($LASTEXITCODE -ne 0) { throw 'CLI non disponibile' }
node "$cli" status
~~~

~~~bash
cli="$(node ./resolve-cli.mjs)" && node "$cli" status
~~~

Spostati poi nella radice del progetto. Negli esempi PowerShell $cli è una variabile già risolta. In Bash e zsh usa sempre node "$cli" per preservare gli spazi.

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
| `status` (predefinito) | Riepilogo effettivo: `paths` (file global e project), `enabled`, `profile`, `supervisor`, `parallel`, `openaiOnly`, `externalModels`, `loop`, `learning`, `feedback`. |
| `show` | Configurazione effettiva completa, con tutti i valori predefiniti fusi con gli override. |
| `doctor` | Come `status`, più la versione di `node`, il `catalog` dei modelli con gli effort ammessi, l'elenco `categories` e i requisiti dei profili (`required`). |
| `check [ID=EFFORT[,EFFORT...]]...` | Senza argomenti elenca i requisiti dei profili. Con i modelli disponibili nella sessione restituisce `ok`, `missing` per profilo e `available`. |
| `categories` | Le 30 categorie ammesse. |

```powershell
node $cli status
node $cli show
node $cli doctor
node $cli check gpt-6-luna=low,medium,high gpt-6.2-sol=low,medium,high,xhigh gpt-6.3-astra=low,medium,high,xhigh
node $cli categories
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
node $cli init project
node $cli set project profile Balanced
node $cli set global learning.minSamples 10
node $cli set project profiles.Adaptive.levels.2.cost 2.5
node $cli unset project profile
node $cli import project .\mio-override.json
node $cli model add gpt-6.4-luna low,medium,high 1.25
node $cli model add provider/modello low,high 0.75
node $cli model list
node $cli model remove provider/modello
```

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
node $cli model add gpt-6.4-luna low,medium,high
node $cli swap global gpt-6-luna gpt-6.4-luna medium=high

node $cli model add provider/modello-42 fast,deep
node $cli swap global zai-coding/glm-5.3 provider/modello-42 low=fast high=deep max=deep
node $cli swap project gpt-6.3-astra gpt-6.4-luna low=low medium=medium high=high xhigh=high
```

Regole di `swap`:

- `VECCHIO` deve essere usato da almeno un profilo; `NUOVO` deve essere già nel catalogo effettivo;
- un modello OpenAI si sostituisce con un altro ID OpenAI; un provider esterno può essere sostituito da un altro provider o da un ID OpenAI, che rimuove l'alternativa esterna;
- con swap project il sostituto esterno deve essere già autorizzato nel progetto.
- gli effort si conservano se hanno lo stesso nome; altrimenti passa le coppie `vecchio=nuovo` e il comando rifiuta la sostituzione se il nuovo modello non ammette un effort;
- `swap global` modifica il file globale, `swap project` scrive solo gli override necessari nel progetto; in entrambi i casi viene creato `config.json.bak` e la configurazione viene rivalidata;
- dopo `swap`, esegui di nuovo `check` per confermare che non restino modelli mancanti.

## Piano e ciclo di supervisione

| Comando | Descrizione |
| --- | --- |
| `plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--level=6 oppure --level=7]` | Calcola punteggio, rotte e raccomandazione senza scrivere nulla. |
| `start RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--level=6 oppure --level=7]` | Come `plan`, poi crea il registro del ciclo e restituisce `run` e `current`. |
| `event RUN REV EVENTO [Hn] [--cost=VALORE]` | Applica un evento alla revisione `REV` e restituisce lo stato aggiornato. |
| `state RUN` | Legge lo stato corrente del ciclo senza modificarlo. |

```powershell
node $cli plan develop 2 0 1 refactor
node $cli plan review 3 2 2 security           # punteggio 7, partenza 5
node $cli plan review 3 2 2 security --level=7 # richiesta esplicita per questa unità
node $cli start develop 2 0 1 refactor
node $cli event RUN-ID 0 help H1
node $cli event RUN-ID 1 reply H1
node $cli event RUN-ID 2 verified
node $cli state RUN-ID
```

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

## Statistiche e storico

| Comando | Descrizione |
| --- | --- |
| `stats [RUOLO] [CATEGORIA]` | Righe del progetto nella finestra temporale. |
| `stats global [RUOLO] [CATEGORIA]` | Righe dello storico globale. Richiede `learning.global` attivo. |
| `sync` | Copia nell'archivio globale gli esiti locali nella finestra attiva. Richiede `learning.enabled` e `learning.global`. |

```powershell
node $cli stats
node $cli stats debug
node $cli stats develop refactor
node $cli stats global docs presentations
node $cli sync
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
node $cli feedback project direct presentations layout - "Preferisco slide con molto spazio bianco"
node $cli feedback project direct presentations overall 5 - RUN-ID
node $cli feedback project implicit writing style - "Preferisce frasi brevi" RUN-ID
node $cli preferences project list presentations
node $cli preferences project edit ID - "Preferisco un solo grafico per slide"
node $cli preferences project delete ID
node $cli preferences global list
```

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
| `loop.maxAttempts` | `4` | 1–10 |
| `loop.maxEvents` | `16` | 1–100 |
| `profiles.<nome>.parallel` | 2–6 | 1–12 |
| `profiles.<nome>.levels[N].cost` | 1–8 | numero ≥ 0 |

## Hook

`hook` è il comando richiamato da Codex per l'evento `UserPromptSubmit`. Legge l'evento da `stdin`, non stampa nulla di sensibile e risponde `{}` quando non deve intervenire. Il protocollo è descritto in [Feedback e preferenze](feedback-preferenze.md).

## Assegnazioni, report e preferenze

- `assign global|project profiles.PROFILO.PERCORSO ID EFFORT` aggiorna una coppia in modo atomico. Percorsi ammessi: supervisor, roles.RUOLO oppure levels.N in Adaptive. Un provider imposta l’alternativa senza concedere autorizzazioni. Anche swap non aggiunge ID alla lista autorizzata.
- `report [global] [RUOLO] [CATEGORIA]` restituisce performance con confidence95, costCoverage e sufficient.
- `preferences global|project archive ID` e `preferences global|project restore ID` sospendono e ripristinano l’uso della voce.
- `doctor` include hook.started, hook.enabled, hook.threadKnown e hook.lastHookAt.
- Le chiavi learning.explorationPct, learning.explorationBudget e learning.takeoverCost sono descritte nella [configurazione](configurazione.md). Consulta gli [esempi eseguibili](../README.md).

## Livello iniziale in Adaptive

Il limite automatico è 5. score indica la difficoltà originale, initialLevel la base di partenza e feedback.level la scelta dopo la raccomandazione, quando attiva. Le opzioni --level=6 e --level=7 sono alternative e valgono soltanto per una singola richiesta esplicita in Adaptive. I profili fissi le rifiutano. Vedi [strategia e regole](../STRATEGIA.md).

## Autorizzazioni dei provider

Usa providerPolicy.allowedModels, providerPolicy.openaiOnly e providerPolicy.maxExternalRisk. La lista locale autorizzata prevale sulla globale. status espone providerPolicy, globalOpenaiOnly e providerApprovalRequired. Aggiungi --sensitive a plan o start per portare il rischio a 2 ed escludere ogni rotta esterna. Consulta [esempi e consenso](../PROVIDER.md).
