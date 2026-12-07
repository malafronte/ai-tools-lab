# OpenDesign — documentazione locale

Documentazione del setup **OpenDesign 0.25.0** su Windows 11, con:

- OpenDesign Desktop e daemon locale;
- integrazione dell'agent CLI **OpenCode 2.x** tramite uno shim di compatibilità;
- uso di **OpenCode Go** come provider API OpenAI-compatible, tramite proxy locale;
- server MCP di OpenDesign e integrazione con altri client.

Questa cartella raccoglie sia la documentazione operativa sia il sorgente dello
shim. Non modifica il bundle dell'app: tutte le personalizzazioni passano da
configurazione esterna e da un eseguibile dedicato.

## Indice

| Documento | Contenuto |
|---|---|
| [funzionalita.md](funzionalita.md) | Cosa fa OpenDesign: progetti, artefatti, run, design system, skill, plugin, MCP e cloud |
| [integrazione-opencode-cli.md](integrazione-opencode-cli.md) | Perché OpenCode v2 non funzionava e come è stato risolto con lo shim |
| [integrazione-opencode-api.md](integrazione-opencode-api.md) | Uso di OpenCode Go come provider API nativo tramite proxy locale |
| [configurazione.md](configurazione.md) | Percorsi, file di configurazione, porte, variabili e comandi di riavvio |
| [troubleshooting.md](troubleshooting.md) | Errori ricorrenti e relative verifiche |
| [changelog.md](changelog.md) | Cronologia delle modifiche fatte |
| [shim/README.md](shim/README.md) | Note tecniche e build dello shim OpenCode v2 |
| [shim/opencode-cli-v2-shim.ts](shim/opencode-cli-v2-shim.ts) | Sorgente TypeScript dello shim |

## Stato attuale

| Componente | Valore |
|---|---|
| OpenDesign | `0.25.0` |
| Daemon OpenDesign | `http://127.0.0.1:60833` |
| Server MCP OpenDesign | `open-design 0.2.0`, 22 tool |
| OpenCode CLI | `2.0.32` |
| Shim OpenCode | `C:\Users\genna\.local\bin\opencode-cli.exe` |
| Modello agent OpenCode | `opencode-go/deepseek-v4.1-flash` |
| Proxy OpenCode Go | `http://127.0.0.1:8787/v1` |
| Modello provider API | `deepseek-v4.1-flash` |

## Avvio rapido

### Proxy API OpenCode Go

Il proxy **non parte automaticamente**:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass `
  -File "$env:USERPROFILE\.local\bin\opendesign-go-proxy.ps1" status

pwsh -NoProfile -ExecutionPolicy Bypass `
  -File "$env:USERPROFILE\.local\bin\opendesign-go-proxy.ps1" start
```

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:8787/health
```

### Verifica dello shim OpenCode

```powershell
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" --version
& "$env:USERPROFILE\.local\bin\opencode-cli.exe" models --verbose
```

L'output atteso della versione è `opencode v2.0.32`.

### Verifica del daemon OpenDesign

```powershell
Invoke-RestMethod http://127.0.0.1:60833/api/health
```

## Nota importante sui modelli

OpenDesign distingue due percorsi:

- **Agent CLI OpenCode**: usa il modello con il prefisso del provider OpenCode,
  ad esempio `opencode-go/deepseek-v4.1-flash`.
- **Provider API OpenAI-compatible**: usa il nome del modello accettato
  dall'endpoint, ad esempio `deepseek-v4.1-flash` verso il proxy locale.

Non sono lo stesso identificatore e non vanno confusi. I dettagli sono in
[integrazione-opencode-cli.md](integrazione-opencode-cli.md) e
[integrazione-opencode-api.md](integrazione-opencode-api.md).

## Sicurezza

- Non inserire API key, token o file `auth.json` in questa cartella.
- Il proxy inoltra l'header `Authorization` ricevuto: la chiave resta nella
  configurazione del client, non nel proxy.
- I log possono contenere frammenti di risposte o identificatori di sessione:
  controllarli prima di condividerli.
