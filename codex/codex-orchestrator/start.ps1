param([Parameter(Mandatory)][string]$Task, [switch]$Preview, [switch]$Sensitive)
$ErrorActionPreference = 'Stop'
# PowerShell 5.1 altera le virgolette negli argomenti nativi.
$encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Task))
$options = @('--task-base64', $encoded)
if ($Sensitive) { $options += '--sensitive' }
if ($Preview) { $options += '--preview' }
node (Join-Path $PSScriptRoot 'start.mjs') @options
if ($LASTEXITCODE) { throw 'Avvio di Codex non riuscito' }
