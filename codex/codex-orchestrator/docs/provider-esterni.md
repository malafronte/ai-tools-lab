# Provider esterni

Il plugin può candidare, per il lavoro dei subagenti, anche modelli non OpenAI serviti da altri provider (per esempio Z.ai, DeepSeek, OpenCode Go oppure un modello personale). Di default questa possibilità è **spenta**: `openaiOnly` è `true` e la lista `externalModels` è vuota, quindi il motore propone solo gli ID OpenAI del proprio catalogo, compresi quelli nuovi registrati con `model add`. L'utente attiva i provider esterni in modo esplicito, modello per modello.

## 1. I tre livelli che governano un modello esterno

| Livello | Dove si configura | Cosa decide |
| --- | --- | --- |
| **Catalogo** | Catalogo integrato in `engine.mjs` più `externalCatalog` globale | Quali ID OpenAI nuovi o `provider/modello` esistono e con quali effort. |
| **Autorizzazione** | `openaiOnly` e `externalModels` (globale; il progetto può solo restringere) | Quali modelli esterni possono ricevere lavoro. |
| **Associazione** | Campi `external` ed `externalEffort` di ruoli e livelli in `defaults.json` o negli override | Quale modello esterno è l'alternativa di un dato livello o ruolo. |

Un modello esterno entra in gioco solo se tutti e tre i livelli lo consentono. Registrare un modello nel catalogo **non** lo autorizza.

## 2. La regola del rischio

Solo con **rischio 0** il motore può proporre un modello esterno, e solo se quell'ID è nella lista autorizzata. In quel caso la rotta del livello mette prima il modello esterno e poi il modello OpenAI dello stesso livello, che resta disponibile come alternativa immediata. Con rischio 1 o 2 i provider esterni sono esclusi da tutte le rotte, anche se autorizzati.

Verificato con Adaptive, autorizzando `zai-coding/glm-5.3` e `deepseek/deepseek-v4.1-flash`:

```text
explore 0 0 0        deepseek-v4.1-flash/low → luna/low → luna/medium → glm-5.3/high → luna/high → sol/high → sol/xhigh → astra/medium → astra/high → astra/xhigh
debug 1 0 1          glm-5.3/high → luna/high → sol/high → sol/xhigh → astra/medium → astra/high → astra/xhigh
develop 1 0 0 refactor  luna/medium → glm-5.3/high → luna/high → sol/high → sol/xhigh → astra/medium → astra/high → astra/xhigh
develop 2 1 1 feature   sol/xhigh → astra/medium → astra/high → astra/xhigh        (rischio 1: nessun esterno)
debug 3 2 0          astra/medium → astra/high → astra/xhigh                       (rischio 2: nessun esterno)
```

Il livello 1 non ha alternativa esterna predefinita e il livello 0 usa Flash perché è l'alternativa configurata per quel livello: le associazioni sono visibili in `defaults.json` e modificabili.

La skill chiede al supervisore di classificare con rischio almeno 1 il materiale privato, i dati personali, le credenziali e tutto ciò la cui provenienza è incerta. Se il provider effettivo è dubbio e serve riservatezza, la delega va fermata.

## 3. Catalogo dei modelli

Modelli integrati ed effort ammessi:

| ID | Effort |
| --- | --- |
| `gpt-6-luna` | low, medium, high, xhigh, max |
| `gpt-6.2-sol`, `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6.1-sol` | low, medium, high, xhigh, max, ultra |
| `zai-coding/glm-5.3` | low, high, max |
| `deepseek/deepseek-v4-pro`, `deepseek/deepseek-v4.1-flash` | low, high, max |
| `opencode-go/deepseek-v4-pro` | high, max |
| `opencode-go/deepseek-v4.1-flash` | low, high, max |

Il catalogo riflette i modelli disponibili nell'account dell'autore nel dicembre 2026. In Adaptive ogni voce GPT-6.3 Astra è limitata a `xhigh`. L'elenco effettivo (integrato più personale) si consulta con `node $cli doctor` e va confrontato con i modelli realmente disponibili nella sessione (lo strumento `list_agent_models`): la skill verifica questa disponibilità prima di avviare un worker e, se la combinazione manca, avvisa l'utente e registra `unavailable` durante il ciclo.

### Nuovi modelli e modelli non più disponibili

Il catalogo è estendibile a runtime, senza modificare `engine.mjs`:

- un **nuovo ID OpenAI** senza `/` (per esempio `gpt-6.4-luna`) si registra con `model add` e può essere usato dai profili come qualsiasi modello integrato;
- un **modello esterno** `provider/modello` si registra con `model add` e resta soggetto ad autorizzazione e associazione (sezioni 4 e 5);
- se un modello configurato **non è più disponibile** nella sessione, `check` lo riporta in `missing` per profilo e la skill chiede all'utente come procedere prima di delegare;
- `swap` sostituisce il vecchio ID con uno nuovo già presente nel catalogo, aggiornando tutti i profili dell'ambito scelto e mappando gli effort quando i nomi cambiano.

Lo stesso flusso vale per i modelli non OpenAI: se un provider o un modello esterno non è più disponibile, `check` lo segnala e `swap` lo sostituisce con un altro modello autorizzato nel catalogo.

