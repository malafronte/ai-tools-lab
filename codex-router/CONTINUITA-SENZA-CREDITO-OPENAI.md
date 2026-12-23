# Continuità in Codex Desktop senza credito OpenAI

Questa guida spiega perché **Codex Desktop** può smettere di accettare prompt anche sui modelli esterni quando la quota settimanale o il credito OpenAI sono esauriti, e come configurare **Codex Router** per continuare a lavorare in modo pulito e reversibile.

## 1. Perché Codex Desktop si blocca anche sui modelli esterni

Quando il limite ChatGPT/OpenAI raggiunge il 100%, il blocco può dipendere da tre fattori distinti:

1. **Modalità collegata al login OpenAI:** finché Codex usa il provider autenticato con ChatGPT, l'app controlla la quota dell'account e può disabilitare l'invio di prompt a livello di interfaccia anche quando è selezionato un modello esterno.
2. **Revisore automatico `codex-auto-review` (*Approve for me*):** anche in una chat gestita da un modello esterno, le approvazioni automatiche chiamano il modello nascosto nativo `codex-auto-review`, che consuma una quota ChatGPT separata e si ferma quando il piano è esaurito.
3. **Richieste residue verso slug GPT nativi:** vecchie sessioni o chiamate dirette su modelli GPT nativi continuano a puntare al percorso OpenAI finché non vengono deviate verso un modello esterno.

## 2. Panoramica delle funzionalità di Codex Router

Tutte le impostazioni seguenti non modificano né cancellano le credenziali ChatGPT (`$HOME\.codex\auth.json`) e sono completamente reversibili.

| Funzionalità | Scopo | Effetto e limiti |
| --- | --- | --- |
| **`auth-mode`** (*Use without OpenAI login*) | Passa temporaneamente Codex al provider locale `codex-router` (salvando uno snapshot esatto della configurazione precedente). | Scollega l'app dal controllo quota di ChatGPT e ripubblica i modelli esterni nel selettore nativo tramite `native-aliases.json` (in `$HOME\.codex\codex-router\` o `$env:CODEX_HOME\codex-router\`). Finché è attivo, modelli GPT nativi, barra di utilizzo ChatGPT e task Cloud non sono disponibili. |
| **`auto-review-fallback`** | Imposta un modello esterno instradato per le approvazioni automatiche (*Approve for me*) quando `codex-auto-review` rifiuta per quota esaurita. | Non cambia il modello della chat e non riscrive mai un `deny` di sicurezza o un errore di policy. Torna automaticamente al revisore nativo appena quest'ultimo risponde di nuovo. Può restare **sempre attivo**. |
| **`native-redirect`** | Devia verso un modello esterno ogni turno GPT nativo non associato che raggiunge il router. | Indipendente da `auth-mode` e da `failover`. Utile per evitare errori di quota su chat aperte in precedenza su modelli GPT nativi. |
| **`subagents` (`v2`)** | Promuove a `multi_agent_version: "v2"` specifiche rotte esterne nel catalogo locale. | Permette ai modelli esterni scelti dall'operatore di usare `spawn_agent`, `wait_agent` e `interrupt_agent` (orchestrazione multi-agente senza consumo OpenAI). |
| **`failover`** | Instradamento automatico verso un altro modello esterno abilitato in caso di esaurimento quota (`402` / `429` lungo) prima dell'avvio della risposta. | Attivo di default tra modelli esterni instradati. Non usa il piano ChatGPT come fallback. |

## 3. Come attivare e aprire il pannello amministrativo di Codex Router

Codex Router offre due interfacce locali: il **Control Center desktop** (lettura e scrittura) e il **pannello browser** (sola lettura).

### A. Control Center desktop (Electron + icona tray, lettura e scrittura)

Su Windows, il Control Center desktop è un'app Electron con icona nell'area di notifica che richiede **Node.js 22.19+** (non richiede Rust). Se non è ancora stato compilato e installato, esegui dalla directory di installazione di Codex Router: `$env:LOCALAPPDATA\codex-router` per l'installazione ufficiale, oppure `$env:LOCALAPPDATA\codex-router-lab` (`$env:ROUTER_LAB_DIR`) se hai usato il profilo AI Tools Lab (vedi [Dove si trovano cartelle e script](GUIDA.md#dove-si-trovano-cartelle-e-script)):

```powershell
# Sostituisci con $env:LOCALAPPDATA\codex-router-lab (o $env:ROUTER_LAB_DIR) per il profilo AI Tools Lab
Set-Location (Join-Path $env:LOCALAPPDATA 'codex-router')
.\scripts\build-electron-companion.ps1
.\codex-router.ps1 tray install
```

