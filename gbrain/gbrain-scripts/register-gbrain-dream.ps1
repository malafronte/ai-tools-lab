#requires -Version 5.1
<#
  Registra il task 'gbrain-dream' in Task Scheduler come UTENTE CORRENTE,
  LogonType Interactive + RunLevel Limited (NO admin, NO password).
  Versione PORTABILE ($env:USERPROFILE). Idempotente (-Force sovrascrive).

  Prerequisito: il file gbrain-dream.ps1 deve essere in ~\ (cioè $env:USERPROFILE).
  Copialo lì prima di eseguire questo script:
    Copy-Item gbrain-dream.ps1 "$env:USERPROFILE\gbrain-dream.ps1"

  Trigger: Daily 17:00 + AtLogOn. StartWhenAvailable = catch-up su laptop.
#>
$ErrorActionPreference = 'Stop'
$taskName = 'gbrain-dream'
$script   = "$env:USERPROFILE\gbrain-dream.ps1"

if (-not (Test-Path $script)) {
    Write-Error "Non trovo $script. Copia gbrain-dream.ps1 in ~\ prima di registrare."
    exit 1
}

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"")

$tDaily = New-ScheduledTaskTrigger -Daily -At '17:00'
$tLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -DontStopIfGoingOnBatteries `
    -DontStopOnIdleEnd `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) `
    -MultipleInstances IgnoreNew

$principal = New-ScheduledTaskPrincipal `
    -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName `
    -Action $action -Trigger $tDaily, $tLogon `
    -Settings $settings -Principal $principal -Force | Out-Null

Write-Output "Task '$taskName' registrato (user=$env:USERNAME, limited, interactive)."
Write-Output "Trigger: Daily 17:00 + AtLogOn. StartWhenAvailable=catch-up."
Get-ScheduledTask -TaskName $taskName | Get-ScheduledTaskInfo |
    Format-List LastRunTime, LastTaskResult, NextRunTime
