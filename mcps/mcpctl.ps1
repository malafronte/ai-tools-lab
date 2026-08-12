#!/usr/bin/env pwsh
<#
.SYNOPSIS
  mcpctl — gestione centralizzata dello stato dei server MCP per uno o più client
  (opencode, Claude Code, e in futuro codex).

.DESCRIPTION
  Meccanismo (nativo, senza errori nei client):
    - opencode: ogni server ha il campo "enabled" (true/false) nel config.
      Disabilitato = non viene avviato: nessun errore, 0 tool, 0 token.
    - Claude Code: il server viene rimosso (claude mcp remove) quando disabilitato
      e ri-registrato (claude mcp add-json) quando abilitato. La definizione pulita
      di ogni server è salvata in servers\<nome>.json (sottocartella di questo script),
      che contiene anche le credenziali locali (mai committate).
    - Nuovi server: usare "add" per registrarli nei client scelti (partono disattivi).

.PARAMETER Clients
  Client su cui agire: opencode, claude (codex non ancora implementato).
  Default: tutti i client conosciuti. Si può passare più volte o separati da virgola.

.EXAMPLE
  mcpctl status                              # stato su tutti i client
  mcpctl status -Clients opencode            # solo opencode
  mcpctl enable obs                          # abilita ovunque
  mcpctl enable obs -Clients claude          # abilita solo in Claude Code
  mcpctl disable gbrain exa -Clients opencode,claude
  mcpctl enable --all -Clients opencode
  mcpctl add my-server npx -y my-mcp         # registra su tutti i client (disattivo)
  mcpctl add my-server npx -y my-mcp -Clients opencode
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [ValidateSet("status", "list", "enable", "disable", "add")]
  [string]$Action = "status",

  [Parameter(Position = 1, ValueFromRemainingArguments = $true)]
  [string[]]$Targets,

  [string[]]$Clients
)

$ErrorActionPreference = "Stop"

$McpDir          = $PSScriptRoot
$ServersDir      = Join-Path $McpDir "servers"
$OpencodeConfig  = Join-Path $env:USERPROFILE ".config\opencode\opencode.json"
$ClaudeConfig    = Join-Path $env:USERPROFILE ".claude.json"

# Client conosciuti. Per aggiungerne uno nuovo (es. codex):
#   1. aggiungerlo qui;
#   2. implementare le funzioni Get-<Client>ServerNames / Get-<Client>EnabledState /
#      Set-<Client>Enabled e registrarle negli switch di enable/disable/status.
$KnownClients = @("opencode", "claude")
$NotImplementedClients = @("codex")

