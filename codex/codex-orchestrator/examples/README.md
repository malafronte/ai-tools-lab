# Esempi Adaptive per Codex Orchestrator

## Quattro setup per iniziare

Apri il terminale nella radice del progetto oppure usa i [prompt da incollare in chat](../QUICKSTART.md#un-nuovo-progetto-in-tre-passi). Se vuoi vedere prima le modifiche, aggiungi `--dry-run` al comando di applicazione.

| Scenario | File incluso | Comando |
|---|---|---|
| Daily nel progetto corrente: Flash per L0–L4, Astra per L5–L7, Smart Delegation attiva | [Daily](daily.json) | `cxo setup apply project daily` |
| Flash esegue e la chat coordina in tutti i progetti senza override | [Flash First](flash-first.json) | `cxo setup apply global flash-first` |
| Solo OpenAI nel progetto corrente | [Solo OpenAI](openai-only.json) | `cxo setup apply project openai-only` |
| DeepSeek Flash max coordina e Flash esegue nel progetto corrente | [Tutto DeepSeek](deepseek-only.json) | `cxo setup apply project deepseek-only` |

Daily, Flash First e Tutto DeepSeek usano le API dirette e autorizzano i worker fino al codice privato ordinario. Daily e Flash First usano `supervisor: "follow-chat"`: a coordinare è il modello della chat in uso e `recommendedSupervisor` suggerisce GPT-6.3 Astra medium senza cablarlo. Daily abilita Smart Delegation con modalità `invoked`, non accende hook o automazioni e limita la review a due round con un solo passaggio di correzione. Se DeepSeek è assente, vietato per il rischio o non disponibile, la delega Daily si ferma senza ripiegare su Astra. Per **Tutto DeepSeek**, segui la [procedura di consenso per la chat principale](../QUICKSTART.md#un-nuovo-progetto-in-tre-passi) e apri una nuova chat Flash max. Con `cxo setup reset project` torni alla configurazione globale. Controlla il risultato con `cxo setup current` e `cxo smart status`.

**[Come applicare un setup al tuo progetto](#uso-in-un-progetto)** · Dal terminale del progetto prova `cxo setup list` e `cxo setup show openai-only`.

**Solo OpenAI funziona senza Codex Router. Per i provider non OpenAI descritti in questa guida occorre Codex Router.** [Permessi e blocchi](../QUICKSTART.md#permessi-e-blocchi). Segui [lo stesso progetto con e senza Router](progetto-router.md) per confrontare i ticket e le deleghe. Leggi i prerequisiti prima di importare una variante.

**Review automatica.** Gli esempi del ciclo di review sono separati dal catalogo dei setup e non abilitano provider. Consulta [prompt, configurazioni, AGENTS.md e report sintetici](review-loop/README.md) e la [guida completa](../AUTOMATIC-REVIEW-LOOP.md). Funzionano con e senza Codex Router e rispettano il setup attivo, compresi i limiti di Flash First.

- [Astra Only](astra-only.json) usa esclusivamente Astra, senza provider esterni
- [Solo OpenAI](openai-only.json) usa la scala OpenAI ereditata, di fabbrica Luna, Sol e Astra
- [OpenCode Go con DeepSeek Flash](go-deepseek.json)
- [OpenCode Go con GLM 5.3 Flash e Kimi K3](go-glm-kimi.json)
- [DeepSeek Flash via API diretta, solo materiale pubblico](deepseek-api-public.json)
- [DeepSeek Flash via OpenRouter, solo materiale pubblico](deepseek-openrouter-public.json)
- [DeepSeek Flash Free per materiale pubblico](free-public.json)

Le due varianti DeepSeek per materiale pubblico usano Flash ai livelli 0–2 solo a rischio 0. Per leggere le differenze rispetto ai file seguenti e provare i comandi consulta il [confronto tra API diretta e OpenRouter](progetto-router.md#deepseek-via-api-diretta-o-openrouter).

## Supervisore esterno con OpenCode Go

- [Hybrid con DeepSeek Flash](hybrid-go.json) usa DeepSeek V4.1 Flash come supervisore (effort max) e delega a Flash low, high e max a L0–L2; i livelli superiori restano OpenAI per i recuperi.
- [External Only con DeepSeek Flash](external-only-go.json) usa solo DeepSeek V4.1 Flash (supervisore max; worker low, high e max a L0–L7). Nessun recupero passa a OpenAI.

Entrambi i file usano DeepSeek V4.1 Flash max come supervisore, il modello di riferimento per qualità/prezzo, e ammettono solo materiale pubblico con la fiducia di fabbrica. Prima della prima chat segui la [procedura di consenso](../PROVIDER.md#autorizzare-un-supervisore-esterno). Per i dati sensibili usa una [sessione con supervisore attendibile](../PROVIDER.md#provider-attendibili).

## Workflow per la fiducia nei provider

[Prova tre workflow in un ambiente temporaneo](fiducia-provider.md). Confronta due progetti, verifica i file creati, simula una revisione aziendale e revoca il consenso a un supervisore esterno.

## Esempio con un provider aziendale

[Scarica Hybrid con provider aziendale](hybrid-azienda.json). L’ID `azienda/worker` e il nome `azienda` sono fittizi. Il setup usa `supervisor: "follow-chat"` con `recommendedSupervisor` Astra medium, Flash di OpenCode Go per i livelli pubblici L0–L2 e il modello aziendale come alternativa ai livelli L4 e L5. Se l’attività è sensibile, l’alternativa aziendale diventa utilizzabile solo dopo la tua autorizzazione.

Prova i comandi in un progetto dimostrativo senza storico, con [le variabili del pacchetto](../STRATEGIA.md). L’import sostituisce gli override del progetto. La registrazione del modello è globale. Nessuno dei comandi seguenti invoca il modello. Prima di usare un servizio reale verifica il fornitore e sostituisci gli ID, gli effort e il prefisso nei comandi e nel file.

```sh
cxo model add azienda/worker high
cxo setup apply project hybrid-azienda
cxo trust status
cxo plan review simple public low security -s
```

[Numeri ed etichette di plan e start](../PIANO.md)

Con la fiducia di fabbrica il primo piano propone solo OpenAI. Per consentire anche il provider aziendale **in questa cartella** esegui le righe seguenti solo se accetti di condividere dati sensibili con quel servizio.

```sh
cxo trust project set openai,azienda
cxo status -s
cxo plan review simple public low security -s
```

[Numeri ed etichette di plan e start](../PIANO.md)

Ora il punteggio minimo è 4. In `routes` la prima scelta è `azienda/worker` con effort high, seguita da Sol xhigh con la scala OpenAI di fabbrica. OpenCode Go resta escluso da ogni tentativo sensibile. Con `cxo trust project reset` torni alla lista globale. Per consentire lo stesso provider in tutti i progetti senza override usa [la configurazione globale](../PROVIDER.md#provider-attendibili).

## Due strategie con Astra e DeepSeek Flash

Entrambe lasciano la supervisione al modello della chat (`supervisor: "follow-chat"`, consiglio `recommendedSupervisor` GPT‑6.3 Astra medium) e usano DeepSeek V4.1 Flash tramite API diretta oppure OpenRouter come alternativa per task pubblici e codice interno ordinario autorizzato. Scegli un file per volta. Nessuno dei due cambia i valori predefiniti del plugin.

- [Daily](daily.json) parte da Flash First e aggiunge Smart Delegation attiva: la chat confronta esecuzione diretta e delega in base al beneficio di contesto, con limite di rapporto e budget per richiesta. Riserva Flash a L0–L4 e Astra ad L5–L7, usa Flash max a L4 per la review e non autorizza worker Astra aggiuntivi se Flash manca.
- [Flash First](flash-first.json) affida a Flash anche compiti articolati, come scrivere test per una libreria pubblica. Il supervisore della chat coordina; `recommendedSupervisor` suggerisce Astra medium.
- [Astra First](astra-first.json) usa Flash low, high e max ai livelli 0, 1 e 2 a rischio zero. Da L3 a L4 lavora Sol. Senza Flash partono Luna a L0–L1 e Sol a L2–L4. Astra medium coordina, revisiona e interviene a L5 o in caso di difficoltà; è il consiglio di `recommendedSupervisor`, non un modello cablato. È il punto di partenza consigliato per confrontare i risultati.

**Prima di importare questi file** aggiorna il plugin. Solo OpenAI, Flash First via OpenRouter, Astra First e Astra Only usano `profiles.Adaptive.reviewAndEscalation` per affidare ad Astra medium le revisioni e il recupero a L5. Se il worker è già Astra medium, il motore evita di ripetere la stessa combinazione. [Vedi gli esempi da L0 a L7](#che-cosa-significano-i-livelli-da-l0-a-l7).

## Varianti per OpenRouter

- [Flash First via OpenRouter](flash-first-openrouter.json)
- [Astra First via OpenRouter](astra-first-openrouter.json)

Questi file usano l’ID di Codex Router `openrouter/deepseek-v4.1-flash-1214`. Verifica che la sessione lo esponga ai **subagenti** con low, high e max. La presenza nel selettore della chat non lo garantisce. Se manca, resta sulla variante diretta o su OpenCode Go finché la sessione non offre la rotta desiderata. La registrazione nel catalogo dell’orchestratore serve a convalidare il piano e non configura il servizio.

Per usare l’alias mobile `openrouter/deepseek-flash-latest`, sostituisci l’ID in tutto il JSON e nei comandi. Lo storico distingue gli ID dei provider ma non le eventuali versioni che si alternano dietro lo stesso alias. Le varianti non passano automaticamente da un provider esterno all’altro.

## Livelli con storico vuoto

La partenza automatica è limitata a 5 anche se il punteggio è 6 o 7. Gli ultimi due livelli sono riservati alle difficoltà o a una richiesta esplicita. Consulta [strategia e AGENTS.md](../STRATEGIA.md).

La tabella indica il **primo worker** per livello, con storico vuoto e ruolo diverso da `review`. Come supervisore consigliato resta Astra medium tramite `recommendedSupervisor`; il supervisore effettivo è quello della chat. La prima colonna dei modelli mostra [Solo OpenAI](openai-only.json), la configurazione di fabbrica di Adaptive. Astra First segue la stessa scala quando Flash è escluso. La colonna Flash First si riferisce alle API dirette. Solo la variante OpenRouter segue Astra Only quando Flash è escluso. Gli override espliciti possono cambiare queste scelte. Daily usa la stessa prima scelta di Flash First per L0–L4 e riporta ad Astra medium, high e xhigh i livelli L5–L7; l’assenza di Flash blocca i livelli con rotta esterna.

| Livello | Solo OpenAI di fabbrica | Astra First con Flash | Flash First API | Astra Only |
|---|---|---|---|---|
| L0 | Luna low | Flash low | Flash low | Astra low |
| L1 | Luna medium | Flash high | Flash high | Astra low |
| L2 | Sol medium | Flash max | Flash high | Astra medium |
| L3 | Sol high | Sol high | Flash max | Astra medium |
| L4 | Sol xhigh | Sol xhigh | Flash max | Astra medium |
| L5 | Astra medium | Astra medium | Flash max | Astra medium |
| L6 | Astra high | Astra high | Flash max | Astra high |
| L7 | Astra xhigh | Astra xhigh | Flash max | Astra xhigh |

Scala compatta di Daily, indicata per indice numerico:

| Indice | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| Modello · effort | Flash low | Flash high | Flash high | Flash max | Flash max | Astra medium | Astra high | Astra xhigh |

### Che cosa significano i livelli da L0 a L7?

La [skill del supervisore](../plugins/codex-orchestrator/skills/orchestrate/SKILL.md#come-stimare-il-livello-di-una-task-unit) usa esempi analoghi per stimare complessità, rischio e incertezza prima della delega. Il livello indica il punto di partenza nella scala dei worker. Il modello concreto dipende dal setup. Gli esempi seguono lo stesso progetto, una libreria che esporta dati in CSV. Puoi provare ogni riga aggiungendo `cxo plan` davanti agli argomenti. [Come leggere complessità, rischio e incertezza](../PIANO.md).

| Livello | Esempio di Task Unit | Argomenti per la simulazione | Come si arriva al livello |
|---|---|---|---|
| L0 | Correggere un refuso nella guida pubblica | `docs trivial public low documentation` | 0 + 0 + 0 |
| L1 | Aggiungere un test pubblico con input e risultato già forniti | `test simple public low unit-test` | 1 + 0 + 0 |
| L2 | Validare un delimitatore nel modulo interno secondo regole già definite | `develop simple private low coding` | 1 + 1 + 0 |
| L3 | Collegare il filtro alla funzione di esportazione e aggiornare i test interni | `develop moderate private low feature` | 2 + 1 + 0 |
| L4 | Diagnosticare una regressione tra filtro e serializzatore con un’ipotesi da verificare | `debug moderate private medium coding` | 2 + 1 + 1 |
| L5 | Riprogettare l’esportazione in streaming con più componenti e un vincolo di memoria da verificare | `develop complex private medium coding` | 3 + 1 + 1 |
| L6 | Risolvere una perdita intermittente di righe dopo un tentativo fallito a L5 | `debug complex private high coding --level=6` | Difficoltà verificata o richiesta esplicita, qui simulata dal flag |
| L7 | Isolare la causa di una perdita di dati dopo verifiche discordanti a L6 | `debug complex private high coding --level=7` | Ulteriore difficoltà o richiesta esplicita, qui simulata dal flag |

Un punteggio di 6 o 7 da solo fa partire il lavoro da L5. Il rischio sensibile impone almeno 4. La tabella illustra i livelli possibili su unità distinte. Il limite di due assegnazioni impedisce di percorrere automaticamente tutta la scala in un singolo ciclo.

### Come lavora Daily

Daily è il preset quotidiano per chi vuole lasciare alla chat la scelta tra risposta diretta e delega. Aggiunge `smartDelegation.enabled: true` con attivazione `invoked`, soglia di beneficio di contesto 1500 token, rapporto massimo 600 token, due worker e una ondata per richiesta. Il supervisore effettivo resta quello della chat; `recommendedSupervisor` suggerisce Astra medium. Smart Delegation non avvia worker per una domanda breve, un piano o una richiesta già risolta, e non aggira autorizzazioni o budget. Per l’attivazione circoscritta usa `cxo smart activate session`; `auto` richiede opt-in esplicito e un host compatibile.

Le decisioni `direct`, `delegate`, `split` e `blocked` sono distinte. `cxo smart plan` mostra il calcolo senza scrivere né prenotare; la chat deve poi usare il piano, il brief breve e le prove reali. Per esempio, chiedi prima:

~~~sh
cxo setup show daily
cxo setup apply project daily --dry-run
cxo setup apply project daily
cxo smart status
cxo smart plan explore simple public low analysis --context=12000 --already=0 --report=500 --overhead=800 --verify=700
~~~

Il piano da sola configurazione può riportare un blocco esplicito se l’identità della chat o la disponibilità dei modelli sono ignote: il comando non deduce il modello effettivo dal setup. Per una decisione di delega servono capacità e disponibilità osservate dall’host. Un esito nel report della chat è reale solo se cita il worker avviato, modello ed effort, evidenze e test; una tabella prevista o un JSON di simulazione non lo dimostra.

**Review e casi sfavorevoli.** Daily usa Flash max a L4 per la review indipendente, con contesto pulito e al massimo due round, un passaggio di correzione e zero ripetizioni automatiche. Un errore del revisore non penalizza da solo l’esecutore. Daily non abilita la review automatica e non avvia un audit senza una richiesta esplicita. Se Flash è escluso per rischio, fiducia o disponibilità, la review si sospende senza subentro di Astra; una richiesta sensibile può invece essere eseguita in chat se la policy la consente.

### Come scegliere Astra Only

Scegli [Astra Only](astra-only.json) per usare solo GPT Astra come supervisore e worker. A L0 e L1 il worker usa `low`, ad esempio per correggere un refuso o aggiungere un test già specificato. Da L2 a L5 usa `medium`. L6 e L7 restano riservati ai recuperi avanzati o a una richiesta esplicita. Il supervisore e le revisioni partono da Astra medium. Una difficoltà a L0 o L1 porta ad Astra medium.

Puoi esaminare il setup senza modificare il progetto.

~~~sh
cxo setup show astra-only
cxo setup apply project astra-only --dry-run
~~~

Per sostituire gli override locali segui le [istruzioni di applicazione](#uso-in-un-progetto) usando `cxo setup apply project astra-only`. Il setup non autorizza alcun servizio esterno. `openai-only` consente invece anche altri modelli OpenAI.

**Review con Flash First via API diretta.** La chat coordina (consiglio `recommendedSupervisor` Astra medium). Un agente indipendente DeepSeek Flash max a L4 raccoglie tutti i rilievi in una volta. Se occorre, dopo un solo passaggio di correzione verifica i risultati. Il setup imposta `profiles.Adaptive.flashReviewLimit` a 2. Ogni `cxo start review` consuma una delle due assegnazioni nella stessa chat Codex e nello stesso progetto, anche se il modello risulta indisponibile. Serve `CODEX_THREAD_ID` fornito da Codex. Per simulare senza consumare un round usa [cxo plan review moderate private low coding](../PIANO.md). Se DeepSeek è vietato per il rischio richiesto, la review si ferma. Non sono previsti recuperi su Astra per la review. Con 1 è ammessa solo la prima review, con 0 torna la strategia ordinaria.

Con Flash First via API diretta, `profiles.Adaptive.flashWorkersOnly` riserva tutti i ruoli a DeepSeek Flash. Astra medium è il consiglio di supervisore, che coordina soltanto. L5, L6 e L7 descrivono difficoltà diverse con lo stesso effort max. Il motore evita di duplicare rotte identiche. Se Flash è indisponibile, vietato per il rischio richiesto o ha esaurito le correzioni, la delega si ferma. La variante OpenRouter conserva il recupero su Astra. Un progetto che aveva importato i vecchi JSON mantiene la configurazione precedente finché non riapplichi il setup.

### Come lavora Solo OpenAI di fabbrica

Con Adaptive e senza autorizzazioni esterne parti già con Luna a L0–L1, Sol a L2–L4 e Astra a L5–L7. Il ruolo `review` parte da Astra medium. Una difficoltà ai livelli L0–L4 passa direttamente ad Astra medium, con due assegnazioni complessive di fabbrica. Il setup `openai-only` esplicita il vincolo sui provider e mantiene gli override globali dei livelli. Per usare solo Astra scegli `astra-only`.

### Come lavora Astra First

**Astra coordina e verifica.** Per il lavoro ordinario senza Flash, Luna esegue le operazioni basilari a L0–L1 e Sol segue sviluppo, test e diagnosi da L2 a L4. Se autorizzi Flash, sostituisce Luna e copre anche L2. A L5 entra Astra medium. Lo storico e l’esplorazione non possono abbassare un compito da L2 o superiore fino a L0 o L1.

**Revisione e recupero.** Il ruolo `review` parte da Astra medium a L5 anche per una modifica semplice. Il punteggio originale resta nello storico. Se un worker di L0–L4 fallisce, il primo sostituto è Astra medium, anche dopo una scelta adattata allo storico. Lo stesso vale se il worker già assegnato risulta indisponibile. Se Flash è escluso fin dall’inizio, il piano usa subito Luna o Sol. Le regole sui provider attendibili continuano a valere.

Per confrontare esecuzione e revisione nello stesso progetto, prova questi comandi dopo aver applicato Astra First. Le simulazioni non invocano modelli.

~~~sh
cxo plan develop moderate private low feature
cxo plan review moderate private low feature
~~~

Con storico vuoto entrambe le unità hanno punteggio 3. La prima parte con Sol high, la seconda con Astra medium. [Come interpretare i parametri](../PIANO.md).

**Aggiornare un progetto esistente.** L’aggiornamento del plugin lascia intatto il JSON già importato. Controlla `cxo show` e usa `cxo setup apply project astra-first --dry-run` oppure `astra-first-openrouter` come nome del setup. Salva le personalizzazioni prima di [applicare il nuovo file](#uso-in-un-progetto). Se vuoi escludere Flash fin dal primo utilizzo, imposta `providerPolicy.openaiOnly` a `true` in una copia del JSON prima di importarla. Mantieni il blocco se era già presente nel progetto.

### Rischio e tentativi di recupero

La tabella vale per il rischio 0 e per il rischio 1 quando il provider è autorizzato per quel rischio. Il punto di rischio entra nel punteggio. Il rischio 2 e il flag --sensitive usano solo i provider attendibili, di fabbrica OpenAI. Chi importa Flash First o Astra First autorizza l’invio al provider indicato anche di codice privato ordinario del progetto. Leggi [precedenza e consenso](../PROVIDER.md) prima di procedere.

Solo OpenAI di fabbrica, Flash First, Astra First e Astra Only prevedono al massimo due assegnazioni per ciclo. Nei setup che consentono il recupero su Astra, dopo Flash e Astra medium non c’è una terza assegnazione. Adaptive può cambiare il livello iniziale e riordinare i recuperi liberi. Per richiedere un avvio superiore usa --level=6 o --level=7 su una singola unità. Il limite di rischio resta vincolante. Il valore max riguarda solo Flash. I costi sono pesi illustrativi del livello, usati per stimare il lavoro, e non rappresentano prezzi misurati.

## Confronto senza installazione o modifiche

Dalla cartella che contiene install.mjs esegui il comando seguente. Usa i sorgenti locali e configurazioni in memoria, senza chiamate ai modelli. Controlla entrambe le strategie su API diretta e OpenRouter con Flash autorizzato e con il blocco globale.

~~~powershell
node ./examples/preview.mjs
~~~

## Uso in un progetto

Il provider deve essere già disponibile in Codex. L’ID diretto è deepseek/deepseek-v4.1-flash. Per OpenCode Go puoi usare direttamente [Go DeepSeek](go-deepseek.json). Per adattare invece una di queste strategie, sostituisci tutte le occorrenze dell’ID nel file scelto e nei comandi con opencode-go/deepseek-v4.1-flash. Entrambi gli ID sono già nel catalogo integrato. In una nuova sessione controlla gli effort effettivamente disponibili.

### 1. Installa una volta dal pacchetto

Apri un terminale nella cartella che contiene `install.mjs`, un livello sopra `examples`, ed esegui `node ./install.mjs`. Se hai già installato i comandi puoi saltare questo passaggio. [Istruzioni sul PATH e sul comando esteso](../STRATEGIA.md).

### 2. Apri un terminale nel progetto da configurare

Per esempio, se vuoi usare il plugin per una libreria chiamata `mia-libreria`, apri la cartella `mia-libreria` in VS Code e scegli **Terminale → Nuovo terminale**. Controlla la posizione con `Get-Location` in PowerShell o `pwd` in Bash e zsh. Da qui in avanti resta in questa cartella. I setup sono inclusi nel plugin.

~~~sh
cxo status
cxo setup list
cxo setup show astra-first
cxo setup apply project astra-first --dry-run
~~~

Controlla `paths.project` in `status`. Per la libreria deve terminare con `mia-libreria/.orchestrator/config.json`. `list` indica i modelli da registrare in `missingCatalog`. Anche se l’elenco è vuoto, verifica la disponibilità nell’host. `show` stampa il JSON e l’anteprima mostra il file di destinazione, se esiste già e quali deleghe verranno autorizzate in `projectGrant`. Nessuno di questi comandi modifica la configurazione.

### 3. Applica un solo setup e verifica il piano

Per usare esclusivamente Astra scegli `astra-only`. Per usare la scala OpenAI di fabbrica senza override globali sostituisci `astra-first` con `openai-only` in tutti i comandi. Per OpenRouter usa `astra-first-openrouter`. L’esempio seguente autorizza DeepSeek diretto per i worker fino al rischio 1. La fiducia per i dati sensibili e l’autorizzazione del supervisore esterno restano separate. Non vengono installate credenziali.

**Prima di applicare**, chiudi i cicli aperti e conserva gli override da mantenere. `apply project` sostituisce l’intero file di progetto e conserva una sola copia precedente in `config.json.bak`. Per personalizzare un setup salva una copia modificata del JSON e usa `cxo import project "percorso/del/file.json"`.

~~~sh
cxo setup apply project astra-first
cxo status
cxo plan develop moderate public medium coding
cxo plan develop simple private low coding
cxo plan develop simple private low coding --sensitive
~~~

[Numeri ed etichette di plan e start](../PIANO.md)

Nel secondo piano `simple private low` indica una modifica semplice (1) a codice privato (1) con incertezza bassa (0). Nel terzo, `--sensitive` porta il rischio a 2. Usa `cxo plan --help` per vedere tutte le etichette.

Con Astra First, senza storico né blocchi, il primo piano propone Sol high a L3 e il secondo Flash max a L2. Il terzo parte con Sol xhigh a L4 e prevede Astra medium come riserva. Per usare il supervisore consigliato apri una nuova sessione con il launcher del pacchetto. In una chat già aperta resta il modello corrente. Nel comando seguente sostituisci il percorso con quello assoluto del launcher.

~~~powershell
node "/percorso/del/pacchetto/start.mjs" --preview "Analizza il progetto"
~~~

Per bloccare immediatamente le deleghe esterne nel progetto usa il comando seguente.

~~~powershell
cxo set project openaiOnly true
~~~

Per rimuovere un setup incluso usa `cxo setup reset project --dry-run`, poi `cxo setup reset project`. Per ripristinare personalizzazioni precedenti importa una copia verificata del file precedente. Se partivi senza override, importa un JSON contenente solo {}. Questo rimuove anche i permessi specifici del progetto e ripristina le impostazioni ereditate.

## Setup guidato, passaggio Astra → Flash e ripristino

La versione 2.14.0 aggiunge un servizio di setup a due fasi. La sintassi storica `cxo setup apply project NOME` e `cxo setup reset project` resta disponibile. Il nuovo flusso separa anteprima e applicazione, mostra diff e simulazioni e richiede la conferma esplicita dell’impronta:

```powershell
cxo setup verify
cxo setup presets
cxo setup prepare --scope project --preset flash-first
# copia il valore esatto di fingerprint restituito da prepare
cxo setup apply --scope project --preset flash-first --fingerprint HASH --confirm
cxo setup verify
```

Per passare da Astra First a Flash First solo in questo progetto si usa `prepare --scope project --preset flash-first` e si applica con l’impronta mostrata. Flash First lascia la supervisione alla chat (consiglio `recommendedSupervisor` Astra medium) e riserva DeepSeek Flash ai worker. Se `deepseek/deepseek-v4.1-flash` manca o è vietato, la delega si ferma senza ripiegare su Astra. Per modificare una sola voce si passa un patch parziale, per esempio `--patch '{"profiles":{"Adaptive":{"levels":{"2":{"effort":"high"}}}}}'`.

Se configurazione, policy, autorizzazioni, catalogo o disponibilità cambiano tra `prepare` e `apply`, il servizio risponde `STALE_PREVIEW` e richiede una nuova anteprima. `apply` non modifica fiducia, revoche, decisioni policy, approvazioni o consenso al supervisore. Un cambio di routing revoca le attivazioni Smart di sessione dell’ambito.

```powershell
cxo setup export --scope project
cxo setup import --scope project --file .\preset.json
cxo setup apply --scope project --file .\preset.json --fingerprint HASH --confirm
cxo setup backups --scope project
cxo setup restore --scope project --target latest
cxo setup restore --scope project --target latest --confirm --fingerprint HASH
cxo setup recover --scope project
```

L’output di `export` contiene il preset portabile nel campo `preset`: non include fiducia, revoche, consensi, catalogo locale, percorsi, chat o segreti. Backup, journal e lock stanno in `$CODEX_HOME/orchestrator/ux-setup/v1/`, fuori dal progetto. Un ripristino non cancella una revoca successiva. Se una scrittura viene interrotta, esegui `cxo setup recover --scope project` nello stesso ambito.
