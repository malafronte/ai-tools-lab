# Installazione del profilo AI Tools Lab su Windows

[Torna alla pagina introduttiva](README.md) · [Provider e credenziali](GUIDA.md#provider-e-credenziali) · [Aggiornamenti](README.md#come-aggiornare-codex-router)

Il punto di partenza è [Codex Router 0.6.0 alla revisione verificata](https://github.com/duolahypercho/codex-router/tree/8549189105c64d22a0503c37bb73316a22edfbcb). [setup.mjs](setup.mjs) (nella cartella `ai-tools-lab\codex-router`) scarica il progetto MIT, controlla il commit e applica modifiche mirate in un checkout separato. Non richiede un account condiviso. Ogni utente collega i propri servizi.

**Ambito** — Windows, Codex App o CLI e un profilo di nuova installazione. OpenCode è facoltativo. Chi ha già un router può eseguire `prepare` e `verify` in una cartella nuova. L’installazione rileva uno stato preesistente nella directory standard e si ferma prima di sostituirlo.

## 1. Prerequisiti

- Git, Node.js 24 LTS consigliato (minimo del progetto 22.19), npm e [uv](https://docs.astral.sh/uv/).
- Windows PowerShell con modalità FullLanguage e autorizzazione per Add-Type. Una console PowerShell 7 è adatta per lanciare i comandi.
- Codex già installato e inizializzato. Aprilo almeno una volta per creare la configurazione e verificare il catalogo nativo.
- Una credenziale valida per ogni [servizio scelto](GUIDA.md#provider-e-credenziali) al momento dell’installazione. I test isolati non la richiedono.

```powershell
git --version
node --version
npm.cmd --version
uv --version
powershell.exe -NoProfile -Command '$ExecutionContext.SessionState.LanguageMode'
```

Lavora dalla cartella `codex-router` di questa raccolta. Leggi [setup.mjs](setup.mjs) e [customize.mjs](customize.mjs) prima dell’esecuzione. Come per ogni gateway, i messaggi, gli allegati e i risultati degli strumenti possono raggiungere il provider scelto.

## 2. Preparare e verificare

```powershell
# Dalla cartella della ricetta (ai-tools-lab\codex-router)
node .\setup.mjs prepare
node .\setup.mjs verify
```

**prepare** inizializza una directory nuova in `$env:LOCALAPPDATA\codex-router-lab`, scarica la revisione fissata, controlla i punti di modifica ed esegue `npm ci --omit=dev` nel checkout. Richiede rete. Il file di blocco delle dipendenze rimane quello del progetto. Ripetendo il comando sulla stessa revisione si reinstallano le dipendenze npm. Le modifiche inattese ai file personalizzati interrompono la procedura.

Per scegliere la destinazione imposta `$env:ROUTER_LAB_DIR` prima di prepare e conserva lo stesso valore per tutte le fasi. Scegli una cartella ancora inesistente, fuori dal repository. La destinazione dei sorgenti e lo stato del servizio sono separati.

**verify** imposta una home temporanea per i test, valida i profili, controlla la sintassi dei moduli modificati e prova sessione, cache, flussi e failover. Stampa il percorso temporaneo, i test passati e gli identificatori convalidati. Non installa il servizio, non richiede chiavi e non prova l’accesso commerciale. Per controllare una selezione ridotta usa `node .\setup.mjs verify openrouter`.

## 3. Scegliere i provider

| Argomento | Modelli proposti | Credenziale |
| --- | --- | --- |
| `openrouter` | Flash Latest, Flash 1214, Pro Latest, Pro 0813 | Chiave OpenRouter con credito e accesso agli endpoint scelti |
| `deepseek` | DeepSeek V4 Pro, V4.1 Flash | Chiave API DeepSeek diretta |
| `zai-coding` | GLM-5.3, GLM-5.3 Flash, GLM-5.4 | Chiave del Coding Plan |
| `github-copilot` | MAI Code 2, MAI Code 2 Flash, MAI Code 1.1 Flash, GPT-6 Luna, GPT-5.6 Luna | Token GitHub compatibile con Copilot Requests e piano abilitato |

Le 14 voci in [profile.mjs](profile.mjs) rappresentano una selezione di esempio. Alcune fanno parte del registro originale, altre vengono aggiunte come modelli utente. Accesso, quote, versioni e limiti possono variare. Verifica le condizioni del tuo piano per l’uso in client di terze parti. Per OpenCode Go e i modelli gratuiti consulta la [procedura separata](GUIDA.md#opencode-go-e-modelli-gratuiti). Nessun server MCP personale viene installato.

## 4. Installare una sola volta

Chiudi Codex e conserva una copia privata di `$HOME\.codex\config.toml`, se presente. Mantieni aperta una console interattiva ordinaria. Scegli **una** delle varianti.

Solo il profilo OpenRouter con i quattro DeepSeek, opzione predefinita

```powershell
# Dalla cartella della ricetta (ai-tools-lab\codex-router)
node .\setup.mjs install openrouter
```

Tutti e quattro i provider, se hai già i relativi accessi

```powershell
# Dalla cartella della ricetta (ai-tools-lab\codex-router)
node .\setup.mjs install openrouter deepseek zai-coding github-copilot
```

Puoi anche indicare un sottoinsieme, ad esempio `install deepseek zai-coding`. Lo script controlla l’eventuale configurazione esistente, crea lo stato del profilo, registra i modelli scelti e chiede le credenziali mancanti tramite il prompt protetto di Codex Router. Non incollare token nel codice, nei parametri della console o in file di questa raccolta.

La fase finale richiama il setup originale con target Codex e senza icona di sistema. Usa le dipendenze locali, prepara LiteLLM in `.venv`, configura l’integrazione Codex e il servizio Windows, esegue la diagnostica e crea il primo pannello. Il servizio usa normalmente le porte locali 4200–4203. Tieni i listener sul loopback.

Se interrompi l’inserimento delle credenziali, riprendi con lo stesso comando, stessi provider e stesso ordine. Il marcatore `lab-profile.json` (scritto nella directory di stato `$HOME\.codex\codex-router` o `$env:CODEX_HOME\codex-router`) evita la sostituzione di un profilo diverso. L’installazione può aver scritto una parte dello stato anche in caso di interruzione. Per cambiare la selezione dopo l’installazione usa i comandi di gestione descritti nella [guida operativa](GUIDA.md).

## 5. Controllare il risultato

```powershell
# Directory di installazione di Codex Router (dove si trova la cartella src\)
$Router = if ($env:ROUTER_LAB_DIR) { $env:ROUTER_LAB_DIR } else { Join-Path $env:LOCALAPPDATA 'codex-router-lab' }
Set-Location $Router
node src/doctor.mjs
node src/control.mjs picker status
node src/control.mjs cache
Start-Process (Join-Path $HOME '.codex\codex-router\cache-monitor.html')
```

Con `CODEX_HOME` personalizzata cerca il pannello nella sottocartella `codex-router` di quella home. Chiudi e riapri Codex. Seleziona un modello esterno. Per OpenRouter cerca **DeepSeek Flash Latest (OpenRouter)**. Il modello nativo predefinito resta una scelta del client.

> **Nota sui livelli di ragionamento in Codex Desktop:** per impostazione predefinita l’interfaccia di Codex Desktop nasconde il livello **`Max`**, quindi sui modelli DeepSeek e Z.ai GLM (scala `low` / `high` / `max`) compaiono solo **Light** e **High**. Per abilitarlo, apri **Settings → General → Available reasoning levels** e spunta **Max** (dettagli in [GUIDA.md](GUIDA.md#livelli-di-ragionamento-in-codex-desktop)).

Un primo messaggio al modello è una prova reale e può essere fatturato. Per verificare la cache invia un seguito nella stessa chat, aggiorna il pannello e confronta le righe con [OpenRouter Activity](https://openrouter.ai/activity). Se il saldo non è disponibile il pannello mostra un trattino.

## File e limiti

La tabella seguente elenca le risorse presenti nella cartella della ricetta (`ai-tools-lab\codex-router`).

| Risorsa | Uso |
| --- | --- |
| [GUIDA.md](GUIDA.md) | Cartelle e script, OpenCode, routing, strumenti, monitoraggio, manutenzione, rimozione |
| [CONTINUITA-SENZA-CREDITO-OPENAI.md](CONTINUITA-SENZA-CREDITO-OPENAI.md) | Blocco da quota OpenAI esaurita, `auth-mode`, `auto-review-fallback`, `native-redirect` e livello `Max` |
| [opencode.example.json](opencode.example.json) | Frammento facoltativo del provider OpenRouter per OpenCode |
| [dsh-openrouter.mjs](dsh-openrouter.mjs) | [Configurazione facoltativa di DSH Desktop](GUIDA.md#deepseek-harness-desktop-facoltativo) |
| [modules](modules/) | Regola Flash e Pro e telemetria del forwarder |
| [tests](tests/) | Test da eseguire nel checkout preparato tramite `verify` |
| [Licenza del progetto originale](LICENSE-upstream.txt) | Riferimento MIT per il codice di Codex Router |

La ricetta è legata a una revisione per rendere prevedibili le modifiche. I normali aggiornamenti del catalogo mantengono il comportamento. Per una versione diversa del programma è necessario convalidare gli adattamenti su una nuova copia. Nessun aggiornamento automatico del sorgente viene configurato.

Verifica svolta su Windows con una copia pubblica pulita, preparazione ripetuta, profilo minimo e completo. L’installazione del servizio e le generazioni con credenziali proprie restano verifiche da effettuare nell’ambiente di destinazione.
