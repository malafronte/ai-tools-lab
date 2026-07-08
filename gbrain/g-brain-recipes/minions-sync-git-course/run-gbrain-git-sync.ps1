#requires -Version 5.1
<#
  run-gbrain-git-sync.ps1 — sync incrementale (git-aware) di un CORSO sotto versioning.
  ---------------------------------------------------------------------------
  Usa la CLI `gbrain sync --source <id> --repo <path>` (git diff -> importa solo i cambiati)
  + `gbrain embed --stale`. TESTATO su Windows (funziona).

  Perché CLI e non il job Minion `sync`/`shell`?
    - job built-in `sync`: su Windows targetta il repo DI DEFAULT del brain; ignora il repo
      per-source (test: "No repo path specified").
    - job `shell`: su Windows fallisce (bun e' processo Windows, non vede /bin/sh di MSYS;
      test: "uv_spawn '/bin/sh'").
  => Su Windows il path git-aware testato e' la CLI lanciata da Task Scheduler (questo script).
  Alternativa Minions-nativa (Windows): job `import` (idempotente, git-agnostic) — vedi README.

  Uso (manuale o via Task Scheduler):
    powershell -ExecutionPolicy Bypass -File run-gbrain-git-sync.ps1
    powershell -ExecutionPolicy Bypass -File run-gbrain-git-sync.ps1 -SourceId sistemi -Repo C:\path\corso
#>
[CmdletBinding()]
param(
    [string]$SourceId = 'corso-so',                       # source git-versionata
    [string]$Repo,                                        # default: ~/gbrain-md/<SourceId>
    [switch]$ImportFallback                               # usa import (idempotente) invece di sync
)
$ErrorActionPreference = 'Continue'
$gbrain = Join-Path $env:USERPROFILE '.bun\bin\gbrain.exe'
$env:GBRAIN_HOME = $env:USERPROFILE
$env:PATH       = (Join-Path $env:USERPROFILE '.bun\bin') + ';' + $env:PATH
$env:OLLAMA_HOST = 'http://127.0.0.1:11434'
if (-not $env:DEEPSEEK_API_KEY -and $env:OPENCODE_GO_API_KEY) { $env:DEEPSEEK_API_KEY = $env:OPENCODE_GO_API_KEY }
if (-not (Test-Path $gbrain)) { throw "gbrain.exe non trovato ($gbrain)." }
if (-not $Repo) { $Repo = Join-Path $env:USERPROFILE "gbrain-md\$SourceId" }
$repoFwd = $Repo -replace '\\','/'   # JSON/CLI-safe

$logDir = Join-Path $env:USERPROFILE '.gbrain'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
$log    = Join-Path $logDir ('git-sync-' + (Get-Date -Format 'yyyyMMdd') + '.log')
function Log([string]$m) { Add-Content $log ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }

Log "===== git-sync start  source=$SourceId repo=$repoFwd fallback=$ImportFallback ====="
if (-not (Test-Path (Join-Path $Repo '.git'))) { Log "WARN: $Repo non e' un repo git -> uso import"; $ImportFallback = $true }

if ($ImportFallback) {
    # Minions-nativo su Windows: import idempotente (git-agnostic, salta gli unchanged)
    $params = '{"dir":"' + $repoFwd + '"}'
    Log "import (fallback) $params"
    & $gbrain jobs submit import --params $params --follow 2>&1 | Select-Object -First 30 | ForEach-Object { Log "  $_" }
} else {
    # git-aware (CLI, testato): git diff -> solo i cambiati + embed stale
    Log "gbrain sync --source $SourceId --repo $repoFwd"
    & $gbrain sync --source $SourceId --repo $repoFwd 2>&1 | Select-Object -First 30 | ForEach-Object { Log "  $_" }
    Log "gbrain embed --stale"
    & $gbrain embed --stale 2>&1 | Select-Object -Last 5 | ForEach-Object { Log "  $_" }
}
Log "===== git-sync end =====`n"
Write-Host "Sync done. Log: $log"
