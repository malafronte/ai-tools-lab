# Guida operativa per Codex Router

Parti dalle [istruzioni di installazione](README.md). Salvo dove viene indicato OpenCode, i comandi operativi seguenti vanno eseguiti nel checkout preparato da `setup.mjs`.

## Cosa passa dal router

Codex invia una richiesta Responses al servizio locale. Il router identifica la voce del catalogo, adatta strumenti e cronologia e usa il gateway LiteLLM per le rotte compatibili. Il forwarder costruisce la richiesta destinata al provider e osserva la risposta originale prima che LiteLLM ne converta i dati di utilizzo. I modelli nativi seguono il loro percorso OpenAI.

| Destinazione | Selezione | Dove verificare la fattura |
| --- | --- | --- |
| Flash Latest su OpenRouter | `openrouter/deepseek-flash-latest` in Codex | OpenRouter |
| Flash diretto | `deepseek/deepseek-v4.1-flash` | DeepSeek API |
| Pro diretto | `deepseek/deepseek-v4-pro` | DeepSeek API |
| Z.ai Coding Plan | `zai-coding/…` | Piano Z.ai |
| Copilot | `github-copilot/…` | Account GitHub |

Le due modalità DeepSeek hanno credenziali indipendenti. Anche quando il server che esegue Flash è DeepSeek ufficiale, la chiamata passata da OpenRouter rimane fatturata da OpenRouter.

## Scelta di DeepSeek e del fallback

[flash.mjs](modules/flash.mjs) riconosce insieme il provider `openrouter` e l’alias `~deepseek/deepseek-flash-latest`. Per quella combinazione usa il seguente oggetto.

```json
{
  "provider": {
    "order": ["deepseek", "deepinfra/fp8"],
    "only": ["deepseek", "deepinfra/fp8"],
    "allow_fallbacks": true
  }
}
```

