# Guida operativa per Codex Router

Parti dalle [istruzioni di installazione](INSTALLAZIONE.md). Salvo dove viene indicato diversamente (cartella della ricetta, OpenCode o DeepSeek Harness Desktop), i comandi operativi con `node src/...` o `.\codex-router.ps1` vanno eseguiti dalla **directory di installazione di Codex Router** (descritta subito sotto), non dalla cartella `ai-tools-lab\codex-router`.

## Dove si trovano cartelle e script

In questa guida compaiono tre cartelle distinte:

| Ruolo | Percorso predefinito (Windows) | Contenuto principale |
| --- | --- | --- |
| **Cartella della ricetta (questo repository)** | `ai-tools-lab\codex-router` | `setup.mjs`, `profile.mjs`, `customize.mjs`, `modules\` (`flash.mjs`, `cache-ledger.mjs`, `cache-observer.mjs`, `cache-report.mjs`), `opencode.example.json`, `dsh-openrouter.mjs`, `tests\` (`flash.test.mjs`, `cache-monitor.test.mjs`) |
| **Directory di installazione di Codex Router (checkout)** | `$env:LOCALAPPDATA\codex-router-lab` (o `$env:ROUTER_LAB_DIR` se personalizzata) per il profilo AI Tools Lab; `$env:LOCALAPPDATA\codex-router` per l’installazione ufficiale | Cartella **`src\`** (`src\control.mjs`, `src\doctor.mjs`, `src\provider-key.mjs`, `src\model-discovery.mjs`, `src\refresh-catalog.mjs`, `src\curate-models.mjs`, `src\catalog.mjs`), `codex-router.ps1`, `model-router.ps1` |
| **Directory di stato di Codex Router** | `$HOME\.codex\codex-router` (o `$env:CODEX_HOME\codex-router` se `CODEX_HOME` è personalizzata) | `*.secret`, `user-models.json`, `model-picker.json`, `merged-models.json`, `cache-requests.jsonl`, `cache-monitor.html` |

Definisci `$Router` una volta nella console e spostati nella directory di installazione di Codex Router con `Set-Location $Router`: tutti i comandi `node src/...` e `.\codex-router.ps1` delle sezioni successive vanno lanciati dalla stessa sessione.

```powershell
# Profilo AI Tools Lab (oppure usa $env:LOCALAPPDATA\codex-router per l'installazione ufficiale)
$Router = if ($env:ROUTER_LAB_DIR) { $env:ROUTER_LAB_DIR } else { Join-Path $env:LOCALAPPDATA 'codex-router-lab' }
Set-Location $Router
```

## Cosa passa dal router

Codex invia una richiesta Responses al servizio locale. Il router identifica la voce del catalogo, adatta strumenti e cronologia e usa il gateway LiteLLM per le rotte compatibili. Il forwarder costruisce la richiesta destinata al provider e osserva la risposta originale prima che LiteLLM ne converta i dati di utilizzo. I modelli nativi seguono il loro percorso OpenAI.

| Destinazione | Selezione | Dove verificare la fattura |
| --- | --- | --- |
| Flash e Pro via OpenRouter | [Quattro voci OpenRouter](#scelta-di-deepseek-e-del-fallback) | OpenRouter |
| Flash diretto | `deepseek/deepseek-v4.1-flash` | DeepSeek API |
| Pro diretto | `deepseek/deepseek-v4-pro` | DeepSeek API |
| Z.ai Coding Plan | `zai-coding/…` | Piano Z.ai |
| Copilot | `github-copilot/…` | Account GitHub |

Le due modalità DeepSeek hanno credenziali indipendenti. Anche quando il server che esegue Flash è DeepSeek ufficiale, la chiamata passata da OpenRouter rimane fatturata da OpenRouter.

## Provider e credenziali

Parti dal servizio che deve ricevere le richieste. Se hai configurato OpenRouter in OpenCode e vuoi usarlo anche in Codex, scegli `openrouter` durante il setup e prepara una chiave del tuo account OpenRouter. Puoi creare una chiave dedicata al router per revocarla separatamente. Non occorre collegare anche DeepSeek diretto per usare i modelli DeepSeek venduti da OpenRouter.

### Da dove arrivano le impostazioni

| Componente | Cosa legge o scrive |
| --- | --- |
| [profile.mjs](profile.mjs) *(in `ai-tools-lab\codex-router`)* | `profiles` elenca gli identificativi da mostrare per ogni provider. `extraModels` definisce le voci aggiuntive, con ID remoto, limiti, modalità e livelli di ragionamento. |
| [Registro ufficiale](https://github.com/duolahypercho/codex-router/tree/8549189105c64d22a0503c37bb73316a22edfbcb/config) | Fornisce endpoint, protocolli, modelli già registrati e regole per trovare le credenziali. |
| [setup.mjs](setup.mjs) *(in `ai-tools-lab\codex-router`)* | Seleziona i provider passati da riga di comando, registra le voci aggiuntive in `user-models.json` e inizializza la visibilità in `model-picker.json` (entrambi nella directory di stato `$HOME\.codex\codex-router`). Senza argomenti `install` sceglie OpenRouter, mentre `verify` prova tutti e quattro i profili. |
| Codex Router | Conserva lo stato in `$HOME\.codex\codex-router` o in `$env:CODEX_HOME\codex-router` se la home è personalizzata. L’integrazione con Codex usa il file `config.toml` nella home di Codex. |
| OpenCode, se lo usi | Gestisce i propri accessi tramite [`/connect`](https://opencode.ai/docs/providers/) e le proprie preferenze in `opencode.json` o JSONC. Gli script di questa ricetta non importano quei dati. |

### Come si collega un account

Durante `install` il setup chiede al router se trova una credenziale persistente per il provider scelto, compreso un eventuale pool configurato. Una variabile d’ambiente disponibile solo al processo può funzionare in console e risultare assente nel servizio. Se manca una credenziale persistente, il setup avvia `src/provider-key.mjs … set` (nella directory di installazione di Codex Router) con inserimento nascosto. Il router salva la credenziale in un file protetto nella propria directory di stato (`$HOME\.codex\codex-router` o `$env:CODEX_HOME\codex-router`).

| Provider | Accesso da predisporre | File scritto in `$HOME\.codex\codex-router` |
| --- | --- | --- |
| `openrouter` | [Chiave OpenRouter](https://openrouter.ai/settings/keys) con credito e accesso agli endpoint scelti | `openrouter-api-key.secret` |
| `deepseek` | [Chiave della piattaforma API DeepSeek](https://platform.deepseek.com/api_keys) | `deepseek-api-key.secret` |
| `zai-coding` | [Piano e chiave Z.ai](https://docs.z.ai/devpack/quick-start) abilitati all’endpoint Coding Plan | `zai-coding-api-key.secret` |
| `github-copilot` | Piano compatibile e [token personale GitHub a granularità fine](https://github.com/settings/personal-access-tokens/new) con permesso **Copilot Requests**, secondo la [guida del router](https://github.com/duolahypercho/codex-router/blob/8549189105c64d22a0503c37bb73316a22edfbcb/docs/PROVIDERS.md#github-copilot) | `github-copilot-token.secret` |

Per controllare la fonte della credenziale singola senza stamparne il valore, esegui questi comandi dalla directory di installazione di Codex Router (`$env:LOCALAPPDATA\codex-router-lab`, `$env:ROUTER_LAB_DIR` o `$env:LOCALAPPDATA\codex-router` per l’installazione ufficiale). Sostituisci `openrouter` con l’identificativo scelto. Il comando `status` può indicare una variabile della sessione e non rappresenta lo stato di un intero pool.

```powershell
# Directory di installazione di Codex Router (dove si trova la cartella src\)
$Router = if ($env:ROUTER_LAB_DIR) { $env:ROUTER_LAB_DIR } else { Join-Path $env:LOCALAPPDATA 'codex-router-lab' }
Set-Location $Router

