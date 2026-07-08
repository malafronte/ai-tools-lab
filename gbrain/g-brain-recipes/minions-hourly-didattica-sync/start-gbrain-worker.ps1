#requires -Version 5.1
<#
  start-gbrain-worker.ps1 — avvia il WORKER Minions persistente (alternativa al --follow).
  ---------------------------------------------------------------------------
  `gbrain jobs supervisor` avvolge `gbrain jobs work` con auto-restart (PID file, backoff,
  exit codes). Con il worker attivo, il runner può sottoporre job SENZA --follow e il worker
  li claiming asincroni. Solo Postgres (gbrain su pglite: rifiutato).

  Comandi del supervisore (esponi a mano se serve):
    gbrain jobs supervisor start --detach --json     -> ritorna PID
    gbrain jobs supervisor status --json             -> liveness
    gbrain jobs supervisor stop                      -> graceful stop

  Uso:
    powershell -ExecutionPolicy Bypass -File start-gbrain-worker.ps1            # foreground (Ctrl-C stop)
    powershell -ExecutionPolicy Bypass -File start-gbrain-worker.ps1 -Detach    # detached
#>
[CmdletBinding()]
param(
    [switch]$Detach,
    [int]$Concurrency = 2,
    [int]$Nice = 10   # abbassa priorità CPU: non resta affamato il tuo lavoro interattivo
)
$ErrorActionPreference = 'Stop'
$gbrain = Join-Path $env:USERPROFILE '.bun\bin\gbrain.exe'
$env:GBRAIN_HOME = $env:USERPROFILE
$env:PATH       = (Join-Path $env:USERPROFILE '.bun\bin') + ';' + $env:PATH
if (-not (Test-Path $gbrain)) { throw "gbrain.exe non trovato ($gbrain)." }

if ($Detach) {
    Write-Host "Avvio supervisore detached (concurrency=$Concurrency, nice=$Nice)..."
    & $gbrain jobs supervisor start --detach --json
    Write-Host "Stato: gbrain jobs supervisor status --json"
    Write-Host "Stop:  gbrain jobs supervisor stop"
} else {
    Write-Host "Avvio supervisore in foreground (Ctrl-C per stoppare). concurrency=$Concurrency, nice=$Nice"
    & $gbrain jobs supervisor --concurrency $Concurrency --nice $Nice
}
