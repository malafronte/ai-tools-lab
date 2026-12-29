param(
  [Parameter(Mandatory)][string]$Task,
  [switch]$Preview,
  [string]$Model,
  [string]$Effort
)
$ErrorActionPreference = 'Stop'
# PowerShell 5.1 altera le virgolette negli argomenti nativi.
$encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Task))
$options = @('--task-base64', $encoded)
if ($Preview) { $options += '--preview' }
if ($Model) { $options += @('--model', $Model) }
if ($Effort) { $options += @('--effort', $Effort) }
node (Join-Path $PSScriptRoot 'start.mjs') @options
if ($LASTEXITCODE) { throw 'Avvio di Codex non riuscito' }
