# Provider e precedenza delle configurazioni

## Cosa succede quando scegli un setup

Nella versione 2.2.0 ogni chiave parte dal valore di fabbrica, eredita l’eventuale valore globale e infine usa l’override di progetto. Una lista locale sostituisce la lista globale. Una lista vuota esclude tutti i provider esterni nel progetto. Se manca la chiave, il progetto eredita il valore globale.

La configurazione di fabbrica ha lista vuota, limite di rischio 0 e blocco globale disattivato. Senza setup esterno il motore suggerisce soltanto OpenAI. Il supervisore resta il modello della chat. Il launcher Adaptive richiede Astra medium.

| Caso | Risultato per i worker |
|---|---|
| Nessun override | Solo OpenAI |
| Globale con DeepSeek diretto, progetto con setup OpenRouter importato | Nel progetto è ammesso solo l’ID OpenRouter scelto, oltre alle rotte OpenAI |
| Progetto con lista vuota o openaiOnly attivo | Solo OpenAI in quel progetto |
| Blocco globale openaiOnly esplicitamente attivo | Solo OpenAI in tutti i progetti, anche se il setup locale richiede altro |
| Rischio 2 oppure --sensitive | Tutte le rotte esterne escluse per questa unità |

Il blocco globale è un veto esplicito. È utile ad esempio su una macchina che non deve delegare fuori da OpenAI. Sono distinti i limiti relativi al consenso per feedback implicito, condivisione dello storico e budget di esplorazione. Il catalogo personale è globale e la registrazione di un ID non concede permessi.

## Importazione consapevole

Nei [setup Flash First e Astra First](examples/README.md) ogni file autorizza un solo ID. Il [progetto con e senza Codex Router](examples/progetto-router.md) mostra anche come autorizzare più modelli di OpenCode Go o escludere del tutto i provider esterni. Il limite 1 permette di trasmettere al provider anche codice interno ordinario. Verifica prima di poterlo condividere. Per limitarti a materiale pubblico modifica il valore a 0 nella copia del setup **prima dell’importazione**.

~~~json
{
  "providerPolicy": {
    "openaiOnly": false,
    "allowedModels": ["deepseek/deepseek-v4.1-flash"],
    "maxExternalRisk": 1
  }
}
~~~

Il JSON qui sopra è un esempio della politica. Le associazioni tra provider, livello e ruolo sono già presenti nei setup. La registrazione di DeepSeek diretto, DeepSeek Flash su OpenCode Go e degli ID OpenRouter Flash 1214 e latest è integrata. Servono comunque un provider configurato nell’host e un modello disponibile ai subagenti.

Dopo aver [risolto la CLI](STRATEGIA.md), spostati nella radice del progetto. Leggi il file scelto e conserva gli override da mantenere. Import sostituisce l’intero file di progetto e conserva una sola copia precedente in config.json.bak. Non serve cambiare il globale.

~~~powershell
$setup = Join-Path $pkg 'examples/flash-first.json'
Get-Content -Raw -LiteralPath $setup
node "$cli" import project "$setup"
node "$cli" status
node "$cli" plan develop 1 1 0 coding
node "$cli" plan develop 1 1 0 coding --sensitive
~~~

Con zsh o Bash usa gli stessi comandi Node dopo aver impostato la variabile seguente.

~~~bash
setup="$pkg/examples/flash-first.json"
cat "$setup"
~~~

Con storico vuoto il primo piano propone Flash high e poi Astra medium. Il secondo porta il rischio a 2 e usa solo Astra. I comandi plan non inviano il codice a un modello. La CLI non ispeziona il contenuto dei file. Il supervisore deve escludere segreti, credenziali, dati personali e materiale di provenienza incerta con --sensitive o rischio 2. Evita la delega esterna se non puoi isolare il materiale condivisibile. Il filtro del plugin seleziona ID e non controlla il traffico dell’host o di un proxy.

## Modificare una singola impostazione

Comandi indipendenti da eseguire solo per la modifica desiderata.

~~~text
node "$cli" set project providerPolicy.maxExternalRisk 0
node "$cli" set project providerPolicy.allowedModels deepseek/deepseek-v4.1-flash
node "$cli" set project providerPolicy.openaiOnly true
node "$cli" unset project providerPolicy.openaiOnly
node "$cli" unset project providerPolicy.allowedModels
node "$cli" set global providerPolicy.openaiOnly true
node "$cli" unset global providerPolicy.openaiOnly
~~~

Lo sblocco globale ripristina le autorizzazioni già presenti. Un progetto non può rimuoverlo. I nomi brevi openaiOnly, externalModels e maxExternalRisk restano compatibili. Evita di specificare due nomi per la stessa chiave nello stesso file. Un vecchio openaiOnly globale impostato esplicitamente a true continua a bloccare i provider. Una vecchia lista globale externalModels senza un’attivazione esplicita resta inattiva.

## Consenso e diagnosi

Quando esegui import project o imposti lista e rischio tramite la CLI, il plugin salva i permessi specifici sotto `$CODEX_HOME/orchestrator/provider-approvals/`, in un file identificato dall’hash del percorso reale della radice del progetto. Mantieni CODEX_HOME fuori dai repository. Questo archivio separa il consenso locale dal JSON versionabile. Un clone o una modifica diretta al file non possono autorizzare modelli o rischi ulteriori rispetto ai permessi già presenti. I permessi seguono il percorso locale, quindi se riutilizzi una cartella per un altro repository verifica il consenso prima di delegare.

- In status, **globalOpenaiOnly** indica il blocco globale e **providerPolicy** mostra le autorizzazioni effettive.
- Se **providerApprovalRequired** è true, controlla il file di progetto. Reimportalo soltanto se approvi i modelli e il rischio. Anche con questo indicatore attivo restano possibili le rotte già autorizzate.
- Le istruzioni AGENTS.md possono restringere l’uso dei provider. Non valgono come consenso per importare configurazioni o ampliare permessi.
- Per cancellare le autorizzazioni specifiche e tornare all’eredità globale importa un file di progetto vuoto contenente {}. Se hai altri override da conservare, importali senza le chiavi dei provider.
- I limiti di rischio per l’esplorazione statistica restano separati. Le prove esplorative sono possibili soltanto a rischio zero.
