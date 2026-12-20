# Quick start · La prima chat con Codex Orchestrator

In questa guida parti dalla review automatica e prosegui, se vuoi, con una prima analisi delegata, il feedback implicito e il confronto tra configurazioni. **Per la prima prova basta Codex con i modelli OpenAI.** Codex Router serve solo per la variante proposta al passo 5.

Hai già installato il plugin? Apri il progetto in Codex. Altrimenti segui il [README del pacchetto](README.md) per installarlo. I blocchi seguenti sono messaggi da inviare **uno alla volta in chat**, senza usare il terminale.

## Review automatica: la richiesta iniziale

Con il progetto aperto, seleziona la menzione effettiva di `@Codex Orchestrator` e incolla questo prompt. La chat deve contenere il brief oppure un riferimento al piano di lavoro. Il prompt non richiede di conoscere ID, livelli o CLI.

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

### Risposta iniziale attesa

Prima di delegare, la chat deve riepilogare in modo esplicito:

- **obiettivo interpretato e criteri** osservabili, per esempio AC-01 e AC-02.
- **profilo e ruoli** previsti, con supervisore unico writer, sviluppatore, tester e revisore indipendente con contesto pulito quando l’host lo consente.
- **limiti effettivi** di round, passaggi di correzione, interventi per difetto, stalli, retry, avvii e budget. Con Flash First attivo deve indicare la riduzione a due round e un solo passaggio di correzione.
- **che cosa resta fuori**, per esempio commit, push, pubblicazione, nuovi provider o invio di materiale riservato senza richiesta esplicita.

Nessun consenso implicito autorizza a inviare materiale riservato, cambiare configurazione, pubblicare o usare servizi non autorizzati. Se manca un revisore con contesto pulito, la risposta deve dichiarare la verifica ridotta.

### Primo ciclo

Il supervisore prepara criteri e piano, coordina lo sviluppo, congela la versione, esegue i test, affida una review completa a un revisore indipendente, consolida un solo report, assegna le correzioni ai difetti riprodotti e ripete la verifica. Accetta soltanto dopo la verifica finale sulla stessa versione. Se un limite impedisce di finire, si ferma e spiega il motivo invece di dichiarare il lavoro accettato.

### Report atteso

Un esito positivo dichiara stato `accepted`, round consumati, passaggi di correzione, difetti chiusi, prove, modelli ed effort usati e costo misurato oppure `N/D` quando il listino è incompleto. Un esito `incomplete` indica i difetti residui, l’ultima prova fallita, il budget consumato e che serve una nuova richiesta per una campagna derivata. Il report non dichiara mai commit o push non eseguiti.

### Annullare o fermare

Per fermare il ciclo chiedi:

> @Codex Orchestrator sospendi la campagna e riporta stato dei ticket, prove mancanti e prossima azione sicura.

Il supervisore ferma le nuove deleghe, chiude o riconcilia i worker attivi e conserva lo stato come `cancelled` oppure `paused`. Non riprende da un messaggio di aiuto e non riapre una campagna annullata.

Per la guida completa a configurazione, audit, ripresa e comandi usa [Automatic Review Loop](docs/automatic-review-loop.md) e gli [esempi review-loop](examples/review-loop/README.md).

## Scegli chi può coordinare il lavoro

| Voglio… | Configurazione |
|---|---|
| Usare solo OpenAI | [OpenAI Only](examples/openai-only.json), comportamento iniziale senza autorizzazioni esterne |
| Affidare alcune attività a Flash | [Hybrid con supervisore Astra](examples/go-deepseek.json) |
| Far coordinare Flash e Astra da DeepSeek Pro | [Hybrid con supervisore esterno](examples/hybrid-go.json) |
| Usare esclusivamente modelli esterni | [External Only](examples/external-only-go.json) con DeepSeek Pro e Flash |

