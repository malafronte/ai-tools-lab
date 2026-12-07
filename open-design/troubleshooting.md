# Troubleshooting

Errori incontrati durante l'integrazione di OpenCode CLI e del provider API
OpenCode Go in OpenDesign.

## 1. `Unrecognized flag: --dir` / `--pure`

**Sintomo**

```text
Impossibile avviare OpenCode: exit 1
Unrecognized flag: --dir in command opencode run
Unrecognized flag: --pure in command opencode run
```

**Causa**

OpenDesign 0.25.0 invoca OpenCode con il contratto v1; OpenCode 2.x ha rimosso
quei flag.

**Verifica**

```powershell
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" --version
```

Se il comando risponde `opencode v2.0.32`, lo shim è installato. Se OpenDesign
usa ancora la CLI reale, controllare:

```powershell
Get-Command opencode-cli -All
Get-Command opencode -All
```

**Rimedio**

- Assicurarsi che `opencode-cli.exe` sia in una directory del `PATH` prima di
  `.bun\bin`.
- Oppure impostare `agentCliEnv.opencode.OPENCODE_BIN` in `app-config.json`.
- Riavviare o ricaricare OpenDesign.

Dettagli: [integrazione-opencode-cli.md](integrazione-opencode-cli.md).

## 2. `Model unavailable: deepseek/deepseek-v4.1-flash`

**Sintomo**

```text
session failed, model deepseek/deepseek-v4.1-flash unavailable
Model unavailable: deepseek/deepseek-v4.1-flash
```

**Causa**

Il modello non esiste nel catalogo OpenCode 2.x. Inoltre la chiave DeepSeek
diretta può non essere valida.

**Rimedio**

Usare:

```text
opencode-go/deepseek-v4.1-flash
```

e verificare che sia il modello selezionato nella UI, non solo in
`app-config.json`.

## 3. Il test via API passa ma la CLI mostra il modello vecchio

**Sintomo**

Il test del daemon/API restituisce `ok: true`, ma la CLI OpenCode registra:

```text
-m deepseek/deepseek-v4.1-flash
```

**Causa**

La UI di OpenDesign era aperta prima della modifica e conserva in memoria il
vecchio modello. Il test lanciato dalla UI invia esplicitamente quel modello,
scavalcando la configurazione aggiornata.

**Verifica**

Log OpenCode:

```powershell
Select-String `
  -Path "$env:USERPROFILE\.local\share\opencode\log\opencode.log" `
  -Pattern 'message="cli starting"' |
  Select-Object -Last 10
```

Cercare `deepseek/deepseek-v4.1-flash` invece di
`opencode-go/deepseek-v4.1-flash`.

**Rimedio**

- `Ctrl+R` nella finestra di OpenDesign;
- oppure chiusura completa dalla tray e riapertura;
- oppure selezione manuale di `opencode-go/deepseek-v4.1-flash` nel model
  picker;
- usare una nuova chat/sessione.

## 4. `400 Request is missing x-opencode-session`

**Sintomo**

```text
Request is missing x-opencode-session and cannot be routed efficiently
```

**Causa**

OpenDesign sta chiamando direttamente l'endpoint OpenCode Go senza l'header di
sessione richiesto.

**Rimedio**

Usare il proxy locale:

```text
http://127.0.0.1:8787/v1
```

e configurare OpenDesign con quel Base URL. Dettagli:
[integrazione-opencode-api.md](integrazione-opencode-api.md).

## 5. `401` / `Invalid credential` dal proxy

**Sintomo**

```text
[test:provider] openai 127.0.0.1 ... 401 (auth_failed)
Upstream request failed: Invalid credential
```

**Causa**

La API key inoltrata dal provider OpenDesign non è valida o è scaduta.

**Verifica**

- Controllare la chiave nel provider OpenDesign.
- Verificare l'account OpenCode Go nella CLI:

```powershell
opencode auth list
```

- Non copiare la chiave nei log o nella documentazione.

**Rimedio**

Aggiornare la API key nel provider OpenDesign. Il proxy non contiene la chiave
e non va modificato per questo errore.

## 6. `402` / `Insufficient account funds`