La prima scelta è il servizio ufficiale, la seconda è la variante FP8 di DeepInfra. Se mancano entrambi o i parametri richiesti non sono supportati, la richiesta può fallire. Il router non passa a un terzo modello quando selezioni direttamente questa voce. L’alias Latest può cambiare versione e possono cambiare gli endpoint disponibili. Per controllarli consulta [Provider Routing](https://openrouter.ai/docs/guides/routing/provider-selection).

Il router trasforma l’identificativo del thread in un hash e lo trasporta nel campo `user` durante la conversione di LiteLLM. Il forwarder riconosce il marcatore e usa `session_id` prima dell’invio. In assenza di thread prova i campi di sessione e cache già presenti. L’ID stabile non prenota un server né impone una cache hit. Un elenco `provider.order` esplicito ha precedenza sullo sticky routing automatico.

### Altri modelli

Il failover generale può portare una richiesta ad altri servizi configurati ed eventualmente a pagamento. Controlla la politica prima delle prove live.

```powershell
node src/control.mjs failover status
```

Per evitare cambi automatici di modello esegui `node src/control.mjs failover off`. Per ripristinarli usa `node src/control.mjs failover on`. Questa opzione riguarda il router. La regola interna di OpenRouter per i due endpoint Flash è separata.

Una richiesta con ricerca obbligatoria richiede una destinazione che preservi la modalità di ricerca. Il test di DeepSeek Pro simula il provider in pausa per quota esaurita, scarta una voce API incompatibile e verifica il passaggio a GLM-5.3 Coding Plan. Questo scenario di prova non imposta una catena reale.

## OpenCode facoltativo

Per usare lo stesso criterio direttamente in OpenCode serve una versione con schema `providers.<id>.models.<modello>.body`. Verifica lo [schema di configurazione](https://opencode.ai/config.json) della tua versione. Se usi un formato precedente con `provider` singolare evita di mescolare i due schemi.

1. Collega OpenRouter in OpenCode con il comando interattivo `/connect` e la tua credenziale.
2. Crea una copia protetta di `$HOME\.config\opencode\opencode.json` o del file JSONC effettivamente utilizzato.
3. Apri [opencode.example.json](opencode.example.json). Se esiste già `providers.openrouter.models`, integra solo la chiave `~deepseek/deepseek-flash-latest`. Se quella voce esiste, inserisci o aggiorna solo `body.provider`. Conserva gli altri campi, in particolare gli altri provider, le autorizzazioni e i server MCP.
4. Riavvia il client e scegli `openrouter/~deepseek/deepseek-flash-latest`. Per renderlo il modello predefinito del solo OpenCode puoi impostare il campo radice `model` a questo valore.
5. Confronta il provider servente in Activity. Le richieste dirette da OpenCode bypassano il registro di Codex Router. La gestione delle sessioni e la scoperta degli strumenti dipendono dalla versione del client.

## Identità e strumenti differiti

La modifica a `catalog.mjs` riconosce l’introduzione nativa di Codex e indica il nome configurato del modello esterno. Un alias identifica la rotta scelta. La risposta del modello sulla propria identità non costituisce una prova della destinazione effettiva.

Le voci del profilo dichiarano la modalità standalone. In presenza di `tool_search` lato client il router conserva le definizioni scoperte e le associa ai nomi di funzione corretti. Il percorso Copilot riceve l’adattamento solo nei turni che usano la scoperta. Il server MCP deve essere installato e autorizzato nel client.

Per una verifica manuale usa un server MCP di consultazione che conosci e uno strumento innocuo. In una nuova chat chiedi prima una risposta breve, poi una lettura che richieda esplicitamente quello strumento. Controlla nella cronologia l’operazione, i parametri e l’esito. La presenza di un flag nel catalogo indica una capacità dichiarata. Il risultato della chiamata conferma l’esecuzione.

## Misurare i consumi

```powershell
node src/control.mjs cache
node src/control.mjs cache --json
node src/control.mjs cache --json --all
```

Il primo comando stampa 25 righe e il percorso del pannello. Il secondo restituisce al massimo 500 richieste. L’ultimo ricostruisce la cronologia intera in memoria. Per esportare il JSON scegli un percorso privato fuori dal repository. La pagina HTML è locale e viene rigenerata dopo le richieste. Se è già aperta premi **Aggiorna**.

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

Il registro `cache-requests.jsonl` è incrementale. La ricevuta sostituisce logicamente la riga con lo stesso ID locale. Usa il comando JSON per evitare il doppio conteggio. Le rotte API vengono misurate al forwarder, le altre al termine del turno. I tentativi interni del provider non sono righe autonome. Per la contabilità definitiva consulta il portale del provider.

Il monitor salva orario, modello, servizio, stato e misure. Non salva prompt, risposte integrali, chiavi o ID di conversazione. Conserva registro e HTML in un profilo privato. Non c’è rotazione automatica. Prima di archiviare il registro chiudi i client, ferma il servizio, conserva la cronologia in una posizione protetta e riavvia il servizio. Il pannello precedente può ancora mostrare dati fino alla rigenerazione.

### Perché può calare la cache

Il prefisso già memorizzato deve corrispondere. Una variazione delle istruzioni iniziali o degli schemi degli strumenti può invalidare la parte successiva. Altre cause sono compattazione, scadenza, cambio di versione e fallback. Un singolo test breve può non produrre alcuna cache hit. Confronta conversazioni omogenee usando lo stesso endpoint e osserva più turni.

Riferimenti tecnici utili sono la [cache di OpenRouter](https://openrouter.ai/docs/guides/best-practices/prompt-caching) e la [cache del contesto di DeepSeek](https://api-docs.deepseek.com/guides/kv_cache).

## Manutenzione

```powershell
node src/doctor.mjs
node src/control.mjs picker status
node src/model-discovery.mjs openrouter --refresh
node src/refresh-catalog.mjs
```

La discovery consulta i modelli disponibili. Il refresh ricostruisce il catalogo con le regole del checkout. Non modificare direttamente `merged-models.json`. La selezione locale è in `model-picker.json` e i modelli aggiuntivi sono in `user-models.json`. Dopo modifiche alla selezione riapri Codex.

Per nascondere una voce già registrata e poi ripristinarla usa i due comandi secondo necessità.

```powershell
node src/control.mjs picker set openrouter/deepseek-flash-latest hide
node src/control.mjs picker set openrouter/deepseek-flash-latest show
```

Per ruotare una credenziale usa, ad esempio, `node src/provider-key.mjs openrouter set` nella console interattiva. Per un provider aggiuntivo consulta prima [la guida upstream](https://github.com/duolahypercho/codex-router/blob/8549189105c64d22a0503c37bb73316a22edfbcb/docs/PROVIDERS.md). Il comando `node src/curate-models.mjs PROVIDER --models ID --dry-run` consente di valutare una voce con un ID effettivamente disponibile. Usa `--apply` dopo la verifica. Il setup iniziale non sovrascrive una selezione esistente per cambiarne la composizione.

Per aggiornare il programma usa una nuova directory, valuta le differenze nella revisione e adatta i punti di modifica in `customize.mjs`. Un nuovo commit richiede una nuova validazione. Non forzare l’aggiornamento del checkout personalizzato. Il normale refresh dei modelli non riscrive il codice della ricetta.

### Diagnosi e rimozione

| Sintomo | Intervento |
| --- | --- |
| Directory estranea | Scegli un percorso inesistente con ROUTER_LAB_DIR. Conserva le copie preesistenti |
| Stato già configurato | Non installare sopra un router operativo. Per una prova completa usa un account Windows separato |
| 401 o 403 | Controlla autorizzazioni e piano tramite `node src/provider-key.mjs openrouter status`, sostituendo il provider se necessario |
| Modello invisibile | Controlla account, discovery, selezione, refresh e riapertura di Codex |
| 429 o 503 | Verifica credito, quote e disponibilità di entrambi gli endpoint prima di cambiare regole |
| Diagnostica fallita | Conserva il messaggio locale, controlla il servizio e la configurazione prima di tentare un ripristino |

Per interrompere temporaneamente il servizio usa `.\codex-router.ps1 stop` e successivamente `.\codex-router.ps1 start`. Per togliere l’integrazione chiudi Codex e usa `.\codex-router.ps1 disable` dal checkout. Verifica che il catalogo nativo funzioni. La disattivazione può lasciare credenziali, sorgenti e storico locali. Rimuovi le credenziali non più necessarie tramite il gestore del provider e revocale sul rispettivo portale se opportuno. Le modifiche facoltative a OpenCode vanno annullate separatamente.
