#!/usr/bin/env pwsh
<#
.SYNOPSIS
  mcpctl — gestione centralizzata dello stato dei server MCP per opencode,
  Claude Code, Codex e DeepSeek Harness.

.DESCRIPTION
  Meccanismo (nativo, senza wrapper che simulano il protocollo):
    - opencode: ogni server ha il campo "enabled" (true/false) nel config.
      Disabilitato = non viene avviato: nessun errore, 0 tool, 0 token.
    - Claude Code: il server viene rimosso (claude mcp remove) quando disabilitato
      e ri-registrato (claude mcp add-json) quando abilitato. La definizione pulita
      di ogni server è salvata in servers\<nome>.json (sottocartella di questo script),
      che contiene anche le credenziali locali (mai committate).
    - Codex: imposta enabled = true/false nella tabella [mcp_servers.<nome>] di
      ~/.codex/config.toml. I server interni di Codex (node_repl, cua_repl,
      codex_app, code-review) sono esclusi di proposito.
    - DeepSeek Harness: imposta disabled: true/false sull'entry
      @deepseek-ai/dsh-mcp-client nel patch layer del profilo desktop
      (~/.dsh/profiles/desktop/cordis.patch.yml).
    - Nuovi server: usare "add" per registrarli nei client scelti (partono disattivi).

.PARAMETER Clients
  Client su cui agire: opencode, claude, codex, deepseek-harness.
  Alias accettati: dsh, deepseek.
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
  mcpctl enable open-design -Clients codex,deepseek-harness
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
$CodexConfig     = Join-Path $env:USERPROFILE ".codex\config.toml"
$DshProfile      = if ($env:DSH_PROFILE) { $env:DSH_PROFILE } else { "desktop" }
$DshPatch        = Join-Path $env:USERPROFILE ".dsh\profiles\$DshProfile\cordis.patch.yml"

# Client conosciuti. Per aggiungerne uno nuovo:
#   1. aggiungerlo qui;
#   2. implementare le funzioni Get-<Client>ServerNames / Get-<Client>EnabledState /
#      Set-<Client>Enabled e registrarle negli switch di enable/disable/status.
$KnownClients = @("opencode", "claude", "codex", "deepseek-harness")
$ClientAliases = @{
  "opencode"         = "opencode"
  "claude"           = "claude"
  "codex"            = "codex"
  "deepseek-harness" = "deepseek-harness"
  "deepseek"         = "deepseek-harness"
  "dsh"              = "deepseek-harness"
}
$ClientLabels = @{
  "opencode"         = "OPENCODE"
  "claude"           = "CLAUDE"
  "codex"            = "CODEX"
  "deepseek-harness" = "DSH"
}
# Server MCP interni di Codex: non vanno rimossi o disabilitati dal gestore.
$CodexInternalServers = @("node_repl", "cua_repl", "codex_app", "code-review")

function Resolve-Clients {
  if (-not $Clients -or $Clients.Count -eq 0) {
    return @($KnownClients)
  }
  $expanded = @()
  foreach ($c in $Clients) {
    $expanded += $c -split ","
  }
  $expanded = @($expanded | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ })
  foreach ($c in $expanded) {
    if (-not $ClientAliases.ContainsKey($c)) {
      throw "Client '$c' sconosciuto. Client disponibili: $($KnownClients -join ', ') (alias: dsh, deepseek)"
    }
  }
  return @($expanded | ForEach-Object { $ClientAliases[$_] } | Select-Object -Unique)
}

# ---------- helper comuni ----------

function Backup-File {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { return }
  $backup = "$Path.bak-$(Get-Date -Format 'yyyyMMdd-HHmmssfff')"
  Copy-Item -LiteralPath $Path -Destination $backup -Force
  return $backup
}

function Get-TextNewline {
  param([string]$Text)
  if ($Text -match "`r`n") { return "`r`n" }
  return "`n"
}

