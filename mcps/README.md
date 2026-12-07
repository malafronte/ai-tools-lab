# mcpctl — gestione centralizzata dei server MCP (opencode + Claude Code + Codex + DeepSeek Harness)

Meccanismo a livello utente per disabilitare/riabilitare i server MCP nei client
supportati, mantenendo le configurazioni originali intatte.
I server disattivati **non consumano contesto** e **non mostrano errori** nei client.

> **Cosa è un server MCP e come si configura**: vedi [`introduzione-mcp.md`](introduzione-mcp.md).
> **I server usati in questo laboratorio, con repo e descrizione**: vedi [`server-installati.md`](server-installati.md).
> **Quanto pesano in token**: vedi [`CONTEXT-TOKENS.md`](CONTEXT-TOKENS.md).

## Perché esiste

Misurando il peso reale (agosto 2026), otto server MCP combinati iniettavano
**~55.900 token** nel contesto del modello (dettagli in `CONTEXT-TOKENS.md`). Con
un solo server attivo il consumo scende a ~9.000 token.

Inoltre i meccanismi di disabilitazione vanno usati con criterio:

- **opencode**: `enabled: false` per server funziona ed è il modo corretto.
- **Claude Code**: `disabledMcpServers` è per-progetto e **non ha effetto sui server
  configurati a scope user** (issue GitHub #78314), ed è affetto da bug noti
  (#44026, #11370: i tool dei server "disabilitati" possono comunque essere caricati).
  Il modo affidabile è **rimuovere/ri-registrare** il server via CLI ufficiale.

> ⚠️ **Lezione imparata**: un wrapper che fa uscire subito il processo (senza
> handshake MCP) genera nel client l'errore `MCP error -32000: Connection closed`.
> Per questo il meccanismo NON usa wrapper: usa i meccanismi nativi dei client.

## Come funziona

`mcpctl` gestisce lo stato di ogni server **per client**, senza wrapper:

| Client | Disabilitato | Abilitato |
|---|---|---|
| opencode | `enabled: false` nel config (il server non viene avviato) | `enabled: true` |
| Claude Code | `claude mcp remove -s user <nome>` (sparisce dalla lista) | `claude mcp add-json -s user <nome>` |
| Codex | `enabled = false` nella tabella `[mcp_servers.<nome>]` di `~/.codex/config.toml` | `enabled = true` |
| DeepSeek Harness | `disabled: true` sull'entry `@deepseek-ai/dsh-mcp-client` nel patch del profilo desktop | `disabled: false` |

Le **definizioni pulite** di ogni server (comando, args, env con credenziali locali)
vivono in `servers\<nome>.json` — nella cartella locale dell'utente, **mai nel repo**
(qui c'è solo `servers\fal-ai.example.json` come template).

Risultato:

- server disattivato in opencode → non parte → 0 tool, 0 token, nessun errore;
- server disattivato in Claude Code → non esiste nella lista → 0 tool, 0 token,
  nessun errore;
- server disattivato in Codex → la voce resta nel TOML con `enabled = false`;
- server disattivato in DeepSeek Harness → l'entry resta nel patch YAML con
  `disabled: true`;
- `mcpctl enable` ripristina tutto senza toccare il resto del config.

## Architettura

```
mcps/                          ← questa cartella (copiarla dove si preferisce,
│                                es. ~/.config/mcp/)
├── mcpctl.ps1                → comando di gestione (status / enable / disable / add)
├── mcpctl.cmd                → shim opzionale nel PATH che lancia mcpctl.ps1
├── mcp-tokens.ps1            → misuratore del peso in token di ogni server
├── servers\
│   └── fal-ai.example.json   → template di definizione server (niente segreti nel repo)
├── introduzione-mcp.md       → cos'è un server MCP + configurazione nei client
├── server-installati.md      → i server usati, con repo GitHub e descrizione
└── CONTEXT-TOKENS.md         → misura del peso in token di ogni server
```

Tutti gli script sono **portabili**: usano `$PSScriptRoot` e `$env:USERPROFILE`,
nessun percorso assoluto hardcoded. Localmente la cartella contiene anche i file
`servers\<nome>.json` con le definizioni reali (e le credenziali) dei server.

## Configurazioni gestite

| Client | File |
|---|---|
| opencode | `~/.config/opencode/opencode.json` |
| Claude Code | `~/.claude.json` + CLI `claude mcp` |
| Codex | `~/.codex/config.toml` |
| DeepSeek Harness | `~/.dsh/profiles/desktop/cordis.patch.yml` |

Per DeepSeek Harness il profilo predefinito è `desktop`; è possibile cambiarlo
con la variabile d'ambiente `DSH_PROFILE`.

## Installazione (da zero, su una macchina qualsiasi)

### 1. Copiare la cartella

```powershell
Copy-Item -Recurse ".\mcps" "$env:USERPROFILE\.config\mcp"
```

(La cartella di destinazione è un esempio: gli script funzionano da ovunque.)

### 2. Registrare i server esistenti

Per ogni server stdio già configurato, salvare la definizione pulita in
`servers\<nome>.json` (serve soprattutto al ripristino in Claude Code). Formato:

```json
{
  "type": "stdio",
  "command": "npx",
  "args": ["-y", "pkg-mio-server"],
  "env": {}
}
```

E in `opencode.json` il server va dichiarato con `"enabled": false` per partire
disattivo.

### 3. Registrare un nuovo server (raccomandato)

```powershell
mcpctl add mio-server npx -y pkg-mio-server
```

Registra il server nei client scelti, **disattivo**, e salva la definizione in
`servers\mio-server.json` (per Claude/Codex). Per attivarlo:

```powershell
mcpctl enable mio-server
```

### 4. Shim nel PATH (opzionale, per usare `mcpctl` da terminale)

Creare `C:\Users\TUO-UTENTE\.local\bin\mcpctl.cmd` (cartella già nel PATH) con:

```bat
@echo off
pwsh -NoProfile -ExecutionPolicy Bypass -File "C:\Users\TUO-UTENTE\.config\mcp\mcpctl.ps1" %*
```

> ⚠️ **Salvare il file come ASCII con fine riga CRLF** (nessun carattere accentato
> o em-dash nei commenti). cmd.exe, quando gira con codepage multi-byte (UTF-8 65001
> o DBCS), può misparsare i file `.cmd`/`.bat` che contengono caratteri non ASCII o
> fine riga LF: il parser "slitta" e tenta di eseguire un frammento della riga di
> commento — da qui errori tipo `'m' is not recognized as an internal or external
> command` prima dell'output. Il comando funziona comunque, ma il warning resta
> a ogni invocazione.

Aprire un nuovo terminale e verificare con `mcpctl status`.

### 5. Server http (es. fal-ai)

```powershell
Copy-Item ".\servers\fal-ai.example.json" "$env:USERPROFILE\.config\mcp\servers\fal-ai.json"
# poi sostituire YOUR_FAL_KEY con la propria chiave
```

## Uso

```powershell
mcpctl status                                      # stato su tutti i client
mcpctl status -Clients opencode                    # stato solo su opencode
mcpctl status -Clients codex,dsh                   # stato su Codex e DeepSeek Harness
mcpctl enable <nome>                               # attiva su tutti i client
mcpctl enable <nome> -Clients claude               # attiva SOLO su Claude Code
mcpctl disable <nome> -Clients opencode            # disattiva SOLO su opencode
mcpctl enable open-design -Clients codex,dsh       # attiva OpenDesign su Codex e DSH
mcpctl enable --all -Clients opencode,claude
mcpctl add <nome> <cmd> [arg]                      # registra su tutti i client (disattivo)
mcpctl add <nome> <cmd> [arg] -Clients opencode
```

### Parametro `-Clients`

Seleziona su quali **client** agire (i tool che espongono gli MCP):

| Client | Config | Meccanismo attivo/disattivo |
|---|---|---|
| `opencode` | `~/.config/opencode/opencode.json` | `enabled: true/false` nel config |
| `claude` | `~/.claude.json` | `claude mcp remove` / `add-json` |
| `codex` | `~/.codex/config.toml` | `enabled: true/false` nella tabella `[mcp_servers.<nome>]` |
| `deepseek-harness` | `~/.dsh/profiles/desktop/cordis.patch.yml` | `disabled: true/false` sull'entry MCP |

- **Default**: tutti i client conosciuti.
- **Più client**: `-Clients opencode,claude` oppure `-Clients opencode -Clients claude`.
- **Alias**: `dsh` e `deepseek` sono equivalenti a `deepseek-harness`.
- **Sconosciuto**: errore con l'elenco dei client disponibili.
- **Codex**: i server interni `node_repl`, `cua_repl`, `codex_app` e
  `code-review` sono esclusi di proposito; non vanno rimossi dal gestore.

Esempio: `mcpctl enable obs -Clients claude` → `obs` viene registrato solo in
Claude Code: **attivo lì, spento in opencode**, senza toccare altri config.

### Estensione a un nuovo client

In `mcpctl.ps1`:

1. aggiungere il client a `$KnownClients` e a `$ClientAliases`;
2. implementare `Get-<Client>ServerNames` / `Get-<Client>EnabledState` /
   `Set-<Client>Enabled` e registrarle negli switch di `add`/`enable`/`disable`/
   `Get-ClientState`/`Show-Status`;
3. se il client ha un formato di definizione proprio, aggiungere anche
   `Add-<Client>Server`.

### Nota sui tempi di applicazione

- **opencode**: i cambi di config richiedono il riavvio di opencode
  (la config si legge all'avvio).
- **Claude Code**: i cambi valgono per le nuove sessioni.
- **Codex**: i cambi valgono per le nuove sessioni; `codex mcp get <nome>`
  conferma lo stato.
- **DeepSeek Harness**: con HMR attivo il patch viene ricaricato; altrimenti
  riavvia l'app. Il profilo gestito è `desktop` (o `DSH_PROFILE`).

## OpenDesign in DeepSeek Harness

Nel profilo `desktop` è installata l'entry MCP di OpenDesign:

```text
~/.dsh/profiles/desktop/cordis.patch.yml
```

L'entry si chiama `mcp-open-design`, è attiva (`disabled: false`) e usa il runtime
Node stabile di OpenDesign (più affidabile del wrapper Electron in questo
contesto).

La voce deve stare dentro un blocco `insert:`:

```yaml
- insert:
    - id: mcp-open-design
      disabled: false
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: open-design
        # ...
```

Un patch con solo `id` viene interpretato come override di un entry già
esistente: se l'id non esiste, il loader lo scarta con
`patch: entry "..." not found`.

Nel profilo attuale gli args del server sono:

```yaml
args:
  - '...\daemon-cli.mjs'
  - 'mcp'
  - '--daemon-url'
  - 'http://127.0.0.1:60833'
```

Il `--daemon-url` esplicito è necessario nel sandbox DSH: il discovery via
named pipe (`OD_SIDECAR_CLIENT_ENDPOINT`) può restare bloccato e il processo MCP
non risponde. Con l'URL HTTP esplicito l'handshake e `tools/list` funzionano.
Non impostare `OD_SIDECAR_CLIENT_ENDPOINT` in questa entry.

Attenzione: l'entry da sola non basta. Il plugin client deve essere installato
come dipendenza del profilo, altrimenti il loader non lo risolve e nella UI
compare solo `mcp-resources`. Verifica:

```powershell
dsh plugin --profile desktop list --depth 0 |
  Select-String "dsh-mcp-client"
```

Se manca:

```powershell
dsh plugin --profile desktop add @deepseek-ai/dsh-mcp-client@0.2.0-rc.2 --save-exact
```

Sulla macchina attuale è stato necessario aggiungere
`--config.minimumReleaseAge=0` perché il lockfile esistente conteneva
`dshmarket@1.66.39`, troppo recente per la policy supply-chain di pnpm.

Per gestire l'entry:

```powershell
mcpctl status -Clients dsh
mcpctl disable open-design -Clients dsh
mcpctl enable open-design -Clients dsh
```

L'entry contiene `serverName: open-design`, quindi i tool esposti a DSH avranno
nome `mcp__open-design__<tool>`. Se DSH non ha HMR attivo, riavvia l'app dopo il
cambio.

## Estensibilità a nuovi server

**Sì, il meccanismo è pienamente estendibile.**

### Server stdio (comando locale) — caso più comune

```powershell
mcpctl add nome-servizio comando-reale [argomenti...]
```

Lo script si occupa di tutto: registra nei client scelti (disattivo) e salva la
definizione per Claude/Codex. Poi
basta `mcpctl enable nome-servizio`.

Nessun limite al numero di server: ognuno ha solo bisogno della propria definizione
in `servers\<nome>.json` quando lo si vuole attivare in Claude Code.

### Server http (URL remoto)

1. Salvare la definizione in `~\.config\mcp\servers\<nome>.json`
   (formato: `{"type":"http","url":"...","headers":{...}}`);
2. In opencode: aggiungere il server in `opencode.json` come `"type": "remote"`;
3. `mcpctl enable <nome>` / `mcpctl disable <nome>`.

## Sicurezza

- **Il repo NON contiene segreti**: chiavi API, token e password vivono solo nei
  file locali (`servers\<nome>.json`, `opencode.json`, `~/.claude.json`), mai
  committati.
- Gli script non contengono percorsi assoluti personali: usano `$PSScriptRoot` e
  `$env:USERPROFILE`.
- **Regola pratica**: prima di ogni modifica manuale a `~/.claude.json`, fare un
  backup (`Copy-Item ~/.claude.json ~/.claude.json.bak`). Il file contiene stato
  interno di Claude Code e una riscrittura sbagliata lo corrompe.
- `mcpctl` crea automaticamente un backup timestampato di `~/.codex/config.toml`
  e del patch DSH prima di modificarli.

## Verifica rapida

```powershell
# 1) stato
mcpctl status

# 2) Claude Code vede solo i server attivi, senza errori
claude mcp list    # → solo i server abilitati risultano Connected

# 3) Codex: stato di un server
codex mcp get open-design

# 4) DeepSeek Harness: entry MCP nel patch del profilo desktop
Select-String -Path "$env:USERPROFILE\.dsh\profiles\desktop\cordis.patch.yml" `
  -Pattern 'dsh-mcp-client','serverName','disabled' -Context 1,2

# 5) peso nel contesto (solo opencode)
pwsh -NoProfile -File <percorso>\mcp-tokens.ps1
```

> `mcp-tokens.ps1` misura la configurazione opencode; Codex e DSH caricano i
> tool nel proprio runtime, quindi il peso va verificato nel client corrispondente.
