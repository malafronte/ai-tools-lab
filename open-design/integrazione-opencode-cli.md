# Integrazione OpenCode CLI in OpenDesign

Questa pagina descrive il problema che impediva a OpenDesign di usare la CLI
**OpenCode 2.x** e la soluzione adottata.

## 1. Sintomo

Il test dell'agent OpenCode in OpenDesign falliva con:

```text
Impossibile avviare OpenCode: exit 1
ERRORS
Unrecognized flag: --dir in command opencode run
Unrecognized flag: --pure in command opencode run
```

La CLI installata era OpenCode **2.0.32**, mentre OpenDesign 0.25.0 costruiva
il comando secondo il contratto di OpenCode **1.18.x**.

## 2. Causa

OpenDesign invocava:

```text
opencode run --format json --dir <cwd> --pure --title <title> ...
opencode models --verbose
```

OpenCode 2.x ha rimosso o cambiato questi flag:

| Flag / comportamento | OpenCode 1.x | OpenCode 2.x |
|---|---|---|
| `--dir <cwd>` | supportato | rimosso; si usa la working directory del processo |
| `--pure` | supportato | rimosso |
| `models --verbose` | supportato | rimosso; `models` restituisce già l'elenco |
| `--dangerously-skip-permissions` | supportato | sostituito da `--auto` |
| `--variant <v>` | flag separato | variante nel modello: `model#v` |

Il problema non era quindi nel server MCP né nel daemon: il comando OpenCode
veniva rifiutato prima ancora di contattare il modello.

## 3. Soluzione: shim di compatibilità

È stato creato un piccolo eseguibile che riceve l'invocazione v1 di OpenDesign,
la traduce nel contratto v2 e delega tutto alla CLI OpenCode reale.

Sorgente:

```text
open-design/shim/opencode-cli-v2-shim.ts
```

Eseguibile installato:

```text
C:\Users\genna\.local\bin\opencode-cli.exe
```

### Traduzione dei flag

| Ricevuto da OpenDesign | Azione dello shim |
|---|---|
| `--dir <path>` | imposta la working directory del processo figlio e rimuove il flag |
| `--pure` | rimosso |
| `models --verbose` | esegue `models` senza `--verbose` |
| `--dangerously-skip-permissions` | sostituito con `--auto` |
| `--variant <v>` | trasformato in `model#v` sul valore di `-m` |
| nessun `--auto` | aggiunge `--auto`, perché OpenDesign non usa una TUI interattiva |

`--auto` approva i permessi non esplicitamente negati: è il comportamento
necessario quando OpenDesign pilota l'agent senza una TUI. Non usare lo shim
come sostituto della CLI interattiva se si vogliono prompt di conferma.

Lo shim non consuma il prompt: stdin, stdout, stderr ed exit code vengono
ereditati dal processo OpenCode reale. Questo mantiene compatibili:

- il prompt inviato via stdin;
- lo stream JSON `--format json`;
- gli eventi `step_start`, `text`, `tool_use`, `step_finish`, `error`;
- l'ID di sessione usato da OpenDesign per riprendere una conversazione.

## 4. Come OpenDesign sceglie l'eseguibile

OpenDesign cerca prima `opencode-cli` e poi `opencode` nel `PATH`. In questa
macchina:

- lo shim si chiama `opencode-cli.exe`;
- si trova in `C:\Users\genna\.local\bin`;
- quella directory precede `C:\Users\genna\.bun\bin` nel `PATH`;
- quindi OpenDesign seleziona automaticamente lo shim.

La configurazione attuale può quindi funzionare anche senza una voce esplicita
in `app-config.json`.

### Override esplicito (opzionale)

Se il `PATH` cambia, si può forzare il percorso con il meccanismo nativo
`OPENCODE_BIN` di OpenDesign:

```json
{
  "agentCliEnv": {
    "opencode": {
      "OPENCODE_BIN": "C:\\Users\\genna\\.local\\bin\\opencode-cli.exe"
    }
  }
}
```

File:

```text
%APPDATA%\Open Design\namespaces\release-stable-win\data\app-config.json
```

La UI di OpenDesign può riscrivere `app-config.json`: se la voce `agentCliEnv`
sparisce, il fallback via `PATH` continua a funzionare. In alternativa si può
ricreare la voce e riavviare l'app.

## 5. Modello corretto

Durante il primo test la CLI segnalava anche:

```text
Model unavailable: deepseek/deepseek-v4.1-flash
```

Il modello era sbagliato per OpenCode 2.x. La configurazione corretta è:

```text
opencode-go/deepseek-v4.1-flash
```

Motivo:

- `deepseek/deepseek-v4.1-flash` puntava al provider DeepSeek diretto e usava
  una chiave ambiente non valida;
