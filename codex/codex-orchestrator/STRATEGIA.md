# Percorsi portabili e strategia di avvio

## Risolvere la CLI senza un percorso personale

Apri una volta la cartella del pacchetto che contiene install.mjs. Dopo l’installazione, salva il percorso ottenuto da [resolve-cli.mjs](resolve-cli.mjs) nella variabile di shell `$cli`. Potrai cambiare directory e lavorare dalla radice di qualsiasi progetto. Ripeti la risoluzione dopo un aggiornamento o se cambi profilo Codex.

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

La versione 2.2.0 richiede **GPT‑6.3 Astra medium** come supervisore Adaptive predefinito. Il launcher applica il profilo all’avvio. Una chat già aperta conserva il suo modello. Economy, Balanced e Performance restano profili fissi.

Per delegare a DeepSeek scegli uno dei [setup Flash First o Astra First](examples/README.md). L’importazione esplicita di un setup autorizza il modello indicato nel progetto fino al rischio 1. Di fabbrica la lista è vuota. Solo un blocco globale esplicito prevale sulle autorizzazioni locali. Il rischio 2 e --sensitive escludono comunque i provider esterni. Vedi [precedenza e consenso](PROVIDER.md). Con Flash First, senza storico, un task pubblico di punteggio 2 parte con Flash high e ha come riserva Astra medium. Con Astra First parte con Flash max. Entrambi i setup limitano il ciclo a due assegnazioni, quindi dopo Flash e Astra medium subentra il supervisore. Non sono garantiti ulteriori tentativi.

## Esempi di partenza e recupero

Dalla radice del progetto, in entrambe le shell, con la variabile già risolta, puoi simulare il piano senza avviare worker.

~~~text
node "$cli" plan review 3 2 2 security
node "$cli" plan review 3 2 2 security --level=6
node "$cli" plan review 3 2 2 security --level=7
~~~

Nel primo caso il punteggio resta 7 per lo storico, la base iniziale è 5 e il worker parte su Astra medium con la tabella predefinita. Con apprendimento attivo, `feedback.reason` vale `initial_cap`. Una verifica fallita, uno stallo accertato o richieste di assistenza ripetute possono portare a 6 o 7 entro i limiti del ciclo. La semplice indisponibilità senza difficoltà precedente non autorizza da sola un recupero riservato. Se la prossima rotta è riservata subentra il supervisore.

Gli ultimi due comandi mostrano la richiesta esplicita per un singolo task. Anche `start` accetta `--level=6` o `--level=7`. Il supervisore deve ricevere una richiesta effettiva dell’utente. Il comando esprime tale scelta e non autentica chi la formula. Non altera i permessi, il punteggio o le assegnazioni successive. Il tetto riguarda gli **indici** Adaptive. Se personalizzi il modello di un livello 0–5, controlla il suo effort con `show`.

## Istruzioni globali e per progetto

- [Esempio globale](examples/AGENTS.global.md) da integrare in `$CODEX_HOME/AGENTS.md`, normalmente `~/.codex/AGENTS.md`.
- [Esempio di progetto](examples/AGENTS.project.md) da integrare in `AGENTS.md` nella radice del repository. Adatta il nome del setup e le regole sui dati al progetto.

I nomi degli esempi evitano l’attivazione automatica. Aggiungi soltanto le sezioni che servono, conservando le istruzioni già presenti. Un file AGENTS.override.md può avere precedenza nella stessa directory. Apri una nuova sessione dopo la modifica. Vedi la [guida ufficiale di Codex](https://learn.chatgpt.com/docs/agent-configuration/agents-md).