- L'installazione registra l'avvio automatico tramite Task Scheduler. Su Windows 11 l'icona può trovarsi nel menu `^` vicino all'orologio: fai clic sinistro e scegli **Open Control Center** (chiudere la finestra non arresta la tray; usa **Quit Codex Router** dal menu dell'icona per chiudere tutto).
- La barra laterale del Control Center desktop espone 8 sezioni: **Dashboard**, **Usage**, **Status**, **Models**, **Local**, **Harness**, **Context Manager** e **Settings**. Non esiste una scheda `Connections`: i provider connessi si gestiscono nella parte alta della sezione **Models**.
- Gestione del servizio tray:

```powershell
.\codex-router.ps1 tray status
.\codex-router.ps1 tray start
.\codex-router.ps1 tray stop
.\codex-router.ps1 tray restart
.\codex-router.ps1 tray uninstall
```

Su **macOS / Linux**:

```sh
./scripts/build-electron-companion.sh
./bin/model-router-tray
```

### B. Pannello browser (sola lettura, nessuna compilazione)

Se non vuoi compilare l'app desktop, puoi aprire subito la dashboard nel browser dal router già avviato:

```powershell
# Windows — installazione ufficiale (usa codex-router-lab / $env:ROUTER_LAB_DIR per il profilo AI Tools Lab)
Set-Location (Join-Path $env:LOCALAPPDATA 'codex-router')
.\codex-router.ps1 panel
```

```sh
# macOS / Linux
./bin/panel
```

> **Nota di sicurezza:** il pannello browser è **di sola lettura** per scelta progettuale (non permette di salvare chiavi o modificare impostazioni). L'URL include la capability locale del router (visibile solo passando `--print`): trattalo come una password e non condividerlo in chat o screenshot.

### Dove trovare ogni controllo (CLI vs Control Center desktop vs Pannello browser)

| Controllo | CLI (`control.mjs` / `./bin/control`) | Control Center desktop | Pannello browser |
| --- | :---: | :---: | :---: |
| **`auth-mode`** (*Use without OpenAI login*) | Sì | **No** (solo CLI) | Sola lettura (**Connections → Use without OpenAI login**) |
| **`subagents`** (singolo modello + effort) | Sì | **Sì** (**Models** → espandi modello → **Subagents** / **Thinking**) | Sola lettura (**Models → Subagent models**) |
| **`subagents mode`** (`proven` / `selected` / `all`) | Sì | **No** (solo CLI) | Sola lettura (**Models → Subagent models**) |
| **`auto-review-fallback`** | Sì | **No** (solo CLI) | Non mostrato |
| **`native-redirect`** | Sì | **No** (solo CLI) | Non mostrato |
| **`model-set`** | Sì | **No** (solo CLI) | Non mostrato |
| **`signed-routing`** (*Use Router with ChatGPT*) | Sì | **Sì** (**Settings → Codex routing → Use Router with ChatGPT**) | Sola lettura (**Connections**) |

> **Nota sull'interfaccia:** nel Control Center desktop, in **Settings → Codex routing** sono presenti soltanto **Use Router with ChatGPT** (`signed-routing`) e **Share ChatGPT subscription** (`chatgpt-session`); `auth-mode` non è esposto nell'app Electron ed è gestibile solo da CLI. Per i subagenti non esiste una sezione in **Settings**: occorre espandere la riga del singolo modello in **Models** per attivare/disattivare lo switch **Subagents** e scegliere l'effort (**Thinking**).

## 4. Istruzioni da command line

Sostituisci `<modello-esterno>` con uno slug abilitato e funzionante nel tuo catalogo (per esempio `deepseek/deepseek-v4.1-flash`).

### Windows (PowerShell)

```powershell
# Installazione ufficiale (usa codex-router-lab / $env:ROUTER_LAB_DIR per il profilo AI Tools Lab)
$Router = Join-Path $env:LOCALAPPDATA 'codex-router'
$Control = Join-Path $Router 'src\control.mjs'

# --- Modalità senza login OpenAI (auth-mode) ---
node $Control auth-mode on
node $Control auth-mode off

# Cambiare modello attivo in modalità senza login OpenAI
node $Control model-set deepseek/deepseek-v4.1-flash

# --- Fallback revisore automatico (auto-review-fallback) ---
node $Control auto-review-fallback set deepseek/deepseek-v4.1-flash
node $Control auto-review-fallback status
node $Control auto-review-fallback clear

# --- Deviazione turni GPT nativi (native-redirect) ---
node $Control native-redirect set deepseek/deepseek-v4.1-flash
node $Control native-redirect status
node $Control native-redirect clear

# --- Subagenti v2 su modelli esterni (opzionale) ---
node $Control subagents set deepseek/deepseek-v4.1-flash on
node $Control subagents set deepseek/deepseek-v4.1-flash off
node $Control subagents mode proven
```

### macOS / Linux

```sh
# --- Modalità senza login OpenAI (auth-mode) ---
./bin/control auth-mode on
./bin/control auth-mode off
./bin/control model-set deepseek/deepseek-v4.1-flash

# --- Fallback revisore automatico (auto-review-fallback) ---
./bin/control auto-review-fallback set deepseek/deepseek-v4.1-flash
./bin/control auto-review-fallback status
./bin/control auto-review-fallback clear

# --- Deviazione turni GPT nativi (native-redirect) ---
./bin/control native-redirect set deepseek/deepseek-v4.1-flash
./bin/control native-redirect status
./bin/control native-redirect clear

# --- Subagenti v2 su modelli esterni (opzionale) ---
./bin/control subagents set deepseek/deepseek-v4.1-flash on
./bin/control subagents set deepseek/deepseek-v4.1-flash off
./bin/control subagents mode proven
```

> **Importante:** dopo `auth-mode on`, `auth-mode off` o una modifica a `subagents`, **chiudi completamente e riapri Codex Desktop** affinché ricarichi `$HOME\.codex\config.toml` e il catalogo `$HOME\.codex\codex-router\merged-models.json` (o gli equivalenti in `$env:CODEX_HOME`).

## 5. Procedura rapida: esaurimento crediti e ripristino

I comandi seguenti usano la variabile `$Control` definita nella [sezione 4](#windows-powershell) (che punta a `<directory-di-installazione>\src\control.mjs`).

### Quando la quota OpenAI è esaurita

1. Imposta `auto-review-fallback` (basta una volta; puoi lasciarlo attivo anche dopo il reset):
   `node $Control auto-review-fallback set deepseek/deepseek-v4.1-flash`
2. *(Opzionale)* Imposta `native-redirect` se hai vecchie chat su modelli GPT nativi:
   `node $Control native-redirect set deepseek/deepseek-v4.1-flash`
3. Attiva la modalità senza login OpenAI (gestibile solo da CLI):
   `node $Control auth-mode on`.
4. Se necessario, seleziona il modello desiderato con `node $Control model-set deepseek/deepseek-v4.1-flash`.
5. **Chiudi completamente e riapri Codex Desktop.**

### Quando la quota OpenAI si resetta

1. Disattiva la modalità senza login OpenAI (gestibile solo da CLI):
   `node $Control auth-mode off`.
2. Disattiva `native-redirect` se vuoi tornare a inviare i modelli GPT nativi a OpenAI:
   `node $Control native-redirect clear`
3. Lascia pure attivo `auto-review-fallback` (tornerà automaticamente a usare `codex-auto-review` di OpenAI finché c'è quota) oppure rimuovilo con `node $Control auto-review-fallback clear`.
4. **Chiudi completamente e riapri Codex Desktop.**

## 6. Livello `Max` nascosto in Codex Desktop (solo `Light` e `High`)

Se nella GUI di Codex Desktop i modelli esterni mostrano solo **Light** e **High** (per esempio DeepSeek V4.1 Flash, DeepSeek V4 Pro, Z.ai GLM-5.3 / GLM-5.4) mentre in Codex CLI è visibile anche `max`, non è un limite di Codex Router né del catalogo (`merged-models.json` e `codex app-server` espongono già la scala completa, ad esempio `low` / `high` / `max` su DeepSeek e GLM, oppure `low` / `medium` / `high` / `xhigh` / `max` sui modelli Copilot).

Codex Desktop filtra lato interfaccia i livelli di ragionamento con un insieme predefinito che esclude `Max` (oltre a `Minimal` e `None`). Per renderlo visibile in tutte le chat senza modificare Codex Router:

1. Apri **Settings → General → Available reasoning levels** in Codex Desktop.
2. Abilita la spunta su **`Max`** (e sugli eventuali altri livelli desiderati).

Per approfondire la gestione di `config.toml` e degli aggiornamenti locali, consulta anche [GUIDA.md](GUIDA.md) e [README.md](README.md).
