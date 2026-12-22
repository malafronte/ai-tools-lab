# Percorsi portabili e strategia di avvio

## Comandi della shell

L’installer crea due comandi equivalenti, `codex-orchestrator` e `cxo`. Puoi usarli da PowerShell, dal prompt di Windows, da Bash o da zsh. Obiettivo del primo controllo è leggere `paths.project` e verificare che punti al progetto giusto.

~~~sh
codex-orchestrator status
cxo setup list
cxo setup show openai-only
cxo setup apply project openai-only --dry-run
~~~

Esegui questi comandi **nel terminale del progetto**. In chat richiama invece `$orchestrate`. Per applicare la configurazione leggi [i passaggi e i permessi](examples/README.md#uso-in-un-progetto).

### Se la shell non trova il comando

L’installer scrive in `~/.local/bin` senza modificare il profilo della shell. In PowerShell controlla `Get-Command cxo -All`, in Bash o zsh `type -a cxo`. Se il nome breve è già utilizzato, usa `codex-orchestrator`. Se manca la cartella nel `PATH` puoi aggiungerla per il terminale corrente.

~~~powershell
$env:Path += [IO.Path]::PathSeparator + (Join-Path $HOME '.local/bin')
Get-Command codex-orchestrator
~~~

~~~sh
export PATH="$PATH:$HOME/.local/bin"
command -v codex-orchestrator
~~~

Per rendere permanente la modifica su Windows aggiungi `%USERPROFILE%\.local\bin` al Path dell’utente e riapri il terminale. Su macOS o Linux puoi salvare la riga `export` in `~/.zshrc` o `~/.bashrc` secondo la shell. Se PowerShell blocca gli script locali prova `cxo.cmd status`.

### Installazione e rimozione dei comandi

Esegui queste operazioni **nella cartella di install.mjs**. Conserva quella cartella perché i comandi richiamano `resolve-cli.mjs` per trovare la versione attiva. Dopo l’aggiornamento nello stesso percorso continuano a funzionare.

| Comando | Effetto |
| --- | --- |
| `node ./install.mjs --dry-run` | Mostra le operazioni previste senza scrivere. |
| `node ./install.mjs` | Installa o aggiorna plugin e comandi. I file esistenti diversi dai comandi generati vengono preservati. |
| `node ./install.mjs --bin-dir DIR` | Sceglie una cartella per i comandi. Sostituisci DIR con un percorso nel PATH. |
| `node ./install.mjs --skip-shell` | Installa il plugin lasciando invariati i comandi della shell. |
| `node ./install.mjs --remove-shell` | Rimuove solo i comandi generati da questa copia. Se hai usato `--bin-dir` ripeti la stessa opzione. |

Prima di spostare il pacchetto rimuovi i comandi dalla vecchia copia e poi rilancia l’installazione dalla nuova posizione.

## Setup guidato, identità e continuità

La skill `$orchestrator-setup` e il servizio `cxo setup` aggiungono un percorso guidato e un flusso a due fasi. Le operazioni di verifica e anteprima sono in sola lettura. Solo `setup apply` con l’impronta corrente e `--confirm`, oppure `setup restore` con `--confirm --fingerprint HASH`, scrivono la configurazione.

~~~sh
cxo setup verify
cxo setup presets
cxo setup prepare --scope project --preset flash-first
cxo setup apply --scope project --preset flash-first --fingerprint HASH --confirm
cxo setup verify
~~~

Per il passaggio da Astra First a Flash First solo in questo progetto si usa `prepare --scope project --preset flash-first` e si applica con l’impronta mostrata. Flash First conserva Astra medium come supervisore e riserva DeepSeek Flash ai worker. Se `deepseek/deepseek-v4.1-flash` manca, la delega si ferma senza ripiegare su Astra. Per modificare una sola voce si passa un patch parziale con `--patch`. Se configurazione, policy, autorizzazioni, catalogo o disponibilità cambiano tra anteprima e applicazione, il servizio risponde `STALE_PREVIEW` e richiede una nuova anteprima. `apply` e `restore` non modificano fiducia, revoche, decisioni policy, approvazioni o consenso al supervisore. Backup, journal e lock stanno in `$CODEX_HOME/orchestrator/ux-setup/v1/`. La sintassi storica `cxo setup apply project NOME [--dry-run]`, `cxo setup reset project` e `cxo setup list|show|current` resta disponibile.

L’identità del supervisore si osserva con `--chat-provider`, `--chat-model`, `--chat-effort` e `--chat-ref` su `status`, `doctor`, `check`, `plan` e `start`. Un modello `provider/modello` non richiede il provider separato. Una divergenza stabile produce un solo avviso per chat, configurazione e stato di sicurezza e non riscrive il setup. Senza osservazione completa lo stato è `unknown` e gli accessi che richiedono identità verificata restano bloccati.

Per preparare il passaggio del lavoro a un’altra chat usa `cxo continuity prepare SNAPSHOT_ID`, verifica con `cxo continuity preview CODE ...` e acquisisci con `cxo continuity claim CODE ...` oppure con `node ./start.mjs "Testo del task" --resume CODE --chat-provider ... --chat-model ... --chat-effort ... --chat-ref ... --preview`. Senza `--preview` il launcher acquisisce la ripresa e avvia Codex. Il codice `cxo_resume_…` è monouso e restituito una sola volta. Un secondo destinatario ottiene `OWNER_CONFLICT`, una revisione cambiata `STALE_SNAPSHOT`. `continuity reconcile` rilegge worker, richieste H pendenti e policy senza inviare messaggi o riavviare worker. Lo stato vive in `$CODEX_HOME/orchestrator/ux-continuity/v1/state.json`. Vedi [UX-CONTINUITY.md](UX-CONTINUITY.md) e [UX-IDENTITY.md](UX-IDENTITY.md).

## Risolvere la CLI senza un percorso personale

Se hai scelto `--skip-shell` o preferisci gestire manualmente i percorsi, segui questa procedura. Apri una volta la cartella del pacchetto che contiene install.mjs. Dopo l’installazione, salva il percorso ottenuto da [resolve-cli.mjs](resolve-cli.mjs) nella variabile di shell `$cli`. Potrai cambiare directory e lavorare dalla radice di qualsiasi progetto. Ripeti la risoluzione dopo un aggiornamento o se cambi profilo Codex.

**PowerShell su Windows, macOS o Linux**

~~~powershell
$pkg = (Get-Location).Path
$cli = node (Join-Path $pkg 'resolve-cli.mjs')
if ($LASTEXITCODE -ne 0) { throw 'CLI non disponibile' }
node "$cli" status
~~~

**zsh su macOS o Bash su Linux**

~~~bash
pkg="$PWD"
cli="$(node "$pkg/resolve-cli.mjs")" && node "$cli" status
~~~

Lo script legge la versione attiva da `codex plugin list --marketplace orchestrator-local --json`. Ricava la cartella base da `CODEX_HOME` oppure da `os.homedir()` e `.codex`. In condizioni normali la home corrisponde a `USERPROFILE` su Windows e `HOME` su macOS e Linux. Se imposti `CODEX_HOME`, usa un percorso assoluto. Il file cercato è `plugins/cache/orchestrator-local/codex-orchestrator/<versione>/cli.mjs` sotto quella base. La presenza di più versioni in cache non forza la scelta della più recente.

Per provare i sorgenti prima dell’installazione usa `node ./resolve-cli.mjs --source` nella stessa assegnazione. Le skill installate trovano la CLI rispetto alla propria cartella. L’hook usa la radice fornita dall’host. Non occorre registrare variabili permanenti. I comandi status e doctor mostrano percorsi locali per la diagnosi. Oscurali prima di condividere l’output.

## Chi sceglie il livello

| Punto di controllo | Funzione |
|---|---|
| [defaults.json](plugins/codex-orchestrator/defaults.json) | Definisce supervisore, livelli, effort e modelli. |
| `$CODEX_HOME/orchestrator/config.json` e `.orchestrator/config.json` | Gli override globali e poi quelli del progetto personalizzano la tabella nel rispetto dei vincoli globali. |
| [Skill orchestrate](plugins/codex-orchestrator/skills/orchestrate/SKILL.md) | Classifica l’unità e registra gli eventi. |
| [engine.mjs](plugins/codex-orchestrator/engine.mjs) | plan calcola score e limita la base iniziale automatica a 5. advance gestisce le difficoltà. |
| [learning.mjs](plugins/codex-orchestrator/learning.mjs) | recommend confronta le statistiche e può adattare la partenza entro il limite. |
| AGENTS.md | Guida il comportamento del supervisore. La CLI legge i JSON e gli argomenti, senza interpretare Markdown. |

Il profilo Adaptive usa **GPT‑6.3 Astra medium** come supervisore predefinito. Il launcher applica il profilo all’avvio. Una chat già aperta conserva il suo modello. Economy, Balanced e Performance restano profili fissi.

Puoi configurare un [supervisore esterno](PROVIDER.md#autorizzare-un-supervisore-esterno) in Hybrid ed External Only. Per un [lavoro sensibile](PROVIDER.md#lavoro-sensibile) il launcher accetta `-s` e richiede un supervisore attendibile.

Per usare solo Astra scegli [Astra Only](examples/README.md#come-scegliere-astra-only). Il worker parte con Astra low a L0–L1 e medium a L2–L5. Le revisioni partono da medium. Flash First via OpenRouter usa la stessa scala quando Flash è escluso.

Per delegare a DeepSeek scegli uno dei [setup Flash First o Astra First](examples/README.md). L’importazione esplicita di un setup autorizza il modello indicato nel progetto fino al rischio 1. Di fabbrica la lista è vuota. Solo un blocco globale esplicito prevale sulle autorizzazioni locali. Il rischio 2 e --sensitive usano esclusivamente i [provider attendibili](PROVIDER.md#provider-attendibili). Vedi [precedenza e consenso](PROVIDER.md). Con Flash First via API diretta un task pubblico di punteggio 2 parte senza storico con Flash high e può passare a Flash max. Da L3 a L7 il worker rimane Flash max. Astra coordina soltanto. Se Flash non è autorizzato o disponibile la delega si ferma. Con Astra First parte con Flash max se autorizzato, altrimenti con Sol medium. [Come lavora Astra First](examples/README.md#come-lavora-astra-first) descrive il ruolo di Luna, Sol e Astra e il trattamento delle revisioni. Entrambi i setup limitano il ciclo a due assegnazioni, con subentro del supervisore consentito solo in Astra First tra queste due configurazioni. Non sono garantiti ulteriori tentativi.

## Daily e Smart Delegation

[Daily](examples/daily.json) estende Flash First con una decisione preliminare: la chat valuta se conviene rispondere direttamente, delegare, suddividere raccolta e sintesi oppure bloccarsi. Nel preset i livelli L0–L4 usano DeepSeek Flash via API diretta (low a L0, high a L1–L2, max da L3 a L4), mentre L5–L7 tornano su Astra medium, high e xhigh. La review indipendente usa Flash max a L4, con contesto pulito, massimo due round e un passaggio di correzione. Se Flash manca, è vietato per il rischio o non è disponibile, non si effettua un recupero occulto su Astra.

Il blocco `smartDelegation` ha di fabbrica `enabled: false`, `activation: "invoked"`, soglia di beneficio `minNetContextTokens: 1500`, tetto `maxReportTokens: 600`, due worker per richiesta e una ondata. Daily propone `enabled: true`, ma non abilita hook, automazioni o review automatiche. `invoked` agisce quando il plugin viene richiamato, `session` limita il consenso alla chat corrente con un record pseudonimo e scadenza fuori dal repository, `auto` richiede un opt-in esplicito e un host compatibile. Senza ID chat affidabile resta disponibile solo la richiesta corrente.

Il piano Smart riceve solo metadati strutturati: ruolo, categoria, complessità, rischio, incertezza, indipendenza, isolabilità, capacità e permessi dell’host, disponibilità e stime. Non invoca un classificatore remoto e non deduce il modello effettivo dal setup. La decisione usa il beneficio di contesto (token nuovi meno coordinamento, rapporto e verifica), con soglia inclusiva a 1500. Un lotto di almeno cinque operazioni indipendenti può essere delegato come `repetitive_batch` con confidenza bassa e risparmio `N/D`. Storico locale e globale non vengono sommati; una rotta inaffidabile non viene promossa da una stima di risparmio.

Il contratto di ritorno limita il rapporto a cinque evidenze, test eseguiti, incertezze, esiti e prossimo passo. Se l’host non impone un tetto rigido, il limite resta un’istruzione e va dichiarato. Un rapporto troppo lungo genera `report_too_long`, non un risparmio retroattivo e nessun riassuntore remoto. Una prova essenziale mancante si chiede con il prossimo `HELP Hn` entro i limiti. `HELP H1` e `H2` restano per run, consecutivi, con una sola risposta pendente e una sola applicazione di `REPLY Hn`; una strategia fallita non si ripete senza passo, domanda, tentativo, prova e stato del blocco. Se la campagna è in pausa o fermata, `HELP` non autorizza la ripresa.

Prima di cambiare setup leggi lo stato effettivo e simula la decisione; i comandi seguenti non inviano dati e non aprono worker.

~~~sh
cxo setup current
cxo setup show daily
cxo setup apply project daily --dry-run
cxo smart status
cxo smart plan explore simple public low analysis --context=12000 --report=500 --overhead=800 --verify=700
~~~

Il risultato del comando `smart plan` è una simulazione deterministica. Un esito reale si riconosce dal report della chat e dalle prove: `direct` senza worker, `delegate` con il subagente effettivo e modello/effort osservati, `split` con unità e sintesi finale, `blocked` con motivo e nessuna delega. Passando da Daily a Solo OpenAI con la procedura `setup`, Flash, revisore e consenso di sessione del preset non devono restare attivi. Una preferenza Smart impostata a parte che descrive Flash First non cambia il nome del setup.

## Review automatica

[Automatic Review Loop](docs/automatic-review-loop.md) aggiunge un ciclo esterno distinto da `loop` H1/H2. Governa l’accettazione dell’artefatto fra versioni, con criteri espliciti, revisore indipendente, correzioni per ID e verifica finale. I valori di fabbrica hanno `reviewLoop.enabled: false`. Il prompt breve «@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.» attiva solo la campagna corrente. Un semplice «fai una review» non autorizza modifiche.

I frammenti e i prompt di esempio sono in [examples/review-loop/README.md](examples/review-loop/README.md). Gli esempi non abilitano provider e non sostituiscono i setup. Per una singola campagna si può usare `--override`, mentre i valori persistenti si applicano per singola chiave con `cxo set` e si rimuovono con `cxo unset`. `cxo import` sostituisce l’intero file dell’ambito.

Con Flash First API diretta, `flashWorkersOnly` riserva tutti i ruoli worker a DeepSeek Flash e `flashReviewLimit: 2` limita a due le review nella stessa chat e nello stesso progetto. Daily usa `flashReviewLimit: 2` e una scala ibrida: L0–L4 sceglono soltanto Flash esterno, senza ripiego su Astra, mentre L5–L7 restano su Astra. In entrambi i casi la risoluzione riduce il ciclo a due round, un passaggio di correzione, un tentativo per difetto e zero retry della review, mostrando le riduzioni nel piano. Un override non amplia questi limiti. La variante [OpenRouter](examples/flash-first-openrouter.json) resta distinta dall’API diretta.

## Esempi di partenza e recupero

Dalla radice del progetto, in entrambe le shell, con la variabile già risolta, puoi simulare il piano senza avviare worker.

~~~text
node "$cli" plan review complex sensitive high security
node "$cli" plan review complex sensitive high security --level=6
node "$cli" plan review complex sensitive high security --level=7
~~~

[Numeri ed etichette di plan e start](PIANO.md)

Nel primo caso il punteggio resta 7 per lo storico, la base iniziale è 5 e il worker parte su Astra medium con la tabella predefinita. Con apprendimento attivo, `feedback.reason` vale `initial_cap`. Una verifica fallita, uno stallo accertato o richieste di assistenza ripetute possono portare a 6 o 7 entro i limiti del ciclo. La semplice indisponibilità senza difficoltà precedente non autorizza da sola un recupero riservato. Se la prossima rotta è riservata subentra il supervisore.

Gli ultimi due comandi mostrano la richiesta esplicita per un singolo task. Anche `start` accetta `--level=6` o `--level=7`. Il supervisore deve ricevere una richiesta effettiva dell’utente. Il comando esprime tale scelta e non autentica chi la formula. Non altera i permessi, il punteggio o le assegnazioni successive. Il tetto riguarda gli **indici** Adaptive. Se personalizzi il modello di un livello 0–5, controlla il suo effort con `show`.

## Istruzioni globali e per progetto

- [Esempio globale](examples/AGENTS.global.md) da integrare in `$CODEX_HOME/AGENTS.md`, normalmente `~/.codex/AGENTS.md`.
- [Esempio di progetto](examples/AGENTS.project.md) da integrare in `AGENTS.md` nella radice del repository. Adatta il nome del setup e le regole sui dati al progetto.

I nomi degli esempi evitano l’attivazione automatica. Aggiungi soltanto le sezioni che servono, conservando le istruzioni già presenti. Un file AGENTS.override.md può avere precedenza nella stessa directory. Apri una nuova sessione dopo la modifica. Vedi la [guida ufficiale di Codex](https://learn.chatgpt.com/docs/agent-configuration/agents-md).
