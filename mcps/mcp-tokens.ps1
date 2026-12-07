#!/usr/bin/env pwsh
<#
.SYNOPSIS
  mcp-tokens.ps1 — misura l'occupazione reale di contesto di ogni server MCP
  configurato in opencode, eseguendo l'handshake MCP e contando i caratteri di
  tool, schema e instructions iniettati nel prompt del modello.

  Nota: misura la configurazione opencode; Codex e DeepSeek Harness hanno
  runtime e config propri, quindi il loro peso va verificato nel client.

  Stima: ~4 caratteri per token (regola comune per JSON/schemi), con variante
  3.5 per confronto. Il costo reale dipende dal tokenizer del modello usato.

.EXAMPLE
  pwsh -NoProfile -File mcp-tokens.ps1          # misura tutti i server
  pwsh -NoProfile -File mcp-tokens.ps1 -Detailed # mostra tool per tool
#>
[CmdletBinding()]
param(
  [switch]$Detailed
)

$ErrorActionPreference = "Stop"

$OpencodeConfig = Join-Path $env:USERPROFILE ".config\opencode\opencode.json"

$initMsg = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"mcp-tokens","version":"1.0"}}}'
$listMsg = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

function Invoke-StdioMCP {
  param([string[]]$RealCommand)
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $first = $RealCommand[0]
  $rest = @()
  if ($RealCommand.Length -gt 1) { $rest = @($RealCommand[1..($RealCommand.Length - 1)]) }

  $isShellCmd = $first -notlike "*.exe" -and $first -notlike "*.cmd" -and $first -notlike "*.bat" -and -not (Test-Path -LiteralPath $first -PathType Leaf)
  if ($isShellCmd) {
    $psi.FileName = "cmd.exe"
    $psi.ArgumentList.Add("/c")
    $psi.ArgumentList.Add($first)
    foreach ($a in $rest) { $psi.ArgumentList.Add($a) }
  } else {
    $psi.FileName = $first
    foreach ($a in $rest) { $psi.ArgumentList.Add($a) }
  }
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $p = [System.Diagnostics.Process]::Start($psi)

  $out = New-Object System.Text.StringBuilder
  $err = New-Object System.Text.StringBuilder
  $closed = $false
  $readTask = $p.StandardOutput.ReadToEndAsync()

  try {
    $p.StandardInput.WriteLine($initMsg)
    $p.StandardInput.Flush()
    Start-Sleep -Milliseconds 300
    $p.StandardInput.WriteLine($listMsg)
    $p.StandardInput.Flush()
    $p.StandardInput.Close()
    $closed = $true
  } catch { }

  if (-not $readTask.Wait(20000)) {
    try { $p.Kill() } catch { }
    throw "timeout"
  }
  $outText = $readTask.Result

  $instructions = ""
  $tools = @()
  foreach ($line in ($outText -split "`n")) {
    $line = $line.Trim()
    if (-not $line) { continue }
    try { $obj = $line | ConvertFrom-Json } catch { continue }
    if ($obj.id -eq 1 -and $obj.result.instructions) {
      $instructions = $obj.result.instructions
    }
    if ($obj.id -eq 2 -and $obj.result.tools) {
      $tools = @($obj.result.tools)
    }
  }
  if (-not $p.HasExited) { try { $p.Kill() } catch { } }
  return @{ Tools = $tools; Instructions = $instructions }
}

function Invoke-HttpMCP {
  param([string]$Url, [hashtable]$Headers)
  $body = @{
    jsonrpc = "2.0"; id = 1
    method  = "initialize"
    params  = @{ protocolVersion = "2024-11-05"; capabilities = @{}; clientInfo = @{ name = "mcp-tokens"; version = "1.0" } }
  } | ConvertTo-Json -Depth 5 -Compress
  $h = @{ "Accept" = "application/json, text/event-stream"; "Content-Type" = "application/json" }
  foreach ($k in $Headers.Keys) { $h[$k] = $Headers[$k] }

  $resp = Invoke-WebRequest -Uri $Url -Method Post -Headers $h -Body $body -UseBasicParsing -TimeoutSec 15
  $instructions = ""
  $sessId = $resp.Headers["mcp-session-id"]
  foreach ($line in ($resp.Content -split "`n")) {
    $line = $line.Trim()
    if ($line -notmatch '^data:\s*(\{.*\})$') { continue }
    try {
      $obj = $Matches[1] | ConvertFrom-Json
      if ($obj.result.instructions) { $instructions = $obj.result.instructions; break }
    } catch { }
  }

  $body2 = @{ jsonrpc = "2.0"; id = 2; method = "tools/list"; params = @{} } | ConvertTo-Json -Depth 4 -Compress
  $h2 = @{ "Accept" = "application/json, text/event-stream"; "Content-Type" = "application/json" }
  foreach ($k in $Headers.Keys) { $h2[$k] = $Headers[$k] }
  if ($sessId) { $h2["mcp-session-id"] = $sessId }
  $resp2 = Invoke-WebRequest -Uri $Url -Method Post -Headers $h2 -Body $body2 -UseBasicParsing -TimeoutSec 15
  $tools = @()
  foreach ($line in ($resp2.Content -split "`n")) {
    $line = $line.Trim()
    if ($line -notmatch '^data:\s*(\{.*\})$') { continue }
    try {
      $obj = $Matches[1] | ConvertFrom-Json
      if ($obj.result.tools) { $tools = @($obj.result.tools); break }
    } catch { }
  }
  return @{ Tools = $tools; Instructions = $instructions }
}