function Write-TextFile {
  param([string]$Path, [string]$Text)
  [IO.File]::WriteAllText($Path, $Text, [Text.UTF8Encoding]::new($false))
}

function ConvertTo-YamlSingleQuoted {
  param([string]$Value)
  return "'" + $Value.Replace("'", "''") + "'"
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

# ---------- codex ----------

function Find-CodexServerHeader {
  param([string[]]$Lines, [string]$Server)
  $pattern = '^\s*\[mcp_servers\.' + [regex]::Escape($Server) + '\]\s*(?:#.*)?$'
  for ($i = 0; $i -lt $Lines.Count; $i++) {
    if ($Lines[$i] -match $pattern) { return $i }
  }
  return -1
}

function Get-CodexMainTableEnd {
  param([string[]]$Lines, [int]$Header)
  for ($i = $Header + 1; $i -lt $Lines.Count; $i++) {
    if ($Lines[$i] -match '^\s*\[') { return $i }
  }
  return $Lines.Count
}

function Get-CodexServerNames {
  if (-not (Test-Path -LiteralPath $CodexConfig)) { return @() }
  $lines = @(Get-Content -LiteralPath $CodexConfig)
  $names = @()
  foreach ($line in $lines) {
    if ($line -match '^\s*\[mcp_servers\.([A-Za-z0-9_-]+)\]\s*(?:#.*)?$') {
      $name = $Matches[1]
      if ($name -notin $CodexInternalServers) { $names += $name }
    }
  }
  return @($names | Select-Object -Unique)
}

function Get-CodexEnabledState {
  $map = @{}
  if (-not (Test-Path -LiteralPath $CodexConfig)) { return $map }
  $lines = @(Get-Content -LiteralPath $CodexConfig)
  foreach ($name in (Get-CodexServerNames)) {
    $header = Find-CodexServerHeader -Lines $lines -Server $name
    if ($header -lt 0) { continue }
    $end = Get-CodexMainTableEnd -Lines $lines -Header $header
    $enabled = $true
    for ($i = $header + 1; $i -lt $end; $i++) {
      if ($lines[$i] -match '^\s*enabled\s*=\s*false\b') { $enabled = $false; break }
    }
    $map[$name] = $enabled
  }
  return $map
}

function Set-CodexEnabled {
  param([string]$Server, [bool]$Enabled)
  if ($Server -in $CodexInternalServers) {
    Write-Warning "codex: '$Server' è un server interno di Codex e non viene gestito da mcpctl."
    return
  }
  if (-not (Test-Path -LiteralPath $CodexConfig)) { Write-Warning "codex: config non trovata"; return }

  $lines = @(Get-Content -LiteralPath $CodexConfig)
  $header = Find-CodexServerHeader -Lines $lines -Server $Server
  if ($header -lt 0) { Write-Warning "codex: server '$Server' non trovato"; return }

  $end = Get-CodexMainTableEnd -Lines $lines -Header $header
  $enabledIndex = -1
  for ($i = $header + 1; $i -lt $end; $i++) {
    if ($lines[$i] -match '^\s*enabled\s*=') { $enabledIndex = $i; break }
  }

  $backup = Backup-File -Path $CodexConfig
  $value = if ($Enabled) { "true" } else { "false" }

  if ($enabledIndex -ge 0) {
    $indent = [regex]::Match($lines[$enabledIndex], '^\s*').Value
    $lines[$enabledIndex] = "$indent" + "enabled = $value"
  } else {
    if ($header + 1 -lt $lines.Count) {
      $before = @($lines[0..$header])
      $after = @($lines[($header + 1)..($lines.Count - 1)])
      $lines = @($before) + @("enabled = $value") + @($after)
    } else {
      $lines = @($lines) + @("enabled = $value")
    }
  }

  $raw = Get-Content -LiteralPath $CodexConfig -Raw
  $nl = Get-TextNewline $raw
  Write-TextFile -Path $CodexConfig -Text (($lines -join $nl) + $nl)
  if ($backup) { Write-Verbose "codex: backup in $backup" }
}

function Get-CodexServerType {
  param([string]$Server)
  if (-not (Test-Path -LiteralPath $CodexConfig)) { return "stdio" }
  $lines = @(Get-Content -LiteralPath $CodexConfig)
  $header = Find-CodexServerHeader -Lines $lines -Server $Server
  if ($header -lt 0) { return "stdio" }
  $end = Get-CodexMainTableEnd -Lines $lines -Header $header
  for ($i = $header + 1; $i -lt $end; $i++) {
    if ($lines[$i] -match '^\s*url\s*=') { return "http" }
  }
  return "stdio"
}

function Add-CodexServer {
  param([string]$Name, [string[]]$CommandAndArgs, [hashtable]$Environment)
  if (-not (Get-Command codex -ErrorAction SilentlyContinue)) {
    Write-Warning "codex: comando 'codex' non trovato nel PATH"
    return
  }

  $codexArgs = @("mcp", "add", $Name)
  if ($Environment) {
    foreach ($key in ($Environment.Keys | Sort-Object)) {
      $codexArgs += @("--env", "$key=$($Environment[$key])")
    }
  }
  $codexArgs += "--"
  $codexArgs += $CommandAndArgs

  & codex @codexArgs | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "codex: registrazione di '$Name' fallita (exit $LASTEXITCODE)"
  }
  Set-CodexEnabled -Server $Name -Enabled $false

  $argList = if ($CommandAndArgs.Count -gt 1) { @($CommandAndArgs[1..($CommandAndArgs.Count - 1)]) } else { @() }
  $def = @{
    type = "stdio"
    command = $CommandAndArgs[0]
    args = $argList
    env = $(if ($Environment) { $Environment } else { @{} })
  } | ConvertTo-Json -Depth 5 -Compress
  Set-Content -LiteralPath (Get-ServerDefFile $Name) -Value $def -Encoding UTF8 -NoNewline
  Write-Host "codex: '$Name' registrato (disattivo) + definizione salvata"
}