## 4. Registrare un modello personale

```powershell
node $cli model add gpt-6.4-luna low,medium,high 1.25      # nuovo ID OpenAI, costo relativo facoltativo
node $cli model add provider/modello-42 fast,deep 0.75   # costo relativo facoltativo
node $cli model list
```

Regole:

- l'ID deve essere esattamente quello disponibile nella sessione: un nuovo ID OpenAI senza `/` oppure `provider/modello`; gli effort sono quelli dichiarati dal modello o dal provider;
- il catalogo personale è solo globale;
- non inserire mai chiavi API, endpoint o indirizzi del servizio: il plugin non gestisce credenziali né routing, che devono essere già configurati in Codex (per esempio con un provider custom o un router locale);
- `model remove` toglie il modello anche dalla lista autorizzata; elimina prima le associazioni `external` o `model` negli override globali e di progetto, oppure usa `swap`, altrimenti la configurazione risulta invalida.

## 4-bis. Verificare e sostituire un modello non disponibile

Passa alla CLI l'elenco dei modelli disponibili nella sessione, nel formato `ID=EFFORT[,EFFORT...]`:

```powershell
node $cli check gpt-6-luna=low,medium,high gpt-6.2-sol=low,medium,high,xhigh gpt-6.3-astra=low,medium,high,xhigh
```

La risposta contiene `ok` per il profilo attivo, `missing` con profilo, ruolo o livello, modello ed effort mancanti, e `available` con quanto dichiarato. Se `ok` è `false`, l'orchestratore mostra i mancanti all'utente e propone un sostituto. Dopo aver verificato che il sostituto esiste nella sessione e averlo eventualmente registrato con `model add`:

```powershell
# OpenAI: sostituisce un ID OpenAI in tutti i profili
node $cli swap global gpt-6-luna gpt-6.4-luna medium=high

# Esterno: sostituisce un provider con un altro e mappa gli effort
node $cli swap global zai-coding/glm-5.3 provider/modello-42 low=fast high=deep max=deep

# Solo un progetto
node $cli swap project gpt-6.3-astra gpt-6.4-luna low=low medium=medium high=high xhigh=high
```

Senza mappature `swap` conserva gli effort con lo stesso nome; se il nuovo modello non li supporta, indica `vecchio=nuovo` per ciascuno. `swap global` scrive nel file globale, `swap project` solo nel progetto. Dopo la sostituzione ripeti `check`.

Un nuovo provider esterno usato con `swap project` deve essere già autorizzato globalmente: aggiungilo a `externalModels` e imposta `openaiOnly` a `false` prima della sostituzione. Il progetto può restringere i provider, non autorizzarne di nuovi.

Una sostituzione rimuove il vecchio ID dalla lista esplicita dell’ambito e non concede permessi al nuovo. Autorizzalo separatamente se necessario.

## 5. Autorizzare e associare

Questo esempio presuppone la registrazione del paragrafo 4. Le sostituzioni del paragrafo 4-bis sono indipendenti.

```powershell
# 1. Autorizzazione globale, limitata ai soli modelli richiesti
node $cli set global externalModels 'zai-coding/glm-5.3,deepseek/deepseek-v4.1-flash,provider/modello-42'
node $cli set global openaiOnly false

# 2. Il progetto può restringere, mai ampliare
node $cli set project openaiOnly true
node $cli plan explore 0 0 0        # solo OpenAI
node $cli unset project openaiOnly  # torna a ereditare

# 3. Associazione di un livello Adaptive a un modello personale
node $cli assign project profiles.Adaptive.levels.1 provider/modello-42 fast

# 4. Associazione di un ruolo di un profilo fisso (modello già registrato)
node $cli assign project profiles.Balanced.roles.test provider/modello-42 deep
```

Note:

- `set` su `externalModels` **sostituisce** l'intera lista: includi anche gli altri ID che vuoi mantenere;
- senza `externalEffort` si usa l'effort della voce OpenAI del livello; imposta `externalEffort` se il provider usa nomi diversi;
- per rimuovere un'alternativa esterna imposta `external` a `null`, prima di scegliere un effort incompatibile con quella;
- non indebolire una restrizione globale per soddisfare una richiesta locale.
- un nuovo ID OpenAI registrato con `model add` non richiede `externalModels`: si usa direttamente in `profiles`, per esempio `node $cli set global profiles.Balanced.roles.test.model gpt-6.4-luna`.

## 6. Cosa resta sotto il controllo dell'host

Il filtro del plugin controlla gli ID che il motore propone. Non controlla ciò che fa Codex del resto: un proxy personalizzato, una chat già aperta, gli strumenti e il traffico di rete restano sotto il controllo dell'host. Con soli modelli OpenAI il launcher CLI aggiunge `model_provider = "openai"` al profilo, così la sessione parte dal provider OpenAI; per lavori riservati verifica comunque endpoint e provider effettivi prima di aprire il progetto.

Il supervisore resta sempre un modello OpenAI: `supervisor` accetta solo ID OpenAI presenti nel catalogo effettivo.