node src/provider-key.mjs openrouter status
node src/doctor.mjs
```

Per inserire o ruotare la chiave usa `node src/provider-key.mjs openrouter set` (sempre dalla directory di installazione di Codex Router) in una console interattiva. Evita di incollare segreti in chat, nel repository, nei parametri dei comandi o nei file di esempio. Una credenziale trovata sul disco non dimostra l’accesso a un modello. La disponibilità dipende dal piano e dalle autorizzazioni dell’account.

### OpenCode Go e modelli gratuiti

L’applicazione OpenCode e i servizi di inferenza OpenCode hanno ruoli diversi. Puoi usare i servizi supportati dal router anche senza installare l’app. Nessuno dei due identificativi seguenti è un argomento valido di `setup.mjs install` (nella cartella della ricetta `ai-tools-lab\codex-router`).

- **`opencode-go`** usa l’[abbonamento Go](https://opencode.ai/docs/go/) e una chiave del servizio. Per cercare DeepSeek su Go controlla le varianti Flash e Pro effettivamente offerte al tuo account. La chiave DeepSeek diretta vale per un altro endpoint.
- **`opencode-free`** identifica le rotte gratuite [OpenCode Zen](https://opencode.ai/docs/zen/) che il router riconosce per l’accesso anonimo. Alcuni modelli possono sparire, avere limiti o consentire la registrazione dei prompt. Evita codice riservato e dati personali.

Per controllare i cataloghi dalla directory di installazione di Codex Router (`$Router`) usa i comandi seguenti. Per Go configura prima la chiave con `node src/provider-key.mjs opencode-go set` (sempre da `$Router`) se necessaria.

```powershell
# Eseguire dalla directory di installazione di Codex Router ($Router, vedi "Dove si trovano cartelle e script")
node src/model-discovery.mjs opencode-go --refresh
node src/model-discovery.mjs opencode-free --refresh
```

La discovery da sola non abilita il provider. Segui la [gestione dei provider](https://github.com/duolahypercho/codex-router/blob/8549189105c64d22a0503c37bb73316a22edfbcb/docs/PROVIDERS.md) e verifica con `node src/curate-models.mjs` (sempre da `$Router`) in modalità `--dry-run` prima di aggiungere una voce. Se il router non riconosce il protocollo di un modello, verifica il supporto nella revisione che usi. Questa ricetta non imposta un blocco del fallback a pagamento per le rotte gratuite aggiunte manualmente. Controlla le regole di failover prima di usarle.

## Scelta di DeepSeek e del fallback

| Voce Codex Router | ID OpenRouter e DSH |
| --- | --- |
| `openrouter/deepseek-flash-latest` | `~deepseek/deepseek-flash-latest` |
| `openrouter/deepseek-v4.1-flash-1214` | `deepseek/deepseek-v4.1-flash-1214` |
| `openrouter/deepseek-pro-latest` | `~deepseek/deepseek-pro-latest` |
| `openrouter/deepseek-v4-pro-0813` | `deepseek/deepseek-v4-pro-0813` |

Per OpenCode aggiungi il prefisso `openrouter/` alla seconda colonna. Gli alias Latest seguono le nuove versioni, mentre 1214 e 0813 identificano versioni specifiche. La corrispondenza è esatta. Ad esempio `deepseek/deepseek-v4-pro` senza data, le varianti TEE e i modelli di altri produttori mantengono le normali preferenze del provider.

[modules/flash.mjs](modules/flash.mjs) (nella cartella della ricetta `ai-tools-lab\codex-router\modules\flash.mjs`, applicato al checkout del router da `setup.mjs prepare`) applica la regola soltanto alle quattro voci OpenRouter elencate.

```json
{
  "provider": {
    "order": ["deepseek", "deepinfra/fp8"],
    "only": ["deepseek", "deepinfra/fp8"],
    "allow_fallbacks": true
  }
}
```

La prima scelta è il servizio ufficiale, la seconda è la variante FP8 di DeepInfra. Se mancano entrambi o i parametri richiesti non sono supportati, la richiesta può fallire. Il router non passa a un terzo modello quando selezioni direttamente una di queste voci. L’alias Latest può cambiare versione e possono cambiare gli endpoint disponibili. Per controllarli consulta [Provider Routing](https://openrouter.ai/docs/guides/routing/provider-selection).

Il router trasforma l’identificativo del thread in un hash e lo trasporta nel campo `user` durante la conversione di LiteLLM. Il forwarder riconosce il marcatore e usa `session_id` prima dell’invio. In assenza di thread prova i campi di sessione e cache già presenti. L’ID stabile non prenota un server né impone una cache hit. Un elenco `provider.order` esplicito ha precedenza sullo sticky routing automatico.

### Altri modelli

Il failover generale può portare una richiesta ad altri servizi configurati ed eventualmente a pagamento. Controlla la politica prima delle prove live.

```powershell
# Eseguire dalla directory di installazione di Codex Router ($Router)
node src/control.mjs failover status
```

Per evitare cambi automatici di modello esegui `node src/control.mjs failover off` (sempre da `$Router`). Per ripristinarli usa `node src/control.mjs failover on`. Questa opzione riguarda il router. La regola interna di OpenRouter per i due endpoint Flash e Pro è separata.

Una richiesta con ricerca obbligatoria richiede una destinazione che preservi la modalità di ricerca. Il test di DeepSeek Pro in `tests/flash.test.mjs` (nella cartella della ricetta `ai-tools-lab\codex-router`) simula il provider in pausa per quota esaurita, scarta una voce API incompatibile e verifica il passaggio a GLM-5.3 Coding Plan. Questo scenario di prova non imposta una catena reale.

## OpenCode facoltativo

Per usare lo stesso criterio direttamente in OpenCode serve una versione con schema `providers.<id>.models.<modello>.body`. Verifica lo [schema di configurazione](https://opencode.ai/config.json) della tua versione. Se usi un formato precedente con `provider` singolare evita di mescolare i due schemi.

1. Collega OpenRouter in OpenCode con il comando interattivo `/connect` e la tua credenziale.
2. Crea una copia protetta di `$HOME\.config\opencode\opencode.json` o del file JSONC effettivamente utilizzato.
3. Apri [opencode.example.json](opencode.example.json) (nella cartella della ricetta `ai-tools-lab\codex-router`). Se esiste già `providers.openrouter.models`, integra le quattro chiavi dell’esempio. Nelle voci già presenti aggiorna solo `body.provider`. Conserva gli altri campi, in particolare gli altri provider, le autorizzazioni e i server MCP.
4. Riavvia il client e scegli `openrouter/~deepseek/deepseek-flash-latest`. Per renderlo il modello predefinito del solo OpenCode puoi impostare il campo radice `model` a questo valore.
5. Confronta il provider servente in Activity. Le richieste dirette da OpenCode bypassano il registro di Codex Router. La gestione delle sessioni e la scoperta degli strumenti dipendono dalla versione del client.

## DeepSeek Harness Desktop facoltativo

Questo percorso usa OpenRouter direttamente. Non richiede il servizio Codex Router e non alimenta il suo monitor. La procedura è stata verificata con il runtime Windows DSH 0.3.0-rc.3, modello scelto per conversazione e richieste simulate. La CLI e l’app possono avere profili separati.

1. In Models collega OpenRouter con la tua chiave. Chiudi completamente DSH. Individua il profilo desktop, normalmente `$HOME\.dsh\profiles\desktop`, e fai una copia privata di `cordis.patch.yml` e degli eventuali moduli locali.
2. Copia [dsh-openrouter.mjs](dsh-openrouter.mjs) (dalla cartella della ricetta `ai-tools-lab\codex-router`) nel profilo desktop di DSH (`$HOME\.dsh\profiles\desktop`), accanto a `cordis.patch.yml`. Se usi già un’estensione per Flash Latest sostituisci quella dopo il backup e conserva un solo riferimento al modulo.
3. Nella voce esistente `llm-pi-ai`, sotto `config.providers.openrouter`, conserva `apiKeyEnv` e imposta `cacheRetention: short`. Non definire un elenco `models` limitato ai quattro ID perché sostituirebbe il catalogo. Non aggiungere una seconda configurazione completa dello stesso provider.
4. Aggiungi questo elemento alla lista YAML al livello principale se il modulo non è già registrato.

```yaml
- insert:
    - id: local-openrouter-routing
      name: ./dsh-openrouter.mjs
