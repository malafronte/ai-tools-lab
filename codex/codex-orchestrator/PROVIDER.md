# Provider e precedenza delle configurazioni

## Tre modalità di delega

La modalità stabilisce quali provider possono partecipare. Il profilo, ad esempio Adaptive o Balanced, decide come distribuire il lavoro tra i modelli ammessi. Sono due impostazioni indipendenti.

| Modalità e valore di `providerPolicy.mode` | Supervisore della chat | Subagenti e recuperi | File di esempio |
|---|---|---|---|
| **OpenAI Only** · `openai-only` | OpenAI | Solo OpenAI | [Solo OpenAI](examples/openai-only.json) |
| **Hybrid** · `hybrid` | Modello della chat (`supervisor: "follow-chat"`) oppure esterno con consenso | Provider autorizzati entro il rischio ammesso e modelli OpenAI | [Astra con Flash](examples/go-deepseek.json) oppure [DeepSeek Flash con Astra](examples/hybrid-go.json) |
| **External Only** · `external-only` | Esterno con consenso | Esclusivamente modelli esterni autorizzati, anche dopo errori o indisponibilità | [DeepSeek Flash](examples/external-only-go.json) |

[Daily](examples/daily.json) è un setup Hybrid con `supervisor: "follow-chat"`: a coordinare è il modello della chat in uso e il campo facoltativo `recommendedSupervisor` suggerisce GPT-6.3 Astra medium senza cablarlo nel profilo. Autorizza DeepSeek V4.1 Flash via API diretta fino al rischio 1, usa Flash per i livelli L0–L4 e Astra per L5–L7, e abilita Smart Delegation senza cambiare la policy dei provider. Un modello Flash assente o non autorizzato blocca i livelli esterni invece di promuovere automaticamente un fallback.

**Modello di riferimento qualità/prezzo.** Il riferimento per i worker esterni è `deepseek/deepseek-v4.1-flash` (oppure `opencode-go/deepseek-v4.1-flash`). È il modello consigliato per il lavoro ordinario e gli esempi lo usano anche come supervisore esterno o come revisore. Non presentare un altro modello come più capace di Flash: il confronto si fa su etichette umane e disponibilità osservata, non su presunti modelli superiori. L'unica menzione ammessa di `deepseek-v4-pro` è come nota legacy: *non aggiornato da oltre un anno, superato da V4.1 Flash*.

**Supervisore della chat.** Nei preset principali il profilo usa `supervisor: "follow-chat"`: a coordinare è il modello della chat in uso, senza cablare un ID e senza dover riconfigurare quando si cambia sessione. Il campo facoltativo `recommendedSupervisor: { model, effort }` è soltanto un consiglio informativo: non è un consenso e non autorizza alcun modello. In OpenAI Only un modello esterno resta bloccato anche se compare come consiglio; per un supervisore esterno serve il consenso esplicito al contesto. La forma storica dell'oggetto `{ model, effort }` resta pienamente valida per retrocompatibilità.

Con i valori di fabbrica e senza autorizzazioni parti in OpenAI Only. Per compatibilità, se ometti la modalità o usi `auto`, il plugin sceglie Hybrid quando esistono worker esterni autorizzati e OpenAI Only negli altri casi. Per un supervisore esterno devi sempre specificare `hybrid` o `external-only`. Il blocco globale esplicito `openaiOnly: true` o `mode: "openai-only"` prevale sul progetto. Una configurazione incompatibile si ferma prima della delega.

**Cosa cambia per il tuo account**. Se usi ChatGPT Free, verifica prima che Codex metta a disposizione gli strumenti della chat, il modello scelto e la delega ai subagenti. Se hai un piano a pagamento puoi affidare il lavoro ordinario a Flash, verificare gli esiti e tenere conto delle correzioni e dei costi esterni. External Only filtra le scelte dell’orchestratore. Non sostituisce l’accesso a Codex e non controlla il traffico dell’app, dei proxy o degli strumenti.

## Autorizzare un supervisore esterno

> [!IMPORTANT]
> Un supervisore può ricevere l’intera conversazione, i risultati degli strumenti e i file che decide di leggere. Un worker riceve il contesto della delega. Per questo la lista dei worker e il consenso al supervisore sono separati. Esegui questi passaggi prima di aprire la chat esterna e usa solo un progetto e un contesto condivisibili.

