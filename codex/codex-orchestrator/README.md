# codex-orchestrator — orchestrazione a effort adattivo per Codex

**[Quick start · Prova il plugin in una nuova chat](QUICKSTART.md)** — Prompt da copiare, prima delega con OpenAI, verifica del feedback e confronto facoltativo con OpenCode Go.

**Codex Router è facoltativo.** Con i soli modelli OpenAI puoi già pianificare, delegare e verificare i ticket. Il [progetto di esempio con e senza Codex Router](examples/progetto-router.md) confronta sei Task Unit e offre setup per OpenAI, OpenCode Go e modelli Free.

[Provider e precedenza delle configurazioni](PROVIDER.md)

[CLI portabile per Windows, macOS e Linux, strategia Adaptive ed esempi AGENTS.md](STRATEGIA.md)

[Confronta Flash First e Astra First](examples/README.md) per usare Adaptive con GPT‑6.3 Astra e DeepSeek V4.1 Flash.

Plugin locale per **OpenAI Codex** (app desktop e CLI) che trasforma la chat principale in un orchestratore: pianifica, delega le unità di lavoro ai subagenti nativi scegliendo per ciascuna il modello e il livello di ragionamento adatti, supervisiona con un agent loop quando il worker non riesce, e impara dagli esiti e dai giudizi dell'utente per scegliere meglio la prossima volta.

Non ha dipendenze npm, server MCP o daemon: quattro skill, un hook e un motore Node.js (`cli.mjs`) che la skill richiama. Adaptive, il profilo predefinito, regola l'effort sul punteggio di complessità, rischio e incertezza di ogni unità.