function Resolve-Clients {
  if (-not $Clients -or $Clients.Count -eq 0) {
    return @($KnownClients)
  }
  $expanded = @()
  foreach ($c in $Clients) {
    $expanded += $c -split ","
  }
  $expanded = @($expanded | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  foreach ($c in $expanded) {
    if ($c -notin $KnownClients -and $c -notin $NotImplementedClients) {
      throw "Client '$c' sconosciuto. Client disponibili: $($KnownClients -join ', ') (codex: non ancora implementato)"
    }
    if ($c -in $NotImplementedClients) {
      Write-Warning "Client '$c' riconosciuto ma non ancora implementato: verrà ignorato."
    }
  }
  return @($expanded | Where-Object { $_ -in $KnownClients })
}

# ---------- opencode ----------

function Get-OpenCodeServerNames {
  if (-not (Test-Path -LiteralPath $OpencodeConfig)) { return @() }
  $cfg = Get-Content -LiteralPath $OpencodeConfig -Raw | ConvertFrom-Json
  if ($null -eq $cfg.mcp) { return @() }
  return @($cfg.mcp.PSObject.Properties.Name)
}

function Get-OpenCodeEnabledState {
  if (-not (Test-Path -LiteralPath $OpencodeConfig)) { return @{} }
  $cfg = Get-Content -LiteralPath $OpencodeConfig -Raw | ConvertFrom-Json
  $map = @{}
  if ($null -ne $cfg.mcp) {
    foreach ($name in $cfg.mcp.PSObject.Properties.Name) {
      $enabled = if ($null -eq $cfg.mcp.($name).enabled) { $true } else { [bool]$cfg.mcp.($name).enabled }
      $map[$name] = $enabled
    }
  }
  return $map
}

function Get-BlockBounds {
  param([string]$Text, [int]$StartIndex)
  $depth = 0
  $inString = $false
  $escaped = $false
  for ($i = $StartIndex; $i -lt $Text.Length; $i++) {
    $ch = $Text[$i]
    if ($inString) {
      if ($escaped) { $escaped = $false }
      elseif ($ch -eq '\') { $escaped = $true }
      elseif ($ch -eq '"') { $inString = $false }
      continue
    }
    if ($ch -eq '"') { $inString = $true }
    elseif ($ch -eq '{') { $depth++ }
    elseif ($ch -eq '}') {
      $depth--
      if ($depth -eq 0) { return $i }
    }
  }
  throw "Blocco non bilanciato (da indice $StartIndex)"
}

function Set-OpenCodeEnabled {
  param([string]$Server, [bool]$Enabled)
  if (-not (Test-Path -LiteralPath $OpencodeConfig)) { Write-Warning "opencode: config non trovata"; return }
  $raw = Get-Content -LiteralPath $OpencodeConfig -Raw

  $needle = '"' + $Server + '" : {' ; $idx = $raw.IndexOf($needle)
  if ($idx -lt 0) { $needle = '"' + $Server + '":{'; $idx = $raw.IndexOf($needle) }
  if ($idx -lt 0) { $needle = '"' + $Server + '": {'; $idx = $raw.IndexOf($needle) }
  if ($idx -lt 0) { Write-Warning "opencode: server '$Server' non trovato"; return }

  $openBrace = $raw.IndexOf('{', $idx)
  $blockEnd = Get-BlockBounds -Text $raw -StartIndex $openBrace
  $block = $raw.Substring($idx, $blockEnd - $idx + 1)

  $enabledVal = if ($Enabled) { "true" } else { "false" }
  $reEnabled = '"enabled"\s*:\s*(true|false)'
  if ($block -match $reEnabled) {
    $block = [regex]::Replace($block, $reEnabled, ('"enabled": ' + $enabledVal), 1)
  } else {
    $insertPos = $block.IndexOf('{') + 1
    $block = $block.Substring(0, $insertPos) + (' "enabled": ' + $enabledVal + ',') + $block.Substring($insertPos)
  }

  $raw = $raw.Substring(0, $idx) + $block + $raw.Substring($blockEnd + 1)
  Set-Content -LiteralPath $OpencodeConfig -Value $raw -Encoding UTF8 -NoNewline
}

function Add-OpenCodeServer {
  param([string]$Name, [string[]]$CommandAndArgs, [hashtable]$Environment)
  if (-not (Test-Path -LiteralPath $OpencodeConfig)) { Write-Warning "opencode: config non trovata"; return }
  $raw = Get-Content -LiteralPath $OpencodeConfig -Raw
  $mcpKey = '"mcp": {'
  $keyIdx = $raw.IndexOf($mcpKey)
  if ($keyIdx -lt 0) { Write-Warning "opencode: sezione 'mcp' non trovata"; return }

  $blockStart = $keyIdx + $mcpKey.Length - 1
  $blockEnd = Get-BlockBounds -Text $raw -StartIndex $blockStart
  $inner = $raw.Substring($blockStart + 1, $blockEnd - $blockStart - 1)

  $cmdJson = $CommandAndArgs | ConvertTo-Json -Compress
  $entry = "`n    `"$Name`": {" + "`n" + `
           "      `"type`": `"local`"," + "`n" + `
           "      `"command`": " + $cmdJson + ","
  if ($Environment -and $Environment.Count -gt 0) {
    $envJson = $Environment | ConvertTo-Json -Compress
    $entry += "`n      `"environment`": " + $envJson + ","
  }
  $entry += "`n      `"enabled`": false" + "`n    },"

  $newInner = $entry + $inner
  $raw = $raw.Substring(0, $blockStart + 1) + $newInner + $raw.Substring($blockEnd)
  Set-Content -LiteralPath $OpencodeConfig -Value $raw -Encoding UTF8 -NoNewline
  Write-Host "opencode: '$Name' registrato (disattivo)"
}

# ---------- claude ----------

function Get-ClaudeServerNames {
  if (-not (Test-Path -LiteralPath $ClaudeConfig)) { return @() }
  $cfg = Get-Content -LiteralPath $ClaudeConfig -Raw | ConvertFrom-Json
  if ($null -eq $cfg.mcpServers) { return @() }
  return @($cfg.mcpServers.PSObject.Properties.Name)
}

function Get-ServerDefFile {
  param([string]$Name)
  return Join-Path $ServersDir ($Name + ".json")
}

function Get-ClaudeServerEnabled {
  param([string]$Server)
  $null = & claude mcp get $Server 2>$null | Out-String
  return ($LASTEXITCODE -eq 0)
}

function Set-ClaudeServer {
  param([string]$Server, [bool]$Enabled)
  $defFile = Get-ServerDefFile $Server
  if (-not (Test-Path -LiteralPath $defFile)) { Write-Warning "claude: definizione '$Server' non trovata in $ServersDir"; return }

  $json = Get-Content -LiteralPath $defFile -Raw
  $present = Get-ClaudeServerEnabled $Server
  if ($Enabled -and -not $present) {
    & claude mcp add-json -s user $Server $json | Out-Null
    Write-Host "claude: '$Server' registrato (attivo)"
  } elseif (-not $Enabled -and $present) {
    & claude mcp remove -s user $Server | Out-Null
    Write-Host "claude: '$Server' rimosso (disattivo)"
  }
}

