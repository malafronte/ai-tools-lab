# Due configurazioni Adaptive con Astra e DeepSeek Flash

Entrambe usano GPT‑6.3 Astra come supervisore e DeepSeek V4.1 Flash tramite API diretta oppure OpenRouter come alternativa per i soli task pubblici e reversibili. Scegli un file per volta. Nessuno dei due cambia i valori predefiniti del plugin.

- [Flash First](flash-first.json) affida a Flash anche compiti articolati, come scrivere test per una libreria pubblica. Il supervisore richiesto è Astra medium.
- [Astra First](astra-first.json) usa Flash low, high e max ai livelli 0, 1 e 2 a rischio zero. Usa Astra medium ai livelli 3 e 4 e Astra high ai livelli 5 e 6. Il supervisore richiesto è Astra high. È il punto di partenza consigliato per confrontare i risultati.

**Serve la versione 2.0.0 aggiornata del plugin prima di importare questi file.** La versione 1.6.0 non riconosce la nuova chiave `profiles.Adaptive.pairExternalFallback`. Il valore predefinito è false. Nei quattro esempi è true e vincola il primo recupero dopo Flash alla coppia OpenAI del livello scelto, sempre GPT‑6.3 Astra medium. Vale anche per una discesa suggerita dalle statistiche, per un errore o per un modello indisponibile. Il supervisore della chat resta distinto dal worker.

## Varianti per OpenRouter

- [Flash First via OpenRouter](flash-first-openrouter.json)
- [Astra First via OpenRouter](astra-first-openrouter.json)

Questi file usano l’ID di Codex Router `openrouter/deepseek-v4.1-flash-1214`. Verifica che la sessione lo esponga ai **subagenti** con low, high e max. La presenza nel selettore della chat non lo garantisce. Se manca, resta sulla variante diretta o su OpenCode Go finché la sessione non offre la rotta desiderata. La registrazione nel catalogo dell’orchestratore serve a convalidare il piano e non configura il servizio.

Per usare l’alias mobile `openrouter/deepseek-flash-latest`, sostituisci l’ID in tutto il JSON e nei comandi. Lo storico distingue gli ID dei provider ma non le eventuali versioni che si alternano dietro lo stesso alias. Le varianti non passano automaticamente da un provider esterno all’altro.

## Scelta iniziale con storico vuoto

| Livello | Flash First a rischio 0 | Astra First a rischio 0 | Flash First con soli modelli OpenAI | Astra First con soli modelli OpenAI |
|---|---|---|---|---|
| 0 | Flash low | Flash low | Astra medium | Astra medium |
| 1 | Flash high | Flash high | Astra medium | Astra medium |
| 2 | Flash high | Flash max | Astra medium | Astra medium |
| 3 | Flash max | Astra medium | Astra medium | Astra medium |
| 4 | Flash max | Astra medium | Astra medium | Astra medium |
| 5 | Astra medium | Astra high | Astra medium | Astra high |
| 6 | — | — | Astra high | Astra high |
| 7 | — | — | Astra xhigh | Astra xhigh |

A rischio 0 il punteggio teorico arriva a 5. Con rischio 1 o 2, oppure con Flash escluso dalle autorizzazioni, tutte le rotte usano Astra. Riserva il rischio 0 ai materiali che puoi inviare al provider. Per codice privato, dati personali o provenienza incerta usa almeno 1. Il plugin si basa sulla classificazione del supervisore.

I file impostano al massimo due assegnazioni per ciclo. Con le altre impostazioni predefinite, dopo Flash e Astra medium non c’è una terza assegnazione. Adaptive può cambiare il livello iniziale e riordinare i recuperi liberi. Un task che parte direttamente su Astra può già richiedere high o xhigh. I livelli indicati non sono soglie rigide. Il limite di rischio resta vincolante. Il valore max riguarda solo Flash. I costi sono pesi illustrativi del livello, condivisi con il modello di riserva, e non rappresentano prezzi misurati.

## Confronto senza installazione o modifiche

Dalla cartella che contiene install.mjs esegui il comando seguente. Usa i sorgenti locali e configurazioni in memoria, senza chiamate ai modelli. Controlla entrambe le strategie su API diretta e OpenRouter con Flash autorizzato e con il blocco globale.

~~~powershell
node ./examples/preview.mjs
~~~

## Uso in un progetto

Il provider deve essere già disponibile in Codex. L’ID diretto è deepseek/deepseek-v4.1-flash. Se usi OpenCode Go, sostituisci tutte le occorrenze dell’ID nel file scelto e nei comandi con opencode-go/deepseek-v4.1-flash. Entrambi gli ID sono già nel catalogo integrato. In una nuova sessione controlla gli effort effettivamente disponibili.

Dalla cartella del pacchetto salva i percorsi e spostati nella radice del progetto interessato.

~~~powershell
$pkg = (Resolve-Path .).Path
$cli = Join-Path $pkg 'plugins/codex-orchestrator/cli.mjs'
$setup = Join-Path $pkg 'examples/astra-first.json'  # oppure flash-first.json
Set-Location 'C:\percorso\del\progetto'
node $cli status
~~~

Per **OpenRouter**, dopo aver impostato i percorsi sopra, scegli uno dei due file e registra il modello globale se non è già presente in `model list`. Controlla prima che gli effort corrispondano alla sessione. La registrazione è necessaria anche per importare il progetto con il blocco globale attivo.

~~~powershell
$setup = Join-Path $pkg 'examples/astra-first-openrouter.json'  # oppure flash-first-openrouter.json
node $cli model list
node $cli model add openrouter/deepseek-v4.1-flash-1214 low,high,max
~~~

**Autorizzazione globale facoltativa.** I file sono override di progetto. Da soli non possono superare il blocco globale. I comandi seguenti abilitano la rotta del file scelto anche negli altri progetti che la prevedono. Adaptive predefinito usa la rotta diretta al livello 0. Il comando set global externalModels sostituisce la lista globale. Se vuoi conservare altri modelli includili nello stesso argomento separati da virgole. Per provare senza cambiare permessi usa soltanto preview.mjs.

~~~powershell
$flash = (Get-Content -Raw -LiteralPath $setup | ConvertFrom-Json).externalModels[0]
node $cli set global externalModels $flash
node $cli set global openaiOnly false
~~~

**Importazione.** Chiudi i cicli aperti prima di procedere. Il comando import sostituisce tutto il file di progetto e conserva solo il backup precedente in config.json.bak. Se hai già override che desideri mantenere, fondili prima in una copia del JSON. Non importare questi esempi come configurazione globale.

~~~powershell
node $cli import project $setup
node $cli status
node $cli plan develop 2 0 1 coding
node $cli plan develop 2 1 0 coding
~~~

Il primo piano corrisponde al livello 3 e distingue le due strategie. Il secondo ha lo stesso punteggio con rischio 1 e deve includere solo Astra. Per usare il supervisore richiesto apri una nuova sessione con il launcher del pacchetto. In una chat già aperta resta il modello corrente.

~~~powershell
node "$pkg/start.mjs" --preview "Analizza il progetto"
~~~

Per bloccare immediatamente le deleghe esterne nel progetto usa il comando seguente.

~~~powershell
node $cli set project openaiOnly true
~~~

Per tornare alle impostazioni precedenti ripristina gli override salvati prima delle prove e le precedenti autorizzazioni globali. Se partivi dai valori di fabbrica, imposta openaiOnly globale a true e usa unset global externalModels. Per tornare all’eredità globale da un progetto inizialmente privo di override importa un file JSON contenente solo {}.