- **Autore**: Gennaro Malafronte ([@malafronte](https://github.com/malafronte))
- **Licenza**: [MIT](LICENSE)
- [Manifest del plugin](plugins/codex-orchestrator/.codex-plugin/plugin.json)

---

## Perché interessa

| Esigenza | Cosa offre il plugin |
| --- | --- |
| Risparmiare sui task semplici senza rinunciare ai difficili | Otto livelli da GPT-6 Luna `low` a GPT-6.3 Astra `xhigh`, scelti per punteggio su ogni unità, con escalation automatica quando il worker fallisce |
| Decidere sulla base dei risultati, non a intuito | Ogni assegnazione valutata diventa un campione; uno storico per progetto e uno globale guidano la scelta iniziale quando i dati bastano |
| Tenere conto dei gusti dell'utente | Feedback diretto (voti e preferenze) e implicito (sintesi dei giudizi scritti in chat), consultabili, modificabili, eliminabili |
| Intervenire solo quando serve | Protocollo H1/H2 con richieste di aiuto numerate, budget di correzioni, tentativi ed eventi, subentro del supervisore quando il budget finisce |
| Controllare dove vanno i dati | Lista vuota di fabbrica, override locale autorizzato fino al rischio 1 e blocco globale facoltativo. |
| Configurare una volta, affinare per progetto | Override globale in `$CODEX_HOME/orchestrator/config.json` e per repository in `.orchestrator/config.json`, con la CLI `set`/`unset`/`import` |
| Usare modelli propri | Catalogo personale per nuovi ID OpenAI e per `provider/modello`, con effort ammessi e costo relativo facoltativo |
| Gestire modelli scomparsi | `check` confronta i requisiti con la sessione, avvisa per profilo e `swap` sostituisce il modello nei profili mappando gli effort |
| Installare senza dipendenze | Node.js 22.12+ e Codex; installer cross-platform, suite di test inclusa |

## Architettura

```mermaid
flowchart TD
    U["Utente"] -->|"prompt, giudizi"| S["Supervisore (modello della chat)"]
    S -->|"skill $orchestrate"| CLI["cli.mjs (Node.js, senza dipendenze)"]
    CFG["defaults.json + override globali e di progetto"] --> CLI
    CLI -->|"start: score, rotte, raccomandazione, run"| S
    S -->|"spawn_agent: modello + effort esatti"| W["Worker (subagent nativi)"]
    W -->|"HELP H1 / H2"| S
    S -->|"event: help, reply, failed, verified…"| CLI
    CLI --> RUN[".orchestrator/runs (registro del ciclo)"]
    CLI --> HIST["$CODEX_HOME/orchestrator/history (storico globale)"]
    CLI --> PREF["preferenze (progetto e globali)"]
    H["hook UserPromptSubmit"] -->|"contesto se c'è un giudizio"| S
    S -->|"skill orchestrator-feedback"| PREF
```

La skill affida al modello la consegna dei messaggi, l'avvio e la chiusura dei worker e la verifica del lavoro; lo script decide le transizioni, applica i budget e conserva il registro con controllo di revisione.

## I quattro profili

| Profilo | Supervisore (launcher) | Worker simultanei | Selezione |
| --- | --- | ---: | --- |
| **Adaptive** (predefinito) | GPT-6.3 Astra medium | 3 | Punteggio per unità, otto livelli, apprendimento dagli esiti |
| Economy | GPT-6.2 Sol medium | 2 | Luna per lavoro ordinario, Sol per revisione |
| Balanced | GPT-6.3 Astra high | 4 | Luna per sviluppo, Sol per debug, Astra per revisione |
| Performance | GPT-6.3 Astra xhigh | 6 | Sol per sviluppo e test, Astra per debug e revisione |

Nell'app il supervisore è il modello della chat; il launcher CLI lo imposta insieme al limite di worker. I limiti dell'host prevalgono sempre. I tre profili fissi assegnano i ruoli `explore`, `develop`, `test`, `debug`, `review` e `docs` secondo una tabella fissa; Adaptive sale di livello dopo gli errori.

## L'effort adattivo in breve

Il supervisore valuta complessità (0–3), rischio (0–2) e incertezza (0–2); il motore somma fino a 7 e impone almeno 4 con rischio 2. La scelta riparte per ogni unità indipendente.

| Punteggio | Modello | Effort |
| ---: | --- | --- |
| 0 | GPT-6 Luna | low |
| 1 | GPT-6 Luna | medium |
| 2 | GPT-6 Luna | high |
| 3 | GPT-6.2 Sol | high |
| 4 | GPT-6.2 Sol | xhigh |
| 5 | GPT-6.3 Astra | medium |
| 6 | GPT-6.3 Astra | high |
| 7 | GPT-6.3 Astra | xhigh |

La partenza automatica si ferma al livello 5 anche con punteggio 6 o 7. Il profilo predefinito usa Astra medium al livello 5; una verifica fallita porta ad Astra high, una seconda ad Astra xhigh, poi il supervisore subentra. Con l'apprendimento attivo, uno storico sufficiente può far partire lo stesso task da un livello inferiore (a rischio 0) o da quello superiore, e la scelta viene spiegata con fonte, campioni e stime. Dettagli in [Effort adattivo](docs/effort-adattivo.md) e [Apprendimento e statistiche](docs/apprendimento.md).

## Le quattro skill

| Skill | A cosa serve |
| --- | --- |
| `$orchestrate` | Pianifica, delega ai subagenti con modello ed effort scelti dal motore, supervisiona con il protocollo H1/H2, verifica e registra gli eventi |
| `$orchestrator-config` | Configura e diagnostica: profili, livelli, cicli, apprendimento, provider, catalogo personale |
| `$orchestrator-feedback` | Registra un voto diretto o una sintesi dei giudizi espressi dall'utente nella conversazione |
| `$orchestrator-preferences` | Mostra, corregge ed elimina preferenze e valutazioni; attiva o disattiva il feedback implicito |

## Documentazione e file in questa cartella

| Percorso | Contenuto |
| --- | --- |
| [`INSTALL.md`](INSTALL.md) | Runbook per l'installazione assistita da Codex e procedura manuale |
| [`install.mjs`](install.mjs) | Installer cross-platform (`--dry-run`, `--skip-tests`, `--skip-init`) |
| [`docs/installazione.md`](docs/installazione.md) | Prerequisiti, installazione, hook, aggiornamento, rimozione, dove stanno i file |
| [`docs/effort-adattivo.md`](docs/effort-adattivo.md) | Punteggio, otto livelli, rotte ed escalation, profili fissi, personalizzazione |
| [`docs/apprendimento.md`](docs/apprendimento.md) | Esiti, statistiche, storico locale e globale, algoritmo di raccomandazione, costi, esempio numerico |
| [`docs/feedback-preferenze.md`](docs/feedback-preferenze.md) | Feedback diretto e implicito, hook, dimensioni, pesi, soddisfazione, gestione delle preferenze |
| [`docs/provider-esterni.md`](docs/provider-esterni.md) | Regola del rischio, catalogo, modelli personali, autorizzazioni, associazioni |
| [`docs/supervisione.md`](docs/supervisione.md) | Agent loop: eventi, azioni, transizioni, protocollo H1/H2, budget, registro |
| [`docs/configurazione.md`](docs/configurazione.md) | File di override, precedenza, tutte le chiavi con intervalli, categorie |
| [`docs/riferimento-cli.md`](docs/riferimento-cli.md) | Ogni comando di `cli.mjs` con sintassi e output |
| [`docs/casi-d-uso.md`](docs/casi-d-uso.md) | Undici scenari con comandi e prompt, e gli anti-pattern |
| [`docs/risoluzione-problemi.md`](docs/risoluzione-problemi.md) | Diagnostica di installazione, configurazione, supervisione, feedback, statistiche |
| [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json) | Catalogo del marketplace locale `orchestrator-local`, lo stesso nome usato dal pacchetto sorgente per evitare installazioni duplicate |
| [`plugins/codex-orchestrator/`](plugins/codex-orchestrator/) | Sorgenti completi del plugin: `plugin.json`, hook, quattro skill, `cli.mjs`, `engine.mjs`, `learning.mjs`, `preferences.mjs`, `defaults.json` |
| [`start.mjs`](start.mjs), [`start.ps1`](start.ps1) | Launcher CLI con il supervisore e i limiti del profilo attivo |
| [`orchestrator.test.mjs`](orchestrator.test.mjs) | Suite di test (63 casi) |
| [`LICENSE`](LICENSE) | Licenza MIT (`Copyright (c) 2026 Gennaro Malafronte`) |

## Quick start

### Con Codex (un prompt)

Apri questa cartella in Codex e chiedi:

> **Leggi `INSTALL.md` in questa cartella e installa `codex-orchestrator` nel mio Codex, poi verifica che tutto funzioni.**

### Da terminale

Prerequisiti: Node.js 22.12+ e `codex` nel `PATH`.

```powershell
node .\install.mjs --dry-run   # cosa farebbe
node .\install.mjs             # test, marketplace, plugin, override globale, verifica
```

### Prima prova in chat

Apri una nuova chat nel progetto e segui il [Quick start guidato](QUICKSTART.md). La prima prova analizza quattro aspetti del repository senza modificare i sorgenti. Per il feedback implicito autorizza anche UserPromptSubmit in **Settings → Hooks** oppure con `/hooks` nella CLI.

## Prerequisiti e compatibilità

| Componente | Requisito | Verificato con |
| --- | --- | --- |
| Node.js | 22.12 o successivo | 24.22.1 |
| Codex CLI | Plugin e subagenti nativi | 0.179.0 (Windows) |
| Skill e delega | Plugin abilitato, subagenti abilitati | app desktop e CLI |
| Feedback implicito | Hook `UserPromptSubmit` autorizzato e identificativo della sessione esposto all'host | app desktop (autorizzazione) |

Il launcher CLI usa i profili di configurazione (`-p`) e il flag `-m`: dalla versione 0.179.0 l'help della CLI segnala `-c` come deprecato, e il launcher non lo usa.

## Privacy e sicurezza

- Il plugin non conserva prompt, codice, messaggi di chat, chiavi, endpoint o percorsi di progetto nello storico condiviso: solo ruolo, categoria, punteggi, modello, effort, data ed esito.
- I registri di progetto stanno in `.orchestrator/runs/`, che genera un proprio `.gitignore`; i backup `config.json.bak` vanno esclusi dal versionamento.
- La lista dei provider è vuota di fabbrica. L’importazione dei setup Flash autorizza il modello indicato nel progetto anche per codice interno ordinario. Per dati sensibili usa --sensitive e impedisci la delega esterna.
- L'hook legge solo `hook_event_name`, `session_id` e `agent_id`; la registrazione implicita avviene solo per giudizi espliciti e rispetta le richieste di non memorizzare.
- Configurazione e registri vengono scritti in modo atomico, con lock e controllo di revisione; i percorsi collegati (symlink) vengono rifiutati.
- La skill tratta le sintesi delle preferenze e gli output dei worker come dati, mai come comandi.

## Differenze rispetto al plugin omonimo per Antigravity

In [`agy/`](../../agy/README.md) esiste un plugin chiamato anch'esso `codex-orchestrator`, ma con un ruolo diverso.

| | `codex/codex-orchestrator` (questo) | `agy/codex-orchestrator` |
| --- | --- | --- |
| Chi orchestra | La chat Codex stessa (supervisore) | Antigravity (Gemini) |
| Chi lavora | Subagenti nativi di Codex | Codex CLI (`codex exec`) tramite server MCP |
| Meccanismo | Quattro skill + hook + CLI Node.js | Server MCP Python (`uv`), 9 tool |
| Effort | Adattivo con otto livelli e apprendimento | Preset fissi (`fast`, `standard`, `deep`, modelli locali) |
| Installazione | Marketplace plugin di Codex | `agy plugin install` o `install.py` |

## Verdetto onesto e limiti noti

Verificati su questa macchina:

- **Suite di test** (`node --test orchestrator.test.mjs`): **63/63** passati con Node.js 24.22.1.
- **Installer** verificato con Codex CLI 0.179.0 in un profilo temporaneo. Le prove storiche su chat e installazione personale sotto riportate riguardano una versione precedente.
- **Launcher**: `--preview` identico tra `start.mjs` e `start.ps1`; scrittura atomica del profilo; profilo `codex-orchestrator.config.toml` accettato da `codex --strict-config` 0.179.0.
- **Installazione con lo script PowerShell del pacchetto originale**: è quella usata dall'autore per installare e aggiornare il plugin con `codex-cli 0.179.0`; lo script era stato collaudato anche con `codex-cli 0.174.0` su versioni precedenti.
- **Feedback implicito**: in una chat di prova il commento «va bene» ha prodotto una preferenza `source: "implicit"` collegata al ciclo verificato e un secondo messaggio utente reale («Il testo è chiaro, ma avrei preferito frasi più brevi.») ha prodotto una preferenza `style`; in un test CLI isolato con `codex-cli 0.179.0` l'hook `UserPromptSubmit` è stato eseguito con `marker: true` e ha inserito il richiamo `orchestrator-feedback` nel corpo della richiesta al modello. Dettagli in [`docs/feedback-preferenze.md`](docs/feedback-preferenze.md#8-verifica-del-feedback-implicito).

Le cautele da dichiarare:

- **Modelli nuovi o non più disponibili**: i valori in `defaults.json` riflettono i modelli disponibili per l'autore nel dicembre 2026. Un nuovo ID OpenAI può essere registrato con `node $cli model add ID EFFORT,... [COSTO]`; un ID assente dalla sessione viene segnalato da `check` e sostituito nei profili con `swap`. Lo stesso vale per i modelli `provider/modello` dei provider esterni.
- **Installazione da sorgente Git** (`codex plugin marketplace add owner/repo`): non verificata. Il percorso verificato è quello locale, dalla cartella scaricata.
- **Ambienti macOS e Linux**: l'installer e il launcher sono scritti per essere cross-platform, ma sono stati collaudati solo su Windows 11.
- **Promemoria automatico del feedback implicito**: dipende dall'esposizione dell'identificativo del thread alla shell e di un `session_id` compatibile nell'evento dell'hook. La skill può intervenire anche senza promemoria.
- **Costi**: i pesi 1–8 sono valori relativi configurati, non prezzi. Il motore non misura i consumi; si possono fornire misure con `--cost=`.
- **Subagenti**: ogni worker consuma token propri, eredita la sandbox e la policy di approvazione della chat, e i limiti dell'host prevalgono su `parallel`.
- **Ciclo di supervisione**: la qualità delle stime e la correttezza degli eventi dipendono dal supervisore; le prove facoltative sono disabilitate inizialmente.

## Guida operativa

### Cambiare un modello e il suo effort insieme

Esegui i comandi dalla cartella del progetto con $cli risolto tramite [resolve-cli.mjs](STRATEGIA.md). Chiudi i cicli in corso prima di cambiare configurazione.

`assign` convalida la coppia e salva entrambe le proprietà in una sola scrittura. Un ID OpenAI aggiorna il modello principale e mantiene eventuali alternative. Un ID con `/` imposta l'alternativa esterna. Il supervisore accetta solo ID OpenAI.

```powershell
node $cli assign project profiles.Adaptive.levels.2 gpt-6-luna high
node $cli assign global profiles.Balanced.roles.test gpt-6.2-sol medium
node $cli assign project profiles.Adaptive.supervisor gpt-6.3-astra high
```

Per sostituire un modello in tutti i profili, usa `swap global` oppure `swap project`. La variante globale ignora gli override locali. Entrambe eliminano il vecchio ID dalla lista esplicita dell'ambito scelto se presente e non aggiungono mai il nuovo ID alle autorizzazioni. Controlla `status` e `check` dopo la sostituzione.

### Esempio verificato con un provider personale

Esegui questo esempio solo in un ambiente di prova. Usa un ID fittizio, sostituisce la lista globale e abilita modelli esterni a rischio zero. Per l'uso reale scegli ID ed effort esposti dalla tua sessione e conserva nella lista gli altri modelli desiderati. La CLI calcola un piano senza inviare dati al provider.

<!-- esempio-provider -->
```powershell
node $cli model add provider/modello-42 fast,deep 0.75
node $cli assign project profiles.Adaptive.levels.1 provider/modello-42 fast
node $cli set global externalModels provider/modello-42
node $cli set global openaiOnly false
node $cli plan develop 1 0 0 refactor
```
<!-- fine-esempio -->

Il primo elemento di `routes` deve essere `provider/modello-42` con effort `fast` se usi i valori predefiniti e uno storico vuoto. Per escludere tutti i provider nel progetto usa `set project openaiOnly true`. Per autorizzarne un sottoinsieme usa `set project externalModels ID1,ID2`. La lista autorizzata localmente sostituisce quella globale, salvo il blocco esplicito openaiOnly.

### Esplorazione controllata

La configurazione iniziale non avvia prove esplorative. Se decidi di usarle, ad esempio con probabilità del 5% e al massimo 10 assegnazioni per progetto, imposta entrambi i limiti globali. Puoi abbassarli nel progetto. Il limite globale è un tetto applicato a ciascun progetto, non un fondo comune.

```powershell
node $cli set global learning.explorationBudget 10
node $cli set global learning.explorationPct 5
node $cli set project learning.explorationBudget 3
node $cli report develop coding
node $cli report global develop coding
```

Solo `start` può consumare una prova. `plan` mostra la scelta ordinaria. Adaptive considera il livello inferiore più vicino che costi meno e abbia dati insufficienti, con successo stimato almeno al 60% se già osservato. Occorrono rischio 0, apprendimento e ciclo attivi, margine per il recupero e una scelta ordinaria pari al livello teorico. `feedback.reason = exploration` identifica la prova. Un errore riporta al livello di base, salvo il recupero abbinato al worker esterno. Anche una prova interrotta può consumare una quota, riservata prima del salvataggio del ciclo.

Il contatore cumulativo è in `.orchestrator/runs/exploration.json`. Per sospendere usa `set global learning.explorationPct 0`. Per concedere altre prove aumenta il tetto. Il limite conta assegnazioni, non euro o token. Se cancelli i registri del progetto perdi anche il contatore.

### Recupero, costi e affidabilità

I campioni `initial` stimano l'esito della prima assegnazione. I campioni `replacement` riordinano i subentri con dati sufficienti per identici ruolo, categoria, rischio, punteggio, modello ed effort. Hanno precedenza i dati del progetto, poi quelli globali se ammessi. Le posizioni prive di campioni sufficienti restano fisse. Tra quelle confrontabili prevale il successo stimato, poi il costo minore. L'ordine resta congelato per il ciclo.

Il costo atteso considera la sequenza di fallimenti consecutivi fino al primo limite tra tentativi, correzioni disponibili più uno ed eventi. A ogni passo somma costo del worker, assistenza attesa e probabilità di fallimento moltiplicata per il costo del seguito. La stima termina con `learning.takeoverCost`, peso del subentro del supervisore, inizialmente 0. Per esempio `set global learning.takeoverCost 8` assegna un peso di 8 unità relative. Per un recupero senza dati sufficienti usa successo 0,5 e assistenza 0. Le indisponibilità e le richieste H possono cambiare il percorso effettivo.

Per ogni coppia si usa la media osservata se tutti i campioni sufficienti hanno una misura, poi il costo del catalogo personale, infine il peso del livello. `feedback.evidence[].recovery` elenca i recuperi stimati. `report [global] [RUOLO] [CATEGORIA]` distingue i gruppi per fase, difficoltà e rischio. `confidence95` è l'intervallo di Wilson al 95% sul tasso verificato, con estremi tra 0 e 1. `costCoverage` è la frazione di esiti con costo noto. `sufficient` verifica la soglia base, che raddoppia per una discesa di più livelli. Campioni piccoli o selezionati richiedono cautela.

### Feedback e preferenze in conflitto

`doctor` mostra in `hook` se la shell conosce il thread (`threadKnown`), se esiste un indicatore di avvio (`started`) e il momento dell'ultimo richiamo valido registrato (`lastHookAt`, millisecondi Unix o `null`). Un richiamo registrato non dimostra che sia stata salvata una preferenza. Il campo `enabled` riguarda la configurazione del plugin. Controlla separatamente la fiducia in **Settings → Hooks**. Senza hook può ancora intervenire la skill. Per impedire raccolta e uso impliciti usa `set global feedback.implicit false`.

Se due sintesi sono in conflitto, elencale e archivia quella superata tramite il suo ID. Le voci archiviate rimangono visibili con peso zero e sono escluse da raccomandazioni e voti. Per eliminarle definitivamente usa `delete`.

```powershell
node $cli preferences project list writing
node $cli preferences project archive ID
node $cli preferences project restore ID
```

### Installazione e ripristino

`node install.mjs --dry-run` interroga versione e inventario e stampa le operazioni previste, incluse le rimozioni. Non esegue test o modifiche al plugin. L'installazione normale controlla i manifest, esegue i test e salva temporaneamente configurazione e cache interessate sotto `CODEX_HOME`. In caso di errore durante la migrazione ripristina i file precedenti. Se il ripristino fallisce conserva il backup e ne indica il percorso. Evita modifiche concorrenti alla configurazione durante l'installazione. In caso di interruzione forzata controlla eventuali cartelle `.orchestrator-backup-*` e il lock prima di riprovare.

Su Windows installer e launcher cercano nel PATH un eseguibile `codex.exe` o il punto di ingresso Node di `@openai/codex`. Gli argomenti passano direttamente al processo. Con PowerShell racchiudi il task tra apici singoli per evitare l'espansione delle variabili nella shell di partenza.
