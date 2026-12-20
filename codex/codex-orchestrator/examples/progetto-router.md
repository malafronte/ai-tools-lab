# Un progetto, due modalità di delega

**Solo OpenAI funziona senza Codex Router. Per i provider non OpenAI descritti in questa guida occorre Codex Router.** Il plugin divide il lavoro in unità, suggerisce modello ed effort e segue le verifiche. Codex esegue le deleghe con i subagenti nativi. La chat principale resta sul modello scelto all’apertura. Nei sei esempi di questa pagina scegli GPT‑6.3 Astra medium. Per usare invece un supervisore esterno consulta [Hybrid ed External Only con OpenCode Go](README.md#supervisore-esterno-con-opencode-go).

- **Solo OpenAI**. Bastano il plugin, i subagenti di Codex e i modelli OpenAI indicati nel profilo. Puoi usare questa modalità anche con Router installato.
- **OpenAI e modelli esterni**. Configura prima il provider e verifica i [permessi](../QUICKSTART.md#permessi-e-blocchi). Codex Router (`codex-router`) rende disponibili ai subagenti i modelli dei servizi che hai configurato. OpenRouter è uno di questi servizi. Puoi anche scegliere l’API diretta di DeepSeek oppure OpenCode Go.

[DeepSeek via API diretta o OpenRouter](#deepseek-via-api-diretta-o-openrouter) · [Salta al piano di lavoro](#piano-di-lavoro) · [Precedenza e consenso](../PROVIDER.md) · [Percorsi della CLI](../STRATEGIA.md)

Gli stessi progetti possono usare [Automatic Review Loop](review-loop/README.md), con un revisore indipendente e correzioni fino alla convergenza. Gli esempi di review sono separati dai setup di questa pagina, non concedono accesso a nuovi provider e funzionano con o senza Codex Router. Leggi la [guida completa](../docs/automatic-review-loop.md) per limiti, audit, ripresa e costi.

## Scegli un setup

Gli esempi presuppongono che la fiducia per i dati sensibili sia quella di fabbrica. Le [colonne da L0 a L5](#come-leggere-i-livelli-da-l0-a-l5) mostrano il modello e l’effort previsti per il primo tentativo senza storico, quando la delega è consentita. L’ultima colonna indica quali attività possono essere delegate fuori da OpenAI. Se il rischio supera il limite del setup, si applica la scelta OpenAI del livello. I nomi brevi Flash e GLM indicano rispettivamente DeepSeek V4.1 Flash e GLM 5.3 Flash.

| File importabile | L0 | L1 | L2 | L3 | L4 | L5 | Uso esterno ammesso |
|---|---|---|---|---|---|---|---|
| [Solo OpenAI](openai-only.json) | Luna low | Luna medium | Sol medium | Sol high | Sol xhigh | Astra medium | Mai, solo OpenAI |
| [Go con DeepSeek](go-deepseek.json) | Flash low | Flash high | Flash max | Astra medium | Astra medium | Astra medium | Pubblico e interno condivisibile (0–1) |
| [Go con GLM e Kimi](go-glm-kimi.json) | GLM low | GLM high | Kimi K3 high | Astra medium | Astra medium | Astra medium | Pubblico e interno condivisibile (0–1) |
| [DeepSeek via API diretta](deepseek-api-public.json) | Flash low | Flash high | Flash max | Astra medium | Astra medium | Astra medium | Solo pubblico (0) |
| [DeepSeek via OpenRouter](deepseek-openrouter-public.json) | Flash low | Flash high | Flash max | Astra medium | Astra medium | Astra medium | Solo pubblico (0) |
| [Free per materiale pubblico](free-public.json) | Flash Free low | Flash Free high | Astra medium | Astra medium | Astra medium | Astra medium | Solo pubblico (0) |

Il setup Solo OpenAI conserva la scala globale di Adaptive e imposta Astra medium come supervisore. La tabella assume i valori di fabbrica. Gli altri file definiscono la scala completa. Controlla sempre `current` prima della delega.

Parti da Flash per trasformazioni circoscritte e facili da verificare. Per confrontare GLM e Kimi mantieni invariati i test e confronta esiti autonomi, correzioni e consumo della quota per la stessa categoria e difficoltà. I pesi `cost` sono relativi. Un nome Flash o Free non garantisce disponibilità, qualità o risparmio.

### Come leggere i livelli da L0 a L5

**L indica il livello scelto da Adaptive per un singolo ticket.** Per trovare il modello, incrocia la colonna del livello con la riga del setup. Per esempio, a L2 la riga Solo OpenAI indica Sol medium, mentre la riga API diretta indica Flash max se il materiale è pubblico. Lo stesso livello può quindi corrispondere a modelli ed effort diversi.

Il supervisore somma **complessità (0–3) + rischio (0–2) + incertezza (0–2)**. La complessità descrive l’estensione della modifica, il rischio le conseguenze di un errore e la sensibilità dei dati, l’incertezza quanto resta da chiarire. Ecco come si ottiene il livello iniziale senza storico.

| Livello | Calcolo di esempio | Attività nel progetto CSV | Perché |
|---|---|---|---|
| **L0** | 0 + 0 + 0 | Copiare l’intestazione CSV nella guida pubblica | Operazione meccanica con risultato già noto |
| **L1** | 1 + 0 + 0 | Scrivere un test sulle virgolette con dati sintetici | Un caso circoscritto con risultato atteso chiaro |
| **L2** | 1 + 1 + 0 | Correggere il formato di una colonna nel modulo interno | Modifica locale con rischio di regressione |
| **L3** | 2 + 1 + 0 | Collegare il filtro del catalogo al modulo di esportazione | Due componenti con un contratto già definito |
| **L4** | 2 + 1 + 1 | Indagare perché il CSV ignora talvolta il filtro attivo | Stessi componenti di L3, con un’ipotesi da verificare |
| **L5** | 2 + 2 + 1 | Verificare che i permessi impediscano esportazioni non autorizzate | Controllo critico su più componenti con un’ipotesi da verificare |

Con rischio 2 il punteggio minimo è 4, anche se la somma è inferiore. Con un punteggio di 6 o 7 la partenza automatica resta L5. **L6 e L7** sono riservati ad Astra high e xhigh in caso di difficoltà verificate o su richiesta esplicita. Le statistiche possono modificare la scelta iniziale entro i limiti previsti.

Per approfondire consulta [come assegnare i tre punteggi](https://github.com/malafronte/ai-tools-lab/blob/main/codex/codex-orchestrator/docs/effort-adattivo.md#1-il-punteggio-di-una-unità) e [gli otto livelli predefiniti](https://github.com/malafronte/ai-tools-lab/blob/main/codex/codex-orchestrator/docs/effort-adattivo.md#2-gli-otto-livelli).

### Quali attività possono essere affidate a un provider esterno?

La colonna **Uso esterno ammesso** indica quando l’orchestratore può delegare a un modello servito da un provider diverso da OpenAI. Il provider può ricevere le istruzioni, i frammenti di codice e gli altri dati condivisi con il subagente. Il supervisore valuta il rischio di ogni ticket prima di delegarlo.

| Rischio del ticket | Esempio nel progetto CSV | Chi può ricevere il lavoro |
|---|---|---|
| **0 · Pubblico** | Scrivere la guida partendo da specifiche pubbliche ed esempi sintetici | OpenAI o un provider autorizzato per il livello scelto |
| **1 · Interno o con rischio di regressioni** | Modificare il modulo di esportazione del progetto | Un provider esterno solo se il setup ammette il rischio 1 e il materiale è condivisibile con quel servizio. Altrimenti solo OpenAI |
| **2 · Sensibile o critico** | Verificare i permessi di accesso, trattare dati personali o credenziali | Solo [provider attendibili](../PROVIDER.md#provider-attendibili), di fabbrica OpenAI, anche nei recuperi. Escludi dal contesto ogni segreto non necessario |

**Rischio e livello di ragionamento sono due scelte diverse.** Il rischio stabilisce a chi si può affidare il ticket. Il livello L0–L5 indica quale modello ed effort provare. Per esempio, un ticket L2 può andare a Flash max se è pubblico e rimanere su Astra medium se contiene codice interno.

Nel JSON, `providerPolicy.allowedModels` elenca gli ID esterni autorizzati e `maxExternalRisk` fissa il rischio ordinario massimo. Il rischio 2 richiede la fiducia separata. Con `0` sono ammesse solo attività pubbliche, con `1` anche quelle interne condivisibili. Una lista vuota o `openaiOnly: true` esclude tutti i modelli esterni. L’autorizzazione rende il modello disponibile, senza obbligare l’orchestratore a sceglierlo. Se non puoi isolare il contesto, usa `--sensitive` con `plan` e `start`.

### DeepSeek via API diretta o OpenRouter

I due file seguenti usano le stesse regole per confrontare i servizi sullo stesso lavoro. Entrambi riservano Flash ai ticket pubblici di livello L0–L2. In caso di difficoltà, il primo modello di recupero dopo Flash è Astra medium.

| Come accedi a DeepSeek | Configurazione da importare | ID che Codex deve offrire ai subagenti |
|---|---|---|
| Hai una chiave API di DeepSeek | [API diretta](deepseek-api-public.json) | `deepseek/deepseek-v4.1-flash` |
| Hai una chiave di OpenRouter | [OpenRouter](deepseek-openrouter-public.json) | `openrouter/deepseek-v4.1-flash-1214` |

Ogni file autorizza un solo servizio. Se DeepSeek non è disponibile tramite quel servizio, il setup non passa automaticamente all’altro. Per delegare anche codice interno condivisibile, confronta le varianti [Astra First e Flash First](README.md) per API diretta e OpenRouter.

## Preparazione

1. Installa il plugin e apri una nuova chat nella radice del progetto. Per Solo OpenAI passa direttamente al punto 3.
2. Per DeepSeek configura in Codex Router il provider scelto, DeepSeek oppure OpenRouter, con la chiave del rispettivo servizio. Per Go verifica nella [console e guida OpenCode Go](https://opencode.ai/docs/console/go/) la sottoscrizione, i modelli inclusi, le regioni, le quote e l’eventuale uso del saldo oltre soglia. Configura il provider OpenCode Go in Codex Router con le credenziali del servizio. Tieni le chiavi fuori dal repository e dai JSON. Per Free verifica separatamente il provider `opencode-free`, distinto da `opencode-go`. Riapri la sessione dopo le modifiche.
3. Chiedi in chat «Elenca gli ID e gli effort disponibili per i subagenti con list_agent_models e confrontali con il setup scelto. Segnala le combinazioni mancanti prima di delegare». Il selettore della chat può mostrare più modelli. Se l’host non espone un ID, aggiungerlo al catalogo del plugin non basta.
4. Installa i comandi seguendo la [guida portabile](../STRATEGIA.md). Esegui i comandi nella radice del progetto. Per Solo OpenAI e per le tre varianti DeepSeek a pagamento il catalogo integrato è sufficiente.

### Registrazione per GLM, Kimi e Free

Esegui solo le righe del setup scelto, una volta per ID mancante e solo se gli effort coincidono con quelli della sessione. Il catalogo è globale. La registrazione non concede permessi.

```sh
# Go con GLM e Kimi
cxo model add opencode-go/glm-5.3-flash low,high,max
cxo model add opencode-go/kimi-k3 low,high,max

# Free per materiale pubblico
cxo model add opencode-free/deepseek-v4.1-flash-free low,high,max
```

**GLM 5.4 e Kimi 3.1**. Nel catalogo Router esaminato GLM 5.4 compare come `zai-coding/glm-5.4`, con un accesso distinto da Go. Kimi K3 e Kimi 3.1 sono nomi diversi. Non abbiamo verificato un ID Go per Kimi 3.1. Se il tuo account offre una di queste varianti, copia [Go con GLM e Kimi](go-glm-kimi.json), registra l’ID completo con gli effort effettivi e sostituisci Kimi al livello 2 in `levels[2].external` e nella lista `providerPolicy.allowedModels`. Adegua `externalEffort` e verifica il provider prima dell’importazione. Così mantieni GLM Flash per i livelli leggeri.

### Importazione e controllo

**`setup apply project` sostituisce gli override del progetto** e conserva una copia precedente in `config.json.bak`. Leggi prima il file e integra eventuali personalizzazioni. Scegli un solo file dalla tabella. Esempio valido in PowerShell e Bash.

```sh
cxo setup apply project go-deepseek
cxo status
cxo plan develop simple private low feature
cxo plan develop simple private low feature --sensitive
```

[Numeri ed etichette di plan e start](../PIANO.md)

Per ripetere il confronto senza Router usa `openai-only.json` al posto di `go-deepseek.json`. Controlla `providerPolicy`, `globalOpenaiOnly` e `providerApprovalRequired`. L’importazione di Go autorizza il modello indicato anche per codice interno ordinario condivisibile. Il veto globale esplicito rimane valido. Un file ricevuto con un clone da solo non amplia le autorizzazioni.

Con Go, fiducia di fabbrica e senza veto, il primo piano propone Flash max, il secondo solo rotte OpenAI. Con Solo OpenAI il primo propone Sol medium. `plan` simula la scelta e non invoca il modello. Il supervisore deve riconoscere i dati sensibili e usare `--sensitive` anche con `start`. Se il contesto non è isolabile, evita il worker esterno.

#### Prova con DeepSeek

Dopo aver configurato il servizio scelto, esegui **una sola** delle due importazioni al posto di quella per Go. Valgono le stesse precauzioni sugli override del progetto.

**API diretta DeepSeek**

```sh
cxo setup apply project deepseek-api-public
```

**DeepSeek tramite OpenRouter**

```sh
cxo setup apply project deepseek-openrouter-public
```

Confronta ora due attività dello stesso livello L2. Il primo comando di pianificazione descrive una modifica pubblica di complessità 2, il secondo una modifica interna di complessità 1. Entrambe hanno incertezza zero.

```sh
cxo status
cxo plan develop moderate public low feature
cxo plan develop simple private low feature
```

[Numeri ed etichette di plan e start](../PIANO.md)

Senza storico né veto globale e con fiducia di fabbrica, controlla il primo elemento di `routes`. Per l’attività pubblica vedrai l’ID DeepSeek del servizio scelto con effort `max`. Per quella interna vedrai Astra `medium` e nessun provider esterno tra i recuperi. Questo confronto mostra l’effetto di `maxExternalRisk: 0` a parità di livello.

## Piano di lavoro

> **Progetto ipotetico.** I sei ticket e le assegnazioni ai subagenti illustrano come Codex Orchestrator potrebbe organizzare lo stesso lavoro con i soli modelli OpenAI oppure con DeepSeek tramite OpenCode Go.

Immagina che una biblioteca voglia esportare in CSV il catalogo filtrato. Il file deve conservare accenti, virgole e virgolette, contenere solo le colonne pubbliche e rispettare i permessi già presenti. Il team usa fixture sintetiche e un repository dimostrativo. Nessun dato di lettori reali entra nei ticket.

**Prompt per la chat principale**

> $orchestrate Pianifica e realizza l’esportazione CSV del catalogo filtrato. Crea una Task Unit per ticket, assegna ogni file a un solo autore e delega in parallelo solo unità indipendenti, fino a tre worker. Usa il setup di progetto. Tieni la verifica dei permessi su OpenAI. Per ogni ticket indica modello, effort, test ed eventuali sostituzioni. Fermati prima della pubblicazione.

Una **Task Unit** è un obiettivo verificabile con un responsabile, un perimetro di file e una prova di accettazione. Qui ogni ticket corrisponde a una unità e a un subagente iniziale. Il supervisore Astra medium definisce il contratto dopo CSV-01 e verifica i risultati di ogni fase. Le due colonne confrontano due esecuzioni alternative dello stesso piano.

| Fase e ticket | Subagente e [input di plan](../PIANO.md) | Consegna e criterio di accettazione | Solo OpenAI | Router con Go DeepSeek |
|---|---|---|---|---|
| 1 · CSV-01 | A · `explore simple public low analysis` | Legge la specifica pubblica, elenca colonne e filtri con un esempio atteso. Nessuna modifica | Luna medium | Flash high |
| 2 · CSV-02 | B · `develop simple private low feature` | Scrive `src/csv.ts`. Esporta le sole colonne concordate e raddoppia le virgolette interne | Sol medium | Flash max |
| 2 · CSV-03 | C · `test simple public low unit-test` | Scrive `tests/csv.test.ts` sul contratto pubblico. Copre accenti, delimitatore, virgolette e catalogo vuoto | Luna medium | Flash high |
| 2 · CSV-04 | D · `docs trivial public low documentation` | Prepara `docs/export.md` con intestazione ed esempio sintetico copiabile | Luna low | Flash low |
| 3 · CSV-05 | E · `develop moderate private medium ui` | Integra il pulsante in `src/catalog.tsx`. Con due record visibili su dieci esporta solo i due selezionati dal filtro | Sol xhigh | Astra medium |
| 4 · CSV-06 | F · `review moderate sensitive medium security --sensitive` | Controlla in sola lettura permessi e colonne escluse. Verifica che un utente privo di accesso non ottenga il file | Astra medium | Astra medium |

Le tre etichette indicano complessità, rischio e incertezza. Per CSV-02, `simple private low` vale 1 + 1 + 0 = 2. Nel setup alternativo GLM/Kimi, CSV-02 andrebbe a Kimi K3 high e CSV-03 a GLM 5.3 Flash high. Con i due file per API diretta e OpenRouter, Flash riceve CSV-01 e CSV-03 con effort high e CSV-04 con effort low. CSV-02 resta su Astra medium perché il suo rischio è 1, anche se il livello L2 prevede Flash max. CSV-05 e CSV-06 restano su Astra medium. Anche il setup Free ammette solo CSV-01, CSV-03 e CSV-04 per la delega esterna.

**Dipendenze**. Dopo CSV-01 il supervisore fissa la firma `exportCsv(rows)` e un esempio condiviso. B, C e D lavorano contemporaneamente su file diversi. C può preparare i test prima che B finisca. Il supervisore attende entrambi per eseguirli e confronta l’esempio di D con l’output. E parte solo dopo questa verifica. F esamina il diff integrato. Se il limite della sessione è inferiore a tre, le assegnazioni in eccesso attendono.

### Un ticket e un recupero

Per CSV-02 il supervisore consegna a B la firma, le colonne ammesse, il solo file di competenza e il risultato atteso. Ad esempio `L'arte, oggi` deve apparire come un unico campo CSV tra virgolette. Il supervisore esegue `start develop simple private low feature` una sola volta e conserva `run` e la revisione aggiornata. Se usi la skill, lascia a lei questi comandi.

Supponiamo che Flash non gestisca una virgoletta interna e chieda aiuto con H1. Il supervisore registra `help H1`, risponde con un singolo controesempio e registra `reply H1`. Se il test continua a fallire, registra `failed` e segue l’azione restituita. Con `correct` mantiene B. Con `replace` chiude B e passa lo stesso ticket, il test fallito e il diff verificato al nuovo worker indicato da `current`. Nel setup Go il primo recupero previsto dopo Flash è Astra medium. Una richiesta di aiuto non comporta automaticamente un aumento di livello.

**Chiusura**. Il supervisore verifica ogni consegna prima di registrare `verified`, riesegue la suite del progetto, confronta CSV e guida e riferisce quali prove sono passate. Un modello indisponibile genera `unavailable` e una segnalazione all’utente. Il rapporto distingue assegnazioni previste ed effettive, senza attribuire risparmi ipotetici.

### Riprodurre il confronto offline

Dalla radice del pacchetto esegui `node examples/preview-router.mjs`. Lo script stampa la prima scelta per i sei ticket e i sei setup della tabella con catalogo simulato, senza modificare configurazioni, creare subagenti o usare quote. Non verifica le credenziali né l’accesso effettivo ai modelli.
