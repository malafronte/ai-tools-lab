# mcpctl — gestione centralizzata dei server MCP (opencode + Claude Code)

Meccanismo a livello utente per disabilitare/riabilitare i server MCP in **entrambi**
i tool (opencode e Claude Code), mantenendo le configurazioni originali intatte.
I server disattivati **non consumano contesto** e **non mostrano errori** nei client.

> **Cosa è un server MCP e come si configura**: vedi [`introduzione-mcp.md`](introduzione-mcp.md).
> **I server usati in questo laboratorio, con repo e descrizione**: vedi [`server-installati.md`](server-installati.md).
> **Quanto pesano in token**: vedi [`CONTEXT-TOKENS.md`](CONTEXT-TOKENS.md).

## Perché esiste

Misurando il peso reale, otto server MCP combinati iniettano **~55.900 token** nel
contesto del modello (dettagli in `CONTEXT-TOKENS.md`). Con un solo server attivo
il consumo crolla a ~9.000 token.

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

Le **definizioni pulite** di ogni server (comando, args, env con credenziali locali)
vivono in `servers\<nome>.json` — nella cartella locale dell'utente, **mai nel repo**
(qui c'è solo `servers\fal-ai.example.json` come template).

Risultato:

- server disattivato in opencode → non parte → 0 tool, 0 token, nessun errore;
- server disattivato in Claude Code → non esiste nella lista → 0 tool, 0 token,
  nessun errore;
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
├── introduzione-mcp.md       → cos'è un server MCP + configurazione in entrambi i tool
├── server-installati.md      → i server usati, con repo GitHub e descrizione
└── CONTEXT-TOKENS.md         → misura del peso in token di ogni server
```

Tutti gli script sono **portabili**: usano `$PSScriptRoot` e `$env:USERPROFILE`,
nessun percorso assoluto hardcoded. Localmente la cartella contiene anche i file
`servers\<nome>.json` con le definizioni reali (e le credenziali) dei server.

## Installazione (da zero, su una macchina qualsiasi)

### 1. Copiare la cartella

```powershell
Copy-Item -Recurse ".\mcps" "$env:USERPROFILE\.config\mcp"
```

(La cartella di destinazione è un esempio: gli script funzionano da ovunque.)

### 2. Registrare i server esistenti

Per ogni server stdio già configurato, salvare la definizione pulita in
`servers\<nome>.json` (per il ripristino in Claude Code). Formato:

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

Registra il server in entrambi i tool, **disattivo**, e salva la definizione in
`servers\mio-server.json`. Per attivarlo:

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
mcpctl status                              # stato su tutti i client
mcpctl status -Clients opencode            # stato solo su opencode
mcpctl enable <nome>                       # attiva su tutti i client
mcpctl enable <nome> -Clients claude       # attiva SOLO su Claude Code
mcpctl disable <nome> -Clients opencode    # disattiva SOLO su opencode
mcpctl enable --all -Clients opencode,claude
mcpctl add <nome> <cmd> [arg]              # registra su tutti i client (disattivo)
mcpctl add <nome> <cmd> [arg] -Clients opencode
```

### Parametro `-Clients`

Seleziona su quali **client** agire (i tool che espongono gli MCP):

| Client | Config | Meccanismo attivo/disattivo |
|---|---|---|
| `opencode` | `~/.config/opencode/opencode.json` | `enabled: true/false` nel config |
| `claude` | `~/.claude.json` | `claude mcp remove` / `add-json` |
| `codex` | — (non ancora implementato) | riconosciuto ma ignorato |

- **Default**: tutti i client conosciuti.
- **Più client**: `-Clients opencode,claude` oppure `-Clients opencode -Clients claude`.
- **Sconosciuto**: errore con l'elenco dei client disponibili.
- **Non implementato** (es. `codex`): warning e client ignorato.

Esempio: `mcpctl enable obs -Clients claude` → `obs` viene registrato solo in
Claude Code: **attivo lì, spento in opencode**, senza toccare altri config.

### Estensione a un nuovo client (es. codex)

In `mcpctl.ps1`:

1. spostare `"codex"` da `$NotImplementedClients` a `$KnownClients`;
2. implementare `Get-CodexServerNames` / `Get-CodexEnabledState` / `Set-CodexEnabled`
   (config: `~/.codex/config.toml` o equivalente);
3. registrarle negli switch di `add`/`enable`/`disable`/`Get-ClientState`/`Show-Status`.

### Nota sui tempi di applicazione

- **opencode**: i cambi di config richiedono il riavvio di opencode
  (la config si legge all'avvio).
- **Claude Code**: i cambi valgono per le nuove sessioni.

## Estensibilità a nuovi server

**Sì, il meccanismo è pienamente estendibile.**

### Server stdio (comando locale) — caso più comune

```powershell
mcpctl add nome-servizio comando-reale [argomenti...]
```

Lo script si occupa di tutto: registra in opencode (disattivo) e in Claude Code
(`claude mcp add-json -s user`) e salva la definizione per il ripristino. Poi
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

## Verifica rapida

```powershell
# 1) stato
mcpctl status

# 2) Claude Code vede solo i server attivi, senza errori
claude mcp list    # → solo i server abilitati risultano Connected

# 3) peso nel contesto
pwsh -NoProfile -File <percorso>\mcp-tokens.ps1
```
