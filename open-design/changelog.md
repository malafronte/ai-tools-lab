# Changelog delle modifiche

Cronologia delle personalizzazioni fatte per usare OpenDesign con OpenCode e
OpenCode Go.

## 2026-10-18

### OpenDesign e MCP

- Installata/verificata OpenDesign `0.25.0`.
- Verificato il server MCP `open-design 0.2.0` con **22 tool**.
- Integrazione DeepSeek Harness:
  - entry MCP inserita nel profilo `desktop` con la sintassi corretta
    `- insert:`;
  - installata la dipendenza `@deepseek-ai/dsh-mcp-client@0.2.0-rc.2`;
  - risolto il discovery bloccato dal sandbox usando
    `--daemon-url http://127.0.0.1:60833` al posto della named pipe.

### OpenCode CLI

- Rilevato che OpenDesign 0.25.0 usa il contratto OpenCode 1.18.x:
  ```text
  opencode run --format json --dir <cwd> --pure --title <title> ...
  opencode models --verbose
  ```
- Rilevato che OpenCode `2.0.32` rifiuta `--dir`, `--pure` e `--verbose`.
- Creato lo shim `opencode-cli-v2-shim.ts` e compilato in:
  ```text
  C:\Users\genna\.local\bin\opencode-cli.exe
  ```
- Tradotti i flag:
  - `--dir` → working directory del processo;
  - `--pure` → ignorato;
  - `models --verbose` → `models`;
  - `--dangerously-skip-permissions` → `--auto`;
  - `--variant` → `model#variant`;
  - aggiunto `--auto` alle esecuzioni non interattive.
- Configurato OpenDesign per usare lo shim tramite `PATH` (nome
  `opencode-cli.exe`) con fallback opzionale a
  `agentCliEnv.opencode.OPENCODE_BIN`.

### Modello OpenCode

- Sostituito il modello non disponibile:
  ```text
  deepseek/deepseek-v4.1-flash
  ```
  con:
  ```text
  opencode-go/deepseek-v4.1-flash
  ```
- Verificato il funzionamento con l'account OpenCode Go.
- Documentato il problema della UI che conserva in memoria il modello vecchio:
  serve `Ctrl+R`, selezione manuale o riavvio completo.

### Provider API OpenCode Go

- Confermato il proxy locale:
  ```text
  http://127.0.0.1:8787/v1
  ```
- Verificato l'upstream:
  ```text
  https://opencode.ai/inference/go/openai/v1
  ```
- Risolto l'errore `Request is missing x-opencode-session`: il proxy aggiunge
  l'header di sessione e mantiene un ID stabile.
- Configurato il provider API di OpenDesign con modello
  `deepseek-v4.1-flash`.
- Verificato il test provider con risposta `200` e catalogo di 37 modelli.
- Il proxy non parte automaticamente: viene controllato manualmente con
  `opendesign-go-proxy.ps1` (`start`, `stop`, `restart`, `status`).

### Documentazione

- Creata la cartella `open-design/` con:
  - panoramica e stato del setup;
  - funzionalità di OpenDesign;
  - integrazione OpenCode CLI v2;
  - integrazione provider API OpenCode Go;
  - configurazione locale;
  - troubleshooting;
  - questo changelog;
  - sorgente e note dello shim.

## Note

- Non è stato modificato il bundle di OpenDesign.
- Le modifiche a `app-config.json` possono essere sovrascritte dalla UI: lo
  shim nel `PATH` resta il fallback.
- Le API key non sono state salvate nella documentazione.