- `opencode-go/deepseek-v4.1-flash` usa l'account **OpenCode Go** già
  configurato nella CLI.

La configurazione dell'agent è in:

```json
"agentModels": {
  "opencode": {
    "model": "opencode-go/deepseek-v4.1-flash"
  }
}
```

### UI con modello vecchio in memoria

Se si modifica `app-config.json` mentre OpenDesign è aperto, la UI può
continuare a inviare il modello precedente. I log mostrano in quel caso:

```text
-m deepseek/deepseek-v4.1-flash
```

Anche se la config su disco è già corretta, il test della UI continua a fallire
finché la finestra non viene ricaricata.

Rimedio:

1. premere `Ctrl+R` nella finestra di OpenDesign; oppure
2. chiudere completamente l'app dalla tray e riaprirla; oppure
3. selezionare a mano `opencode-go/deepseek-v4.1-flash` nel model picker.

Le sessioni già avviate conservano il modello con cui sono nate: per una prova
pulita usare una nuova chat/sessione.

## 6. Build e installazione dello shim

Prerequisito: **Bun** installato.

Dalla radice del repository:

```powershell
bun build --compile `
  --outfile "$env:USERPROFILE\.local\bin\opencode-cli.exe" `
  .\open-design\shim\opencode-cli-v2-shim.ts
```

L'eseguibile prodotto è autonomo e contiene il runtime Bun; per questo è
abbastanza grande (circa 90–100 MB). Non richiede che Bun sia nel `PATH` al
momento dell'esecuzione.

Se la CLI reale non è raggiungibile come `opencode.exe` nel `PATH`, impostare:

```powershell
$env:OPENCODE_REAL_BIN = "C:\percorso\alla\cli\opencode.exe"
```

Se esiste già un eseguibile, conviene conservarne una copia prima di
sovrascriverlo.

## 7. Verifica manuale

```powershell
$shim = "$env:USERPROFILE\.local\bin\opencode-cli.exe"

& $shim --version
# atteso: opencode v2.0.32

& $shim models --verbose
# atteso: elenco modelli, nessun errore "Unrecognized flag: --verbose"

& $shim run --help
# atteso: help di OpenCode v2 + riga di compatibilità
# --dangerously-skip-permissions
```

Prova di esecuzione con i flag che OpenDesign usava:

```powershell
$tmp = Join-Path $env:TEMP "opencode-shim-test"
New-Item -ItemType Directory -Force $tmp | Out-Null

"Rispondi solo OK" | & $shim run `
  --format json `
  --dir $tmp `
  --pure `
  --dangerously-skip-permissions `
  -m opencode-go/deepseek-v4.1-flash `
  --title "Shim probe"
```

L'output atteso è uno stream JSON con eventi OpenCode e, in caso di successo,
un evento `text` con la risposta.

## 8. Verifica dal daemon OpenDesign

Il test dell'agent può essere invocato direttamente, senza passare dalla UI:

```powershell
$body = @{
  mode = "agent"
  agentId = "opencode"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "http://127.0.0.1:60833/api/test/connection" `
  -ContentType "application/json" `
  -Body $body
```

Risposta attesa:

```json
{
  "ok": true,
  "kind": "success",
  "model": "opencode-go/deepseek-v4.1-flash",
  "agentName": "OpenCode",
  "sample": "ok"
}
```

Il campo `diagnostics.binaryPath` deve puntare a
`C:\Users\genna\.local\bin\opencode-cli.exe`.

## 9. Log utili

Log del daemon OpenDesign:

```text
%APPDATA%\Open Design\namespaces\release-stable-win\logs\daemon\latest.log
```

Log della CLI OpenCode:

```text
%USERPROFILE%\.local\share\opencode\log\opencode.log
```

Nei log OpenCode si possono verificare gli argomenti effettivi:

```powershell
Select-String `
  -Path "$env:USERPROFILE\.local\share\opencode\log\opencode.log" `
  -Pattern 'message="cli starting"'
```

La voce corretta contiene:

```text
"run","--auto","--format","json","-m","opencode-go/deepseek-v4.1-flash"
```

## 10. Perché non è una patch dell'app

Lo shim è esterno al bundle Electron:

- OpenDesign non viene modificato;
- un aggiornamento dell'app non cancella lo shim;
- la configurazione passa dal punto di override previsto (`OPENCODE_BIN` o
  `PATH`);
- se OpenDesign aggiungerà il supporto nativo a OpenCode v2, lo shim potrà
  essere rimosso e `OPENCODE_BIN` riportato alla CLI reale.

È comunque un **adattatore di compatibilità**, non supporto nativo: va
mantenuto quando cambia il contratto della CLI o di OpenDesign.