1. Aggiorna il plugin e verifica che la tua installazione di Codex Router offra al supervisore strumenti e deleghe. Nei due esempi Go serve `opencode-go/deepseek-v4.1-flash`, il modello di riferimento per qualità/prezzo. Controlla gli ID e gli effort del tuo account. Per Hybrid con recuperi OpenAI servono anche i modelli OpenAI del file. Il catalogo del plugin non attiva credenziali o abbonamenti.
2. Per il solo launcher sostituisci `$pkg` con il percorso assoluto della cartella che contiene `start.mjs`. [Installa i comandi della shell](STRATEGIA.md), poi spostati nella radice del progetto. Leggi il JSON prima di importarlo. L’import sostituisce gli override locali e conserva una copia precedente. Per Hybrid sostituisci `external-only-go` con `hybrid-go`.

```sh
cxo setup apply project external-only-go
cxo status
```

3. Alla prima configurazione troverai `supervisorApprovalRequired: true`. Controlla il percorso del progetto, `profile`, `supervisor.model`, `mode` e `providerPolicy.maxExternalRisk`. Se accetti di condividere il contesto con quel modello, concedi il consenso con un comando separato.

```sh
cxo supervisor approve opencode-go/deepseek-v4.1-flash --allow-context
cxo status
cxo plan develop simple public low coding
node "$pkg/start.mjs" --preview "Analizza un esempio pubblico"
```

[Numeri ed etichette di plan e start](PIANO.md)

4. Verifica che `blockedReason` sia `null`. Il piano con storico vuoto inizia con Flash high. Il launcher propone DeepSeek V4.1 Flash max come supervisore. In External Only ogni voce di `routes` deve essere esterna. In Hybrid la seconda voce è Astra medium. Le anteprime non chiamano modelli. Rimuovi `--preview` per avviare Codex, oppure apri una nuova chat con lo stesso modello e invoca `$orchestrate`.

Per cambiare solo il supervisore di un profilo già impostato su Hybrid usa `cxo assign project profiles.Adaptive.supervisor opencode-go/deepseek-v4.1-flash max`, poi verifica e autorizza separatamente. Una chat aperta mantiene il proprio modello. Se il supervisore effettivo non coincide con quello autorizzato interrompi il lavoro e apri una sessione compatibile.

**Revoca** — `cxo supervisor revoke` rimuove il consenso del progetto. L’autorizzazione è legata a percorso reale, profilo, ID e limite di rischio approvato. Passare a un altro ID o profilo o aumentare la soglia richiede un consenso valido per la nuova configurazione. Il record sta in `$CODEX_HOME/orchestrator/session-controls/`, fuori dal progetto. Un import non lo concede né lo cancella. Revocalo prima di riutilizzare la stessa cartella. La revoca non chiude chat già aperte e non ritira dati già inviati.

In External Only il campo `external` di ogni livello Adaptive o ruolo fisso deve indicare un worker autorizzato. Specifica anche `externalEffort`. Le voci OpenAI ereditate dai valori di fabbrica rimangono nella configurazione di base ma sono escluse dal piano. Se manca un worker, controlla `blockedReason`. Il supervisore può subentrare solo nel rispetto della modalità. Gli esempi con supervisore esterno ammettono il rischio ordinario 0. Per il rischio 2 serve anche la fiducia esplicita.

## Lavoro sensibile

### Provider attendibili

`-s`, `--sensitive`, `sensitive on` e un ticket classificato a rischio 2 usano **la stessa lista** per supervisore, subagenti, sostituzioni e recuperi. La lista iniziale contiene solo `openai`. Se il supervisore non è attendibile, il launcher blocca l’avvio prima di trasmettere il task. Se manca un worker idoneo per il livello scelto, il piano si ferma.

**Prima di condividere informazioni riservate** controlla sia la lista sia il provider effettivo della chat. Il messaggio raggiunge il modello già aperto prima che la skill possa leggere il flag. Evita segreti nei prompt e nella cronologia del terminale. Un nome come `ollama` non garantisce che l’inferenza avvenga sul tuo computer. Verifica endpoint, proxy, inoltri e gestione dei dati. Considera che un aggregatore può inoltrare richieste a più servizi.

