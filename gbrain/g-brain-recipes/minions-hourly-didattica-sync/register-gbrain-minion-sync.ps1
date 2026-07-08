#requires -Version 5.1
<#
  register-gbrain-minion-sync.ps1 — registra il task 'gbrain-didattica-sync'.
  ---------------------------------------------------------------------------
  Ogni ORA lancia run-gbrain-didattica-sync.ps1 (che sottopone il job Minion import
  della cartella didattica, inline --follow). UTENTE CORRENTE, no admin. Idempotente.

  Uso:
    powershell -ExecutionPolicy Bypass -File register-gbrain-minion-sync.ps1
    powershell -ExecutionPolicy Bypass -File register-gbrain-minion-sync.ps1 -IntervalMinutes 30
#>
[CmdletBinding()]
param(
    [int]$IntervalMinutes = 60
)
$ErrorActionPreference = 'Stop'
$taskName = 'gbrain-didattica-sync'
$script   = Join-Path $env:USERPROFILE 'run-gbrain-didattica-sync.ps1'
$src      = Join-Path $PSScriptRoot 'run-gbrain-didattica-sync.ps1'

if (-not (Test-Path $script)) { Copy-Item $src $script -Force }
if (-not (Test-Path $script)) { throw "Non trovo $script." }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"")

# Trigger: parte all'attivazione e si ripete ogni $IntervalMinutes (a regime, per un laptop
# che dorme la ripetizione + StartWhenAvailable garantisce il catch-up).
$trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1))
$repetition = New-TimeSpan -Minutes $IntervalMinutes
$duration   = New-TimeSpan -Days 365   # ripeti per un anno (rinnova dopo)
$trigger.Repetition = (New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval $repetition -RepetitionDuration $duration).Repetition

$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -DontStopIfGoingOnBatteries `
    -DontStopOnIdleEnd `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15) `
    -MultipleInstances IgnoreNew

$principal = New-ScheduledTaskPrincipal `
    -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName `
    -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Force | Out-Null

Write-Output "Task '$taskName' registrato: ogni $IntervalMinutes min (user=$env:USERNAME, no admin)."
Write-Output "Trigger ora:      Start-ScheduledTask gbrain-didattica-sync"
Write-Output "Cronologia job:   gbrain jobs list"
Write-Output "Log sync:         Get-Content ~\.gbrain\minion-sync-*.log -Tail 20"
