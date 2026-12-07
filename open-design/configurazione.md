# Configurazione locale

Riferimento dei percorsi, dei file e dei comandi usati dal setup OpenDesign su
questa macchina.

## 1. Percorsi principali

| Elemento | Percorso |
|---|---|
| Installazione OpenDesign | `C:\Users\genna\AppData\Local\Programs\Open Design` |
| Configurazione app | `%APPDATA%\Open Design\namespaces\release-stable-win\data\app-config.json` |
| Log daemon | `%APPDATA%\Open Design\namespaces\release-stable-win\logs\daemon\latest.log` |
| Log desktop | `%APPDATA%\Open Design\namespaces\release-stable-win\logs\desktop\latest.log` |
| Dati utente | `%APPDATA%\Open Design\namespaces\release-stable-win\user-data` |
| Shim OpenCode | `%USERPROFILE%\.local\bin\opencode-cli.exe` |
| Sorgente shim | `open-design\shim\opencode-cli-v2-shim.ts` |
| Config OpenCode | `%USERPROFILE%\.config\opencode` |
| Auth OpenCode | `%USERPROFILE%\.local\share\opencode\auth.json` |
| Log OpenCode | `%USERPROFILE%\.local\share\opencode\log\opencode.log` |
| Proxy API | `%USERPROFILE%\.local\bin\opendesign-go-proxy.mjs` |
| Controllo proxy | `%USERPROFILE%\.local\bin\opendesign-go-proxy.ps1` |
| Log proxy | `%LOCALAPPDATA%\OpenDesign-GoProxy\proxy.log` |

## 2. Configurazione OpenDesign

File:

```text
%APPDATA%\Open Design\namespaces\release-stable-win\data\app-config.json
```

Campi rilevanti per questo setup:

```json
{
  "agentId": "opencode",
  "agentModels": {
    "opencode": {
      "model": "opencode-go/deepseek-v4.1-flash"
    }
  }
}
```

### `agentCliEnv` e `OPENCODE_BIN`

`OPENCODE_BIN` è il meccanismo con cui OpenDesign può sovrascrivere l'eseguibile
dell'agent OpenCode. La forma è:

```json
{
  "agentCliEnv": {
    "opencode": {
      "OPENCODE_BIN": "C:\\Users\\genna\\.local\\bin\\opencode-cli.exe"
    }
  }
}
```

Questa voce è **opzionale** in questa macchina: lo shim si chiama
`opencode-cli.exe` ed è in una directory del `PATH` che precede
`C:\Users\genna\.bun\bin`, quindi OpenDesign lo trova come `opencode-cli`.

Se la UI riscrive `app-config.json` e rimuove `agentCliEnv`, il funzionamento
può continuare via `PATH`. Se il `PATH` cambia, ricreare la voce e riavviare
l'app.

### Modello agent

Il modello corretto per la CLI è:

```text
opencode-go/deepseek-v4.1-flash
```

Non usare `deepseek/deepseek-v4.1-flash` con questa configurazione: punta al
provider DeepSeek diretto e la chiave ambiente non è valida.

## 3. Porte e URL

| Servizio | URL / porta |
|---|---|
| Daemon OpenDesign | `http://127.0.0.1:60833` |
| Health daemon | `http://127.0.0.1:60833/api/health` |
| MCP install-info | `http://127.0.0.1:60833/api/mcp/install-info` |
| Proxy OpenCode Go | `http://127.0.0.1:8787/v1` |
| Health proxy | `http://127.0.0.1:8787/health` |
| OpenCode background service | porta dinamica; verificare con `opencode service status` |

La porta `60833` è quella corrente del daemon OpenDesign. Può cambiare dopo un
riavvio: verificarla con:

```powershell
Invoke-RestMethod http://127.0.0.1:60833/api/mcp/install-info
```

## 4. Variabili d'ambiente

| Variabile | Uso |
|---|---|
| `OPENCODE_BIN` | percorso esplicito dell'eseguibile OpenCode per OpenDesign |
| `OPENCODE_REAL_BIN` | percorso della CLI reale usata dallo shim; default `opencode.exe` |
| `OD_DAEMON_URL` | URL del daemon per il server MCP |
| `OD_SIDECAR_CLIENT_ENDPOINT` | named pipe del sidecar OpenDesign |
| `OD_MCP_BOOTSTRAP_COMMAND` | comando per avviare OpenDesign headless |
| `OD_MCP_BOOTSTRAP_ARGS` | argomenti del bootstrap MCP |
| `OD_GO_PROXY_PORT` | porta del proxy OpenCode Go; default `8787` |
| `OD_GO_SESSION_ID` | ID sessione forzato per il proxy |

## 5. Server MCP OpenDesign

Avvio diretto:

```powershell
& "$env:LOCALAPPDATA\Programs\Open Design\Open Design.exe" `
  "$env:LOCALAPPDATA\Programs\Open Design\resources\app\prebundled\daemon\daemon-cli.mjs" `
  mcp `
  --daemon-url http://127.0.0.1:60833
```

Il comando supporta anche:

- discovery tramite named pipe del sidecar;
- `OD_DAEMON_URL`;
- fallback `http://127.0.0.1:7456`.

In un sandbox che blocca le named pipe, il discovery può restare appeso: usare
`--daemon-url` esplicito.

## 6. Riavvio e refresh

### UI OpenDesign

- `Ctrl+R` ricarica la finestra e rilegge la configurazione.
- Se il modello selezionato resta quello vecchio, chiudere completamente
  OpenDesign dalla tray e riaprire.
- Le sessioni già avviate conservano il modello con cui sono state create:
  usare una nuova chat per una verifica pulita.

### OpenCode

```powershell
opencode service status
opencode service restart
```

`opencode service restart` è utile se il server background conserva sessioni
fallite con il vecchio modello. Non è necessario per il normale funzionamento
dello shim.

### Proxy OpenCode Go

```powershell
$ctl = "$env:USERPROFILE\.local\bin\opendesign-go-proxy.ps1"
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl status
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl restart
```

## 7. Verifiche rapide

```powershell
# versione OpenCode
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" --version

# modelli OpenCode (lo shim rimuove --verbose per la CLI v2)
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" models --verbose

# daemon OpenDesign
Invoke-RestMethod http://127.0.0.1:60833/api/health

# proxy
Invoke-RestMethod http://127.0.0.1:8787/health

# stato proxy
pwsh -NoProfile -ExecutionPolicy Bypass `
  -File "$env:USERPROFILE\.local\bin\opendesign-go-proxy.ps1" status
```

## 8. Sicurezza e segreti

- Non salvare API key in `open-design/`.
- Non committare `auth.json`, `app-config.json` con credenziali o log completi.
- Il proxy non memorizza la chiave: inoltra l'header `Authorization`.
- I log del daemon e di OpenCode possono contenere identificatori di sessione,
  frammenti di prompt e output: vanno trattati come dati sensibili.