Usa [i comandi della shell](STRATEGIA.md) dalla radice del progetto. Ogni riga seguente è una scelta indipendente. **`set` sostituisce la lista completa**. Per conservare OpenAI includi `openai` esplicitamente.

| Obiettivo | Comando |
|---|---|
| Vedere lista globale, locale, effettiva e origine | `cxo trust status` |
| Consentire OpenAI e un provider aziendale nei progetti senza override | `cxo trust global set openai,azienda` |
| Restringere questo progetto a OpenAI | `cxo trust project set openai` |
| Consentire OpenAI e un servizio locale solo in questo progetto | `cxo trust project set openai,ollama` |
| Usare solo il provider aziendale per il lavoro sensibile, anche per il supervisore | `cxo trust project set azienda` |
| Bloccare tutte le attività sensibili nel progetto | `cxo trust project set none` |
| Tornare alla lista globale | `cxo trust project reset` |
| Ripristinare la lista globale di fabbrica | `cxo trust global reset` |

La lista del progetto **sostituisce** quella globale e può ampliarla o restringerla. Un reset globale lascia invariati gli override locali. `null` significa eredità, `[]` blocca ogni provider. Il nome è il prefisso esatto prima della prima barra. Per `azienda/worker` usa `azienda`. La fiducia comprende tutti i modelli già autorizzati di quel servizio, senza corrispondenze parziali o caratteri jolly. `openai` è riservato agli ID nativi senza barra.