# ---------- deepseek harness ----------

function Remove-YamlQuotes {
  param([string]$Value)
  $v = $Value.Trim()
  if ($v.Length -ge 2) {
    $first = $v[0]
    $last = $v[$v.Length - 1]
    if (($first -eq "'" -and $last -eq "'") -or ($first -eq '"' -and $last -eq '"')) {
      return $v.Substring(1, $v.Length - 2)
    }
  }
  return $v
}

function Test-DshMcpClientInstalled {
  $profileDir = Split-Path $DshPatch -Parent
  return Test-Path -LiteralPath (Join-Path $profileDir "node_modules\@deepseek-ai\dsh-mcp-client\package.json")
}

function Get-DshMcpEntries {
  if (-not (Test-Path -LiteralPath $DshPatch)) { return @() }
  $lines = @(Get-Content -LiteralPath $DshPatch)
  $topStarts = @()
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '^-\s') { $topStarts += $i }
  }

  $entries = @()
  for ($s = 0; $s -lt $topStarts.Count; $s++) {
    $topStart = $topStarts[$s]
    $topEnd = if ($s + 1 -lt $topStarts.Count) { $topStarts[$s + 1] } else { $lines.Count }
    $isInsert = $lines[$topStart] -match '^-\s+insert:\s*(?:#.*)?$'

    $rowStarts = @()
    if ($isInsert) {
      for ($i = $topStart + 1; $i -lt $topEnd; $i++) {
        if ($lines[$i] -match '^\s{4}-\s+') { $rowStarts += $i }
      }
    } else {
      $rowStarts = @($topStart)
    }

    for ($r = 0; $r -lt $rowStarts.Count; $r++) {
      $rowStart = $rowStarts[$r]
      $rowEnd = if ($r + 1 -lt $rowStarts.Count) { $rowStarts[$r + 1] } else { $topEnd }
      $rowLines = @($lines[$rowStart..($rowEnd - 1)])

      $entryName = $null
      foreach ($line in $rowLines) {
        if ($line -match '^\s+name:\s*(.*?)\s*(?:#.*)?$') {
          $entryName = Remove-YamlQuotes $Matches[1]
          break
        }
      }
      if ($entryName -ne '@deepseek-ai/dsh-mcp-client') { continue }

      $entryId = $null
      if ($rowLines[0] -match '^\s*-\s+id:\s*(.*?)\s*(?:#.*)?$') {
        $entryId = Remove-YamlQuotes $Matches[1]
      }

      $serverName = $null
      $transport = "stdio"
      $command = $null
      $url = $null
      $disabled = $false
      $disabledLine = -1

      for ($i = 1; $i -lt $rowLines.Count; $i++) {
        $line = $rowLines[$i]
        if ($line -match '^\s+disabled:\s*(.*?)\s*$') {
          $disabledLine = $rowStart + $i
          $rawDisabled = Remove-YamlQuotes $Matches[1]
          $disabled = ($rawDisabled -notmatch '^false\b')
        } elseif ($line -match '^\s+serverName:\s*(.*?)\s*(?:#.*)?$') {
          if (-not $serverName) { $serverName = Remove-YamlQuotes $Matches[1] }
        } elseif ($line -match '^\s+transport:\s*(.*?)\s*(?:#.*)?$') {
          if ($transport -eq "stdio") { $transport = Remove-YamlQuotes $Matches[1] }
        } elseif ($line -match '^\s+command:\s*(.*?)\s*(?:#.*)?$') {
          if (-not $command) { $command = Remove-YamlQuotes $Matches[1] }
        } elseif ($line -match '^\s+url:\s*(.*?)\s*(?:#.*)?$') {
          if (-not $url) { $url = Remove-YamlQuotes $Matches[1] }
        }
      }

      if (-not $serverName) {
        $serverName = if ($entryId -like 'mcp-*') { $entryId.Substring(4) } else { $entryId }
      }
      if (-not $serverName) { continue }

      $entries += [pscustomobject]@{
        Name = $serverName
        EntryId = $entryId
        Start = $topStart
        End = $topEnd
        RowStart = $rowStart
        RowEnd = $rowEnd
        Disabled = $disabled
        DisabledLine = $disabledLine
        Transport = $transport
        Command = $command
        Url = $url
      }
    }
  }
  return @($entries)
}

