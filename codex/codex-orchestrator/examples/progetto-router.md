# Un progetto, due modalità di delega

**Codex Orchestrator funziona anche senza Codex Router.** Il plugin divide il lavoro in unità, suggerisce modello ed effort e segue le verifiche. Codex esegue le deleghe con i subagenti nativi. La chat principale resta sul modello scelto all’apertura. Negli esempi scegli GPT‑6.3 Astra medium.

- **Solo OpenAI**. Bastano il plugin, i subagenti di Codex e i modelli OpenAI indicati nel profilo. Puoi usare questa modalità anche con Router installato.
- **OpenAI e modelli esterni**. Qui usiamo Codex Router (`codex-router`) per rendere disponibili in Codex i modelli della sottoscrizione OpenCode Go. Router gestisce l’accesso al provider. L’orchestratore decide quali combinazioni proporre in base al setup e ai dati del ticket. OpenRouter è un altro servizio e non serve per questi esempi.

[Salta al piano di lavoro](#piano-di-lavoro) · [Precedenza e consenso](../PROVIDER.md) · [Percorsi della CLI](../STRATEGIA.md)

## Scegli un setup

Le colonne descrivono il primo tentativo senza storico, con tutte le combinazioni disponibili e autorizzate. I nomi brevi Flash e GLM indicano rispettivamente DeepSeek V4.1 Flash e GLM 5.3 Flash.

| File importabile | L0 | L1 | L2 | L3 e L4 | L5 | Uso esterno ammesso |
|---|---|---|---|---|---|---|
| [Solo OpenAI](openai-only.json) | Luna low | Luna medium | Luna high | Sol high e xhigh | Astra medium | Mai |
| [Go con DeepSeek](go-deepseek.json) | Flash low | Flash high | Flash max | Astra medium | Astra medium | Rischio 0 e 1 |
| [Go con GLM e Kimi](go-glm-kimi.json) | GLM low | GLM high | Kimi K3 high | Astra medium | Astra medium | Rischio 0 e 1 |
| [Free per materiale pubblico](free-public.json) | Flash Free low | Flash Free high | Astra medium | Astra medium | Astra medium | Solo rischio 0 |

Il setup Solo OpenAI conserva la scala globale di Adaptive. La tabella assume i valori di fabbrica. Gli altri tre definiscono la scala completa. I livelli 6 e 7 sono riservati ad Astra high e xhigh dopo difficoltà verificate o su richiesta esplicita. Lo storico può modificare la scelta iniziale. Controlla sempre `current` prima della delega.

Parti da Flash per trasformazioni circoscritte e facili da verificare. Per confrontare GLM e Kimi mantieni invariati i test e confronta esiti autonomi, correzioni e consumo della quota per la stessa categoria e difficoltà. I pesi `cost` sono relativi. Un nome Flash o Free non garantisce disponibilità, qualità o risparmio.

## Preparazione

1. Installa il plugin 2.2.0 e apri una nuova chat nella radice del progetto. Per Solo OpenAI passa direttamente al punto 3.
2. Per Go verifica nella [console e guida OpenCode Go](https://opencode.ai/docs/console/go/) la sottoscrizione, i modelli inclusi, le regioni, le quote e l’eventuale uso del saldo oltre soglia. Configura il provider OpenCode Go in Codex Router con le credenziali del servizio. Tieni le chiavi fuori dal repository e dai JSON. Per Free verifica separatamente il provider `opencode-free`, distinto da `opencode-go`. Riapri la sessione dopo le modifiche.
3. Chiedi in chat «Elenca gli ID e gli effort disponibili per i subagenti con list_agent_models e confrontali con il setup scelto. Segnala le combinazioni mancanti prima di delegare». Il selettore della chat può mostrare più modelli. Se l’host non espone un ID, aggiungerlo al catalogo del plugin non basta.
4. Imposta `$pkg` e `$cli` seguendo la [guida portabile](../STRATEGIA.md). Esegui i comandi nella radice del progetto. Per Solo OpenAI e Go con DeepSeek il catalogo integrato è sufficiente.

### Registrazione per le altre due varianti

Esegui solo le righe del setup scelto, una volta per ID mancante e solo se gli effort coincidono con quelli della sessione. Il catalogo è globale. La registrazione non concede permessi.

```sh
# Go con GLM e Kimi
node "$cli" model add opencode-go/glm-5.3-flash low,high,max
node "$cli" model add opencode-go/kimi-k3 low,high,max

# Free per materiale pubblico
node "$cli" model add opencode-free/deepseek-v4.1-flash-free low,high,max
```

**GLM 5.4 e Kimi 3.1**. Nel catalogo Router esaminato GLM 5.4 compare come `zai-coding/glm-5.4`, con un accesso distinto da Go. Kimi K3 e Kimi 3.1 sono nomi diversi. Non abbiamo verificato un ID Go per Kimi 3.1. Se il tuo account offre una di queste varianti, copia [Go con GLM e Kimi](go-glm-kimi.json), registra l’ID completo con gli effort effettivi e sostituisci Kimi al livello 2 in `levels[2].external` e nella lista `providerPolicy.allowedModels`. Adegua `externalEffort` e verifica il provider prima dell’importazione. Così mantieni GLM Flash per i livelli leggeri.

### Importazione e controllo

**Import sostituisce gli override del progetto** e conserva una copia precedente in `config.json.bak`. Leggi prima il file e integra eventuali personalizzazioni. Scegli un solo file dalla tabella. Esempio valido in PowerShell e Bash con le variabili già impostate.

```sh
node "$cli" import project "$pkg/examples/go-deepseek.json"
node "$cli" status
node "$cli" plan develop 1 1 0 feature
node "$cli" plan develop 1 1 0 feature --sensitive
```

Per ripetere il confronto senza Router usa `openai-only.json` al posto di `go-deepseek.json`. Controlla `providerPolicy`, `globalOpenaiOnly` e `providerApprovalRequired`. L’importazione di Go autorizza il modello indicato anche per codice interno ordinario condivisibile. Il veto globale esplicito rimane valido. Un file ricevuto con un clone da solo non amplia le autorizzazioni.

Con Go e senza veto, il primo piano propone Flash max, il secondo solo rotte OpenAI. Con Solo OpenAI il primo propone Luna high. `plan` simula la scelta e non invoca il modello. Il supervisore deve riconoscere i dati sensibili e usare `--sensitive` anche con `start`. Se il contesto non è isolabile, evita il worker esterno.

## Piano di lavoro

Una biblioteca vuole esportare in CSV il catalogo filtrato. Il file deve conservare accenti, virgole e virgolette, contenere solo le colonne pubbliche e rispettare i permessi già presenti. Il team usa fixture sintetiche e un repository dimostrativo. Nessun dato di lettori reali entra nei ticket.

**Prompt per la chat principale**

> $orchestrate Pianifica e realizza l’esportazione CSV del catalogo filtrato. Crea una Task Unit per ticket, assegna ogni file a un solo autore e delega in parallelo solo unità indipendenti, fino a tre worker. Usa il setup di progetto. Tieni la verifica dei permessi su OpenAI. Per ogni ticket indica modello, effort, test ed eventuali sostituzioni. Fermati prima della pubblicazione.

Una **Task Unit** è un obiettivo verificabile con un responsabile, un perimetro di file e una prova di accettazione. Qui ogni ticket corrisponde a una unità e a un subagente iniziale. Il supervisore Astra medium definisce il contratto dopo CSV-01 e verifica i risultati di ogni fase. Le due colonne confrontano due esecuzioni alternative dello stesso piano.

| Fase e ticket | Subagente e input di plan | Consegna e criterio di accettazione | Solo OpenAI | Router con Go DeepSeek |
|---|---|---|---|---|
| 1 · CSV-01 | A · `explore 1 0 0 analysis` | Legge la specifica pubblica, elenca colonne e filtri con un esempio atteso. Nessuna modifica | Luna medium | Flash high |
| 2 · CSV-02 | B · `develop 1 1 0 feature` | Scrive `src/csv.ts`. Esporta le sole colonne concordate e raddoppia le virgolette interne | Luna high | Flash max |
| 2 · CSV-03 | C · `test 1 0 0 unit-test` | Scrive `tests/csv.test.ts` sul contratto pubblico. Copre accenti, delimitatore, virgolette e catalogo vuoto | Luna medium | Flash high |
| 2 · CSV-04 | D · `docs 0 0 0 documentation` | Prepara `docs/export.md` con intestazione ed esempio sintetico copiabile | Luna low | Flash low |
| 3 · CSV-05 | E · `develop 2 1 1 ui` | Integra il pulsante in `src/catalog.tsx`. Con due record visibili su dieci esporta solo i due selezionati dal filtro | Sol xhigh | Astra medium |
| 4 · CSV-06 | F · `review 2 2 1 security --sensitive` | Controlla in sola lettura permessi e colonne escluse. Verifica che un utente privo di accesso non ottenga il file | Astra medium | Astra medium |

Le tre cifre indicano complessità, rischio e incertezza. Ad esempio CSV-02 vale 1 + 1 + 0 = 2. Nel setup alternativo GLM/Kimi, CSV-02 andrebbe a Kimi K3 high e CSV-03 a GLM 5.3 Flash high. Nel setup Free solo CSV-01, CSV-03 e CSV-04 sono candidati esterni.

**Dipendenze**. Dopo CSV-01 il supervisore fissa la firma `exportCsv(rows)` e un esempio condiviso. B, C e D lavorano contemporaneamente su file diversi. C può preparare i test prima che B finisca. Il supervisore attende entrambi per eseguirli e confronta l’esempio di D con l’output. E parte solo dopo questa verifica. F esamina il diff integrato. Se il limite della sessione è inferiore a tre, le assegnazioni in eccesso attendono.

### Un ticket e un recupero

Per CSV-02 il supervisore consegna a B la firma, le colonne ammesse, il solo file di competenza e il risultato atteso. Ad esempio `L'arte, oggi` deve apparire come un unico campo CSV tra virgolette. Il supervisore esegue `start develop 1 1 0 feature` una sola volta e conserva `run` e la revisione aggiornata. Se usi la skill, lascia a lei questi comandi.

Supponiamo che Flash non gestisca una virgoletta interna e chieda aiuto con H1. Il supervisore registra `help H1`, risponde con un singolo controesempio e registra `reply H1`. Se il test continua a fallire, registra `failed` e segue l’azione restituita. Con `correct` mantiene B. Con `replace` chiude B e passa lo stesso ticket, il test fallito e il diff verificato al nuovo worker indicato da `current`. Nel setup Go il primo recupero previsto dopo Flash è Astra medium. Una richiesta di aiuto non comporta automaticamente un aumento di livello.

**Chiusura**. Il supervisore verifica ogni consegna prima di registrare `verified`, riesegue la suite del progetto, confronta CSV e guida e riferisce quali prove sono passate. Un modello indisponibile genera `unavailable` e una segnalazione all’utente. Il rapporto distingue assegnazioni previste ed effettive, senza attribuire risparmi ipotetici.

### Riprodurre il confronto offline

Dalla radice del pacchetto esegui `node examples/preview-router.mjs`. Lo script stampa la prima scelta per i sei ticket e i quattro setup con catalogo simulato, senza modificare configurazioni, creare subagenti o usare quote. Non verifica le credenziali né l’accesso effettivo ai modelli.