- **Permessi distinti**. La fiducia non registra né abilita un modello. Un worker deve essere già autorizzato in `allowedModels` e associato al livello o al ruolo. Un supervisore esterno richiede anche il [consenso alla conversazione](#autorizzare-un-supervisore-esterno). OpenAI Only continua a escludere gli esterni ed External Only non introduce recuperi OpenAI.
- **Rischio ordinario e sensibile**. La soglia `maxExternalRisk` riguarda i rischi 0 e 1. La fiducia è un permesso separato per il rischio 2. Se includi un servizio nella lista, i suoi modelli autorizzati possono ricevere attività sensibili anche in un setup con soglia ordinaria 0. Un task ordinario di rischio 1 resta soggetto alla soglia 0. Non usare il flag per aggirare un limite ordinario.
- **Conservazione**. I comandi `trust` salvano la scelta nell’archivio policy v1 in `$CODEX_HOME/orchestrator/ux-policy/v1/`, separato dai JSON del repository. La forma storica in `$CODEX_HOME/orchestrator/sensitive-trust/` viene letta dalla migrazione idempotente `cxo trust migrate`. Tieni `CODEX_HOME` fuori dai progetti. Un clone o un import non concede fiducia. L’override locale è legato al percorso reale. Prima di riutilizzare una cartella verifica la lista. Se cambia la lista effettiva, riesamina i cicli in corso prima di proseguire.

Per una prova senza dati reali segui [l’esempio aziendale](examples/README.md#esempio-con-un-provider-aziendale). Controlla `cxo status -s` prima di avviare Codex. `sensitiveProviders` indica la lista effettiva, `trustSource` l’origine e `sensitiveExternalModels` i worker esterni autorizzati e attendibili. Verifica che `blockedReason` sia `null` e controlla le rotte con `plan … -s`.

### Dove vengono salvati i provider attendibili

Il plugin salva le scelte nel profilo personale di Codex. Se hai definito `CODEX_HOME`, usa quella cartella. Altrimenti parte da `%USERPROFILE%\.codex` su Windows o da `$HOME/.codex` su macOS e Linux. Tieni questa cartella fuori dai repository.

```text
$CODEX_HOME/
└── orchestrator/
    ├── config.json
    ├── provider-approvals/
    ├── session-controls/
    └── sensitive-trust/
        ├── global.json
        └── <hash-del-progetto>.json
```

| File o cartella | Che cosa contiene |
|---|---|
| `config.json` | Impostazioni globali, profili e catalogo personale. Gli override ordinari del progetto sono in `.orchestrator/config.json` nella sua radice. |
| `provider-approvals/` | Consensi locali per i modelli dei subagenti e la soglia di rischio ordinaria. |
| `session-controls/` | Consenso al supervisore esterno e stato persistente di `sensitive on` per progetto. |
| `sensitive-trust/global.json` | Lista personale di provider attendibili ereditata dai progetti senza override. |
| `sensitive-trust/<hash-del-progetto>.json` | Lista che sostituisce quella globale soltanto per questa cartella di lavoro. |

Da questa versione i comandi `trust` e `policy` scrivono nell’archivio policy v1 sotto `$CODEX_HOME/orchestrator/ux-policy/v1/` (`global.json`, `projects/<projectKey>.json`, `revocations.jsonl`). La cartella `sensitive-trust/` descritta sopra è la forma storica: `cxo trust migrate` la converte una sola volta e, quando lo stato v1 esiste già, i file storici vengono letti in sola lettura senza essere riscritti. Un `providers: null` conserva il significato di eredità o reset.

Al primo utilizzo i file di fiducia possono mancare. Il comando `cxo trust global set openai,azienda` crea o aggiorna `global.json` con questo contenuto di esempio.

```json
{
  "providers": ["openai", "azienda"]
}
```

Se nel progetto esegui `cxo trust project set openai`, il file locale contiene `{"providers":["openai"]}`. La CLI mostra il risultato combinato con `cxo trust status`.

```json
{
  "global": ["openai", "azienda"],
  "project": ["openai"],
  "source": "project",
  "effective": ["openai"]
}
```

Leggi prima `effective` per sapere chi è attendibile e `source` per capire perché. Se entrambi gli ambiti valgono `null`, la fonte è `default` e resta solo OpenAI. Dopo `reset` il file può ancora esistere con `{"providers":null}`. Con `{"providers":[]}` hai invece bloccato tutti i provider per il lavoro sensibile.

**Perché fuori dal repository?** Due persone che lavorano sullo stesso codice possono scegliere provider diversi. Un clone, un pull o l’importazione di un setup non aggiungono provider alla lista di fiducia. Il nuovo progetto eredita comunque le scelte globali del profilo Codex in uso. Per cambiare la lista usa i comandi `trust` e non aggiungere i file personali a Git.

**Come viene riconosciuto il progetto?** La CLI risale fino alla radice Git più vicina. Fuori da Git usa la cartella più vicina con `.orchestrator/config.json`, altrimenti quella corrente. Il nome del file è un hash SHA-256 calcolato sul percorso reale della radice, serializzato come stringa JSON con un ritorno a capo finale. Non dipende dal nome del branch o dall’URL remoto.

- Se cambi branch nella stessa cartella, conservi le scelte personali.
- Se rinomini, sposti o cloni il progetto in un percorso diverso, verifica `trust status` **prima** di inviare dati. In assenza di un override per il nuovo percorso si applica la lista globale, che può essere più permissiva.
- Se riutilizzi un percorso, potresti ritrovare le scelte del progetto precedente. Verifica anche `status -s`, i permessi dei worker e il consenso al supervisore.

[Segui i workflow completi con due progetti, un provider aziendale e un supervisore esterno](examples/fiducia-provider.md).

### Come attivare la protezione


| Durata | Come fare |
|---|---|
| Una richiesta in chat | Scrivi `$orchestrate -s Verifica i permessi` oppure `$orchestrate Considera sensibile tutto questo lavoro`. La skill applica la protezione a ogni unità. |
| Un piano o una singola unità | Aggiungi `-s` o `--sensitive` a `plan` o `start`. Il rischio passa a 2 e ogni recupero usa solo provider attendibili. |
| Una sessione da terminale | Sostituisci `$pkg` con il percorso del pacchetto. Usa `node "$pkg/start.mjs" -s "Controlla i permessi"` oppure in PowerShell `& "$pkg/start.ps1" -Sensitive -Task "Controlla i permessi"`. Aggiungi `--preview` o `-Preview` per verificare prima il comando. |
| Tutto il progetto | Esegui `cxo sensitive on`. Controlla con `cxo sensitive status`. Ripristina la politica ordinaria con `cxo sensitive off`. |

La protezione di progetto è locale, persiste tra le chat e sopravvive agli import. Il launcher protetto imposta OpenAI quando è l’unico provider ammesso, include il flag nel mandato e passa `CODEX_ORCHESTRATOR_SENSITIVE=1` ai processi che ereditano l’ambiente. Per questi processi `sensitive off` non rimuove la protezione della sessione corrente. Il flag riguarda la scelta dei modelli, senza disattivare di per sé lo storico o il feedback.

## Cosa succede quando scegli un setup

Ogni chiave parte dal valore di fabbrica, eredita l’eventuale valore globale e infine usa l’override di progetto. Una lista locale sostituisce la lista globale. Una lista vuota esclude tutti i provider esterni nel progetto. Se manca la chiave, il progetto eredita il valore globale.

La configurazione di fabbrica ha lista vuota, limite di rischio 0 e blocco globale disattivato. Senza setup esterno il motore suggerisce soltanto OpenAI. Con `supervisor: "follow-chat"` il supervisore effettivo è il modello della chat; il launcher Adaptive propone Astra medium come semplice consiglio tramite `recommendedSupervisor`, senza cablarlo. La tabella seguente presume un supervisore OpenAI.

| Caso | Risultato per i worker |
|---|---|
| Nessun override | Solo OpenAI |
| Globale con DeepSeek diretto, progetto con setup OpenRouter importato | Nel progetto è ammesso solo l’ID OpenRouter scelto, oltre alle rotte OpenAI |
| Progetto con lista vuota o openaiOnly attivo | Solo OpenAI in quel progetto |
| Blocco globale openaiOnly esplicitamente attivo | Solo OpenAI in tutti i progetti, anche se il setup locale richiede altro |
| Rischio 2 oppure --sensitive | Solo [provider attendibili](#provider-attendibili), OpenAI di fabbrica |

Il blocco globale è un veto esplicito. È utile ad esempio su una macchina che non deve delegare fuori da OpenAI. Sono distinti i limiti relativi al consenso per feedback implicito, condivisione dello storico e budget di esplorazione. Il catalogo personale è globale e la registrazione di un ID non concede permessi.

## Importazione consapevole

Nei [setup Daily, Flash First e Astra First](examples/README.md) ogni file autorizza un solo ID. Il [progetto con e senza Codex Router](examples/progetto-router.md) mostra anche come autorizzare più modelli di OpenCode Go o escludere del tutto i provider esterni. Il limite 1 permette di trasmettere al provider anche codice interno ordinario. Verifica prima di poterlo condividere. Per limitarti a materiale pubblico modifica il valore a 0 nella copia del setup **prima dell’importazione**.

~~~json
{
  "providerPolicy": {
    "mode": "hybrid",
    "allowedModels": ["deepseek/deepseek-v4.1-flash"],
    "maxExternalRisk": 1
  }
}
~~~

Il JSON qui sopra è un esempio della politica. Le associazioni tra provider, livello e ruolo sono già presenti nei setup. La registrazione di DeepSeek diretto, DeepSeek Flash su OpenCode Go e degli ID OpenRouter Flash 1214 e latest è integrata. Servono comunque un provider configurato nell’host e un modello disponibile ai subagenti.

Dopo aver [installato la CLI](STRATEGIA.md), spostati nella radice del progetto. Leggi il file scelto e conserva gli override da mantenere. Import sostituisce l’intero file di progetto e conserva una sola copia precedente in config.json.bak. Non serve cambiare il globale.

~~~powershell
cxo setup show flash-first
cxo setup apply project flash-first --dry-run
cxo setup apply project flash-first
cxo setup apply project daily --dry-run
cxo setup apply project daily
cxo smart status
cxo status
cxo plan develop simple private low coding
cxo plan develop simple private low coding --sensitive
~~~

[Numeri ed etichette di plan e start](PIANO.md)

Con storico vuoto e setup `flash-first` via API diretta, il primo piano propone Flash high e poi Flash max. Astra medium coordina, non subentra come worker. La variante `flash-first-openrouter` usa l’ID OpenRouter autorizzato e conserva la scala descritta in [esempi](examples/README.md). Il comando `plan ... --sensitive` porta il rischio a 2 e, con la fiducia di fabbrica, usa solo un modello OpenAI attendibile. Daily mantiene la stessa prima scelta Flash per L0–L4, riserva Astra ad L5–L7 e attiva Smart Delegation con `enabled: true`; `cxo smart status` mostra origine, attivazione, disponibilità e motivi di blocco. I comandi `plan` non inviano il codice a un modello. La CLI non ispeziona il contenuto dei file. Il supervisore deve escludere segreti, credenziali, dati personali e materiale di provenienza incerta con `--sensitive` o rischio 2. Evita la delega esterna se non puoi isolare il materiale condivisibile. Il filtro del plugin seleziona ID e non controlla il traffico dell’host o di un proxy.

## Smart Delegation, Daily e consenso

Smart Delegation usa lo stesso filtro di provider, rischio, fiducia e supervisore. Non crea permessi nuovi: un piano `delegate` o `split` richiede capacità dell’host, disponibilità osservata, consenso al supervisore e, se serve un provider esterno, autorizzazione e consenso all’invio. Un esito `blocked` non aggira il veto; `direct` resta nella chat e non trasmette un nuovo contesto. Se il lavoro richiede indipendenza, la rotta di review dedicata deve esistere ed essere ammessa.

Il blocco `smartDelegation` non è un’autorizzazione a inviare dati. Daily abilita il blocco con `activation: "invoked"`; questo consente la valutazione quando la skill viene invocata, non l’attivazione di hook o automazioni. L’attivazione `session` registra un consenso circoscritto a progetto e riferimento pseudonimo della chat in `$CODEX_HOME/orchestrator/smart/activations.json`, con scadenza; `auto` richiede un opt-in esplicito e un host compatibile. Un file di repository o un clone non trasferiscono quel consenso. Usa `cxo smart off` per spegnere l’attivazione della sessione e `cxo smart clear-activation` per cancellarne il record. Se manca un ID chat affidabile, resta disponibile soltanto la richiesta corrente.

Daily e Flash First condividono il limite di due review e la review Flash max L4. Con Daily un provider escluso per rischio o fiducia sospende i livelli Flash e la review senza subentro di Astra; non abbassare il rischio per sbloccare. Passando da Daily a Solo OpenAI con la procedura `setup`, Flash, revisore e consenso di sessione del preset non devono restare attivi. Una preferenza Smart separata che descrive Flash First non cambia il nome del setup.

## Provider e Automatic Review Loop

[Automatic Review Loop](AUTOMATIC-REVIEW-LOOP.md) applica la stessa policy di provider a sviluppatori, tester, iniziatori del recupero, revisori e sostituti. Gli esempi in [examples/review-loop/README.md](examples/review-loop/README.md) contengono soltanto configurazione del ciclo e non autorizzano alcun modello esterno. Un setup come `flash-first` o `go-deepseek` resta governato dai file e dai consensi già descritti qui.

- Con **Solo OpenAI**, tutti i ruoli e i recuperi della campagna restano OpenAI.
- Con **External Only**, non entrano modelli OpenAI, nemmeno come sostituti. Se manca una rotta ammessa per il ruolo richiesto, la campagna si sospende.
- Con **Hybrid**, il revisore e gli altri ruoli usano solo le rotte autorizzate per rischio, disponibilità e ruolo configurato.
- Con **dati sensibili**, `review-loop start ... -s` estende la protezione allo sviluppo, ai test, alla review, alle correzioni e alla verifica finale. Il flag viene congelato nello snapshot. Una revoca durante la pausa blocca la ripresa con `POLICY_CHANGED`.
- Con **Flash First via API diretta**, `flashWorkersOnly` limita i worker al solo DeepSeek Flash e `flashReviewLimit: 2` limita le review nella chat e nel progetto. La review usa Flash max a L4 e il ciclo viene ridotto a due round. Se Flash non è autorizzato o disponibile per il rischio richiesto, non si effettua un subentro su Astra.
- Con **Daily**, i livelli L0–L4 usano solo DeepSeek Flash, L5–L7 tornano su Astra e la review usa Flash max a L4 con le stesse riduzioni a due round e un passaggio di correzione. Se Flash non è autorizzato o disponibile per il rischio richiesto, la review si sospende senza subentro di Astra.

La CLI non introduce fallback impliciti. Per una rotta esterna servono catalogo, autorizzazione, associazione e disponibilità nella sessione. Un `review-loop plan` o `review-loop start` mostra i ruoli effettivi e le riduzioni senza chiamare alcun provider.

## Modificare una singola impostazione

Comandi indipendenti da eseguire solo per la modifica desiderata.

~~~text
cxo set project providerPolicy.maxExternalRisk 0
cxo set project providerPolicy.allowedModels deepseek/deepseek-v4.1-flash
cxo set project providerPolicy.openaiOnly true
cxo unset project providerPolicy.openaiOnly
cxo unset project providerPolicy.allowedModels
cxo set global providerPolicy.openaiOnly true
cxo unset global providerPolicy.openaiOnly
~~~

[Significato degli altri parametri numerici](PIANO.md#altri-numeri-della-cli)

Lo sblocco globale ripristina le autorizzazioni già presenti. Un progetto non può rimuoverlo. I nomi brevi openaiOnly, externalModels e maxExternalRisk restano compatibili. Evita di specificare due nomi per la stessa chiave nello stesso file. Un vecchio openaiOnly globale impostato esplicitamente a true continua a bloccare i provider. Una vecchia lista globale externalModels senza un’attivazione esplicita resta inattiva.

## Policy, decisioni e revoche

La policy UX v1 unifica fiducia legacy, decisioni esatte e revoche. Lo stato vive in `$CODEX_HOME/orchestrator/ux-policy/v1/` (`global.json`, `projects/<projectKey>.json`, `revocations.jsonl`) ed è separato dai JSON versionabili. I comandi disponibili sono `cxo policy status`, `cxo policy allow|deny|revoke global|project JSON` e `cxo trust migrate`. Per il consenso al supervisore esterno resta `cxo supervisor approve ID --allow-context`, che registra anche la decisione esatta `supervisor-context`.

```powershell
cxo policy status
cxo policy allow project '{"kind":"sensitive-data","model":"deepseek/deepseek-v4.1-flash","role":"worker"}'
cxo policy deny project '{"model":"deepseek/deepseek-v4.1-flash","role":"reviewer"}'
cxo policy revoke global '{"provider":"deepseek"}'
cxo trust migrate
```

Un diniego pertinente prevale su fiducia legacy, consenso esatto, preset e override locali. Anche una decisione `allow` con `revokedAt` produce un diniego. Una decisione `sensitive-data` vale per modello e ruolo esatti: un permesso `worker` non autorizza un altro modello dello stesso provider, né i ruoli `reviewer` o `supervisor`. `legacyProviders` conserva la compatibilità per provider della lista di fiducia, senza coprire una rotta esterna `openai/...`.

La scrittura usa lock esclusivo, file temporaneo, rename atomico e rilettura di verifica. In caso di lock occupato l’errore è `POLICY_BUSY`, con una revisione cambiata `POLICY_CONFLICT`. Le revoche sono autorevoli anche se una configurazione o un backup vengono ripristinati e impediscono gli accessi successivi, senza revocare dati già trasferiti. Il servizio `cxo setup` non modifica fiducia, decisioni, revoche, approvazioni o consenso. Vedi [UX-POLICY.md](UX-POLICY.md).

## Consenso e diagnosi

Quando esegui import project o imposti lista e rischio tramite la CLI, il plugin salva i permessi specifici sotto `$CODEX_HOME/orchestrator/provider-approvals/`, in un file identificato dall’hash del percorso reale della radice del progetto. Mantieni CODEX_HOME fuori dai repository. Questo archivio separa il consenso locale dal JSON versionabile. Un clone o una modifica diretta al file non possono autorizzare modelli o rischi ulteriori rispetto ai permessi già presenti. I permessi seguono il percorso locale, quindi se riutilizzi una cartella per un altro repository verifica il consenso prima di delegare.

- In status, **globalOpenaiOnly** indica il blocco globale e **providerPolicy** mostra le autorizzazioni effettive.
- Se **providerApprovalRequired** è true, controlla il file di progetto. Reimportalo soltanto se approvi i modelli e il rischio. Anche con questo indicatore attivo restano possibili le rotte già autorizzate.
- Le istruzioni AGENTS.md possono restringere l’uso dei provider. Non valgono come consenso per importare configurazioni o ampliare permessi.
- Per cancellare le autorizzazioni specifiche dei worker e tornare all’eredità globale importa un file di progetto vuoto contenente {}. Se hai altri override da conservare, importali senza le chiavi dei provider.
- I limiti di rischio per l’esplorazione statistica restano separati. Le prove esplorative sono possibili soltanto a rischio zero.