function Get-DshServerNames {
  return @((Get-DshMcpEntries) | ForEach-Object { $_.Name } | Select-Object -Unique)
}

function Get-DshEnabledState {
  $map = @{}
  foreach ($entry in (Get-DshMcpEntries)) {
    $map[$entry.Name] = -not $entry.Disabled
  }
  return $map
}

function Set-DshEnabled {
  param([string]$Server, [bool]$Enabled)
  $entries = @(Get-DshMcpEntries)
  $entry = $entries | Where-Object { $_.Name -eq $Server } | Select-Object -First 1
  if (-not $entry) { Write-Warning "deepseek-harness: server '$Server' non trovato in $DshPatch"; return }
  if ($Enabled -and -not (Test-DshMcpClientInstalled)) {
    Write-Warning "deepseek-harness: @deepseek-ai/dsh-mcp-client non è installato nel profilo; l'entry non verrà caricata. Usa 'dsh plugin --profile $DshProfile add @deepseek-ai/dsh-mcp-client@0.2.0-rc.2 --save-exact'."
  }

  $lines = @(Get-Content -LiteralPath $DshPatch)
  $value = if ($Enabled) { "false" } else { "true" }
  $backup = Backup-File -Path $DshPatch

  if ($entry.DisabledLine -ge 0) {
    $lineIndex = $entry.DisabledLine
    $indent = [regex]::Match($lines[$lineIndex], '^\s*').Value
    $lines[$lineIndex] = "$indent" + "disabled: $value"
  } else {
    $rowIndent = [regex]::Match($lines[$entry.RowStart], '^\s*').Value
    $fieldIndent = $rowIndent + "  "
    $insertAt = $entry.RowStart + 1
    $before = @($lines[0..$entry.RowStart])
    $after = if ($insertAt -lt $lines.Count) { @($lines[$insertAt..($lines.Count - 1)]) } else { @() }
    $lines = @($before) + @($fieldIndent + "disabled: $value") + @($after)
  }

  $raw = Get-Content -LiteralPath $DshPatch -Raw
  $nl = Get-TextNewline $raw
  Write-TextFile -Path $DshPatch -Text (($lines -join $nl) + $nl)
  if ($backup) { Write-Verbose "deepseek-harness: backup in $backup" }
}

