#requires -Version 5.1
<#
  gbrain-dream.ps1 — dream cycle (Opzione B: Postgres multi-writer).
  ---------------------------------------------------------------
  Versione PORTABILE (usa $env:USERPROFILE). Copia identica (con path hardcodati
  C:\Users\genna) gira su questa macchina ed è registrata col Task Scheduler.

  NESSUNA kill/restart di un server: postgres gestisce la concorrenza (row-lock +
  advisory lock di gbrain), quindi il dream coesiste con i `gbrain serve` stdio
  dei client (Claude Code, opencode) e con sync/import CLI.
  - 24h guard (marker, scritto solo a SUCCESS) + lock file anti-concorrenza (stale 30 min).
  - gbrain dream + embed --stale via Start-Job (timeout 10 min; backstop task limit 1h).
  Trigger (Task Scheduler, utente corrente, no admin): Daily 17:00 + AtLogOn + StartWhenAvailable.
  Forza re-run: rimuovi ~\.gbrain\dream-last-run.  Log: ~\.gbrain\dream-yyyyMMdd.log.
#>
$ErrorActionPreference = 'Continue'
$GBRAIN      = "$env:USERPROFILE\.bun\bin\gbrain.exe"
$GBRAIN_HOME = $env:USERPROFILE              # PADRE: gbrain aggiunge ".gbrain" da solo
$GDIR        = "$env:USERPROFILE\.gbrain"
$MARKER      = Join-Path $GDIR 'dream-last-run'
$LOCK        = Join-Path $GDIR 'dream.lock'
$LOG         = Join-Path $GDIR ('dream-' + (Get-Date -Format 'yyyyMMdd') + '.log')

function Write-DreamLog([string]$msg) {
    Add-Content -Path $LOG -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg)
}
function Invoke-Timed([string]$Exe, [string[]]$ArgList, [int]$TimeoutSec, [string]$Tag) {
    # Start-Job (non Start-Process+redirect): affidabile anche in host Hidden del Task Scheduler.
    $job = Start-Job -ScriptBlock { param([string]$e, [string[]]$a) & $e @a 2>&1 } -ArgumentList $Exe, $ArgList
    $code = 0
    if (-not (Wait-Job -Job $job -Timeout $TimeoutSec)) {
        Stop-Job -Job $job
        Write-DreamLog ("TIMEOUT {0}s su {1}: job fermato." -f $TimeoutSec, $Tag)
        $code = -1
    } else {
        Write-DreamLog ("{0} completato." -f $Tag)
    }
    Receive-Job -Job $job -Keep -ErrorAction SilentlyContinue |
        Select-Object -First 60 | ForEach-Object { Write-DreamLog ("  {0}" -f $_) }
    Remove-Job -Job $job -Force
    return $code
}

Write-DreamLog "===== dream cycle start (postgres, no server dance) ====="
if (-not (Test-Path $GBRAIN)) { Write-DreamLog "ABORT: gbrain.exe non trovato ($GBRAIN)"; return }

# --- 1. guard 24h ---
if (Test-Path $MARKER) {
    $age = (Get-Date) - (Get-Item $MARKER).LastWriteTime
    if ($age.TotalHours -lt 24) {
        Write-DreamLog ("SKIP: dream completato {0:n1}h fa (< 24h). Niente da fare." -f $age.TotalHours)
        return
    }
}

# --- 2. lock anti-concorrenza (stale 30 min) ---
if (Test-Path $LOCK) {
    $lage = (Get-Date) - (Get-Item $LOCK).LastWriteTime
    if ($lage.TotalMinutes -lt 30) {
        Write-DreamLog ("SKIP: altra istanza dream in corso (lock di {0:n0} min fa)." -f $lage.TotalMinutes)
        return
    }
    Write-DreamLog ("lock stale ({0:n0} min): rimuovo e procedo." -f $lage.TotalMinutes)
    Remove-Item $LOCK -Force -ErrorAction SilentlyContinue
}
Set-Content -Path $LOCK -Value (Get-Date -Format 'o')

try {
    $env:GBRAIN_HOME = $GBRAIN_HOME
    $env:PATH        = "$env:USERPROFILE\.bun\bin;$env:PATH"
    $env:OLLAMA_HOST = 'http://127.0.0.1:11434'
    # DEEPSEEK_API_KEY è solo Process-level; OPENCODE_GO_API_KEY è User-level (persistente)
    # e coincide. La mappiamo se manca, così le fasi LLM del dream usano DeepSeek.
    if (-not $env:DEEPSEEK_API_KEY -and $env:OPENCODE_GO_API_KEY) {
        $env:DEEPSEEK_API_KEY = $env:OPENCODE_GO_API_KEY
    }

    # --- 3. dream + embed (postgres: coesistono con i serve, niente lock da liberare) ---
    [void](Invoke-Timed $GBRAIN @('dream','--json') 600 'dream')
    [void](Invoke-Timed $GBRAIN @('embed','--stale') 600 'embed')

    # --- 4. marker success ---
    Set-Content -Path $MARKER -Value (Get-Date -Format 'o')
    Write-DreamLog "marker aggiornato (success)."
}
finally {
    Remove-Item $LOCK -Force -ErrorAction SilentlyContinue
    Write-DreamLog "===== dream cycle end =====`n"
}