```

5. Riavvia DSH. In una nuova chat seleziona uno dei quattro ID e verifica il provider in Activity. Prova poi un altro modello a tua scelta. Le prove sul servizio reale possono essere fatturate.

L’estensione modifica in memoria soltanto le quattro voci nel catalogo pi-ai. Usa l’ID di sessione del client per l’affinità OpenRouter e richiede i dati di utilizzo nello streaming. Se manca Flash 1214 viene aggiunta con i metadati di Flash e limiti della versione datata. I prezzi statici di questa voce sono stime di catalogo e possono differire dalla fattura, soprattutto sul fallback. Per MCP, se il client installato lo consente, usa `toolLoading: on-demand` nella configurazione del singolo server. Questa opzione è indipendente dal routing.

Il percorso interno di pi-ai dipende dalla versione desktop. Se un aggiornamento cambia l’adattatore, rimuovi il blocco di inserimento o ripristina la copia del profilo e riavvia l’app. Nessun file dell’applicazione va sostituito.

## Identità e strumenti differiti

La modifica a `src/catalog.mjs` (nella directory di installazione di Codex Router, applicata da `ai-tools-lab\codex-router\customize.mjs`) riconosce l’introduzione nativa di Codex e indica il nome configurato del modello esterno. Un alias identifica la rotta scelta. La risposta del modello sulla propria identità non costituisce una prova della destinazione effettiva.

Le voci del profilo dichiarano la modalità standalone. In presenza di `tool_search` lato client il router conserva le definizioni scoperte e le associa ai nomi di funzione corretti. Il percorso Copilot riceve l’adattamento solo nei turni che usano la scoperta. Il server MCP deve essere installato e autorizzato nel client.

Per una verifica manuale usa un server MCP di consultazione che conosci e uno strumento innocuo. In una nuova chat chiedi prima una risposta breve, poi una lettura che richieda esplicitamente quello strumento. Controlla nella cronologia l’operazione, i parametri e l’esito. La presenza di un flag nel catalogo indica una capacità dichiarata. Il risultato della chiamata conferma l’esecuzione.

## Misurare i consumi

```powershell
# Eseguire dalla directory di installazione di Codex Router ($Router)
node src/control.mjs cache
node src/control.mjs cache --json
node src/control.mjs cache --json --all
```

Il primo comando stampa 25 righe e il percorso del pannello. Il secondo restituisce al massimo 500 richieste. L’ultimo ricostruisce la cronologia intera in memoria. Per esportare il JSON scegli un percorso privato fuori dal repository. La pagina HTML (`cache-monitor.html`, nella directory di stato `$HOME\.codex\codex-router` o `$env:CODEX_HOME\codex-router`) è locale e viene rigenerata dopo le richieste. Se è già aperta premi **Aggiorna**.

| Campo | Come leggerlo |
| --- | --- |
| `provider` / `endpoint` | Servizio configurato e provider servente rilevato. Per le API dirette è mostrato il servizio. La variante di precisione può non comparire nella ricevuta |
| `inputTokens` / `cachedInputTokens` | Token in ingresso e sottoinsieme riutilizzato |
| `hitPercent` | 100 × riutilizzati / input. Mancante se il denominatore è nullo o i valori sono incoerenti |
| `costUsd` | Addebito OpenRouter comunicato nella risposta o nella ricevuta finale |
| `savingsUsd` | Sconto netto sulla cache restituito dal provider. Può essere negativo per costi di scrittura |
| `source` | Router, API o dettaglio OpenRouter generation |
| `status` | Stato HTTP osservato. Zero segnala una risposta interrotta |

Il pannello calcola la percentuale sui token delle sole righe misurate. Due richieste con 900 token riutilizzati su 1.000 e 0 su 100 danno 900 / 1.100 = **81,82%**. I totali economici includono soltanto gli importi disponibili. Uno zero è una misura esplicita, un trattino indica che il dato non è disponibile. Le quote degli abbonamenti non vengono convertite in dollari.

Per OpenRouter viene eseguito in background un GET autenticato al [dettaglio della generazione](https://openrouter.ai/docs/api/api-reference/generations/get-generation). Il codice invia l’ID della generazione solo alla base ufficiale, rifiuta i redirect e usa la stessa chiave della richiesta. Su un 404 temporaneo riprova due volte. Un endpoint personalizzato, una ricevuta assente o la chiusura del servizio possono lasciare campi vuoti. Il monitor non avvia generazioni aggiuntive.

Il registro `cache-requests.jsonl` (nella directory di stato `$HOME\.codex\codex-router` o `$env:CODEX_HOME\codex-router`) è incrementale. La ricevuta sostituisce logicamente la riga con lo stesso ID locale. Usa il comando JSON per evitare il doppio conteggio. Le rotte API vengono misurate al forwarder, le altre al termine del turno. I tentativi interni del provider non sono righe autonome. Per la contabilità definitiva consulta il portale del provider.

Il monitor salva orario, modello, servizio, stato e misure. Non salva prompt, risposte integrali, chiavi o ID di conversazione. Conserva registro e HTML in un profilo privato. Non c’è rotazione automatica. Prima di archiviare il registro chiudi i client, ferma il servizio, conserva la cronologia in una posizione protetta e riavvia il servizio. Il pannello precedente può ancora mostrare dati fino alla rigenerazione.

### Perché può calare la cache

Il prefisso già memorizzato deve corrispondere. Una variazione delle istruzioni iniziali o degli schemi degli strumenti può invalidare la parte successiva. Altre cause sono compattazione, scadenza, cambio di versione e fallback. Un singolo test breve può non produrre alcuna cache hit. Confronta conversazioni omogenee usando lo stesso endpoint e osserva più turni.

Riferimenti tecnici utili sono la [cache di OpenRouter](https://openrouter.ai/docs/guides/best-practices/prompt-caching) e la [cache del contesto di DeepSeek](https://api-docs.deepseek.com/guides/kv_cache).

## Manutenzione

```powershell
# Directory di installazione di Codex Router (dove si trova la cartella src\)
$Router = if ($env:ROUTER_LAB_DIR) { $env:ROUTER_LAB_DIR } else { Join-Path $env:LOCALAPPDATA 'codex-router-lab' }
Set-Location $Router

