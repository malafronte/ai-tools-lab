#requires -Version 5.1
<#
  Registra il task 'gbrain-backup' in Task Scheduler (UTENTE CORRENTE, no admin).
  Default: Weekly Sunday 18:00 + StartWhenAvailable (catch-up). Idempotente (-Force).

  Uso:
    powershell -ExecutionPolicy Bypass -File register-gbrain-backup.ps1
    # personalizza lo script .ps1 da lanciare e la cadenza se ti serve.
#>
$ErrorActionPreference = 'Stop'
$taskName = 'gbrain-backup'
# Path dello script di backup: copia gbrain-backup.ps1 in ~\ prima di registrare,
# così il task punta a un path stabile.
$script = Join-Path $env:USERPROFILE 'gbrain-backup.ps1'
$src    = Join-Path $PSScriptRoot 'gbrain-backup.ps1'

if (-not (Test-Path $script)) {
    Write-Host "Copio $src -> $script"
    Copy-Item $src $script -Force
}
if (-not (Test-Path $script)) { throw "Non trovo $script." }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"")

# Weekly Sunday 18:00
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '18:00'

$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -DontStopIfGoingOnBatteries `
    -DontStopOnIdleEnd `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
    -MultipleInstances IgnoreNew

$principal = New-ScheduledTaskPrincipal `
    -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName `
    -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal -Force | Out-Null

Write-Output "Task '$taskName' registrato (user=$env:USERNAME, weekly Sunday 18:00, StartWhenAvailable)."
Write-Output "Trigger ora:  Start-ScheduledTask gbrain-backup"
Write-Output "Verifica:     Get-ScheduledTaskInfo gbrain-backup | fl LastRunTime,LastTaskResult,NextRunTime"