**Sintomo**

```text
Upstream request failed: Insufficient account funds
```

**Causa**

Il modello scelto usa un account/provider senza credito.

**Rimedio**

Usare un modello con account attivo, ad esempio
`opencode-go/deepseek-v4.1-flash` per la CLI. Per il provider API, verificare
la chiave e il piano OpenCode Go.

## 7. `Unrecognized flag: --verbose` su `models`

**Sintomo**

```text
Unrecognized flag: --verbose in command opencode models
```

**Causa**

Si sta usando la CLI OpenCode v2 direttamente, senza lo shim, oppure lo shim
non è stato selezionato.

**Rimedio**

Verificare che OpenDesign usi `opencode-cli.exe`; in alternativa eseguire
manualmente:

```powershell
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" models --verbose
```

Lo shim rimuove `--verbose` prima di chiamare la CLI reale.

## 8. Proxy non attivo o porta occupata

**Sintomo**

```text
Proxy non attivo.
Health check non disponibile su http://127.0.0.1:8787/health
```

oppure:

```text
La porta 8787 è occupata dal processo ..., che non è il proxy OpenDesign.
```

**Rimedio**

```powershell
$ctl = "$env:USERPROFILE\.local\bin\opendesign-go-proxy.ps1"

pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl status
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl start
```

Se la porta è occupata da un altro processo, liberarla o cambiare
`OD_GO_PROXY_PORT` e configurare OpenDesign di conseguenza.

## 9. Tool MCP OpenDesign assenti in un altro client

**Sintomo**

Il client vede il server MCP configurato ma non riceve tool
`mcp__open-design__*`, oppure il processo MCP resta appeso.

**Cause possibili**

- discovery tramite named pipe bloccato dal sandbox del client;
- configurazione MCP non caricata dal plugin client;
- daemon OpenDesign non attivo;
- URL del daemon cambiato.

**Verifica**

```powershell
Invoke-RestMethod http://127.0.0.1:60833/api/health
```

Provare il server MCP con URL esplicito:

```powershell
& "$env:LOCALAPPDATA\Programs\Open Design\Open Design.exe" `
  "$env:LOCALAPPDATA\Programs\Open Design\resources\app\prebundled\daemon\daemon-cli.mjs" `
  mcp --daemon-url http://127.0.0.1:60833
```

In un ambiente che blocca le named pipe, `--daemon-url` è necessario.

## 10. OpenDesign aggiornato: configurazione persa

**Sintomo**

Dopo un aggiornamento dell'app il modello o lo shim non vengono più usati.

**Verifica**

- `app-config.json` contiene ancora il modello corretto?
- `opencode-cli.exe` è ancora presente e nel `PATH`?
- l'app ha riscritto `agentCliEnv`?

**Rimedio**

- ricreare `agentCliEnv.opencode.OPENCODE_BIN`;
- oppure verificare che `opencode-cli.exe` sia nel `PATH`;
- riavviare l'app.

Il bundle di OpenDesign non viene modificato, quindi lo shim e il proxy non
devono essere reinstallati dopo un aggiornamento, salvo perdita della
configurazione.

## 11. Log e comandi di diagnostica

```powershell
# OpenDesign daemon
Get-Content "$env:APPDATA\Open Design\namespaces\release-stable-win\logs\daemon\latest.log" -Tail 80

# OpenCode
Get-Content "$env:USERPROFILE\.local\share\opencode\log\opencode.log" -Tail 80

# Proxy
Get-Content "$env:LOCALAPPDATA\OpenDesign-GoProxy\proxy.log" -Tail 80

# Versioni
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" --version
opencode --version
```

## 12. Regola generale

Prima di modificare la configurazione, distinguere sempre:

1. **flag CLI** → shim / versione OpenCode;
2. **modello** → catalogo OpenCode e selezione UI;
3. **autenticazione** → account OpenCode / API key provider;
4. **rete** → proxy, porta, header di sessione;
5. **MCP** → daemon, plugin client, named pipe o URL esplicito.

Sono livelli diversi: un errore di modello non si risolve cambiando il proxy, e
un errore di named pipe non si risolve cambiando il modello.