Per le ultime due opzioni segui prima la [procedura di autorizzazione del supervisore](PROVIDER.md#autorizzare-un-supervisore-esterno). L’importazione del file non concede accesso al contesto della chat. Dopo aver verificato il consenso apri una nuova chat con il modello scelto e usa solo materiale pubblico per questi due esempi.

**Scorciatoia per dati sensibili.** Verifica con `cxo trust status` quali servizi sono ammessi e controlla che la chat usi un provider attendibile prima di inviare dati. Di fabbrica è ammesso solo OpenAI. Scrivi `$orchestrate -s Verifica i permessi` per una richiesta o attiva `sensitive on` per il progetto. [Configura i provider attendibili](PROVIDER.md#provider-attendibili) oppure [simula una delega aziendale](examples/README.md#esempio-con-un-provider-aziendale).

Il percorso seguente parte dal setup OpenAI di fabbrica. Se hai scelto un supervisore esterno, usa la prova pubblica descritta nella [guida ai provider](PROVIDER.md#autorizzare-un-supervisore-esterno) al posto del prompt del passo 2.

## 1. Controlla la sessione

Apri una **nuova chat** nella radice di un progetto con codice, test e documentazione. Se disponibile, scegli Astra con effort **Medium**. Al passo successivo verifica il supervisore previsto dal tuo profilo. Il supervisore è il modello della chat. Il profilo Adaptive non lo cambia automaticamente.

Per provare anche il feedback implicito, apri **Settings → Hooks** oppure `/hooks` nella CLI. Seleziona **codex-orchestrator → UserPromptSubmit**, controlla il comando `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust** se richiesto. Puoi provare le deleghe anche senza autorizzare l’hook.

Digita `$` per selezionare la skill oppure incolla il messaggio.

```text
$orchestrator-config
Mostrami il profilo attivo, il supervisore previsto e i livelli di effort.
Confronta i modelli e gli effort disponibili per i subagenti con quelli
richiesti dal profilo. Segnala eventuali combinazioni mancanti.
Quali provider sono autorizzati in questo progetto? Il feedback implicito
è attivo? Non modificare la configurazione e non avviare deleghe.
```

**Cosa controllare** — Con le impostazioni di fabbrica vedrai Adaptive, Astra medium e una lista vuota di modelli esterni autorizzati. Se hai già personalizzato il progetto, verifica quali impostazioni eredita. Se manca un modello richiesto, valuta le alternative segnalate prima di procedere.

### Scegli la prima prova in base al tuo piano

- **ChatGPT Free**. Controlla che il supervisore e i modelli di recupero siano disponibili. Se manca una combinazione, chiedi a `$orchestrator-config` di proporti solo alternative presenti nella sessione. Per una prova breve esegui il solo ticket T4 del passo 2. Anche usando un [modello esterno Free](examples/free-public.json) per il subagente, il supervisore OpenAI di questo esempio continua a usare la propria quota.
- **Piano a pagamento**. Se vuoi ridurre il consumo della quota OpenAI, esegui gli stessi ticket prima con OpenAI e poi con una [configurazione ibrida](examples/README.md). Confronta risultati verificati, richieste di aiuto e sostituzioni. Controlla i consumi nei rispettivi account, includendo eventuali costi a consumo. I pesi di costo del plugin servono a confrontare le alternative e non rappresentano una fattura.

## 2. Delega la prima analisi

Usa la stessa chat. Il prompt lascia invariati i file del prodotto. Il plugin può scrivere i registri in `.orchestrator/` e aggiornare lo storico globale se abilitato. Le deleghe reali consumano la quota dei modelli.

```text
$orchestrate
Analizza questo repository con Adaptive e usa solo modelli OpenAI.
Prepara quattro Task Unit indipendenti, una per ciascun ticket.

T1 — Architettura. Descrivi i moduli e una dipendenza importante.
T2 — Qualità del codice. Individua un rischio concreto con file e riga.
T3 — Test. Indica un comportamento che sembra privo di test e come provarlo.
T4 — Documentazione. Confronta un esempio del README con il codice.

Mostrami prima una tabella con ticket, modello, effort e motivo della scelta.
Poi delega ai subagenti in parallelo entro i limiti della sessione.
Non modificare codice, test, documenti o configurazione.
Usa HELP H1 e H2 solo se necessario. Verifica le evidenze di ogni ticket.
Nel report separa il piano dalle deleghe effettive e indica per ciascun
ticket modello, effort, aiuti, sostituzioni, esito e limiti della verifica.
```

**Come riconoscere una delega riuscita** — Cerca nel report il subagente effettivo e una prova verificabile per ciascun ticket. Una tabella di modelli previsti da sola non dimostra l’esecuzione. Con il limite predefinito di tre worker, il quarto ticket attende che si liberi un posto. Se nessuno chiede aiuto, il ciclo può chiudersi senza H1 o H2. Se Codex ha lavorato direttamente, controlla la disponibilità dei subagenti al passo 1.

## 3. Prova il feedback implicito

Dopo il report, invia nella **stessa chat** un normale messaggio, senza richiamare una skill e senza usare un modulo di risposta. Esprimi un giudizio autentico. Il seguente esempio è adatto se rispecchia la tua valutazione.

> L’analisi dell’architettura è chiara. Quella della documentazione è troppo generica. Nelle revisioni preferisco un esempio concreto per ogni suggerimento.

Attendi la risposta, poi controlla che cosa è stato salvato.

```text
$orchestrator-preferences
Mostrami le preferenze e le valutazioni del progetto con ID, categoria,
provenienza e sintesi. Indica se è stata registrata una nuova preferenza
implicita dopo il mio commento. Non aggiungere né modificare voci.
```

**Se non compare nulla**, chiedi una diagnosi nella stessa chat.

```text
$orchestrator-config
Esegui doctor e spiegami feedback.implicit, hook.enabled, hook.threadKnown,
hook.started e hook.lastHookAt. Non modificare le impostazioni.
```

- `feedback.implicit` e `hook.enabled` indicano se la configurazione consente la raccolta. L’autorizzazione personale si controlla in **Settings → Hooks**.
- `threadKnown` e `started` indicano se il plugin riconosce la chat e vi ha avviato un’unità. Se manca l’avvio, verifica che il passo 2 abbia prodotto una delega.
- `lastHookAt` indica l’ultimo passaggio registrato dall’hook, anche per un messaggio successivo. Solo una voce con provenienza `implicit` conferma il salvataggio. Un commento ambiguo, duplicato o riferito a un singolo requisito può non generare una nuova preferenza.

Per registrare intenzionalmente una preferenza puoi usare `$orchestrator-feedback`. Sarà feedback diretto. Per eliminare una voce di prova usa `$orchestrator-preferences` e specifica progetto e ID.

## 4. Leggi le statistiche

```text
$orchestrator-config
Confronta le statistiche del progetto con quelle globali per ruolo,
categoria, difficoltà, rischio, modello ed effort. Mostra il numero di
campioni, i successi autonomi, quelli assistiti e i fallimenti.
Separa i tentativi iniziali dalle sostituzioni. Indica dove mancano dati.
```

Le statistiche descrivono gli esiti delle unità verificate. Le preferenze descrivono i giudizi dell’utente. Un commento sul report complessivo non assegna automaticamente un voto ai quattro worker. Alla prima prova è normale che i campioni siano insufficienti per consigliare un modello.

## 5. Facoltativo · Ripeti con OpenCode Go

Usa un progetto dimostrativo condivisibile. Servono Codex Router configurato con OpenCode Go e l’ID `opencode-go/deepseek-v4.1-flash` disponibile per i subagenti con effort low, high e max. Indica a Codex dove si trova il [file Go DeepSeek](examples/go-deepseek.json) nella copia scaricata del pacchetto.

**L’importazione sostituisce gli override locali** e mantiene una sola copia precedente. Il setup consente di condividere con il provider anche codice interno ordinario a rischio 1. Per dati sensibili o contesto non isolabile evita la delega esterna. Il veto globale esplicito resta valido.

```text
$orchestrator-config
Verifica che il setup examples/go-deepseek.json del pacchetto sia
compatibile con i subagenti di questa sessione e con la politica globale.
Se manca il file, manca un effort, esiste un veto o ci sono override
locali da preservare, fermati e spiegami il problema.
Altrimenti importa il setup solo in questo progetto. Verifica con status
e simula plan develop simple private low feature con e senza --sensitive.
Non modificare le impostazioni globali.
```

[Numeri ed etichette di plan e start](PIANO.md)

Senza storico che modifichi la scelta, il piano ordinario propone DeepSeek Flash max. Con `--sensitive` tutte le rotte restano su OpenAI. La simulazione non consuma chiamate ai worker.

Apri una nuova chat nello stesso progetto e ripeti il passo 2 **sostituendo la prima frase** con «Analizza questo repository con Adaptive e usa i modelli autorizzati dal setup Go DeepSeek». Mantieni invariati i quattro ticket. Confronta prove, correzioni e deleghe effettive. Una singola prova non basta a stimare un risparmio.

Per tornare alle sole rotte OpenAI senza sostituire gli altri override, chiedi a `$orchestrator-config` di impostare `openaiOnly` a `true` nel progetto. Per ripristinare anche la scala precedente usa la copia delle impostazioni conservata prima dell’importazione.

[Confronta i sei ticket del progetto CSV](examples/progetto-router.md) · [Consulta le regole sui provider](PROVIDER.md) · [Scopri la strategia Adaptive](STRATEGIA.md)
