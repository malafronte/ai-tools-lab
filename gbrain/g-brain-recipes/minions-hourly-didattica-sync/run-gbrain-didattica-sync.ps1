#requires -Version 5.1
<#
  run-gbrain-didattica-sync.ps1 — runner del sync orario didattica via Minions.
  ---------------------------------------------------------------------------
  Sottopone un job Minion `import` della cartella didattica e lo esegue INLINE (--follow).
  Idempotente (content_hash salta gli unchanged). Logga in ~/.gbrain/minion-sync.log.

  Progettato per essere lanciato ogni ora dal Task Scheduler (register-gbrain-minion-sync.ps1).
#>
[CmdletBinding()]
param(
    # Cartella sorgente della didattica (SEMANTICA: sotto il profilo utente).
    [string]$DidatticaDir = (Join-Path $env:USERPROFILE 'gbrain-md\didattica'),
    [string]$Source       = 'didattica'   # nome della source registrata (per --source esplicito)
)

$ErrorActionPreference = 'Continue'
$gbrain = Join-Path $env:USERPROFILE '.bun\bin\gbrain.exe'
$env:GBRAIN_HOME = $env:USERPROFILE
$env:PATH       = (Join-Path $env:USERPROFILE '.bun\bin') + ';' + $env:PATH
$env:OLLAMA_HOST = 'http://127.0.0.1:11434'
# Mappa la chiave DeepSeek se manca (Task Scheduler non vede DEEPSEEK_API_KEY Process-level)
if (-not $env:DEEPSEEK_API_KEY -and $env:OPENCODE_GO_API_KEY) { $env:DEEPSEEK_API_KEY = $env:OPENCODE_GO_API_KEY }

$logDir  = Join-Path $env:USERPROFILE '.gbrain'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
$logFile = Join-Path $logDir ('minion-sync-' + (Get-Date -Format 'yyyyMMdd') + '.log')
function Log([string]$m) { Add-Content $logFile ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }

Log "===== didattica minion-sync start ====="
if (-not (Test-Path $gbrain)) { Log "ABORT: gbrain.exe non trovato ($gbrain)"; return }
if (-not (Test-Path $DidatticaDir)) { Log "ABORT: cartella didattica non trovata ($DidatticaDir)"; return }

# JSON-safe path: forward slash (Windows le accetta, evita escaping backslash)
$dirFwd = $DidatticaDir -replace '\\','/'
$params = '{"dir":"' + $dirFwd + '"}'
Log "submit import dir=$dirFwd (inline --follow)"

# Job Minion `import` eseguito inline (worker breve, niente daemon da mantenere).
# Per la variante "worker persistente", vedi start-gbrain-worker.ps1 + rimuovi --follow.
& $gbrain jobs submit import --params $params --follow 2>&1 |
    Select-Object -First 40 | ForEach-Object { Log ("  " + $_) }

Log "===== didattica minion-sync end =====`n"
