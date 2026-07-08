#requires -Version 5.1
<#
  export-gbrain-vault.ps1 — esporta il brain in un vault Obsidian (read-only).
  ---------------------------------------------------------------------------
  `gbrain export --dir <vault>` scrive ogni pagina come .md (frontmatter YAML +
  [[wikilinks]]) rispettando lo slug come struttura a cartelle. I wikilink diventano
  nodi collegati nel GRAPH VIEW di Obsidian.

  Testato (6 pagine -> companies/, people/, inbox/, meetings/, + root .md).

  Uso:
    powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1                       # tutto il brain
    powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1 -Type concept         # solo le lezioni
    powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1 -SlugPrefix wiki      # un ramo
    powershell -ExecutionPolicy Bypass -File export-gbrain-vault.ps1 -RestoreOnly          # pulisci .md orfani
#>
[CmdletBinding()]
param(
    [string]$Vault = (Join-Path $env:USERPROFILE 'gbrain-vault'),
    [string]$Type,
    [string]$SlugPrefix,
    [switch]$RestoreOnly
)
$ErrorActionPreference = 'Stop'
$gbrain = Join-Path $env:USERPROFILE '.bun\bin\gbrain.exe'
$env:GBRAIN_HOME = $env:USERPROFILE
$env:PATH       = (Join-Path $env:USERPROFILE '.bun\bin') + ';' + $env:PATH
if (-not (Test-Path $gbrain)) { throw "gbrain.exe non trovato ($gbrain)." }
if (-not (Test-Path $Vault))  { New-Item -ItemType Directory -Path $Vault | Out-Null }

$argList = @('export', '--dir', $Vault)
if ($Type)        { $argList += @('--type', $Type) }
if ($SlugPrefix)  { $argList += @('--slug-prefix', $SlugPrefix) }
if ($RestoreOnly) { $argList += '--restore-only' }

Write-Host "gbrain $($argList -join ' ')"
& $gbrain @argList
Write-Host "`nVault pronto in: $Vault" -ForegroundColor Green
Write-Host "In Obsidian: File -> Open folder as vault -> $Vault  (poi Graph View)"