node src/doctor.mjs
node src/control.mjs picker status
node src/model-discovery.mjs openrouter --refresh
node src/refresh-catalog.mjs
```

La discovery consulta i modelli disponibili. Il refresh ricostruisce il catalogo con le regole del checkout. Non modificare direttamente `merged-models.json`. La selezione locale è in `model-picker.json` e i modelli aggiuntivi sono in `user-models.json` (tutti e tre i file JSON si trovano nella directory di stato `$HOME\.codex\codex-router` o `$env:CODEX_HOME\codex-router`). Dopo modifiche alla selezione riapri Codex.

La regola di routing non limita il selettore. Per rendere visibile un altro modello registrato usa `node src/control.mjs picker set SLUG show` (da `$Router`) sostituendo SLUG con il suo nome completo. Per i modelli non ancora registrati usa la procedura di discovery e aggiunta descritta sotto. Il profilo di esempio iniziale mostra solo le voci selezionate.

Per nascondere una voce già registrata e poi ripristinarla usa i due comandi secondo necessità.

```powershell
# Sempre dalla directory di installazione di Codex Router ($Router)
node src/control.mjs picker set openrouter/deepseek-flash-latest hide
node src/control.mjs picker set openrouter/deepseek-flash-latest show
```

Per ruotare una credenziale usa, ad esempio, `node src/provider-key.mjs openrouter set` (da `$Router`) nella console interattiva. Per un provider aggiuntivo consulta prima [la guida upstream](https://github.com/duolahypercho/codex-router/blob/8549189105c64d22a0503c37bb73316a22edfbcb/docs/PROVIDERS.md). Il comando `node src/curate-models.mjs PROVIDER --models ID --dry-run` (da `$Router`) consente di valutare una voce con un ID effettivamente disponibile. Usa `--apply` dopo la verifica. Il setup iniziale non sovrascrive una selezione esistente per cambiarne la composizione.

Segui la [procedura di aggiornamento](README.md#come-aggiornare-codex-router). Per aggiornare il programma personalizzato usa una nuova directory, valuta le differenze nella revisione e adatta i punti di modifica in `customize.mjs` (nella cartella della ricetta `ai-tools-lab\codex-router`). Un nuovo commit richiede una nuova validazione. Non forzare l’aggiornamento del checkout personalizzato. Il normale refresh dei modelli non riscrive il codice della ricetta.

### Livelli di ragionamento in Codex Desktop

Per modelli come DeepSeek e Z.ai GLM-5.3 / GLM-5.4 i rispettivi provider espongono una scala a tre livelli (`low`, `high`, `max`). Nella CLI di Codex compaiono tutti e tre, mentre nella GUI di Codex Desktop il livello **`Max`** è nascosto per impostazione predefinita: nel selettore si vedono quindi soltanto **Light** (`low`) e **High** (`high`), e anche sui modelli a cinque livelli come Copilot MAI Code 2 manca il gradino superiore.

Per esporre tutti i livelli pubblicati dal router senza modificare alcun file: apri **Settings → General → Available reasoning levels** in Codex Desktop e spunta **`Max`**.

### Diagnosi e rimozione

| Sintomo | Intervento |
| --- | --- |
| Directory estranea | Scegli un percorso inesistente con `$env:ROUTER_LAB_DIR`. Conserva le copie preesistenti |
| Stato già configurato | Non installare sopra un router operativo. Per una prova completa usa un account Windows separato |
| Quota o credito OpenAI esaurito (Codex Desktop blocca anche i modelli esterni) | Segui [Continuità senza credito OpenAI](CONTINUITA-SENZA-CREDITO-OPENAI.md): usa `auth-mode on`, `auto-review-fallback` e opzionalmente `native-redirect` senza modificare `auth.json` |
| 401 o 403 | Controlla autorizzazioni e piano tramite `node src/provider-key.mjs openrouter status` (dalla directory di installazione di Codex Router), sostituendo il provider se necessario |
| Modello invisibile | Controlla account, discovery, selezione, refresh e riapertura di Codex |
| Solo `Light` e `High` sui modelli esterni (manca `Max`) | Codex Desktop nasconde `Max` per impostazione predefinita: apri **Settings → General → Available reasoning levels** e spunta **Max** |
| 429 o 503 | Verifica credito, quote e disponibilità di entrambi gli endpoint prima di cambiare regole |
| Diagnostica fallita | Conserva il messaggio locale, controlla il servizio e la configurazione prima di tentare un ripristino |

Per interrompere temporaneamente il servizio usa `.\codex-router.ps1 stop` e successivamente `.\codex-router.ps1 start` dalla directory di installazione di Codex Router (`$env:LOCALAPPDATA\codex-router-lab`, `$env:ROUTER_LAB_DIR` o `$env:LOCALAPPDATA\codex-router`). Per togliere l’integrazione chiudi Codex e usa `.\codex-router.ps1 disable` dalla stessa directory. Verifica che il catalogo nativo funzioni. La disattivazione può lasciare credenziali, sorgenti e storico locali. Rimuovi le credenziali non più necessarie tramite il gestore del provider e revocale sul rispettivo portale se opportuno. Le modifiche facoltative a OpenCode vanno annullate separatamente.
