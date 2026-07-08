#requires -Version 5.1
<#
  register-gbrain-git-sync.ps1 — task orario 'gbrain-git-sync' (corso sotto git).
  ---------------------------------------------------------------------------
  Ogni ora lancia run-gbrain-git-sync.ps1 (CLI sync git-aware + embed --stale).
  UTENTE CORRENTE, no admin. Idempotente. Parametrizza -SourceId col nome della tua source.

  Uso:
    powershell -ExecutionPolicy Bypass -File register-gbrain-git-sync.ps1
    powershell -ExecutionPolicy Bypass -File register-gbrain-git-sync.ps1 -SourceId sistemi -IntervalMinutes 30
#>
[CmdletBinding()]
param(
    [string]$SourceId       = 'corso-so',
    [int]   $IntervalMinutes = 60
)
$ErrorActionPreference = 'Stop'
$taskName = "gbrain-git-sync-$SourceId"
$script   = Join-Path $env:USERPROFILE 'run-gbrain-git-sync.ps1'
$src      = Join-Path $PSScriptRoot 'run-gbrain-git-sync.ps1'

if (-not (Test-Path $script)) { Copy-Item $src $script -Force }
if (-not (Test-Path $script)) { throw "Non trovo $script." }

# Lo script runner usa -SourceId di default 'corso-so'; passiamo il SourceId scelto.
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -SourceId $SourceId")

$trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1))
$rep = New-TimeSpan -Minutes $IntervalMinutes
$dur = New-TimeSpan -Days 365
$trigger.Repetition = (New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval $rep -RepetitionDuration $dur).Repetition

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -DontStopOnIdleEnd `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Force | Out-Null

Write-Output "Task '$taskName' registrato: ogni $IntervalMinutes min, source=$SourceId (user=$env:USERNAME, no admin)."
Write-Output "Trigger:    Start-ScheduledTask $taskName"
Write-Output "Log:        Get-Content ~\.gbrain\git-sync-*.log -Tail 20"