function Get-RealCommand {
  param([string]$Name, $ServerCfg)
  # I comandi in opencode.json sono diretti (nessun wrapper): si usano così come sono
  return @($ServerCfg.command)
}

# --- raccolta server da opencode.json (fonte canonica) ---
$cfg = Get-Content -LiteralPath $OpencodeConfig -Raw | ConvertFrom-Json
$servers = @()
foreach ($p in $cfg.mcp.PSObject.Properties) {
  $servers += @{ Name = $p.Name; Cfg = $p.Value }
}

$results = @()
foreach ($s in $servers) {
  $name = $s.Name
  $sc = $s.Cfg
  Write-Host ("Misuro '{0}'..." -f $name) -ForegroundColor DarkGray
  $tools = @(); $instructions = ""
  try {
    if ($sc.type -eq "local") {
      $real = Get-RealCommand -Name $name -ServerCfg $sc
      $r = Invoke-StdioMCP -RealCommand $real
      $tools = $r.Tools; $instructions = $r.Instructions
    } elseif ($sc.type -eq "remote") {
      $h = @{}
      foreach ($hk in $sc.headers.PSObject.Properties) { $h[$hk.Name] = "$($hk.Value)" }
      $r = Invoke-HttpMCP -Url $sc.url -Headers $h
      $tools = $r.Tools; $instructions = $r.Instructions
    }
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.Response) {
      try {
        $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
        $msg += " | body: " + $reader.ReadToEnd()
      } catch { }
    }
    Write-Host ("  errore: {0}" -f $msg) -ForegroundColor Yellow
  }

  $chars = 0
  foreach ($t in $tools) {
    $schema = if ($t.inputSchema) { $t.inputSchema | ConvertTo-Json -Depth 20 -Compress } else { "" }
    $chars += ($t.name.Length + $t.description.Length + $schema.Length)
  }
  $instrChars = $instructions.Length
  $totalChars = $chars + $instrChars

  $results += @{
    Name = $name; Type = $sc.type; Count = $tools.Count
    ToolChars = $chars; InstrChars = $instrChars; TotalChars = $totalChars
    Tokens4 = [int]($totalChars / 4); Tokens35 = [int]($totalChars / 3.5)
  }

  if ($Detailed) {
    foreach ($t in $tools) {
      $schema = if ($t.inputSchema) { $t.inputSchema | ConvertTo-Json -Depth 20 -Compress } else { "" }
      Write-Host ("    {0,-45} {1,6} ch" -f $t.name, ($t.description.Length + $schema.Length))
    }
    if ($instrChars -gt 0) { Write-Host ("    instructions: {0} ch" -f $instrChars) }
  }
}

# --- output ---
Write-Host ""
Write-Host ("{0,-12} {1,-6} {2,5} {3,10} {4,10} {5,8} {6,8}" -f "SERVER", "TIPO", "TOOL", "TOOL ch", "INSTR ch", "tot ch", "tok(~4)") -ForegroundColor Cyan
Write-Host ("{0,-12} {1,-6} {2,5} {3,10} {4,10} {5,8} {6,8}" -f "------", "----", "----", "-------", "--------", "------", "-------")
$totCh = 0; $totTok = 0; $totTools = 0
foreach ($r in $results) {
  Write-Host ("{0,-12} {1,-6} {2,5} {3,10} {4,10} {5,8} {6,8}" -f $r.Name, $r.Type, $r.Count, $r.ToolChars, $r.InstrChars, $r.TotalChars, $r.Tokens4)
  $totCh += $r.TotalChars; $totTok += $r.Tokens4; $totTools += $r.Count
}
Write-Host ("{0,-12} {1,-6} {2,5} {3,10} {4,10} {5,8} {6,8}" -f "------", "----", "----", "-------", "--------", "------", "-------") 
Write-Host ("{0,-12} {1,-6} {2,5} {3,10} {4,10} {5,8} {6,8}" -f "TOTALE", "", $totTools, "", "", $totCh, $totTok) -ForegroundColor Green
Write-Host ""
Write-Host ("Stima conservativa (~4 ch/token): {0:N0} token" -f $totTok) -ForegroundColor Green
Write-Host ("Stima ottimistica (~3.5 ch/token): {0:N0} token" -f [int]($totCh / 3.5)) -ForegroundColor Green
Write-Host ("Su contesto 200k: {0:P1} | su 128k: {1:P1}" -f ($totTok / 200000), ($totTok / 128000)) -ForegroundColor Green
