#requires -Version 5.1
<#
  gbrain-backup.ps1 — backup del brain Postgres di gbrain (LOGICO, consigliato).
  ---------------------------------------------------------------------------
  Testato su gbrain 0.42.56.0, container `gbrain-pg` (progetto gbrain-backend-db).

  Cosa salva (in <BackupDir>):
    - gbrain-<YYYYMMDD-HHMM>.dump   → dump logico pg_dump -Fc (custom, compresso, consistente)
    - config-<YYYYMMDD-HHMM>.json   → copia di ~/.gbrain/config.json (file-plane config)
  Rotazione: mantiene gli ultimi -KeepDays giorni (default 14), cancella i più vecchi.
  Verify: dopo il dump, lo ricopia nel container e lancia pg_restore -l (TOC leggibile).

  Uso:
    powershell -ExecutionPolicy Bypass -File gbrain-backup.ps1
    powershell -ExecutionPolicy Bypass -File gbrain-backup.ps1 -BackupDir D:\backups -KeepDays 30

  Automazione: vedi register-gbrain-backup.ps1 (Task Scheduler weekly/daily).
#>
[CmdletBinding()]
param(
    [string]$Container   = 'gbrain-pg',
    [string]$DbUser      = 'gbrain',
    [string]$DbName      = 'gbrain',
    [string]$BackupDir   = (Join-Path $env:USERPROFILE 'gbrain-backups'),
    [int]   $KeepDays    = 14,
    [string]$ConfigFile  = (Join-Path $env:USERPROFILE '.gbrain\config.json')
)

$ErrorActionPreference = 'Stop'
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir | Out-Null }

function Write-Step([string]$m) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) }

# 0) preflight: container up?
$state = (docker inspect -f '{{.State.Running}}' $Container 2>$null)
if ($state -ne 'true') { throw "Container '$Container' non in esecuzione. Avvia: docker compose up -d (nella cartella gbrain-scripts)." }

# 1) dump logico via -f + docker cp (binary-safe, no redirect testuali)
$innerDump = '/tmp/gbrain-backup.dump'
$dumpFile  = Join-Path $BackupDir "gbrain-$stamp.dump"
Write-Step "pg_dump -Fc -> $innerDump (nel container)..."
docker exec $Container pg_dump -U $DbUser -Fc $DbName -f $innerDump | Out-Null
if ($LASTEXITCODE -ne 0) { throw "pg_dump fallito (exit $LASTEXITCODE)." }
Write-Step "docker cp -> $dumpFile"
docker cp "${Container}:$innerDump" $dumpFile | Out-Null
docker exec $Container rm -f $innerDump | Out-Null
$size = (Get-Item $dumpFile).Length
Write-Step ("dump scritto: {0:N0} bytes" -f $size)

# 2) verify: ricopia dentro e leggi il TOC con pg_restore -l
Write-Step "verify: pg_restore -l (TOC)..."
docker cp $dumpFile "${Container}:/tmp/gbrain-verify.dump" | Out-Null
$toc = docker exec $Container pg_restore -l -f - /tmp/gbrain-verify.dump 2>$null
# nota: alcune versioni non han -f -; fallback: legge /tmp/gbrain-verify.dump
if (-not $toc) { $toc = docker exec $Container pg_restore -l /tmp/gbrain-verify.dump 2>$null }
docker exec $Container rm -f /tmp/gbrain-verify.dump | Out-Null
$tocLines = $toc | Where-Object { $_ -match '^\s*;\s*Archive created|TOC Entries' }
if ($tocLines.Count -lt 1) { Write-Warning "verify: TOC non leggibile — controlla il dump manualmente." }
else { Write-Step "verify OK (archive valido)." }

# 3) copia config.json (file-plane: engine, database_url, chat_model, provider_base_urls, schema_pack)
if (Test-Path $ConfigFile) {
    $cfgCopy = Join-Path $BackupDir "config-$stamp.json"
    Copy-Item $ConfigFile $cfgCopy -Force
    Write-Step "config.json copiato -> $cfgCopy"
} else { Write-Warning "config.json non trovato ($ConfigFile) — saltato." }

# 4) rotazione (cancella > KeepDays)
Get-ChildItem $BackupDir -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
    ForEach-Object { Write-Step ("rotate (cancello > {0}gg): {1}" -f $KeepDays, $_.Name); Remove-Item $_.FullName -Force }

Write-Host "`nBackup completo in: $BackupDir" -ForegroundColor Green
Write-Host "Ricorda: il materiale sorgente (es. ~/gbrain-md/didattica) va backuppato a parte (è la tua cartella originale)."