function Add-ClaudeServer {
  param([string]$Name, [string[]]$CommandAndArgs, [hashtable]$Environment)
  $def = @{
    type = "stdio"
    command = $CommandAndArgs[0]
    args = @($CommandAndArgs[1..($CommandAndArgs.Count - 1)])
    env = $(if ($Environment) { $Environment } else { @{} })
  } | ConvertTo-Json -Depth 5 -Compress
  & claude mcp add-json -s user $Name $def | Out-Null
  Set-Content -LiteralPath (Get-ServerDefFile $Name) -Value $def -Encoding UTF8 -NoNewline
  Write-Host "claude: '$Name' registrato (disattivo) + definizione salvata"
}

# ---------- utility comuni ----------

function Get-AllServerNames {
  $names = @()
  $names += Get-OpenCodeServerNames
  $names += Get-ClaudeServerNames
  return @($names | Where-Object { $_ } | Select-Object -Unique)
}

function Get-ClientState {
  param([string]$Client, [string]$Server)
  if ($Client -eq "opencode") {
    $st = Get-OpenCodeEnabledState
    if ($st.ContainsKey($Server)) { return $st[$Server] } else { return $false }
  }
  if ($Client -eq "claude") {
    return Get-ClaudeServerEnabled $Server
  }
  return $false
}

function Set-ClientEnabled {
  param([string]$Client, [string]$Server, [bool]$Enabled)
  if ($Client -eq "opencode") {
    Set-OpenCodeEnabled -Server $Server -Enabled $Enabled
  } elseif ($Client -eq "claude") {
    Set-ClaudeServer -Server $Server -Enabled $Enabled
  }
}

function Get-ServerType {
  param([string]$Name)
  $defFile = Get-ServerDefFile $Name
  if (Test-Path -LiteralPath $defFile) {
    try {
      $def = Get-Content -LiteralPath $defFile -Raw | ConvertFrom-Json
      if ($def.type -eq "http") { return "http" }
    } catch { }
  }
  return "stdio"
}

function Show-Status {
  $clients = @(Resolve-Clients)
  $names = @(Get-AllServerNames)
  if ($names.Count -eq 0) { Write-Host "Nessun server MCP configurato."; return }

  $header = ("{0,-12}" -f "SERVER") + ($clients | ForEach-Object { ("{0,-10}" -f $_.ToUpper()) }) + ("{0,-8}" -f "TIPO")
  $line   = ("{0,-12}" -f "------") + ($clients | ForEach-Object { ("{0,-10}" -f "--------") }) + ("{0,-8}" -f "----")
  Write-Host $header -ForegroundColor Cyan
  Write-Host $line

  foreach ($name in $names) {
    $row = ("{0,-12}" -f $name)
    foreach ($c in $clients) {
      $state = Get-ClientState -Client $c -Server $name
      $row += ("{0,-10}" -f $(if ($state) { "on" } else { "off" }))
    }
    $row += ("{0,-8}" -f (Get-ServerType $name))
    Write-Host $row
  }
  Write-Host ""
}

# ---------- main ----------

$resolvedClients = @(Resolve-Clients)

switch ($Action) {
  "status" { Show-Status }
  "list" { Show-Status }
  "add" {
    $name = $Targets[0]
    $cmd = @($Targets[1..($Targets.Count - 1)])
    if (-not $name) { Write-Host "Uso: mcpctl add <nome> <comando> [argomenti...] [-Clients ...]" -ForegroundColor Yellow; break }
    if (-not $cmd -or $cmd.Count -lt 1) { Write-Host "Manca il comando reale del server." -ForegroundColor Yellow; break }
    if ((Get-AllServerNames) -contains $name) { Write-Warning "server '$name' già registrato"; break }

    $envMap = @{}
    foreach ($c in $resolvedClients) {
      if ($c -eq "opencode") { Add-OpenCodeServer -Name $name -CommandAndArgs $cmd -Environment $envMap }
      elseif ($c -eq "claude") { Add-ClaudeServer -Name $name -CommandAndArgs $cmd -Environment $envMap }
    }
    Write-Host ""
    Write-Host "Server '$name' registrato su: $($resolvedClients -join ', ') — DISATTIVO. Per attivarlo:" -ForegroundColor Cyan
    Write-Host "  mcpctl enable $name" -ForegroundColor Green
  }
  "enable" {
    $names = if ($Targets -contains "--all") { @(Get-AllServerNames) } else { @($Targets) }
    if ($names.Count -eq 0) { Write-Host "Specifica uno o più server (o --all)."; Show-Status; break }
    foreach ($s in $names) {
      foreach ($c in $resolvedClients) {
        Set-ClientEnabled -Client $c -Server $s -Enabled $true
      }
      Write-Host ("'{0}' → ENABLED su {1}" -f $s, ($resolvedClients -join ", "))
    }
    Show-Status
  }
  "disable" {
    $names = if ($Targets -contains "--all") { @(Get-AllServerNames) } else { @($Targets) }
    if ($names.Count -eq 0) { Write-Host "Specifica uno o più server (o --all)."; Show-Status; break }
    foreach ($s in $names) {
      foreach ($c in $resolvedClients) {
        Set-ClientEnabled -Client $c -Server $s -Enabled $false
      }
      Write-Host ("'{0}' → DISABLED su {1}" -f $s, ($resolvedClients -join ", "))
    }
    Show-Status
  }
}
