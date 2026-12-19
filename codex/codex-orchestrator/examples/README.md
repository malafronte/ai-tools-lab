# Esempi Adaptive per Codex Orchestrator

**Codex Router è facoltativo.** Segui [lo stesso progetto con e senza Router](progetto-router.md) per confrontare i ticket e le deleghe. Leggi i prerequisiti prima di importare una variante.

- [Solo OpenAI](openai-only.json) senza servizi esterni
- [OpenCode Go con DeepSeek Flash](go-deepseek.json)
- [OpenCode Go con GLM 5.3 Flash e Kimi K3](go-glm-kimi.json)
- [DeepSeek Flash via API diretta, solo materiale pubblico](deepseek-api-public.json)
- [DeepSeek Flash via OpenRouter, solo materiale pubblico](deepseek-openrouter-public.json)
- [DeepSeek Flash Free per materiale pubblico](free-public.json)

Le due varianti DeepSeek per materiale pubblico usano Flash ai livelli 0–2 solo a rischio 0. Per leggere le differenze rispetto ai file seguenti e provare i comandi consulta il [confronto tra API diretta e OpenRouter](progetto-router.md#deepseek-via-api-diretta-o-openrouter).

## Due strategie con Astra e DeepSeek Flash

Entrambe usano GPT‑6.3 Astra come supervisore e DeepSeek V4.1 Flash tramite API diretta oppure OpenRouter come alternativa per task pubblici e codice interno ordinario autorizzato. Scegli un file per volta. Nessuno dei due cambia i valori predefiniti del plugin.

- [Flash First](flash-first.json) affida a Flash anche compiti articolati, come scrivere test per una libreria pubblica. Il supervisore richiesto è Astra medium.
- [Astra First](astra-first.json) usa Flash low, high e max ai livelli 0, 1 e 2 a rischio zero. Usa Astra medium ai livelli 3–5 e Astra high al livello 6. Il supervisore richiesto è Astra medium. È il punto di partenza consigliato per confrontare i risultati.

**Prima di importare questi file**, verifica con `$orchestrator-config` che il plugin supporti `providerPolicy` e `profiles.Adaptive.pairExternalFallback`. Se una chiave è sconosciuta, aggiorna il plugin. Il valore predefinito di `pairExternalFallback` è false. Nei quattro file Flash First e Astra First è true e vincola il primo recupero dopo Flash alla coppia OpenAI del livello scelto, sempre GPT‑6.3 Astra medium. Vale anche per una discesa suggerita dalle statistiche, per un errore o per un modello indisponibile. Il supervisore della chat resta distinto dal worker.

## Varianti per OpenRouter

- [Flash First via OpenRouter](flash-first-openrouter.json)
- [Astra First via OpenRouter](astra-first-openrouter.json)

Questi file usano l’ID di Codex Router `openrouter/deepseek-v4.1-flash-1214`. Verifica che la sessione lo esponga ai **subagenti** con low, high e max. La presenza nel selettore della chat non lo garantisce. Se manca, resta sulla variante diretta o su OpenCode Go finché la sessione non offre la rotta desiderata. La registrazione nel catalogo dell’orchestratore serve a convalidare il piano e non configura il servizio.

Per usare l’alias mobile `openrouter/deepseek-flash-latest`, sostituisci l’ID in tutto il JSON e nei comandi. Lo storico distingue gli ID dei provider ma non le eventuali versioni che si alternano dietro lo stesso alias. Le varianti non passano automaticamente da un provider esterno all’altro.

## Livelli con storico vuoto

La partenza automatica è limitata a 5 anche se il punteggio è 6 o 7. Gli ultimi due livelli sono riservati alle difficoltà o a una richiesta esplicita. Consulta [strategia e AGENTS.md](../STRATEGIA.md).

| Livello | Flash First a rischio 0 | Astra First a rischio 0 | Flash First con soli modelli OpenAI | Astra First con soli modelli OpenAI |
|---|---|---|---|---|
| 0 | Flash low | Flash low | Astra medium | Astra medium |
| 1 | Flash high | Flash high | Astra medium | Astra medium |
| 2 | Flash high | Flash max | Astra medium | Astra medium |
| 3 | Flash max | Astra medium | Astra medium | Astra medium |
| 4 | Flash max | Astra medium | Astra medium | Astra medium |
| 5 | Astra medium | Astra medium | Astra medium | Astra medium |
| 6 | — | — | Astra high | Astra high |
| 7 | — | — | Astra xhigh | Astra xhigh |

La tabella mostra le prime scelte a rischio 0. Anche a rischio 1 valgono le stesse associazioni per livello, con il punto di rischio incluso nel punteggio. Il rischio 2 e il flag --sensitive escludono sempre i provider esterni. Chi importa questi setup autorizza l’invio al provider indicato anche di codice privato ordinario del progetto. Leggi [precedenza e consenso](../PROVIDER.md) prima di procedere.

I file impostano al massimo due assegnazioni per ciclo. Con le altre impostazioni predefinite, dopo Flash e Astra medium non c’è una terza assegnazione. Adaptive può cambiare il livello iniziale e riordinare i recuperi liberi. Per richiedere un avvio superiore usa --level=6 o --level=7 su una singola unità. Il limite di rischio resta vincolante. Il valore max riguarda solo Flash. I costi sono pesi illustrativi del livello, condivisi con il modello di riserva, e non rappresentano prezzi misurati.

## Confronto senza installazione o modifiche

Dalla cartella che contiene install.mjs esegui il comando seguente. Usa i sorgenti locali e configurazioni in memoria, senza chiamate ai modelli. Controlla entrambe le strategie su API diretta e OpenRouter con Flash autorizzato e con il blocco globale.

~~~powershell
node ./examples/preview.mjs
~~~

## Uso in un progetto

Il provider deve essere già disponibile in Codex. L’ID diretto è deepseek/deepseek-v4.1-flash. Per OpenCode Go puoi usare direttamente [Go DeepSeek](go-deepseek.json). Per adattare invece una di queste strategie, sostituisci tutte le occorrenze dell’ID nel file scelto e nei comandi con opencode-go/deepseek-v4.1-flash. Entrambi gli ID sono già nel catalogo integrato. In una nuova sessione controlla gli effort effettivamente disponibili.

Dalla cartella del pacchetto salva i percorsi e spostati nella radice del progetto interessato.

~~~powershell
$pkg = (Resolve-Path .).Path
$cli = node (Join-Path $pkg 'resolve-cli.mjs')
$setup = Join-Path $pkg 'examples/astra-first.json'  # oppure flash-first.json
Set-Location $env:PROJECT_ROOT  # imposta prima PROJECT_ROOT alla radice del progetto
node $cli status
~~~

Per OpenRouter scegli invece il file astra-first-openrouter.json o flash-first-openrouter.json. Gli ID sono già registrati nel catalogo integrato. Verifica che il modello sia disponibile ai subagenti. L’importazione non configura credenziali.

**Importazione.** Chiudi i cicli aperti prima di procedere. Il comando import sostituisce tutto il file di progetto e conserva solo il backup precedente in config.json.bak. Se hai già override che desideri mantenere, fondili prima in una copia del JSON. Non importare questi esempi come configurazione globale.

~~~powershell
node $cli import project $setup
node $cli status
node $cli plan develop 2 0 1 coding
node $cli plan develop 1 1 0 coding
node $cli plan develop 1 1 0 coding --sensitive
~~~

Il primo piano corrisponde al livello 3 e distingue le due strategie. Il secondo ha punteggio 2 e rischio 1. Senza storico né blocchi usa Flash. Il terzo usa solo Astra. Per usare il supervisore richiesto apri una nuova sessione con il launcher del pacchetto. In una chat già aperta resta il modello corrente.

~~~powershell
node "$pkg/start.mjs" --preview "Analizza il progetto"
~~~

Per bloccare immediatamente le deleghe esterne nel progetto usa il comando seguente.

~~~powershell
node $cli set project openaiOnly true
~~~

Per ripristinare il progetto importa una copia verificata del file precedente. Se partivi senza override, importa un JSON contenente solo {}. Questo rimuove anche i permessi specifici del progetto e ripristina le impostazioni ereditate.
