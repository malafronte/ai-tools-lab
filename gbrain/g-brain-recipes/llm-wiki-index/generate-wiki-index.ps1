#requires -Version 5.1
<#
  generate-wiki-index.ps1 — genera un LLM Wiki Index del brain e lo esporta nel vault.
  ---------------------------------------------------------------------------
  1) `gbrain think --save "<prompt>"`  -> sintesi LLM (DeepSeek) che produce un indice
     con citazioni e [[wikilinks]] alle pagine del brain, e LO SALVA come pagina.
  2) `gbrain export --dir <vault>`     -> la pagina indice finisce nel vault Obsidian,
     dove diventa una mappa cliccabile nel Graph View.

  `think --save` è confermato dal --help ("Persist a synthesis page", local-CLI only).

  Uso:
    powershell -ExecutionPolicy Bypass -File generate-wiki-index.ps1
    powershell -ExecutionPolicy Bypass -File generate-wiki-index.ps1 -Topic "Sistemi Operativi"
    powershell -ExecutionPolicy Bypass -File generate-wiki-index.ps1 -Topic "Basi di Dati" -SlugPrefix wiki
#>
[CmdletBinding()]
param(
    [string]$Topic = 'tutto il materiale didattico',
    [string]$Vault = (Join-Path $env:USERPROFILE 'gbrain-vault'),
    [string]$SlugPrefix   # opzionale: limita il retrieval a un ramo (es. 'wiki/concepts')
)
$ErrorActionPreference = 'Stop'
$gbrain = Join-Path $env:USERPROFILE '.bun\bin\gbrain.exe'
$env:GBRAIN_HOME = $env:USERPROFILE
$env:PATH       = (Join-Path $env:USERPROFILE '.bun\bin') + ';' + $env:PATH
if (-not $env:DEEPSEEK_API_KEY -and $env:OPENCODE_GO_API_KEY) { $env:DEEPSEEK_API_KEY = $env:OPENCODE_GO_API_KEY }
if (-not (Test-Path $gbrain)) { throw "gbrain.exe non trovato ($gbrain)." }

$prompt = @"
Genera un INDICE WIKI di $Topic a partire dalle pagine gia' presenti nel brain.
Struttura:
1. Frontmatter YAML con: type: concept, title: 'Indice - $Topic'
2. Sezioni per area tematica, ognuna con un elenco puntato dei concetti chiave,
   ognuno come collegamento [[slug-della-pagina]] alla pagina corrispondente.
3. Una sezione finale 'Argomenti non ancora trattati' (gap analysis: cosa manca
   nel brain rispetto a un programma ragionevole di $Topic).
Cita le pagine sorgente. Sii concreto, non inventare slug: usa solo pagine che esistono.
"@

Write-Host "1) think --save -> pagina indice (sintesi LLM)..."
$thinkArgs = @('think','--save',$prompt)
if ($SlugPrefix) { $thinkArgs += @('--anchor', $SlugPrefix) }
& $gbrain @thinkArgs

Write-Host "2) export -> $Vault ..."
if (-not (Test-Path $Vault)) { New-Item -ItemType Directory -Path $Vault | Out-Null }
& $gbrain export --dir $Vault

Write-Host "`nIndice generato ed esportato in: $Vault" -ForegroundColor Green
Write-Host "In Obsidian cerca la pagina indice (tipo concept, title 'Indice - $Topic') e usala come mappa nel Graph View."