function Get-DshServerType {
  param([string]$Server)
  $entry = (Get-DshMcpEntries) | Where-Object { $_.Name -eq $Server } | Select-Object -First 1
  if ($entry -and $entry.Transport -match 'http') { return "http" }
  return "stdio"
}

function Add-DshServer {
  param([string]$Name, [string[]]$CommandAndArgs, [hashtable]$Environment)
  if ($Name -notmatch '^[A-Za-z0-9_-]{1,32}$') {
    throw "deepseek-harness: nome '$Name' non valido (usa lettere, numeri, _ o -, max 32)"
  }
  if ((Get-DshServerNames) -contains $Name) {
    Write-Warning "deepseek-harness: server '$Name' già presente"
    return
  }
  if (-not (Test-DshMcpClientInstalled)) {
    Write-Warning "deepseek-harness: @deepseek-ai/dsh-mcp-client non è installato nel profilo; l'entry non verrà caricata. Usa 'dsh plugin --profile $DshProfile add @deepseek-ai/dsh-mcp-client@0.2.0-rc.2 --save-exact'."
  }

  $entryId = "mcp-$Name"
  $existing = if (Test-Path -LiteralPath $DshPatch) { Get-Content -LiteralPath $DshPatch -Raw } else { "" }
  if ($existing -match '(?m)^\s*\[\]\s*$') {
    $existing = $existing -replace '(?m)^\s*\[\]\s*$', ''
  }

  $block = @(
    "- insert:",
    "    - id: $entryId",
    "      disabled: true",
    "      name: '@deepseek-ai/dsh-mcp-client'",
    "      config:",
    "        serverName: $Name",
    "        transport: stdio",
    "        command: $(ConvertTo-YamlSingleQuoted $CommandAndArgs[0])"
  )

  if ($CommandAndArgs.Count -gt 1) {
    $block += "        args:"
    foreach ($arg in $CommandAndArgs[1..($CommandAndArgs.Count - 1)]) {
      $block += "          - $(ConvertTo-YamlSingleQuoted $arg)"
    }
  } else {
    $block += "        args: []"
  }

  if ($Environment -and $Environment.Count -gt 0) {
    $block += "        env:"
    foreach ($key in ($Environment.Keys | Sort-Object)) {
      $block += "          $(ConvertTo-YamlSingleQuoted $key): $(ConvertTo-YamlSingleQuoted "$($Environment[$key])")"
    }
  }

  $backup = Backup-File -Path $DshPatch
  $nl = Get-TextNewline $existing
  $prefix = if ($existing.Trim()) { $existing.TrimEnd() + $nl + $nl } else { "" }
  Write-TextFile -Path $DshPatch -Text ($prefix + ($block -join $nl) + $nl)
  if ($backup) { Write-Verbose "deepseek-harness: backup in $backup" }
  Write-Host "deepseek-harness: '$Name' registrato (disattivo)"
}

# ---------- utility comuni ----------

