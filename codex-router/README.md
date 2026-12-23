# Codex Router per Windows

[Codex Router](https://github.com/duolahypercho/codex-router) è un progetto open source che permette di scegliere modelli di altri provider dal selettore di Codex App e CLI. Un servizio locale riceve le richieste, adatta il formato dei messaggi e delle chiamate agli strumenti e le inoltra al provider scelto. I modelli nativi di Codex restano disponibili.

Per esempio, puoi usare DeepSeek tramite OpenRouter in una chat e l’API diretta di DeepSeek in un’altra. La scelta determina chi riceve i dati, quale credenziale serve e su quale account vengono conteggiati i consumi. Il servizio gira sul tuo computer, ma i modelli remoti possono ricevere anche codice, allegati e risultati degli strumenti.

Questa cartella di **AI Tools Lab** raccoglie una configurazione facoltativa per Windows. Aggiunge regole di routing per quattro modelli DeepSeek su OpenRouter, caricamento differito degli strumenti compatibili e un pannello locale per cache e costi.

[Installazione dettagliata](INSTALLAZIONE.md) · [Provider e credenziali](GUIDA.md#provider-e-credenziali) · [Aggiornamenti](#come-aggiornare-codex-router) · [Guida operativa](GUIDA.md) · [Continuità senza credito OpenAI](CONTINUITA-SENZA-CREDITO-OPENAI.md)

## Come installare Codex Router

Scegli **un solo percorso** per la stessa configurazione di Codex. Se hai già un router, passa agli [aggiornamenti](#come-aggiornare-codex-router).

### A. Installazione ufficiale

Scegli questa via per gestire i provider con la procedura guidata del progetto. Segui i [prerequisiti e le istruzioni ufficiali](https://github.com/duolahypercho/codex-router#readme). In PowerShell puoi scaricare lo script e leggerlo prima di eseguirlo.

```powershell
$installer = Join-Path $env:TEMP 'codex-router-install.ps1'
Invoke-WebRequest https://raw.githubusercontent.com/duolahypercho/codex-router/main/install.ps1 -OutFile $installer
Get-Content $installer
```

Dopo averlo verificato, avvia l’installazione guidata con l’icona nell’area di notifica.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -Target codex -Guided -WithTray
```

Annota la directory di installazione indicata dalla procedura. Da quella cartella esegui `.\model-router.ps1 codex doctor`, poi riapri Codex. Per macOS e Linux consulta il [progetto ufficiale](https://github.com/duolahypercho/codex-router).

### B. Installazione con il profilo di AI Tools Lab

Usa questo percorso per una nuova installazione con le personalizzazioni della raccolta. Richiede Codex già inizializzato, Git, Node.js con npm, uv e PowerShell. Controlla prima i [prerequisiti e le precauzioni](INSTALLAZIONE.md). L’esempio usa soltanto OpenRouter.

```powershell
git clone https://github.com/malafronte/ai-tools-lab.git
Set-Location .\ai-tools-lab\codex-router
node .\setup.mjs prepare
node .\setup.mjs verify openrouter
```

Se hai già scaricato la raccolta, entra nella cartella `codex-router` e parti da `prepare`. Il programma prepara una copia separata della [revisione di Codex Router usata dalla ricetta](https://github.com/duolahypercho/codex-router/tree/8549189105c64d22a0503c37bb73316a22edfbcb). Puoi eseguire le verifiche senza chiavi. Se i test passano, salva una copia privata della configurazione, chiudi Codex e completa l’installazione in una console interattiva.

```powershell
node .\setup.mjs install openrouter
```

Inserisci la chiave nel prompt protetto. Riapri Codex e cerca **DeepSeek Flash Latest (OpenRouter)**. Il primo messaggio può generare un addebito. Segui la [verifica del servizio e del pannello](INSTALLAZIONE.md#5-controllare-il-risultato).

## Come scegliere i provider con profile.mjs

[profile.mjs](profile.mjs) è il modulo di configurazione usato da [setup.mjs](setup.mjs). Contiene una selezione di esempio di 14 modelli. Scegli solo i servizi ai quali hai accesso. Il modulo non cerca account sulla macchina e non va eseguito da solo.

| Se hai accesso a | Argomento di installazione | Dove ottenere la credenziale |
| --- | --- | --- |
| OpenRouter per DeepSeek Flash e Pro | `openrouter` | [Chiavi OpenRouter](https://openrouter.ai/settings/keys) |
| DeepSeek API diretta | `deepseek` | [Chiavi DeepSeek](https://platform.deepseek.com/api_keys) |
| Z.ai GLM Coding Plan | `zai-coding` | [Guida e attivazione del Coding Plan](https://docs.z.ai/devpack/quick-start) |
| GitHub Copilot | `github-copilot` | [Token GitHub a granularità fine](https://github.com/settings/personal-access-tokens/new) con permesso **Copilot Requests** |

**Devo prima configurare OpenCode?** No. È sufficiente avere accesso al servizio scelto e una credenziale adatta. Il setup verifica le credenziali persistenti di Codex Router e chiede quelle mancanti. Non importa i login o i file di configurazione di OpenCode. Per usare DeepSeek solo via OpenRouter basta la chiave OpenRouter.

Per esempio, se usi esclusivamente DeepSeek diretto e Z.ai, sostituisci i comandi `verify` e `install` del percorso B con questi.

```powershell
node .\setup.mjs verify deepseek zai-coding
node .\setup.mjs install deepseek zai-coding
```

Vedi [come il router risolve le credenziali](GUIDA.md#provider-e-credenziali) e [come valutare OpenCode Go e i modelli gratuiti](GUIDA.md#opencode-go-e-modelli-gratuiti). Questi ultimi restano fuori dal profilo di esempio perché la disponibilità cambia spesso.

## Come aggiornare Codex Router

Prima di intervenire, identifica la cartella del router attivo. I comandi di gestione vanno eseguiti lì. La cartella di questa raccolta contiene invece gli script per preparare la copia personalizzata.

### Aggiornare solo il catalogo

Nella copia preparata con il percorso B esegui i comandi seguenti. La prima riga consulta OpenRouter e può essere sostituita con il provider che usi. La seconda ricostruisce il catalogo di Codex. Per aggiungere o mostrare singoli modelli vedi [manutenzione](GUIDA.md#manutenzione).

```powershell
node src/model-discovery.mjs openrouter --refresh
node src/refresh-catalog.mjs
node src/control.mjs picker status
```

Riapri Codex. Il refresh conserva le personalizzazioni del codice e non installa una nuova versione del programma.

### Aggiornare il programma ufficiale

Per un’installazione gestita dal progetto ufficiale, controlla prima lo stato delle modifiche locali. Esegui i comandi dalla directory di installazione in PowerShell.

```powershell
git status --short
.\model-router.ps1 codex update check
```

Se il checkout è pulito e vuoi applicare l’aggiornamento, chiudi Codex ed esegui quanto segue.

```powershell
.\model-router.ps1 codex update
.\model-router.ps1 codex doctor
```

Riapri Codex e verifica il selettore. Se occorre ripristinare la revisione precedente usa `.\model-router.ps1 codex rollback` secondo la [procedura ufficiale](https://github.com/duolahypercho/codex-router/blob/main/docs/INSTALL.md#update-and-rollback).

### Aggiornare la copia personalizzata

La ricetta blocca una revisione per rendere riproducibili le modifiche. Ripetere `prepare` usa il commit fissato in `setup.mjs`. Aggiornare la raccolta da GitHub lascia invariato il servizio già installato.

1. Conserva una copia privata della configurazione e delle modifiche locali. Annota revisione, provider e modelli visibili.
2. In una copia di lavoro della raccolta confronta la nuova revisione con quella fissata. Se la adotti, aggiorna il riferimento in `setup.mjs` e adegua [customize.mjs](customize.mjs), [profile.mjs](profile.mjs) e i test dove necessario.
3. Prova la nuova ricetta in una directory inesistente, da una console PowerShell separata aperta nella cartella della ricetta.

```powershell
$env:ROUTER_LAB_DIR = Join-Path $env:LOCALAPPDATA ('codex-router-test-' + [guid]::NewGuid())
node .\setup.mjs prepare
node .\setup.mjs verify
```

Questa prova lascia attivo il servizio precedente. **Non usare `install` per migrare un profilo esistente.** La nuova directory separa i sorgenti, ma lo stato di Codex è condiviso. La ricetta non automatizza il passaggio tra revisioni. Prepara un piano di migrazione e ripristino specifico per l’installazione, senza forzare l’aggiornamento sui file personalizzati.

## Aggiornamento consigliato con un agente AI

Per un router personalizzato consiglio di far confrontare le revisioni a un agente AI con accesso locale al checkout. Le due skill del progetto hanno compiti diversi.

- [`codex-router`](https://github.com/duolahypercho/codex-router/blob/8549189105c64d22a0503c37bb73316a22edfbcb/skills/codex-router/SKILL.md) descrive come Codex espone gli strumenti ai modelli esterni e come verificare le chiamate agli strumenti dell’app.
- [`repo-maintainer`](https://github.com/duolahypercho/codex-router/blob/8549189105c64d22a0503c37bb73316a22edfbcb/.agents/skills/repo-maintainer/SKILL.md) guida il confronto delle modifiche, l’analisi delle dipendenze e la scelta dei test.

Apri il checkout del router come area di lavoro. Se l’agente non trova le skill, indicagli i percorsi `skills/codex-router/SKILL.md` e `.agents/skills/repo-maintainer/SKILL.md` nel checkout. Puoi usare questa richiesta.

> Usa le skill `codex-router` e `repo-maintainer`. Identifica il tipo di installazione e confronta la revisione attiva con quella ufficiale proposta. Elenca le personalizzazioni da conservare. Non leggere né stampare i valori delle credenziali. Prepara e verifica l’aggiornamento in una copia separata. Controlla provider, selettore, identità dei modelli, caricamento differito MCP, routing OpenRouter e monitor della cache. Mostrami i test eseguiti, i limiti e il piano di ripristino. Prima di sostituire il servizio attivo chiedimi conferma. Dopo il passaggio esegui la diagnostica e confronta il catalogo con quello iniziale.

## Approfondimenti

- [Guida operativa](GUIDA.md) · [Continuità senza credito OpenAI](CONTINUITA-SENZA-CREDITO-OPENAI.md) per routing, strumenti MCP, costi, diagnosi e rimozione.
- **Livello `Max` mancante nella GUI di Codex Desktop:** se sui modelli esterni (es. DeepSeek o GLM) vedi solo **Light** e **High**, abilita **`Max`** in **Settings → General → Available reasoning levels** (vedi [livelli di ragionamento in Codex Desktop](GUIDA.md#livelli-di-ragionamento-in-codex-desktop)).
- [Configurazione facoltativa di OpenCode](GUIDA.md#opencode-facoltativo) e [DeepSeek Harness Desktop](GUIDA.md#deepseek-harness-desktop-facoltativo).
- [Licenza del progetto originale](LICENSE-upstream.txt).
