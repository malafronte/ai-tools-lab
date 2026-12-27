<#
.SYNOPSIS
    Installa colab-strata nel PATH utente Windows (%USERPROFILE%\.local\bin)
    e verifica i prerequisiti locali (uv, colab, ssh, chiave ed25519).
#>
[CmdletBinding()]
param(
    [string]$BinDir = (Join-Path $env:USERPROFILE '.local\bin')
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $BinDir)) {
    New-Item -ItemType Directory -Path $BinDir -Force | Out-Null
}

Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'colab-strata.ps1') -Destination (Join-Path $BinDir 'colab-strata.ps1') -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'colab-strata.cmd') -Destination (Join-Path $BinDir 'colab-strata.cmd') -Force
Unblock-File -LiteralPath (Join-Path $BinDir 'colab-strata.ps1') -ErrorAction SilentlyContinue
Unblock-File -LiteralPath (Join-Path $BinDir 'colab-strata.cmd') -ErrorAction SilentlyContinue

Write-Host "Installato in: $BinDir" -ForegroundColor Green

$pathEntries = $env:PATH -split ';' | ForEach-Object { $_.TrimEnd('\') }
if ($pathEntries -notcontains $BinDir.TrimEnd('\')) {
    Write-Host "Nota: aggiungi '$BinDir' al tuo PATH utente per lanciare 'colab-strata' da qualsiasi cartella." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Verifica prerequisiti:" -ForegroundColor Cyan
foreach ($tool in @('uv', 'colab', 'ssh')) {
    $found = Get-Command $tool -ErrorAction SilentlyContinue
    if ($found) {
        Write-Host ("  [OK] {0,-6} -> {1}" -f $tool, $found.Source)
    } else {
        Write-Host ("  [NO] {0,-6} -> non trovato nel PATH" -f $tool) -ForegroundColor Yellow
    }
}

$sshKey = Join-Path $env:USERPROFILE '.ssh\id_ed25519'
if (Test-Path -LiteralPath $sshKey) {
    Write-Host "  [OK] chiave -> $sshKey"
} else {
    Write-Host "  [NO] chiave -> genera una chiave con: ssh-keygen -t ed25519" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Avvio rapido: colab-strata (L4 + NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S) oppure colab-strata -Gpu T4 -HighMem" -ForegroundColor Green