function Get-AllServerNames {
  $names = @()
  $names += Get-OpenCodeServerNames
  $names += Get-ClaudeServerNames
  $names += Get-CodexServerNames
  $names += Get-DshServerNames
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
  if ($Client -eq "codex") {
    $st = Get-CodexEnabledState
    if ($st.ContainsKey($Server)) { return $st[$Server] } else { return $false }
  }
  if ($Client -eq "deepseek-harness") {
    $st = Get-DshEnabledState
    if ($st.ContainsKey($Server)) { return $st[$Server] } else { return $false }
  }
  return $false
}

function Set-ClientEnabled {
  param([string]$Client, [string]$Server, [bool]$Enabled)
  if ($Client -eq "opencode") {
    Set-OpenCodeEnabled -Server $Server -Enabled $Enabled
  } elseif ($Client -eq "claude") {
    Set-ClaudeServer -Server $Server -Enabled $Enabled
  } elseif ($Client -eq "codex") {
    Set-CodexEnabled -Server $Server -Enabled $Enabled
  } elseif ($Client -eq "deepseek-harness") {
    Set-DshEnabled -Server $Server -Enabled $Enabled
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
  if ((Get-CodexServerType $Name) -eq "http") { return "http" }
  if ((Get-DshServerType $Name) -eq "http") { return "http" }
  return "stdio"
}

function Show-Status {
  $clients = @(Resolve-Clients)
  $names = @(Get-AllServerNames)
  if ($names.Count -eq 0) { Write-Host "Nessun server MCP configurato."; return }

  $serverWidth = 12
  foreach ($name in $names) { if ($name.Length -gt $serverWidth) { $serverWidth = $name.Length } }
  $clientWidth = 10
  foreach ($c in $clients) {
    $label = if ($ClientLabels.ContainsKey($c)) { $ClientLabels[$c] } else { $c.ToUpperInvariant() }
    if ($label.Length -gt $clientWidth) { $clientWidth = $label.Length }
  }

  $header = ("{0,-$serverWidth} " -f "SERVER") + (($clients | ForEach-Object { $label = if ($ClientLabels.ContainsKey($_)) { $ClientLabels[$_] } else { $_.ToUpperInvariant() }; ("{0,-$clientWidth} " -f $label) }) -join "") + ("{0,-8}" -f "TIPO")
  $line   = ("{0,-$serverWidth} " -f ("-" * $serverWidth)) + (($clients | ForEach-Object { ("{0,-$clientWidth} " -f ("-" * $clientWidth)) }) -join "") + ("{0,-8}" -f "----")
  Write-Host $header -ForegroundColor Cyan
  Write-Host $line

  foreach ($name in $names) {
    $row = ("{0,-$serverWidth} " -f $name)
    foreach ($c in $clients) {
      $state = Get-ClientState -Client $c -Server $name
      $row += ("{0,-$clientWidth} " -f $(if ($state) { "on" } else { "off" }))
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
    $cmd = if ($Targets.Count -gt 1) { @($Targets[1..($Targets.Count - 1)]) } else { @() }
    if (-not $name) { Write-Host "Uso: mcpctl add <nome> <comando> [argomenti...] [-Clients ...]" -ForegroundColor Yellow; break }
    if (-not $cmd -or $cmd.Count -lt 1) { Write-Host "Manca il comando reale del server." -ForegroundColor Yellow; break }
    if ((Get-AllServerNames) -contains $name) { Write-Warning "server '$name' già registrato"; break }

    $envMap = @{}
    foreach ($c in $resolvedClients) {
      if ($c -eq "opencode") { Add-OpenCodeServer -Name $name -CommandAndArgs $cmd -Environment $envMap }
      elseif ($c -eq "claude") { Add-ClaudeServer -Name $name -CommandAndArgs $cmd -Environment $envMap }
      elseif ($c -eq "codex") { Add-CodexServer -Name $name -CommandAndArgs $cmd -Environment $envMap }
      elseif ($c -eq "deepseek-harness") { Add-DshServer -Name $name -CommandAndArgs $cmd -Environment $envMap }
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
